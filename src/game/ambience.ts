import { AMBIENCE } from './config';
import windUrl from '../assets/audio/wind-leaves.m4a?url';
import leavesUrl from '../assets/audio/leaves-rustle.m4a?url';
import birdsUrl from '../assets/audio/birds.m4a?url';

/**
 * 环境音（第四十一轮重做）：安静的高中教室，窗外有轻柔的风、树叶沙沙声和偶尔的鸟鸣。没有人声。
 *
 * - 风：真实录音（树林里的风，120 s）做成无缝循环，再叠一层树叶沙沙声（12 s，循环长度不同，所以组合不会规律重复）。
 *   强弱由几条周期互不相同的慢速起伏叠加而成，变化平滑，没有突然的大风。
 * - 鸟：白头鹎、麻雀、珠颈斑鸠的单次叫声（真实录音），随机间隔、随机选择（不连续重复同一段）、音高和音量略有变化，
 *   声像来自窗外的某个位置。
 * - 位置：离窗墙越远越轻、越闷（低通），但不会消失；窗帘拉上时高频再减一些、音量略降。
 * - 季节 / 天气：只改变各层的目标值，用几秒的时间常数过渡。
 * - 暂停、失去焦点：平滑减弱；回来后恢复。只用自己的 AudioContext，不影响老师粉笔声、翻页声等其他声音。
 * 素材来源与许可见 src/assets/audio/README.txt。素材以 Vite 资源导入，离线单文件版里内联为 data URL，不需要联网。
 */

/** [kind, start (s), length (s)] of each call inside birds.m4a (see README.txt) */
const BIRD_CLIPS: [Bird, number, number][] = [
  ['bulbul', 0, 0.93], ['bulbul', 1.23, 1.4], ['bulbul', 2.93, 2],
  ['sparrow', 5.23, 1.85], ['sparrow', 7.38, 1.7], ['sparrow', 9.38, 2.15], ['sparrow', 11.83, 1], ['sparrow', 13.13, 2.25], ['sparrow', 15.68, 1.1], ['sparrow', 17.08, 1],
  ['dove', 18.38, 1.5], ['dove', 20.18, 1.6], ['dove', 22.08, 1.8], ['dove', 24.18, 1.5],
];
type Bird = 'bulbul' | 'sparrow' | 'dove';
/** relative frequency of each species per season (winter: sparrows only) */
const BIRD_MIX: Record<string, Record<Bird, number>> = {
  spring: { bulbul: 0.4, sparrow: 0.45, dove: 0.15 },
  summer: { bulbul: 0.35, sparrow: 0.4, dove: 0.25 },
  autumn: { bulbul: 0.3, sparrow: 0.55, dove: 0.15 },
  winter: { bulbul: 0, sparrow: 1, dove: 0 },
};
const WINDOW_X = -4.6; // the outdoor wall (room x min)

export interface AmbienceInput {
  x: number;
  z: number;
  /** camera yaw (rad, 0 = looking toward −z) */
  yaw: number;
  wind: boolean;
  season: string;
  /** 0 = all curtains open … 1 = all closed (weighted toward the windows near the player) */
  curtain: number;
  snow: boolean;
}

/** a buffer that loops without a seam: the tail is cross-faded (equal power) into the head */
function seamless(ctx: BaseAudioContext, src: AudioBuffer, xfade: number): AudioBuffer {
  const sr = src.sampleRate;
  const trim = Math.round(0.05 * sr); // drop the encoder's padding at both ends
  const L = src.length - 2 * trim;
  const X = Math.min(Math.round(xfade * sr), Math.floor(L / 3));
  const out = ctx.createBuffer(1, L - X, sr);
  const a = src.getChannelData(0);
  const o = out.getChannelData(0);
  for (let i = 0; i < L - X; i++) o[i] = a[trim + i];
  for (let i = 0; i < X; i++) {
    const k = i / X;
    o[i] = a[trim + i] * Math.sin((k * Math.PI) / 2) + a[trim + L - X + i] * Math.cos((k * Math.PI) / 2);
  }
  return out;
}

export class Ambience {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** distance / curtain muffling shared by everything outdoors */
  private outLP: BiquadFilterNode | null = null;
  private outGain: GainNode | null = null;
  private pan: StereoPannerNode | null = null;
  /** the birds' own copy of the muffling (each call has its own direction, so not through `pan`) */
  private birdLP: BiquadFilterNode | null = null;
  private birdOut: GainNode | null = null;
  private wind: GainNode | null = null;
  private leaves: GainNode | null = null;
  private windLP: BiquadFilterNode | null = null;
  private birdsBuf: AudioBuffer | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private volume = 0.32;
  private active = false;
  private focused = true;
  private closed = false;
  private nextBird = 0;
  private lastClip = -1;
  private lastKinds: (Bird | '')[] = ['', ''];
  private follow: { at: number; kind: Bird } | null = null;
  private seed = Math.random() * 1000;
  private input: AmbienceInput = { x: 0, z: 0, yaw: 0, wind: true, season: 'autumn', curtain: 0, snow: false };

