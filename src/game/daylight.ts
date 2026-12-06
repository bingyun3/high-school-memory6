import * as THREE from 'three';
import { COURTYARD } from './config';

/**
 * 动态日光（第十二轮）：太阳、云影、风三种变化分别控制，都只改同一个太阳光源和同一套天空。
 *
 * 太阳：按真实太阳轨迹移动。[估算] 北纬 31°、太阳赤纬 −5°（秋分后），室外窗朝西（−X）、
 *   前墙朝南（−Z）；下午 16:00 的方向正好是之前静态样片的太阳方向。默认 12 倍速（几十秒内光斑
 *   只移动几厘米），加速演示 600 倍速；到 17:30（太阳很低）停住，不会跳回去。
 * 云：一维平滑噪声取阈值，得到一段一段的“云经过太阳”：直射光在几秒内平滑减弱再恢复，
 *   遮挡时阴影变软、天空散射略增；不是正弦闪烁，也不会天空晴朗时室内突然变阴。
 * 风：另一条噪声，作为窗外树枝摆动的阵风强度。
 */
export const DAYLIGHT = {
  latitudeDeg: 31,
  declinationDeg: -5,
  // 第二十二轮：起始 15:00 → 16:00（秋季）。同一条真实太阳轨迹上晚一小时：高度角 34° → 22.5°、方位偏转约 11°，
  // 阳光从左侧窗户照进得更深，铺到教室中间一列课桌和地面；阳光颜色、强度几乎不变（7.0 → 6.95），曝光不变。
  // 之后按原来的慢速继续向傍晚移动（到 17:30），云照常飘过。
  startHour: 16.0,
  endHour: 17.5,
  speed: { normal: 12, fast: 600 }, // 模拟时间 / 真实时间
  cloud: {
    knot: 9, // 噪声节点间隔（秒，真实时间）
    on: 0.56, // 噪声超过这个值开始有云遮住太阳
    full: 0.78,
    depth: 0.78, // 云完全遮住时直射阳光减弱的比例
    fastScale: 4, // 加速演示时云也走得快一些
  },
  sunColorHigh: new THREE.Color('#fff5ec'), // 第十六轮：更接近中性的暖白（低太阳时仍转暖，见 sunColorLow）
  sunColorLow: new THREE.Color('#ffd3a0'),
  // 第十六轮：9 → 7，配合间接光 ×1.5 和更低的曝光，让晒到的木纹、砖色不再冲白，阴影区不再死黑
  sunIntensity: 7,
};

/**
 * 第二十六轮：对面教学楼挡住低太阳。[估算] 从教室窗口（庭院地面以上 groundBelowClass + 1.3 m）看对面 5 层楼的女儿墙顶。
 * 第四十七轮教室改为二楼（3.6 m）后仰角约 16°（原来三楼约 10.8°）；太阳低于这个高度时，教室、窗外的树和庭院都在楼的阴影里，只有高处的云还被照亮。
 * 用一个约 1.2° 的过渡（楼顶轮廓、窗口位置不同）让直射光平滑地消失。
 */
const ROOF = (() => {
  const C = COURTYARD;
  const top = C.main.floors * C.storey + 1.1; // parapet
  const eye = C.groundBelowClass + 1.3;
  return THREE.MathUtils.radToDeg(Math.atan2(top - eye, C.main.d));
})();
export const SKYLINE = { roofDeg: ROOF, softDeg: 0.6 };

/** 天空时段：下午（原来的 16:00 起）和傍晚晚霞（太阳约 5.5° → 2.5°，已经落到对面楼后）。 */
export type SkyPreset = 'afternoon' | 'dusk';
export const SKY_TIME = { duskStartDeg: 5.5, duskEndDeg: 2.5 };

