import * as THREE from 'three';
import { PLAYER, SEATING } from './config';
import type { CollisionWorld } from './collision';
import type { Player } from './Player';
import type { Seat } from './builders/desks';
import { STOOL_SPEC } from './models/stoolModel';
import { DESK_SPEC } from './models/deskModel';

/**
 * 第二十八轮：坐到学生方凳上 / 起身。
 *
 * 选择（第三十二轮）：屏幕中央准星发出的射线实际打中某张凳子（命中盒比凳子四周略大 SEATING.hitPad），
 *   且这条射线在打中之前没有先碰到课桌（桌面、桌身）、墙、讲台、书架等，凳子又在 SEATING.reach 以内，才选中它；
 *   没直接打中时，视线离凳面中心 SEATING.assistDeg 以内、中间无遮挡的那张也算（取最近的一张）。同一时间只选一张，
 *   选中的凳面上显示一圈淡黄色轮廓；按 E 后锁定这张，动画期间不再重新选择。
 * 靠近：选中后规划一条镜头路径：
 *   当前位置 →（组旁过道里、这一排方凳后面那条空隙的入口）→ 空隙里挪到座位正后方 → 前移到凳子上方并降低视点。
 *   这条空隙比身体窄，但镜头离两侧桌凳始终至少 SEATING.pathClearance，不会穿过桌板或凳子。
 *   找不到这样的路径（例如隔着课桌）就提示“从座位旁的过道靠近”。
 * 动作：沿路径按弧长平滑推进（起止都缓），同时平滑转身到面向黑板、降低视点；路径拐角做了圆滑。
 * 坐着：不走、不跑、不跳、不蹲，残留速度清零；只能在合理范围内转头。
 * 起身：先检查过道里有没有能站的位置（玩家身体半径、整个身高范围都不碰东西），没有就保持坐姿并提示；
 *   有就原路退回并平滑站起，最后把玩家放在那个位置，恢复移动和碰撞。
 * 计算量：每帧只对 63 张凳子做一次方向判断；路径规划只在看中的凳子或位置变化时重做（几百次盒子检测）。
 */
export type SeatPrompt =
  | { mode: 'sit'; mine: boolean; label: string }
  | { mode: 'side' }
  | {
      mode: 'stand';
      /** seated on the player's own seat (the mini-game can start here) */
      mySeat?: boolean;
      manga?: 'take' | 'read' | 'close' | 'moving' | 'down';
      /** long press of Q in progress, 0..1 (hiding the comic) */
      hold?: number | null;
      /** the comic: title, reading direction, page, placeholder / missing images, zoom (reading mode) */
      book?: { label: string; rtl: boolean; placeholder: boolean; missing: string[]; page: string; zoom: number; view: string; texMB: number };
    }
  | { mode: 'noroom' }
  | null;

type State = 'free' | 'sitting' | 'seated' | 'standing';

interface Anim {
  pts: THREE.Vector3[]; // camera positions along the path (dense)
  cum: number[]; // arc length at each point
  T: number;
  t: number;
  yaw0: number;
  yaw1: number;
  pitch0: number;
  pitch1: number;
}

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10); // smootherstep: zero velocity and acceleration at both ends
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The seated eye over a stool (world). The stool may be turned a little: lean forward along its own front. */
export function seatEye(s: Seat) {
  return new THREE.Vector3(s.x - Math.sin(s.yaw) * SEATING.eyeForward, STOOL_SPEC.seatY + SEATING.seatedEye, s.z - Math.cos(s.yaw) * SEATING.eyeForward);
}

export class Seating {
  state: State = 'free';
  /** the seat looked at (free) or sat on (seated) */
  seat: Seat | null = null;
  private plan: { seat: Seat; path: THREE.Vector2[] } | null = null;
  private planKey = '';
  private anim: Anim | null = null;
  /** where the player came from (the aisle point used to get in): preferred way out */
  private entry: THREE.Vector2 | null = null;
  private noRoomUntil = 0;
  private clock = 0;
  private fwd = new THREE.Vector3();
  private v = new THREE.Vector3();
  /** things that block the crosshair: every desk (top and body, as placed) and the room's other solid boxes */
  private occluders: { c: THREE.Vector3; yaw: number; h: THREE.Vector3 }[] = [];
  /** 第三十六轮：each seat's desk (top and body) — the thing the crosshair selects */
  private deskBoxes = new Map<Seat, { c: THREE.Vector3; yaw: number; h: THREE.Vector3 }[]>();
  private mark: THREE.Group;
  private markMat: THREE.MeshBasicMaterial;
  private lineMat: THREE.LineBasicMaterial;

