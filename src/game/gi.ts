import * as THREE from 'three';
import {
  AIR_CONDITIONERS,
  BACK_BOARD,
  BEAMS,
  CURTAINS,
  CX,
  DESK,
  FRONT_BOARD,
  LECTERN,
  OUTER_WINDOWS,
  PLATFORM,
  RIGHT_WALL,
  ROOM,
  WALLS,
  groupCenterX,
  rowZ,
  seatOffsetX,
} from './config';

/**
 * 间接光照（第十二轮）：教室内的辐照度体（irradiance volume）。
 *
 * 为什么不用原来的单个环境探针：一个探针给所有表面同样的漫反射，窗边和走廊边、桌面和桌肚一样亮；
 * 为什么不用 lightmap：需要第二套 UV 和离线烘焙，而且会把某个太阳位置的直射阴影固定在贴图里，
 * 和移动的太阳、能拉的窗帘冲突。
 *
 * 做法：在教室里每 0.5 m 放一个采样点（约 2800 个），每个点向四周发射一组光线，与一套简化的
 * 盒子代理几何（带窗洞/门洞的墙、地面、顶棚、横梁、课桌、方凳、讲台、空调、暖气片、窗帘）求交：
 *  - 光线从窗洞出去：看到天空 / 室外地面（与室外背景同一套亮度）；从走廊窗/门出去：看到走廊；
 *  - 打到表面：该处的反射亮度 = 反照率/π ×（太阳直射辐照度 × 是否被遮挡 + 上一轮的间接辐照度）。
 * 太阳直射这一项用同一个太阳方向和强度，并检查它是否穿过窗洞、是否被课桌或窗帘挡住，
 * 所以间接光会跟着阳光照到的位置变化（光斑附近的墙、顶棚更亮）。迭代 3 次 = 3 次反弹。
 * 每个点的入射亮度投影为 L1 球谐（4 个系数 × RGB），存成 3 张 3D 纹理，材质按世界坐标三线性采样。
 *
 * 直射阳光仍由带阴影贴图的方向光负责（随太阳、窗帘实时变化）；这里只负责间接光，太阳或窗帘变化时
 * 重新计算（几何求交结果可以复用，只有光照部分要重算）。
 * 镜面反射仍用房间中央的立方体环境图，但按局部间接光亮度压暗（镜面遮蔽），桌肚里、阴影里的桌面
 * 不再反射一整片明亮窗户。
 */

export const GI = {
  spacing: 0.5, // [估算] 采样点间距（米）
  rays: 128, // 每个采样点的光线数
  bounces: 3,
  /** 室外天空（线性亮度）：天顶偏蓝、地平线更亮；与窗外背景图的亮度保持同一量级 */
  skyZenith: new THREE.Color(0.55, 0.68, 0.95),
  skyHorizon: new THREE.Color(1.05, 1.08, 1.12),
  // 室外：红色塑胶场地 + 灰色楼房 + 树的平均反照率。第十六轮降低饱和度：之前按纯红场地计算，
  // 从窗口反射上来的红光把整个顶棚染成橙色
  groundAlbedo: new THREE.Color(0.2, 0.145, 0.125),
  groundSky: new THREE.Color(0.085, 0.078, 0.074), // 天空照亮的室外地面亮度
  corridor: new THREE.Color(0.34, 0.35, 0.34), // 走廊（门、走廊窗看出去）的平均亮度
  glass: 0.85, // 窗玻璃 + 窗框对光线的平均透过
  /** 窗帘：漫反射 + 挡在玻璃前时透出的日光（与窗帘材质的透光项一致，见 curtainModel） */
  curtainGlow: 0.24, // = CURTAIN_BACKLIGHT at full sun
  curtainSunTransmit: 0.04,
  /**
   * 第十六轮：×1.8。0.5 m 的采样网格和盒子代理会漏掉大量近处的小尺度反弹（桌凳之间、墙角），实测
   * 阴影区明显偏暗；这是对这部分低估的经验补偿，不是物理量。
   */
  intensity: 1.8,
};

// ----------------------------------------------------------------------------------------------
// proxy geometry

type RGB = [number, number, number];
const lin = (hex: string): RGB => {
  const c = new THREE.Color(hex); // sRGB hex → linear
  return [c.r, c.g, c.b];
};
// [估算] diffuse albedos (linear) of the main surfaces, from the materials' base colours
const ALB = {
  paint: lin('#e6e4dd'),
  tile: lin('#e2e2de'),
  ceiling: lin('#ecebe6'),
  floor: lin('#8d949b'),
  board: lin('#203a2c'),
  // 第十六轮：桌面清漆木色的平均漫反射（贴图 × 清漆色），之前偏饱和的橙色经反弹把顶棚染橙
  wood: lin('#b39a7f'), // 第二十一轮：跟着桌面降低饱和度
  steel: lin('#8e959b'),
  platform: lin('#a9adb0'),
  door: lin('#7d8a99'),
  white: lin('#e8e8e4'),
  curtain: lin('#c2bdb3'),
};