  start() {
    if (this.closed) return;
    try {
      if (!this.ctx) {
        const ctx = new AudioContext();
        this.ctx = ctx;
        const master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        this.master = master;
        // outdoors → muffle (distance, curtains) → level → stereo direction of the windows → master
        this.outLP = ctx.createBiquadFilter();
        this.outLP.type = 'lowpass';
        this.outLP.frequency.value = AMBIENCE.nearCutoff;
        this.outLP.Q.value = 0.5;
        this.outGain = ctx.createGain();
        this.pan = ctx.createStereoPanner();
        this.outLP.connect(this.outGain).connect(this.pan).connect(master);
        this.birdLP = ctx.createBiquadFilter();
        this.birdLP.type = 'lowpass';
        this.birdLP.frequency.value = AMBIENCE.nearCutoff;
        this.birdLP.Q.value = 0.5;
        this.birdOut = ctx.createGain();
        this.birdLP.connect(this.birdOut).connect(master);
        this.windLP = ctx.createBiquadFilter();
        this.windLP.type = 'lowpass';
        this.windLP.frequency.value = 5000;
        this.wind = ctx.createGain();
        this.wind.gain.value = 0;
        this.leaves = ctx.createGain();
        this.leaves.gain.value = 0;
        this.wind.connect(this.windLP).connect(this.outLP);
        this.leaves.connect(this.outLP);
        void this.load(ctx);
        // losing the window / tab: fade out, come back on focus (the game's own pause is setActive)
        window.addEventListener('blur', this.onBlur);
        window.addEventListener('focus', this.onFocus);
        document.addEventListener('visibilitychange', this.onVisibility);
      }
      void this.ctx.resume().catch(() => {});
      this.setActive(true);
    } catch {
      /* Audio is optional; the game must still start. */
    }
  }

