import * as THREE from 'three';
import { FRONT_BOARD, PLATFORM, ROOM, SNEAK } from './config';
import type { Manga } from './manga';
import { Teacher } from './teacher';

/**
 * 第三十四轮：小游戏「上课偷看漫画」（60 秒一局，只在玩家坐在“我的座位”时可开始）。
 *
 * 老师（一个简单的原创人物）背对全班在左侧绿板上写字，这时看漫画会加分；
 * 老师要回头前有清楚的提示：粉笔声停下 → 停笔、垂下手 → 先转头 → 再转身。从粉笔声停下到开始检查有
 * SNEAK.warn 秒，比“快速收起”（约 0.7 s；阅读模式中约 1.15 s）略长，反应及时就来得及。
 * 老师转过来检查时，漫画还在外面（拿出中、阅读中、收起途中都算）就被发现：扣分，漫画自动收起；
 * 已经收进桌洞则安全。每次检查只会被发现一次。
 *
 * 和漫画内容无关：只看漫画的状态（stowed / reading …），换图片不影响玩法。
 * 不玩时老师不出现、不做任何更新。
 */
/**
 * 第三十七轮：老师的节奏（时间都在 config.ts 的 SNEAK）：
 *   writing（背对写字 8–15 s）→ warning（1 s 预兆：停笔、放下粉笔“嗒”一声、转头，不判定）
 *   → turning（转身）→ checking（面向全班 2–4 s）→ returning（转回黑板）→ writing。
 * 判定只在老师身体真正转过 SNEAK.seeAngleDeg 时进行（转身途中达到这个角度才开始，转回时低于它就结束）：
 *   举着漫画（阅读中、翻页中、拿出 / 拿起中）→ 立刻被发现；
 *   漫画在桌面上或正在放下 / 正在藏 → 这次检查里累计暴露，到 SNEAK.deskExposeLimit 秒被发现；
 *   完全进了桌洞 → 安全。累计只在这一次检查里算，转回去才清零；每次检查最多扣一次分。
 */
export type TeacherPose = 'writing' | 'warning' | 'turning' | 'checking' | 'returning';
export interface SneakState {
  phase: 'idle' | 'ready' | 'playing' | 'ended';
  timeLeft: number; // s
  score: number;
  caught: number;
  safe: number; // checks survived with the comic out of sight
  best: number; // best score (kept on this computer)
  /** this round: seconds the comic was open (reading) */
  readSeconds: number;
  teacher: TeacherPose;
  /** the teacher can see the class right now (judging) */
  looking: boolean;
  /** this check: desk exposure so far, 0..1 of SNEAK.deskExposeLimit */
  deskRisk: number;
  reading: boolean; // scoring right now
  /** a short line for the HUD (feedback), and how long it stays */
  message: string;
  messageKind: 'good' | 'bad' | 'info' | '';
  /** how the last round ended: the bell, or getting up mid-round */
  endedBy: 'time' | 'left' | '';
}

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const BEST_KEY = 'hs3d.sneak.best';

// ------------------------------------------------------------------------------------- sound
let ctx: AudioContext | null = null;
function audio() {
  try {
    ctx ??= new AudioContext();
    return ctx;
  } catch {
    return null;
  }
}
/** one short chalk stroke: a scratchy band of noise */
function chalkStroke(gain = 0.05) {
  const a = audio();
  if (!a) return;
  const dur = 0.08 + Math.random() * 0.12;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const t = i / d.length;
    d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * t) * (0.6 + 0.4 * Math.sin(t * 160 + Math.random()));
  }
  const s = a.createBufferSource();
  s.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 3200 + Math.random() * 1500;
  f.Q.value = 3;
  const g = a.createGain();
  g.gain.value = gain;
  s.connect(f).connect(g).connect(a.destination);
  s.start();
}
/** the chalk put down on the ledge: one short dry tap */
function chalkTap() {
  const a = audio();
  if (!a) return;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * 0.05), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * 0.12));
  const s = a.createBufferSource();
  s.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 1800;
  f.Q.value = 2;
  const g = a.createGain();
  g.gain.value = 0.12;
  s.connect(f).connect(g).connect(a.destination);
  s.start();
}

/** the comic lands: on the desk (a light paper slap) or fully in the compartment (a soft low knock) */
export function deskSound(kind: 'down' | 'stowed') {
  const a = audio();
  if (!a) return;
  const dur = kind === 'down' ? 0.06 : 0.11;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * (kind === 'down' ? 0.18 : 0.25)));
  const s = a.createBufferSource();
  s.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = kind === 'down' ? 'bandpass' : 'lowpass';
  f.frequency.value = kind === 'down' ? 1400 : 380;
  f.Q.value = kind === 'down' ? 1.2 : 0.8;
  const g = a.createGain();
  g.gain.value = SNEAK.deskSoundVolume * (kind === 'down' ? 1 : 2.2);
  s.connect(f).connect(g).connect(a.destination);
  s.start();
}