interface Box {
  min: [number, number, number];
  max: [number, number, number];
  alb: RGB;
  curtain?: boolean;
}
interface Group {
  box: Box;
  kids: Box[];
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, alb: RGB, curtain = false): Box {
  return { min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], alb, curtain };
}

/** Static interior proxies, grouped (desk rows) so most rays test only a few boxes. */
function buildStatic(): Group[] {
  const groups: Group[] = [];
  const single = (b: Box) => groups.push({ box: b, kids: [b] });
  const H = ROOM.height;
  // beams across the room and along the side walls
  for (const z of BEAMS.acrossZ) single(box(ROOM.xMin, H - BEAMS.drop, z - BEAMS.width / 2, ROOM.xMax, H, z + BEAMS.width / 2, ALB.ceiling));
  single(box(ROOM.xMin, H - BEAMS.perimeterDrop, ROOM.zMin, ROOM.xMin + 0.3, H, ROOM.zMax, ALB.ceiling));
  single(box(ROOM.xMax - 0.3, H - BEAMS.perimeterDrop, ROOM.zMin, ROOM.xMax, H, ROOM.zMax, ALB.ceiling));
  // platform + lectern
  single(box(PLATFORM.xFrom, 0, ROOM.zMin, PLATFORM.xTo, PLATFORM.height, ROOM.zMin + PLATFORM.depth, ALB.platform));
  const lz = ROOM.zMin + PLATFORM.depth - LECTERN.d / 2 - 0.01;
  single(box(CX - LECTERN.w / 2, PLATFORM.height, lz - LECTERN.d / 2, CX + LECTERN.w / 2, PLATFORM.height + LECTERN.h, lz + LECTERN.d / 2, ALB.platform));
  // floor-standing air conditioners in the window-side corners (angled; approximated by their footprint)
  for (const ac of AIR_CONDITIONERS) {
    const zc = ac.cornerZ < 0 ? ROOM.zMin + 0.42 : ROOM.zMax - 0.42;
    single(box(ROOM.xMin + 0.12, 0, zc - 0.3, ROOM.xMin + 0.72, 1.8, zc + 0.3, ALB.white));
  }
  // radiators under the windows
  for (const zc of OUTER_WINDOWS.centersZ) single(box(ROOM.xMin, 0.12, zc - 1.0, ROOM.xMin + 0.11, 0.78, zc + 1.0, ALB.white));
  // desks: top, storage body; stools: seat — one group per row of each 3-desk block
  for (let g = 0; g < DESK.groups; g++) {
    for (let r = 0; r < DESK.rows; r++) {
      const kids: Box[] = [];
      const z = rowZ(r);
      for (let s = 0; s < DESK.perGroup; s++) {
        const x = groupCenterX(g) + seatOffsetX(s);
        kids.push(box(x - DESK.width / 2, DESK.height - 0.024, z - DESK.depth / 2, x + DESK.width / 2, DESK.height, z + DESK.depth / 2, ALB.wood));
        kids.push(box(x - 0.255, 0.44, z - 0.19, x + 0.255, DESK.height - 0.024, z + 0.19, ALB.steel));
        const zs = z + DESK.stoolOffset;
        kids.push(box(x - 0.19, 0.416, zs - 0.14, x + 0.19, 0.44, zs + 0.14, ALB.wood));
      }
      const mn: [number, number, number] = [Infinity, Infinity, Infinity];
      const mx: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (const k of kids) for (let i = 0; i < 3; i++) {
        mn[i] = Math.min(mn[i], k.min[i]);
        mx[i] = Math.max(mx[i], k.max[i]);
      }
      groups.push({ box: { min: mn, max: mx, alb: ALB.wood }, kids });
    }
  }
  return groups;
}

/** Current curtain panel spans along the wall (world z), one box each. */
export type CurtainSpan = { z0: number; z1: number };
function curtainBoxes(spans: CurtainSpan[]): Group[] {
  const x = ROOM.xMin + CURTAINS.hangX;
  return spans.map((s) => {
    const b = box(x - 0.05, CURTAINS.hemGap, s.z0, x + 0.05, CURTAINS.rodY, s.z1, ALB.curtain, true);
    return { box: b, kids: [b] };
  });
}

// ----------------------------------------------------------------------------------------------
// ray casting