  constructor(
    private seats: Seat[],
    private world: CollisionWorld,
    private player: Player,
    private camera: THREE.PerspectiveCamera,
    scene: THREE.Object3D,
  ) {
    for (const st of seats) {
      const d = st.desk;
      // desk top (incl. its lip) and the storage body under it [估算 from DESK_SPEC]
      this.deskBoxes.set(st, [
        { c: new THREE.Vector3(d.x, 0.751, d.z), yaw: d.yaw, h: new THREE.Vector3(0.3 + SEATING.hitPad * 0.5, 0.016, 0.215 + SEATING.hitPad * 0.5) },
        { c: new THREE.Vector3(d.x, 0.52, d.z), yaw: d.yaw, h: new THREE.Vector3(0.255, 0.22, 0.19) },
      ]);
    }
    for (const b of world.boxes) {
      if (b.tag === 'deskGroup') continue; // coarse row blocks: the desks are listed one by one above
      const y0 = Math.max(0, b.minY ?? 0);
      const y1 = Math.min(3.4, b.maxY ?? 3.4);
      this.occluders.push({ c: new THREE.Vector3((b.minX + b.maxX) / 2, (y0 + y1) / 2, (b.minZ + b.maxZ) / 2), yaw: 0, h: new THREE.Vector3((b.maxX - b.minX) / 2, (y1 - y0) / 2, (b.maxZ - b.minZ) / 2) });
    }
    // the selection mark: a soft outline round the stool's seat and a faint fill
    this.mark = new THREE.Group();
    this.mark.name = 'seatMark';
    const w = DESK_SPEC.topW / 2 + 0.012;
    const dd = DESK_SPEC.topD / 2 + 0.012;
    const r = 0.04;
    const pts: THREE.Vector3[] = [];
    for (const [cx, cz, a0] of [
      [w - r, dd - r, 0],
      [-(w - r), dd - r, Math.PI / 2],
      [-(w - r), -(dd - r), Math.PI],
      [w - r, -(dd - r), Math.PI * 1.5],
    ] as const)
      for (let i = 0; i <= 6; i++) {
        const a = a0 + (i / 6) * (Math.PI / 2);
        pts.push(new THREE.Vector3(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r));
      }
    this.lineMat = new THREE.LineBasicMaterial({ color: '#ffd46b', transparent: true, opacity: 0.95 });
    const loop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), this.lineMat);
    this.markMat = new THREE.MeshBasicMaterial({ color: '#ffd46b', transparent: true, opacity: 0.16, depthWrite: false });
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, dd * 2).rotateX(-Math.PI / 2), this.markMat);
    this.mark.add(loop, fill);
    this.mark.visible = false;
    this.mark.renderOrder = 3;
    scene.add(this.mark);
  }

  /** Ray (origin o, unit direction d) against a box turned by yaw about Y: entry distance or Infinity. */
  private hitBox(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, yaw: number, h: THREE.Vector3) {
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    // into the box frame (rotate by −yaw about Y)
    const px = o.x - c.x;
    const pz = o.z - c.z;
    const lo = [cs * px - sn * pz, o.y - c.y, sn * px + cs * pz];
    const ld = [cs * d.x - sn * d.z, d.y, sn * d.x + cs * d.z];
    const half = [h.x, h.y, h.z];
    let t0 = 0;
    let t1 = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ld[i]) < 1e-9) {
        if (lo[i] < -half[i] || lo[i] > half[i]) return Infinity;
        continue;
      }
      let a = (-half[i] - lo[i]) / ld[i];
      let b = (half[i] - lo[i]) / ld[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return Infinity;
    }
    return t0;
  }
  /** nearest blocking surface along the ray (desks, room boxes, walls, floor) */
  private blockedAt(o: THREE.Vector3, d: THREE.Vector3) {
    let t = Infinity;
    for (const b of this.occluders) t = Math.min(t, this.hitBox(o, d, b.c, b.yaw, b.h));
    // the room's walls and floor
    const B = this.world.bounds;
    for (const [lo, hi, oo, dd] of [
      [B.minX, B.maxX, o.x, d.x],
      [B.minZ, B.maxZ, o.z, d.z],
    ]) {
      if (dd > 1e-9) t = Math.min(t, (hi - oo) / dd);
      else if (dd < -1e-9) t = Math.min(t, (lo - oo) / dd);
    }
    if (d.y < -1e-9) t = Math.min(t, -o.y / d.y);
    return t;
  }
  /** the stool's hit box: its whole body (seat and frame), a little larger than the seat */
  private stoolHit(o: THREE.Vector3, d: THREE.Vector3, st: Seat) {
    const half = new THREE.Vector3(STOOL_SPEC.seatW / 2 + SEATING.hitPad, (STOOL_SPEC.seatY + 0.02) / 2, STOOL_SPEC.seatD / 2 + SEATING.hitPad);
    return this.hitBox(o, d, new THREE.Vector3(st.x, half.y, st.z), st.yaw, half);
  }

  /** A short name for a seat: row, column, place in the desk group. */
  static label(st: Seat) {
    const col = ['靠窗大列', '中间大列', '走廊侧大列'][st.group] ?? `第 ${st.group + 1} 列`;
    const pos = ['左', '中', '右'][st.seat] ?? String(st.seat + 1);
    return `第 ${st.row + 1} 排 · ${col} · ${pos}`;
  }

  get busy() {
    return this.state !== 'free';
  }
  get animating() {
    return this.state === 'sitting' || this.state === 'standing';
  }

  /** The eye over a seat. */
  seatEye(s: Seat) {
    return seatEye(s);
  }

  /** Free: which seat is the player looking at, and how would they get in? */
  /** The stool under the crosshair (a real ray test, blocked by desks and walls), or null. */
  /** where the ray enters this seat's desk (top or body) or its stool; Infinity if it misses */
  private deskHit(o: THREE.Vector3, d: THREE.Vector3, st: Seat) {
    let t = this.stoolHit(o, d, st);
    for (const b of this.deskBoxes.get(st)!) t = Math.min(t, this.hitBox(o, d, b.c, b.yaw, b.h));
    return t;
  }

  /**
   * 第三十六轮：the desk under the crosshair (a real ray test; the nearest desk wins, walls and other solid things
   * block), or null. Pointing at the desk's stool counts as that desk too.
   */
  private look(): Seat | null {
    const p = this.player;
    if (!p.isGrounded || p.airHeight > 0.02) return null;
    const o = this.camera.getWorldPosition(new THREE.Vector3());
    const d = this.camera.getWorldDirection(this.fwd);
    const wall = this.blockedAt(o, d);
    // reach: the eye to the middle of the desk (not too far: no pulling in from across the room)
    const inReach = (st: Seat) => (st.desk.x - o.x) ** 2 + (st.desk.z - o.z) ** 2 <= SEATING.deskReach * SEATING.deskReach;
    // 1) direct hit: the nearest desk (or stool) the ray enters before anything else solid
    let best: Seat | null = null;
    let bestT = wall;
    let nearest = Infinity; // nearest desk of any distance: a far desk must not show through a near one
    for (const st of this.seats) {
      const t = this.deskHit(o, d, st);
      if (t < nearest) nearest = t;
      if (!inReach(st)) continue;
      if (t < bestT) {
        bestT = t;
        best = st;
      }
    }
    if (best && bestT <= nearest) return best;
    if (best) return null;
    // 2) near miss: the desk whose top centre is closest to the crosshair, within a few degrees, nothing in between
    let bestA = THREE.MathUtils.degToRad(SEATING.assistDeg);
    for (const st of this.seats) {
      if (!inReach(st)) continue;
      this.v.set(st.desk.x - o.x, DESK_SPEC.topY - o.y, st.desk.z - o.z);
      const dist = this.v.length();
      this.v.divideScalar(dist);
      const a = Math.acos(THREE.MathUtils.clamp(this.v.dot(d), -1, 1));
      if (a >= bestA) continue;
      if (this.blockedAt(o, this.v) < dist - 0.03) continue;
      // another desk in the way?
      let hidden = false;
      for (const other of this.seats) if (other !== st && this.deskHit(o, this.v, other) < dist - 0.05) hidden = true;
      if (hidden) continue;
      bestA = a;
      best = st;
    }
    return best;
  }

  /** Hide the mark when sitting down is not on offer right now (paused, busy, another interaction). */
  hideMarkUnless(on: boolean) {
    if (!on) this.mark.visible = false;
  }

  /** Show the selection mark on a seat (null: hide). */
  private showMark(st: Seat | null) {
    this.mark.visible = !!st;
    if (!st) return;
    // on the desk top (the desk is what is selected)
    this.mark.position.set(st.desk.x, DESK_SPEC.topY + 0.004, st.desk.z);
    this.mark.rotation.y = st.desk.yaw;
    const k = 0.75 + 0.25 * Math.sin(this.clock * 4);
    this.lineMat.opacity = 0.95 * k;
    this.markMat.opacity = 0.16 * k;
  }

  /** Clear for the eye (a slim body sidling along), spanning the body's height. */
  private clear(ax: number, az: number, bx: number, bz: number, r = SEATING.pathClearance) {
    return this.world.segmentClear(ax, az, bx, bz, r, PLAYER.stepAllowance, PLAYER.standHeight);
  }
  /** Room for the whole standing body. */
  private roomToStand(x: number, z: number) {
    return !this.world.overlaps(x, z, PLAYER.radius, PLAYER.stepAllowance, PLAYER.standHeight);
  }

  /** Aisle points from which the strip behind the seat can be entered: beside the group, or behind the last row. */
  private doors(s: Seat) {
    const half = 0.3; // half the aisle between groups
    const out = [new THREE.Vector2(s.groupMinX - half, s.gapZ), new THREE.Vector2(s.groupMaxX + half, s.gapZ), new THREE.Vector2(s.x, s.gapZ + 0.55)];
    return out.filter((d) => this.roomToStand(d.x, d.y) && this.clear(d.x, d.y, s.x, s.gapZ));
  }

  /** A path from (x, z) to the point behind the seat, or null. */
  private route(s: Seat, x: number, z: number) {
    const G = new THREE.Vector2(s.x, s.gapZ);
    if (this.clear(x, z, G.x, G.y) && Math.hypot(G.x - x, G.y - z) <= SEATING.maxPath) return { path: [new THREE.Vector2(x, z), G], door: new THREE.Vector2(x, z) };
    let best: { path: THREE.Vector2[]; door: THREE.Vector2 } | null = null;
    let bestLen = Infinity;
    for (const d of this.doors(s)) {
      // to the door the whole body has to fit (it is a normal walk in the aisle)
      if (!this.world.segmentClear(x, z, d.x, d.y, PLAYER.radius - 0.02, PLAYER.stepAllowance, PLAYER.standHeight)) continue;
      const len = Math.hypot(d.x - x, d.y - z) + Math.hypot(G.x - d.x, G.y - d.y);
      if (len > SEATING.maxPath) continue;
      if (len < bestLen) {
        bestLen = len;
        best = { path: [new THREE.Vector2(x, z), d, G], door: d };
      }
    }
    return best;
  }

  /** Per frame while standing free (only when no other interaction is offered). */
  updateFree(dt = 0): SeatPrompt {
    this.clock += dt;
    const s = this.look();
    this.seat = s;
    this.showMark(s);
    if (!s) {
      this.plan = null;
      return null;
    }
    const p = this.player.position;
    const key = `${s.id}|${p.x.toFixed(2)}|${p.z.toFixed(2)}`;
    if (key !== this.planKey) {
      this.planKey = key;
      const r = this.route(s, p.x, p.z);
      this.plan = r ? { seat: s, path: r.path } : null;
      this.entry = r ? r.door : null;
    }
    if (!this.plan) return { mode: 'side' };
    return { mode: 'sit', mine: SEATING.mySeat === s.id, label: Seating.label(s) };
  }

  /** Turn a 2-D path (plus heights) into a dense, corner-rounded 3-D camera path. */
  private build(points: THREE.Vector3[]) {
    const out: THREE.Vector3[] = [points[0].clone()];
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i - 1];
      const b = points[i];
      const c = points[i + 1];
      const lin = a.distanceTo(b);
      const lout = b.distanceTo(c);
      const cut = Math.min(SEATING.cornerCut, lin * 0.4, lout * 0.4);
      if (cut < 0.01) {
        out.push(b.clone());
        continue;
      }
      const p0 = b.clone().lerp(a, cut / lin);
      const p2 = b.clone().lerp(c, cut / lout);
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        // quadratic Bézier through the corner (stays inside the triangle p0-b-p2: inside the free space)
        out.push(new THREE.Vector3().addScaledVector(p0, (1 - t) ** 2).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(p2, t * t));
      }
    }
    out.push(points[points.length - 1].clone());
    const cum = [0];
    for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + out[i].distanceTo(out[i - 1]));
    return { pts: out, cum };
  }

  /** E while free: start sitting down. */
  trySit(): boolean {
    if (this.state !== 'free' || !this.plan || !this.seat) return false;
    const s = this.plan.seat;
    const p = this.player;
    const cam = this.camera.position;
    const standEye = (x: number, z: number) => p.standingEyeAt(x, z);
    const pts = this.plan.path.map((q, i) => new THREE.Vector3(q.x, i === 0 ? cam.y : standEye(q.x, q.y), q.y));
    pts[0].set(cam.x, cam.y, cam.z);
    pts.push(this.seatEye(s));
    const { pts: dense, cum } = this.build(pts);
    const L = cum[cum.length - 1];
    p.halt();
    p.forceStand = true;
    this.seat = s;
    this.anim = {
      pts: dense,
      cum,
      T: L / SEATING.walkSpeed + SEATING.settle,
      t: 0,
      yaw0: p.yaw,
      yaw1: p.yaw + wrap(0 - p.yaw), // face the desk and the board (the desks all face −Z)
      pitch0: p.pitch,
      pitch1: SEATING.pitchSeated,
    };
    this.state = 'sitting';
    this.mark.visible = false; // locked on this seat: no more selecting while sitting down
    return true;
  }

  /** E while seated: get up if there is room beside the seat, else keep sitting and say why. */
  tryStand(): boolean {
    if (this.state !== 'seated' || !this.seat) return false;
    const s = this.seat;
    const G = new THREE.Vector2(s.x, s.gapZ);
    // prefer the way the player came in, then the nearest other way out
    const doors = this.doors(s);
    if (this.entry && this.roomToStand(this.entry.x, this.entry.y) && this.clear(this.entry.x, this.entry.y, G.x, G.y)) doors.unshift(this.entry);
    const exit = doors[0];
    if (!exit) {
      this.noRoomUntil = this.clock + 1.8;
      return false;
    }
    const p = this.player;
    const cam = this.camera.position.clone();
    const pts = [cam, new THREE.Vector3(G.x, p.standingEyeAt(G.x, G.y), G.y)];
    if (exit.distanceTo(G) > 0.02) pts.push(new THREE.Vector3(exit.x, p.standingEyeAt(exit.x, exit.y), exit.y));
    const { pts: dense, cum } = this.build(pts);
    const L = cum[cum.length - 1];
    // leaving: face along the way out, the head comes back to level
    const out = dense[dense.length - 1].clone().sub(dense[Math.max(0, dense.length - 4)]);
    const yawOut = out.lengthSq() > 1e-6 ? Math.atan2(-out.x, -out.z) : p.yaw;
    this.anim = { pts: dense, cum, T: L / SEATING.walkSpeed + SEATING.settle, t: 0, yaw0: p.yaw, yaw1: p.yaw + wrap(yawOut - p.yaw) * 0.6, pitch0: p.pitch, pitch1: -0.05 };
    p.lookLimits = null;
    this.state = 'standing';
    return true;
  }

  /** Per frame while busy (sitting down, seated or getting up). Returns true when the player is free again. */
  update(dt: number): boolean {
    this.clock += dt;
    const p = this.player;
    p.settleFov(dt);
    if (this.state === 'seated') {
      const e = this.seatEye(this.seat!);
      p.setCameraPose(e.x, e.y, e.z, p.yaw, p.pitch);
      return false;
    }
    const a = this.anim;
    if (!a) return false;
    a.t = Math.min(a.T, a.t + dt);
    const u = a.t / a.T;
    // position: along the path by arc length, starting and stopping softly
    const L = a.cum[a.cum.length - 1];
    const sArc = L * ease(u);
    let i = 1;
    while (i < a.cum.length - 1 && a.cum[i] < sArc) i++;
    const seg = a.cum[i] - a.cum[i - 1];
    const f = seg > 1e-6 ? (sArc - a.cum[i - 1]) / seg : 1;
    const pos = a.pts[i - 1].clone().lerp(a.pts[i], f);
    // turning finishes a little before the feet stop; the head eases with it (no snap)
    const r = ease(Math.min(1, u / 0.85));
    p.setCameraPose(pos.x, pos.y, pos.z, a.yaw0 + (a.yaw1 - a.yaw0) * r, a.pitch0 + (a.pitch1 - a.pitch0) * r);
    if (a.t < a.T) return false;
    this.anim = null;
    if (this.state === 'sitting') {
      this.state = 'seated';
      p.lookLimits = { yawCenter: 0, yawRange: SEATING.yawRange, pitchMin: SEATING.pitchMin, pitchMax: SEATING.pitchMax };
      p.look(0, 0); // (clamp)
      return false;
    }
    // stood up: hand the body back to the walking controller at the end of the path
    const end = a.pts[a.pts.length - 1];
    p.halt(); // a Space pressed while seated must not turn into a jump now
    p.setPose(end.x, end.z, p.yaw, p.pitch);
    p.forceStand = false;
    this.state = 'free';
    this.seat = null;
    this.plan = null;
    this.planKey = '';
    return true;
  }

  /** What the prompt shows while busy. */
  get busyPrompt(): SeatPrompt {
    if (this.state === 'seated') return this.clock < this.noRoomUntil ? { mode: 'noroom' } : { mode: 'stand' };
    return null;
  }
}