/** Smooth 1D value noise in [0, 1] (quintic interpolation between hashed knots), two octaves. */
function noise1(t: number, seed: number) {
  const h = (i: number) => {
    const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const one = (x: number) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * f * (f * (f * 6 - 15) + 10);
    return h(i) * (1 - u) + h(i + 1) * u;
  };
  return one(t) * 0.72 + one(t * 2.3 + 17) * 0.28;
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/**
 * Per-season sun and weather. [推断] Declination follows the calendar (spring/autumn ≈ equinox, summer
 * high sun, winter low sun); winter matches the video: a uniform overcast with only a trace of sun.
 */
export const SEASON_SUN: Record<Season, { declinationDeg: number; overcast: number; depth: number; sunMax: number; clouds: boolean; exposure: number }> = {
  spring: { declinationDeg: 8, overcast: 0, depth: 0.78, sunMax: 0.92, clouds: true, exposure: 2.2 },
  summer: { declinationDeg: 20, overcast: 0, depth: 0.75, sunMax: 1.0, clouds: true, exposure: 2.08 },
  autumn: { declinationDeg: -5, overcast: 0, depth: 0.78, sunMax: 1.0, clouds: true, exposure: 2.2 },
  winter: { declinationDeg: -18, overcast: 1, depth: 0.95, sunMax: 0.85, clouds: false, exposure: 2.55 },
};

export interface DaylightSettings {
  sunMoves: boolean;
  clouds: boolean;
  wind: boolean;
  fast: boolean;
  paused: boolean;
}

export class Daylight {
  settings: DaylightSettings = { sunMoves: true, clouds: true, wind: true, fast: false, paused: false };
  /** simulated hour of the day */
  hour = DAYLIGHT.startHour;
  season: Season = 'autumn';
  preset: SkyPreset = 'afternoon';
  /** cloud sky: share of the sun hidden by the clouds in the picture (null: the old 1-D cloud noise) */
  cloudBlock: number | null = null;
  /** 0..1 the sun clears the buildings across the courtyard */
  skyline = 1;
  private cloudClock = 0;
  private windClock = 0;
  /** outputs */
  readonly sunDir = new THREE.Vector3();
  readonly sunColor = new THREE.Color(); // unclouded colour × intensity
  /** 0..1 how much of the direct sun is blocked by cloud right now */
  cover = 0;
  /** 0..1 wind gust strength */
  wind = 0.5;

  constructor() {
    this.compute();
  }

  update(dt: number) {
    const s = this.settings;
    if (s.paused) return;
    if (s.sunMoves) this.hour = Math.min(this.endHour, this.hour + (dt * (s.fast ? DAYLIGHT.speed.fast : DAYLIGHT.speed.normal)) / 3600);
    if (s.clouds) this.cloudClock += dt * (s.fast ? DAYLIGHT.cloud.fastScale : 1);
    if (s.wind) this.windClock += dt;
    this.compute();
  }

  resetTime() {
    this.hour = this.startHour;
    this.compute();
  }

  /** Hour (local solar) at which the sun stands `deg` above the horizon this afternoon. */
  hourAtElevation(deg: number) {
    const phi = THREE.MathUtils.degToRad(DAYLIGHT.latitudeDeg);
    const dec = THREE.MathUtils.degToRad(SEASON_SUN[this.season].declinationDeg);
    const c = (Math.sin(THREE.MathUtils.degToRad(deg)) - Math.sin(dec) * Math.sin(phi)) / (Math.cos(dec) * Math.cos(phi));
    return 12 + THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(c, -1, 1))) / 15;
  }
  get startHour() {
    return this.preset === 'dusk' ? this.hourAtElevation(SKY_TIME.duskStartDeg) : DAYLIGHT.startHour;
  }
  get endHour() {
    return this.preset === 'dusk' ? this.hourAtElevation(SKY_TIME.duskEndDeg) : DAYLIGHT.endHour;
  }
  setPreset(p: SkyPreset) {
    this.preset = p;
    this.hour = this.startHour;
    this.compute();
  }

  private compute() {
    const D = DAYLIGHT;
    const phi = THREE.MathUtils.degToRad(D.latitudeDeg);
    const S = SEASON_SUN[this.season];
    const dec = THREE.MathUtils.degToRad(S.declinationDeg);
    const H = THREE.MathUtils.degToRad((this.hour - 12) * 15); // hour angle, + = afternoon
    // east / north / up  →  room: east = +X (the windows face west, −X), north = +Z, up = +Y
    const east = -Math.cos(dec) * Math.sin(H);
    const north = Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(H);
    const up = Math.sin(dec) * Math.sin(phi) + Math.cos(dec) * Math.cos(phi) * Math.cos(H);
    this.sunDir.set(east, up, north).normalize();
    // lower sun: warmer and weaker (longer path through the air)
    const elev = Math.asin(THREE.MathUtils.clamp(this.sunDir.y, -1, 1));
    const k = THREE.MathUtils.smoothstep(THREE.MathUtils.radToDeg(elev), 4, 24);
    this.sunColor.copy(D.sunColorLow).lerp(D.sunColorHigh, k).multiplyScalar(D.sunIntensity * (0.55 + 0.45 * k));
    // clouds passing the sun
    const C = D.cloud;
    if (this.cloudBlock !== null) this.cover = Math.max(S.overcast, this.cloudBlock);
    else {
      const n = this.settings.clouds && S.clouds ? noise1(this.cloudClock / C.knot, 3) : 0;
      this.cover = Math.max(S.overcast, THREE.MathUtils.smoothstep(n, C.on, C.full));
    }
    const ed = THREE.MathUtils.radToDeg(elev);
    this.skyline = THREE.MathUtils.smoothstep(ed, SKYLINE.roofDeg - SKYLINE.softDeg, SKYLINE.roofDeg + SKYLINE.softDeg);
    this.wind = 0.35 + 0.65 * noise1(this.windClock / 3.5, 9);
  }

  /** Share of the direct sun that gets through the clouds. */
  get sunFactor() {
    const S = SEASON_SUN[this.season];
    return S.sunMax * (1 - S.depth * this.cover) * this.skyline;
  }

  setSeason(s: Season) {
    this.season = s;
    // dusk follows the sun's path of the new season
    if (this.preset === 'dusk') this.hour = this.startHour;
    this.compute();
  }
}