/** Slab test; returns entry distance (or exit when starting inside: −1 = no hit), and the entry face. */
function rayBox(o: number[], _d: number[], inv: number[], b: Box, tMax: number, out: { t: number; axis: number; sign: number }) {
  let t0 = 0;
  let t1 = tMax;
  let axis = -1;
  let sign = 0;
  for (let i = 0; i < 3; i++) {
    let ta = (b.min[i] - o[i]) * inv[i];
    let tb = (b.max[i] - o[i]) * inv[i];
    let s = -1;
    if (ta > tb) {
      const tmp = ta;
      ta = tb;
      tb = tmp;
      s = 1;
    }
    if (ta > t0) {
      t0 = ta;
      axis = i;
      sign = s;
    }
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  if (axis < 0) return false; // origin inside the box
  out.t = t0;
  out.axis = axis;
  out.sign = sign; // face normal = sign along axis (−1 = min face)
  return true;
}

function inside(p: number[], b: Box, pad = 0) {
  return p[0] > b.min[0] - pad && p[0] < b.max[0] + pad && p[1] > b.min[1] - pad && p[1] < b.max[1] + pad && p[2] > b.min[2] - pad && p[2] < b.max[2] + pad;
}

const enum Hit {
  Surface,
  Outside,
  Corridor,
}

/** Fibonacci sphere directions. */
function sphereDirs(n: number) {
  const dirs: number[][] = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    dirs.push([Math.cos(ga * i) * r, y, Math.sin(ga * i) * r]);
  }
  return dirs;
}

// ----------------------------------------------------------------------------------------------

export interface SunState {
  /** unit vector toward the sun */
  dir: THREE.Vector3;
  /** linear colour × intensity (same as the directional light) */
  color: THREE.Color;
}

export class IrradianceVolume {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly min = new THREE.Vector3(ROOM.xMin, 0, ROOM.zMin);
  readonly size = new THREE.Vector3(ROOM.xMax - ROOM.xMin, ROOM.height, ROOM.zMax - ROOM.zMin);
  private statics = buildStatic();
  private curtains: Group[] = [];
  private dirs = sphereDirs(GI.rays);
  /** per probe × ray: hit kind, position, normal, albedo (geometry pass, reused between light passes) */
  private hitKind!: Uint8Array;
  private hitPos!: Float32Array;
  private hitNrm!: Int8Array;
  private hitAlb!: Float32Array;
  private hitCurtainGlow!: Float32Array;
  private valid!: Uint8Array;
  /** L1 SH per probe: 4 coefficients × RGB */
  private sh!: Float32Array;
  private tex: THREE.Data3DTexture[];
  readonly uniforms = {
    giTexR: { value: null as THREE.Data3DTexture | null },
    giTexG: { value: null as THREE.Data3DTexture | null },
    giTexB: { value: null as THREE.Data3DTexture | null },
    giMin: { value: new THREE.Vector3() },
    giSize: { value: new THREE.Vector3() },
    giIntensity: { value: GI.intensity },
    giRefLum: { value: 1 },
    giNormalOffset: { value: GI.spacing * 0.35 },
  };

  constructor() {
    this.nx = Math.round(this.size.x / GI.spacing);
    this.ny = Math.round(this.size.y / GI.spacing);
    this.nz = Math.round(this.size.z / GI.spacing);
    const n = this.count;
    this.sh = new Float32Array(n * 12);
    this.tex = [0, 1, 2].map(() => {
      const t = new THREE.Data3DTexture(new Uint16Array(n * 4), this.nx, this.ny, this.nz);
      t.format = THREE.RGBAFormat;
      t.type = THREE.HalfFloatType;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
      t.unpackAlignment = 1;
      return t;
    });
    this.uniforms.giTexR.value = this.tex[0];
    this.uniforms.giTexG.value = this.tex[1];
    this.uniforms.giTexB.value = this.tex[2];
    this.uniforms.giMin.value.copy(this.min);
    this.uniforms.giSize.value.copy(this.size);
  }

  get count() {
    return this.nx * this.ny * this.nz;
  }

  probePos(i: number, out: number[]) {
    const ix = i % this.nx;
    const iy = Math.floor(i / this.nx) % this.ny;
    const iz = Math.floor(i / (this.nx * this.ny));
    out[0] = this.min.x + ((ix + 0.5) / this.nx) * this.size.x;
    out[1] = this.min.y + ((iy + 0.5) / this.ny) * this.size.y;
    out[2] = this.min.z + ((iz + 0.5) / this.nz) * this.size.z;
    return out;
  }

  setCurtains(spans: CurtainSpan[]) {
    this.curtains = curtainBoxes(spans);
  }