  private async load(ctx: AudioContext) {
    const get = async (url: string) => ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
    try {
      const [w, l, b] = await Promise.all([get(windUrl), get(leavesUrl), get(birdsUrl)]);
      if (this.closed) return;
      const loop = (buf: AudioBuffer, to: GainNode, offset: number, rate = 1, gain = 1) => {
        const s = ctx.createBufferSource();
        s.buffer = buf;
        s.loop = true;
        s.playbackRate.value = rate;
        const g = ctx.createGain();
        g.gain.value = gain;
        s.connect(g).connect(to);
        s.start(0, offset * buf.duration);
        this.sources.push(s);
      };
      loop(seamless(ctx, w, 4), this.wind!, Math.random()); // 116 s
      // the leaf layer is short (≈ 10 s): two copies at slightly different speeds, so the mix never repeats audibly
      const lf = seamless(ctx, l, 2.5);
      loop(lf, this.leaves!, Math.random(), 1, 0.72);
      loop(lf, this.leaves!, Math.random(), 0.94, 0.72);
      this.birdsBuf = b;
      this.nextBird = ctx.currentTime + 4 + Math.random() * 6;
    } catch (err) {
      console.warn('ambience: could not load the outdoor sounds', err);
    }
  }

  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(1, value));
    this.fade();
  }
  setActive(active: boolean) {
    this.active = active;
    this.fade();
  }
  private onBlur = () => {
    this.focused = false;
    this.fade();
  };
  private onFocus = () => {
    this.focused = true;
    this.fade();
  };
  private onVisibility = () => {
    this.focused = document.visibilityState === 'visible' && document.hasFocus();
    this.fade();
  };
  private get audible() {
    return this.active && this.focused && this.volume > 0;
  }
  private fade() {
    if (!this.ctx || !this.master) return;
    const on = this.active && this.focused;
    this.master.gain.setTargetAtTime(on ? this.volume : 0, this.ctx.currentTime, on ? AMBIENCE.fadeIn : AMBIENCE.fadeOut);
    // after a pause, the first bird comes a little later instead of all at once
    if (on && this.birdsBuf && this.nextBird < this.ctx.currentTime + 2) this.nextBird = this.ctx.currentTime + 2 + Math.random() * 4;
  }

  /** slow, irregular wind strength in [0, 1]: three incommensurate slow waves, never a sudden gust */
  private gust(t: number) {
    const s = this.seed;
    const v = 0.5 * Math.sin(t * 0.21 + s) + 0.3 * Math.sin(t * 0.083 + s * 1.7) + 0.2 * Math.sin(t * 0.137 + s * 2.3);
    return 0.5 + 0.5 * v;
  }

  update(input: AmbienceInput) {
    this.input = input;
    const ctx = this.ctx;
    if (!ctx || !this.wind || !this.leaves || !this.outLP || !this.outGain || !this.pan || !this.windLP || !this.birdLP || !this.birdOut) return;
    const t = ctx.currentTime;
    const A = AMBIENCE;
    // distance from the window wall: 0 at the windows … 1 across the room (~9 m)
    const d = Math.min(1, Math.max(0, (input.x - WINDOW_X) / 9));
    const curtain = Math.min(1, Math.max(0, input.curtain));
    const cutoff = A.nearCutoff * Math.pow(A.farCutoff / A.nearCutoff, d) * (1 - (1 - A.curtainCutoff) * curtain);
    const level = (1 - (1 - A.farGain) * d) * (1 - (1 - A.curtainGain) * curtain);
    for (const f of [this.outLP, this.birdLP]) f.frequency.setTargetAtTime(cutoff, t, 0.6);
    for (const gn of [this.outGain, this.birdOut]) gn.gain.setTargetAtTime(level, t, 0.6);
    // the windows are toward −x: pan = (direction to the windows) · (listener's right); softened, and less
    // directional across the room where the sound arrives from the whole wall
    this.pan.pan.setTargetAtTime(-0.45 * Math.cos(input.yaw) * (1 - d * 0.5), t, 0.4);
    // wind and leaves: season, weather, slow gusts (leaves react more to the gusts than the wind bed)
    const g = this.gust(t);
    const gw = A.gustMin + (A.gustMax - A.gustMin) * g;
    const season = input.season;
    const windOn = input.wind ? 1 : A.calmWind;
    const leavesOn = input.wind ? 1 : A.calmLeaves;
    const snow = input.snow ? 1.1 : 1;
    this.wind.gain.setTargetAtTime(A.windGain * gw * windOn * (A.seasonWind[season] ?? 1) * snow, t, 2.5);
    this.leaves.gain.setTargetAtTime(A.leavesGain * Math.pow(gw, 1.6) * leavesOn * (A.seasonLeaves[season] ?? 1), t, 2.5);
    this.windLP.frequency.setTargetAtTime(3500 + 3500 * g, t, 2.5);
    // birds
    if (this.birdsBuf && this.audible) {
      if (this.follow && t >= this.follow.at) {
        const k = this.follow.kind;
        this.follow = null;
        this.playBird(k, 0.75);
      } else if (t >= this.nextBird) {
        const mix = BIRD_MIX[season] ?? BIRD_MIX.autumn;
        let r = Math.random();
        let kind: Bird = 'sparrow';
        for (const k of Object.keys(mix) as Bird[]) {
          r -= mix[k];
          if (r <= 0) {
            kind = k;
            break;
          }
        }
        // never the same species three times running (an answer from the same bird does not count)
        if (this.lastKinds[0] === kind && this.lastKinds[1] === kind) {
          const others = (Object.keys(mix) as Bird[]).filter((k) => k !== kind && mix[k] > 0);
          if (others.length) kind = others[Math.floor(Math.random() * others.length)];
        }
        this.lastKinds = [kind, this.lastKinds[0]];
        this.playBird(kind, 1);
        // sometimes the same bird answers itself a moment later
        if (Math.random() < 0.3) this.follow = { at: t + 1.2 + Math.random() * 2.2, kind };
        const [lo, hi] = A.birdInterval[season] ?? A.birdInterval.autumn;
        const quiet = (input.wind ? 1 : 0.85) * (input.snow ? 1.4 : 1);
        this.nextBird = t + (lo + Math.random() * (hi - lo)) * quiet;
      }
    }
  }

  private playBird(kind: Bird, level: number) {
    const ctx = this.ctx!;
    const options = BIRD_CLIPS.map((c, i) => [c, i] as const).filter(([c, i]) => c[0] === kind && i !== this.lastClip);
    if (!options.length) return;
    const [[, start, len], idx] = options[Math.floor(Math.random() * options.length)];
    this.lastClip = idx;
    const s = ctx.createBufferSource();
    s.buffer = this.birdsBuf;
    s.playbackRate.value = 0.95 + Math.random() * 0.1;
    const g = ctx.createGain();
    g.gain.value = AMBIENCE.birdGain * level * (0.55 + 0.45 * Math.random()) * (kind === 'dove' ? 0.45 : 1);
    // somewhere outside the windows: a pan of its own (still through the shared distance / curtain muffling)
    const p = ctx.createStereoPanner();
    const bz = -5 + Math.random() * 10;
    const dz = bz - this.input.z;
    const dx = WINDOW_X - 3 - Math.random() * 6 - this.input.x;
    const yaw = this.input.yaw;
    const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.hypot(dx, dz); // · listener's right
    p.pan.value = Math.max(-0.8, Math.min(0.8, side * 0.8));
    s.connect(g).connect(p).connect(this.birdLP!);
    s.start(ctx.currentTime + 0.02, start, len);
    s.onended = () => {
      s.disconnect();
      g.disconnect();
      p.disconnect();
    };
  }

  dispose() {
    this.closed = true;
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('focus', this.onFocus);
    document.removeEventListener('visibilitychange', this.onVisibility);
    for (const s of this.sources)
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    void this.ctx?.close();
    this.ctx = null;
  }
}