/** a soft two-tone cue (caught: low; round over: rising) */
function tone(freqs: number[], gain = 0.06) {
  const a = audio();
  if (!a) return;
  freqs.forEach((fq, i) => {
    const o = a.createOscillator();
    o.type = 'triangle';
    o.frequency.value = fq;
    const g = a.createGain();
    const t0 = a.currentTime + i * 0.13;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
    o.connect(g).connect(a.destination);
    o.start(t0);
    o.stop(t0 + 0.26);
  });
}

// -------------------------------------------------------------------------------------- game
export class SneakGame {
  state: SneakState = { phase: 'idle', timeLeft: SNEAK.roundSeconds, score: 0, caught: 0, safe: 0, best: 0, readSeconds: 0, teacher: 'writing', looking: false, deskRisk: 0, reading: false, message: '', messageKind: '', endedBy: '' };
  private body = 0; // the teacher's turn: 0 facing the board … π facing the class
  private deskExposed = 0;
  private t = 0; // time in the teacher's current pose
  private poseLen = 0;
  private readyLeft = 0;
  private msgLeft = 0;
  private caughtThisCheck = false;
  private scoreAcc = 0;
  private teacher: Teacher;

  constructor(scene: THREE.Object3D, groundAt: (x: number, z: number) => number, private manga: Manga) {
    // in front of the left green board, on the platform, facing the board (−Z); only one teacher in the scene
    const x = FRONT_BOARD.centerX - (FRONT_BOARD.screenWidth / 2 + FRONT_BOARD.sidePanelWidth / 2);
    const z = ROOM.zMin + 0.5;
    try {
      this.state.best = Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch {
      /* no storage */
    }
    this.teacher = new Teacher(scene, x, groundAt(x, z) || PLATFORM.height, () => chalkStroke(SNEAK.chalkVolume), chalkTap);
  }

  /** Enter: start (or restart after the result). */
  start() {
    if (this.state.phase === 'playing' || this.state.phase === 'ready') return false;
    this.state = { ...this.state, phase: 'ready', timeLeft: SNEAK.roundSeconds, score: 0, caught: 0, safe: 0, readSeconds: 0, teacher: 'writing', looking: false, deskRisk: 0, reading: false, message: '老师开始写板书了……准备', messageKind: 'info', endedBy: '' };
    this.body = 0;
    this.deskExposed = 0;
    this.readyLeft = SNEAK.readySeconds;
    this.msgLeft = SNEAK.readySeconds;
    this.teacher.reset();
    this.teacher.visible = true;
    this.setPose('writing');
    this.scoreAcc = 0;
    audio()?.resume?.();
    return true;
  }

  /** Leaving the seat ends the round (the result is shown). */
  stop(reason = '离开座位，本局结束') {
    if (this.state.phase !== 'playing' && this.state.phase !== 'ready') return;
    this.finish(reason, 'left');
  }

  /** “退出” on the result card (or the comic taken out / getting up after it): back to the start prompt */
  dismiss() {
    if (this.state.phase !== 'ended') return false;
    this.state.phase = 'idle';
    this.state.message = '';
    this.state.messageKind = '';
    return true;
  }

  /** a short confirmation in the HUD (e.g. the comic is fully hidden), unless a caught message is showing */
  notice(text: string) {
    if (!this.active || (this.state.messageKind === 'bad' && this.msgLeft > 0)) return;
    this.say(text, 'good', 0.9);
  }

  get active() {
    return this.state.phase === 'playing' || this.state.phase === 'ready';
  }

  private setPose(p: TeacherPose) {
    this.state.teacher = p;
    this.t = 0;
    const R = SNEAK;
    this.poseLen = p === 'writing' ? R.writeMin + Math.random() * (R.writeMax - R.writeMin) : p === 'warning' ? R.warn : p === 'turning' ? R.turn : p === 'checking' ? R.checkMin + Math.random() * (R.checkMax - R.checkMin) : R.turnBack;
  }

  private say(text: string, kind: SneakState['messageKind'], secs = 1.6) {
    this.state.message = text;
    this.state.messageKind = kind;
    this.msgLeft = secs;
  }

  private finish(reason: string, by: 'time' | 'left' = 'time') {
    this.state.phase = 'ended';
    this.state.endedBy = by;
    this.state.best = Math.max(this.state.best, this.state.score);
    try {
      localStorage.setItem(BEST_KEY, String(this.state.best));
    } catch {
      /* no storage */
    }
    this.state.reading = false;
    this.say(reason, 'info', 0);
    this.teacher.visible = false;
    // 第四十轮：下课铃响时手里还拿着漫画，就先合上放到桌面，结算卡不会挡在书上
    const m = this.manga;
    if (by === 'time' && (m.state === 'reading' || m.state === 'turning')) m.putDown();
    tone([523, 659, 784]);
  }

  /**
   * Per frame (only while the game is not idle). `seatedHere`: the player is on the own seat.
   * Returns true when something the HUD shows has changed noticeably.
   */
  update(dt: number, seatedHere: boolean) {
    const S = this.state;
    if (S.phase === 'idle' || S.phase === 'ended') return;
    if (!seatedHere) return this.stop();
    if (this.msgLeft > 0) {
      this.msgLeft -= dt;
      if (this.msgLeft <= 0) {
        S.message = '';
        S.messageKind = '';
      }
    }
    this.animateTeacher(dt);
    if (S.phase === 'ready') {
      this.readyLeft -= dt;
      if (this.readyLeft <= 0) {
        S.phase = 'playing';
        this.say('开始！老师背对你时偷看漫画', 'info', 1.6);
        this.setPose('writing');
      }
      return;
    }
    // ---- playing
    S.timeLeft = Math.max(0, S.timeLeft - dt);
    const m = this.manga;
    const open = m.state === 'reading' || m.state === 'turning';
    // can the teacher see the class? only once really turned round (the same angle the animation shows)
    const looking = this.body >= THREE.MathUtils.degToRad(SNEAK.seeAngleDeg);
    if (looking && !S.looking) {
      // a check begins
      this.caughtThisCheck = false;
      this.deskExposed = 0;
    }
    if (!looking && S.looking) {
      // the check is over (turned back past the angle)
      if (!this.caughtThisCheck) {
        S.safe++;
        this.say('安全！老师什么也没发现', 'good', 1.2);
      }
      this.deskExposed = 0;
    }
    S.looking = looking;
    // scoring: reading while the teacher cannot see (more in reading mode: it takes longer to put down)
    S.reading = open && !looking;
    if (open) S.readSeconds += dt;
    if (S.reading) {
      this.scoreAcc += dt * SNEAK.pointsPerSecond * (m.closeTarget === 1 ? SNEAK.closeUpBonus : 1);
      const whole = Math.floor(this.scoreAcc);
      if (whole) {
        S.score += whole;
        this.scoreAcc -= whole;
      }
    }
    if (looking && !this.caughtThisCheck) {
      const ex = m.exposure;
      // on the desk (or on its way down / into the desk): it takes a moment to be noticed
      if (ex === 'desk') this.deskExposed += dt;
      if (ex === 'holding' || this.deskExposed >= SNEAK.deskExposeLimit) {
        this.caughtThisCheck = true;
        S.caught++;
        S.score = Math.max(0, S.score - SNEAK.penalty);
        this.say(ex === 'holding' ? `被老师发现了！−${SNEAK.penalty}` : `桌上的漫画被看见了！−${SNEAK.penalty}`, 'bad', 1.8);
        tone([330, 220], 0.08);
        m.putAway();
      }
    }
    S.deskRisk = Math.min(1, this.deskExposed / SNEAK.deskExposeLimit);
    if (S.timeLeft <= 0) this.finish('下课铃响了');
  }

  /** the turn angle (also used for judging) and the pose timing; the look is in teacher.ts */
  private animateTeacher(dt: number) {
    const S = this.state;
    this.t += dt;
    const u = this.poseLen ? Math.min(1, this.t / this.poseLen) : 1;
    if (S.teacher === 'writing') {
      this.body = 0;
      // never checks during the opening seconds
      if (this.t >= this.poseLen && S.phase === 'playing') this.setPose('warning');
    } else if (S.teacher === 'warning') {
      this.body = 0; // stops writing, puts the chalk down, turns the head: no judging yet
      if (this.t >= this.poseLen) this.setPose('turning');
    } else if (S.teacher === 'turning') {
      this.body = ease(u) * Math.PI;
      if (this.t >= this.poseLen) this.setPose('checking');
    } else if (S.teacher === 'checking') {
      this.body = Math.PI;
      if (this.t >= this.poseLen) this.setPose('returning');
    } else {
      this.body = Math.PI * (1 - ease(u));
      if (this.t >= this.poseLen) this.setPose('writing');
    }
    const u2 = this.poseLen ? Math.min(1, this.t / this.poseLen) : 1;
    this.teacher.update(dt, S.teacher, u2, this.body, true);
  }
}