  /** Closest hit among proxies + the room shell. */
  private trace(o: number[], d: number[], res: { kind: Hit; t: number; n: number[]; alb: RGB; curtain: boolean }) {
    const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    // room shell: exit plane
    let tBest = Infinity;
    let axis = 0;
    for (let i = 0; i < 3; i++) {
      const lo = i === 0 ? ROOM.xMin : i === 1 ? 0 : ROOM.zMin;
      const hi = i === 0 ? ROOM.xMax : i === 1 ? ROOM.height : ROOM.zMax;
      const t = d[i] > 0 ? (hi - o[i]) * inv[i] : d[i] < 0 ? (lo - o[i]) * inv[i] : Infinity;
      if (t < tBest) {
        tBest = t;
        axis = i;
      }
    }
    const tmp = { t: 0, axis: 0, sign: 0 };
    let hitBox: Box | null = null;
    let hAxis = 0;
    let hSign = 0;
    for (const list of [this.statics, this.curtains]) {
      for (const g of list) {
        if (g.kids.length > 1 && !rayBox(o, d, inv, g.box, tBest, tmp) && !inside(o, g.box)) continue;
        for (const b of g.kids) {
          if (rayBox(o, d, inv, b, tBest, tmp) && tmp.t < tBest) {
            tBest = tmp.t;
            hitBox = b;
            hAxis = tmp.axis;
            hSign = tmp.sign;
          }
        }
      }
    }
    res.t = tBest;
    res.curtain = false;
    if (hitBox) {
      res.kind = Hit.Surface;
      res.n[0] = res.n[1] = res.n[2] = 0;
      res.n[hAxis] = hSign;
      res.alb = hitBox.alb;
      res.curtain = !!hitBox.curtain;
      return;
    }
    // shell surface
    const p = [o[0] + d[0] * tBest, o[1] + d[1] * tBest, o[2] + d[2] * tBest];
    res.n[0] = res.n[1] = res.n[2] = 0;
    res.n[axis] = d[axis] > 0 ? -1 : 1;
    res.kind = Hit.Surface;
    const tile = p[1] < WALLS.tileHeight;
    if (axis === 1) {
      res.alb = d[1] < 0 ? ALB.floor : ALB.ceiling;
    } else if (axis === 0 && d[0] < 0) {
      // outdoor wall: windows
      const W = OUTER_WINDOWS;
      if (p[1] > W.sill && p[1] < W.head && W.centersZ.some((zc) => Math.abs(p[2] - zc) < W.width / 2)) res.kind = Hit.Outside;
      else res.alb = tile ? ALB.tile : ALB.paint;
    } else if (axis === 0) {
      // corridor wall: doors (closed leaves, glazed transoms), corridor window
      const R = RIGHT_WALL;
      const cw = R.corridorWindow;
      const inDoor = [R.frontDoor, R.backDoor].find((dr) => p[2] > dr.z0 && p[2] < dr.z1);
      if (p[2] > cw.z0 && p[2] < cw.z1 && p[1] > cw.sill && p[1] < cw.head) res.kind = Hit.Corridor;
      else if (inDoor && p[1] < inDoor.leafHeight) res.alb = ALB.door;
      else if (inDoor && p[1] < inDoor.leafHeight + inDoor.transom) res.kind = Hit.Corridor;
      else res.alb = tile ? ALB.tile : ALB.paint;
    } else {
      // front wall (board) / back wall (back board)
      const front = d[2] < 0;
      const boardW = FRONT_BOARD.sidePanelWidth * 2 + FRONT_BOARD.screenWidth;
      const fb0 = PLATFORM.height + FRONT_BOARD.bottomAbovePlatform;
      const onBoard = front
        ? Math.abs(p[0] - FRONT_BOARD.centerX) < boardW / 2 && p[1] > fb0 && p[1] < fb0 + FRONT_BOARD.height
        : p[0] > BACK_BOARD.xFrom && p[0] < BACK_BOARD.xTo && p[1] > BACK_BOARD.bottom && p[1] < BACK_BOARD.bottom + BACK_BOARD.height;
      res.alb = onBoard ? ALB.board : tile ? ALB.tile : ALB.paint;
    }
  }

  /** Does sunlight reach p (along unit `l` toward the sun)? 0..1 (windows, desks, curtains). */
  private sunVisibility(p: number[], l: number[]) {
    if (l[0] >= -1e-3) return 0; // the sun is on the window side (−X)
    const W = OUTER_WINDOWS;
    // must pass the window opening on both faces of the thick outer wall
    for (const x of [ROOM.xMin, ROOM.xMin - WALLS.exteriorThickness]) {
      const t = (x - p[0]) / l[0];
      const y = p[1] + l[1] * t;
      const z = p[2] + l[2] * t;
      if (!(y > W.sill && y < W.head && W.centersZ.some((zc) => Math.abs(z - zc) < W.width / 2 - 0.03))) return 0;
    }
    const tWall = (ROOM.xMin - p[0]) / l[0];
    const inv = [1 / l[0], 1 / l[1], 1 / l[2]];
    const tmp = { t: 0, axis: 0, sign: 0 };
    let v = GI.glass;
    for (const g of this.statics) {
      if (g.kids.length > 1 && !rayBox(p, l, inv, g.box, tWall, tmp)) continue;
      for (const b of g.kids) if (rayBox(p, l, inv, b, tWall, tmp)) return 0;
    }
    for (const g of this.curtains) if (rayBox(p, l, inv, g.box, tWall, tmp)) v *= GI.curtainSunTransmit;
    return v;
  }

  /** Geometry pass: trace every probe's rays (repeat when the curtains move). Yields between probe batches. */
  private *traceSteps(): Generator<void> {
    const n = this.count;
    const R = GI.rays;
    const hitKind = new Uint8Array(n * R);
    const hitPos = new Float32Array(n * R * 3);
    const hitNrm = new Int8Array(n * R * 3);
    const hitAlb = new Float32Array(n * R * 3);
    const hitGlow = new Float32Array(n * R);
    const valid = new Uint8Array(n);
    const p = [0, 0, 0];
    const res = { kind: Hit.Surface as Hit, t: 0, n: [0, 0, 0], alb: ALB.paint as RGB, curtain: false };
    const W = OUTER_WINDOWS;
    for (let i = 0; i < n; i++) {
      if (i % 48 === 47) yield;
      this.probePos(i, p);
      let ok = true;
      for (const g of this.statics) for (const b of g.kids) if (inside(p, b, 0.02)) ok = false;
      valid[i] = ok ? 1 : 0;
      if (!ok) continue;
      for (let r = 0; r < R; r++) {
        const d = this.dirs[r];
        this.trace(p, d, res);
        const k = i * R + r;
        hitKind[k] = res.kind;
        const hx = p[0] + d[0] * res.t;
        const hy = p[1] + d[1] * res.t;
        const hz = p[2] + d[2] * res.t;
        hitPos[k * 3] = hx;
        hitPos[k * 3 + 1] = hy;
        hitPos[k * 3 + 2] = hz;
        hitNrm[k * 3] = res.n[0];
        hitNrm[k * 3 + 1] = res.n[1];
        hitNrm[k * 3 + 2] = res.n[2];
        hitAlb[k * 3] = res.alb[0];
        hitAlb[k * 3 + 1] = res.alb[1];
        hitAlb[k * 3 + 2] = res.alb[2];
        // a curtain hanging in front of the glass glows with the daylight behind it
        hitGlow[k] = res.curtain && hy > W.sill && hy < W.head && W.centersZ.some((zc) => Math.abs(hz - zc) < W.width / 2) ? 1 : 0;
      }
    }
    // swap in at the end so a running light pass never sees half-written hits
    this.hitKind = hitKind;
    this.hitPos = hitPos;
    this.hitNrm = hitNrm;
    this.hitAlb = hitAlb;
    this.hitCurtainGlow = hitGlow;
    this.valid = valid;
  }

  private outsideRadiance(d: number[], sun: SunState | null, out: number[]) {
    if (d[1] >= 0) {
      if (sun) {
        out[0] = out[1] = out[2] = 0; // the sky itself belongs to the sky part
        return;
      }
      const k = Math.sqrt(d[1]);
      const c0 = GI.skyHorizon;
      const c1 = GI.skyZenith;
      out[0] = c0.r + (c1.r - c0.r) * k;
      out[1] = c0.g + (c1.g - c0.g) * k;
      out[2] = c0.b + (c1.b - c0.b) * k;
    } else if (sun) {
      // sunlit ground / buildings outside
      const e = Math.max(0, sun.dir.y) + 0.35;
      out[0] = (GI.groundAlbedo.r * sun.color.r * e) / Math.PI;
      out[1] = (GI.groundAlbedo.g * sun.color.g * e) / Math.PI;
      out[2] = (GI.groundAlbedo.b * sun.color.b * e) / Math.PI;
    } else {
      out[0] = GI.groundSky.r; // skylit ground
      out[1] = GI.groundSky.g;
      out[2] = GI.groundSky.b;
    }
    for (let i = 0; i < 3; i++) out[i] *= GI.glass;
  }

  /** Irradiance (CPU) at world point p for normal n from SH array `sh`, trilinear. */
  private irradianceAt(p: number[], nrm: number[], out: number[], sh = this.sh) {
    const fx = ((p[0] - this.min.x) / this.size.x) * this.nx - 0.5;
    const fy = ((p[1] - this.min.y) / this.size.y) * this.ny - 0.5;
    const fz = ((p[2] - this.min.z) / this.size.z) * this.nz - 0.5;
    const cl = (v: number, m: number) => Math.min(m - 1, Math.max(0, v));
    const x0 = Math.floor(cl(fx, this.nx));
    const y0 = Math.floor(cl(fy, this.ny));
    const z0 = Math.floor(cl(fz, this.nz));
    const tx = cl(fx, this.nx) - x0;
    const ty = cl(fy, this.ny) - y0;
    const tz = cl(fz, this.nz) - z0;
    out[0] = out[1] = out[2] = 0;
    const c0 = 0.886227;
    const c1 = 1.023328;
    for (let k = 0; k < 8; k++) {
      const ix = Math.min(this.nx - 1, x0 + (k & 1));
      const iy = Math.min(this.ny - 1, y0 + ((k >> 1) & 1));
      const iz = Math.min(this.nz - 1, z0 + ((k >> 2) & 1));
      const w = ((k & 1) ? tx : 1 - tx) * (((k >> 1) & 1) ? ty : 1 - ty) * (((k >> 2) & 1) ? tz : 1 - tz);
      if (w === 0) continue;
      const s = (ix + this.nx * (iy + this.ny * iz)) * 12;
      for (let c = 0; c < 3; c++) {
        const o = s + c * 4;
        out[c] += w * (sh[o] * c0 + c1 * (sh[o + 1] * nrm[1] + sh[o + 2] * nrm[2] + sh[o + 3] * nrm[0]));
      }
    }
    for (let c = 0; c < 3; c++) out[c] = Math.max(0, out[c]);
  }

  /**
   * Light pass for one part of the light: the sky (sun = null: daylight from the sky, the corridor and
   * their bounces) or the sun (its light on surfaces, the sunlit ground outside, the glow of curtains in
   * front of sunlit glass, and their bounces). The two add up linearly, so clouds only rescale the sun
   * part (no recomputation). Yields between batches.
   */
  private *lightSteps(sun: SunState | null, out: Float32Array): Generator<void> {
    const n = this.count;
    const R = GI.rays;
    const direct = new Float32Array(n * R);
    if (sun) {
      const l = [sun.dir.x, sun.dir.y, sun.dir.z];
      const hp = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        if (i % 96 === 95) yield;
        if (!this.valid[i]) continue;
        for (let r = 0; r < R; r++) {
          const k = i * R + r;
          if (this.hitKind[k] !== Hit.Surface) continue;
          const ndl = this.hitNrm[k * 3] * l[0] + this.hitNrm[k * 3 + 1] * l[1] + this.hitNrm[k * 3 + 2] * l[2];
          if (ndl <= 0) continue;
          hp[0] = this.hitPos[k * 3] + this.hitNrm[k * 3] * 0.002;
          hp[1] = this.hitPos[k * 3 + 1] + this.hitNrm[k * 3 + 1] * 0.002;
          hp[2] = this.hitPos[k * 3 + 2] + this.hitNrm[k * 3 + 2] * 0.002;
          direct[k] = ndl * this.sunVisibility(hp, l);
        }
      }
    }
    const sunC = sun ? [sun.color.r, sun.color.g, sun.color.b] : [0, 0, 0];
    // curtain glow: mostly sunlight on the outer face (scales with the sun), a little skylight
    const glowShare = sun ? (sun.color.r + sun.color.g + sun.color.b) / 3 / 9 * 0.75 : 0.25;
    const glowC = [0, 1, 2].map((c) => ALB.curtain[c] * GI.curtainGlow * glowShare);
    const outside: number[][] = this.dirs.map((d) => {
      const o = [0, 0, 0];
      this.outsideRadiance(d, sun, o);
      return o;
    });
    const Lr = [0, 0, 0];
    const E = [0, 0, 0];
    const q = [0, 0, 0];
    const nn = [0, 0, 0];
    let prev = new Float32Array(n * 12);
    let next = new Float32Array(n * 12);
    for (let b = 0; b < GI.bounces; b++) {
      next.fill(0);
      for (let i = 0; i < n; i++) {
        if (i % 96 === 95) yield;
        if (!this.valid[i]) continue;
        const s = i * 12;
        for (let r = 0; r < R; r++) {
          const k = i * R + r;
          const d = this.dirs[r];
          const kind = this.hitKind[k];
          if (kind === Hit.Outside) {
            Lr[0] = outside[r][0];
            Lr[1] = outside[r][1];
            Lr[2] = outside[r][2];
          } else if (kind === Hit.Corridor) {
            Lr[0] = sun ? 0 : GI.corridor.r;
            Lr[1] = sun ? 0 : GI.corridor.g;
            Lr[2] = sun ? 0 : GI.corridor.b;
          } else {
            nn[0] = this.hitNrm[k * 3];
            nn[1] = this.hitNrm[k * 3 + 1];
            nn[2] = this.hitNrm[k * 3 + 2];
            if (b > 0) {
              q[0] = this.hitPos[k * 3] + nn[0] * 0.12;
              q[1] = this.hitPos[k * 3 + 1] + nn[1] * 0.12;
              q[2] = this.hitPos[k * 3 + 2] + nn[2] * 0.12;
              this.irradianceAt(q, nn, E, prev);
            } else E[0] = E[1] = E[2] = 0;
            const dsun = direct[k];
            for (let c = 0; c < 3; c++) Lr[c] = (this.hitAlb[k * 3 + c] / Math.PI) * (E[c] + dsun * sunC[c]) + glowC[c] * this.hitCurtainGlow[k];
          }
          const y0 = 0.282095;
          const y1 = 0.488603;
          for (let c = 0; c < 3; c++) {
            const o = s + c * 4;
            next[o] += Lr[c] * y0;
            next[o + 1] += Lr[c] * y1 * d[1];
            next[o + 2] += Lr[c] * y1 * d[2];
            next[o + 3] += Lr[c] * y1 * d[0];
          }
        }
        const w = (4 * Math.PI) / R;
        for (let j = 0; j < 12; j++) next[s + j] *= w;
      }
      this.fillInvalid(next);
      const t = prev;
      prev = next;
      next = t;
    }
    out.set(prev);
  }

  // current / previous solutions (sky part, sun part) and the cross-fade between them
  private skyA = new Float32Array(0);
  private sunA = new Float32Array(0);
  private skyB = new Float32Array(0);
  private sunB = new Float32Array(0);
  /** 0 = showing the previous solution, 1 = the newest */
  fade = 1;
  private job: Generator<void> | null = null;
  /** true while a recomputation is in progress (sliced over frames) */
  get busy() {
    return !!this.job;
  }

  /**
   * Recompute (sun moved, curtains changed). The work is spread over frames with step(); when it is
   * done the new solution fades in over `fade` (see blend). `geometry` = re-trace (curtains moved).
   */
  private *solveJob(sun: SunState, geometry: boolean, sky: boolean): Generator<void> {
    if (geometry || !this.hitKind) yield* this.traceSteps();
    const n = this.count * 12;
    const newSky = new Float32Array(n);
    const newSun = new Float32Array(n);
    if (geometry || sky || this.skyB.length === 0) yield* this.lightSteps(null, newSky);
    else newSky.set(this.skyB);
    yield* this.lightSteps(sun, newSun);
    // the solution currently on screen becomes the "previous" one
    if (this.skyB.length) {
      this.skyA = this.mixed(this.skyA, this.skyB);
      this.sunA = this.mixed(this.sunA, this.sunB);
    } else {
      this.skyA = newSky;
      this.sunA = newSun;
    }
    this.skyB = newSky;
    this.sunB = newSun;
    this.fade = 0;
  }

  private mixed(a: Float32Array, b: Float32Array) {
    if (a.length === 0 || this.fade >= 1) return b.slice();
    const o = new Float32Array(b.length);
    for (let i = 0; i < b.length; i++) o[i] = a[i] + (b[i] - a[i]) * this.fade;
    return o;
  }

  /** Start a recomputation (replaces one in progress). */
  request(sun: SunState, geometry: boolean, sky = false) {
    this.job = this.solveJob({ dir: sun.dir.clone(), color: sun.color.clone() }, geometry, sky);
  }

  /** Run the pending job for about `budgetMs` (Infinity = to the end). Returns true when it finished. */
  step(budgetMs: number) {
    if (!this.job) return false;
    const t0 = performance.now();
    while (true) {
      if (this.job.next().done) {
        this.job = null;
        return true;
      }
      if (performance.now() - t0 > budgetMs) return false;
    }
  }

  /**
   * Compose what the materials see: sky part × skyScale + sun part × sunScale (clouds), cross-faded from
   * the previous solution by `fade`, then upload.
   */
  compose(sunScale: number, skyScale: number) {
    const n = this.count * 12;
    if (this.skyB.length === 0) return;
    const f = this.fade;
    for (let i = 0; i < n; i++) {
      const a = this.skyA[i] * skyScale + this.sunA[i] * sunScale;
      const b = this.skyB[i] * skyScale + this.sunB[i] * sunScale;
      this.sh[i] = a + (b - a) * f;
    }
    this.upload();
  }

  /** Probes buried in furniture take the average of their valid neighbours. */
  private fillInvalid(sh: Float32Array) {
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.count; i++) {
        if (this.valid[i]) continue;
        const ix = i % this.nx;
        const iy = Math.floor(i / this.nx) % this.ny;
        const iz = Math.floor(i / (this.nx * this.ny));
        const acc = new Float32Array(12);
        let wsum = 0;
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const x = ix + dx;
          const y = iy + dy;
          const z = iz + dz;
          if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) continue;
          const j = x + this.nx * (y + this.ny * z);
          if (!this.valid[j] && pass === 0) continue;
          for (let c = 0; c < 12; c++) acc[c] += sh[j * 12 + c];
          wsum++;
        }
        if (wsum) for (let c = 0; c < 12; c++) sh[i * 12 + c] = acc[c] / wsum;
      }
    }
  }

  private upload() {
    for (let c = 0; c < 3; c++) {
      const data = this.tex[c].image.data as Uint16Array;
      for (let i = 0; i < this.count; i++) for (let j = 0; j < 4; j++) data[i * 4 + j] = THREE.DataUtils.toHalfFloat(this.sh[i * 12 + c * 4 + j]);
      this.tex[c].needsUpdate = true;
    }
  }

  /** Mean irradiance (luminance) at a point: the reference for specular occlusion. */
  meanLuminanceAt(p: THREE.Vector3) {
    const out = [0, 0, 0];
    let sum = 0;
    for (const nrm of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      this.irradianceAt([p.x, p.y, p.z], nrm, out);
      sum += 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
    }
    return sum / 6;
  }

  /**
   * Make a lit material use the volume for its diffuse indirect light (instead of the room-centre
   * environment map) and dim its environment reflections where the room is darker.
   */
  apply(material: THREE.Material) {
    const m = material as THREE.MeshStandardMaterial;
    if (!m.isMeshStandardMaterial || m.userData.gi) return;
    m.userData.gi = true;
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      Object.assign(sh.uniforms, this.uniforms);
      // enclosed spaces (inside the lectern cabinet) receive only part of the room's indirect light
      sh.uniforms.giLocalScale = { value: (m.userData.giScale as number | undefined) ?? 1 };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGiWorldPos;')
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          {
            vec4 giWp = vec4( transformed, 1.0 );
            #ifdef USE_BATCHING
              giWp = batchingMatrix * giWp;
            #endif
            #ifdef USE_INSTANCING
              giWp = instanceMatrix * giWp;
            #endif
            vGiWorldPos = ( modelMatrix * giWp ).xyz;
          }`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vGiWorldPos;
          uniform highp sampler3D giTexR;
          uniform highp sampler3D giTexG;
          uniform highp sampler3D giTexB;
          uniform vec3 giMin;
          uniform vec3 giSize;
          uniform float giIntensity;
          uniform float giRefLum;
          uniform float giNormalOffset;
          uniform float giLocalScale;
          vec3 giIrradiance( vec3 p, vec3 n ) {
            vec3 uvw = clamp( ( p + n * giNormalOffset - giMin ) / giSize, 0.0, 1.0 );
            vec4 r = texture( giTexR, uvw );
            vec4 g = texture( giTexG, uvw );
            vec4 b = texture( giTexB, uvw );
            vec4 basis = vec4( 0.886227, 1.023328 * n.y, 1.023328 * n.z, 1.023328 * n.x );
            return max( vec3( dot( r, basis ), dot( g, basis ), dot( b, basis ) ), 0.0 ) * giIntensity * giLocalScale;
          }
          `,
        )
        .replace(
          '#include <lights_fragment_maps>',
          // one volume lookup per pixel: the indirect diffuse light, and the same value (relative to the
          // reflection probe's surroundings) dims the environment reflections
          `vec3 giIrr = giIrradiance( vGiWorldPos, inverseTransformDirection( geometryNormal, viewMatrix ) );
          float giSO = ${m.userData.noSpecOcc ? '1.0' : 'clamp( dot( giIrr, vec3( 0.2126, 0.7152, 0.0722 ) ) / giRefLum, 0.06, 1.25 )'};
          ` +
            THREE.ShaderChunk.lights_fragment_maps
              .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', 'iblIrradiance += giIrr;')
              .replace('radiance += iblRadiance;', 'radiance += iblRadiance * giSO;')
              .replace(
                'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );',
                'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * giSO;',
              ),
        );
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|gi2' + (m.userData.noSpecOcc ? 'n' : '');
    m.needsUpdate = true;
  }

  /** Apply to every lit mesh material under root. */
  applyTo(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of ([] as THREE.Material[]).concat(mesh.material)) this.apply(mat);
    });
  }
}
