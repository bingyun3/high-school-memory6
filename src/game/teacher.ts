import * as THREE from 'three';
import { FRONT_BOARD, PLATFORM, ROOM, TEACHER } from './config';
import { buildTeacherModel, type TeacherArm, type TeacherModel } from './models/teacherModel';

/**
 * 老师的程序动画（第三十九轮）。小游戏（sneakGame.ts）决定姿态阶段和身体转角（判定也用这个转角）；
 * 这里只负责把它表现出来：
 * - 写字：右手用两段式 IK 让粉笔尖真正落在黑板面上，按笔画移动；笔画之间抬起约 1 cm（与沙沙声同步）；
 * - 预兆：停笔 → 把粉笔放进粉笔槽（“嗒”）→ 手臂落回身侧 → 转头；
 * - 转身 / 转回：绕着站稳的那只脚转，另一只脚抬起迈一步，所以脚底不会在地上滑；
 * - 检查：先停顿，再缓慢左右扫视全班。
 * 没有使用 GLB 里的演示动画轨道，避免两套动画同时改写同一关节。
 */
export type TeacherPhase = 'writing' | 'warning' | 'turning' | 'checking' | 'returning';

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface ArmPose {
  q: THREE.Quaternion;
  phi: number;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _e = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Teacher {
  readonly m: TeacherModel;
  readonly root: THREE.Group;
  /** world: the board surface plane (z), the chalk ledge point */
  private boardZ: number;
  private trayY: number;
  private trayZ: number;
  private base = new THREE.Vector3();
  private rest: { r: ArmPose; l: ArmPose };
  private armNow: ArmPose = { q: new THREE.Quaternion(), phi: 0 };
  private armFrom: ArmPose = { q: new THREE.Quaternion(), phi: 0 };
  // writing
  private wPhase: 'pick' | 'bring' | 'stroke' | 'lift' = 'pick';
  private wT = 0;
  private wLen = 0;
  private from = new THREE.Vector3(); // world tip positions
  private to = new THREE.Vector3();
  private tip = new THREE.Vector3();
  private line = 0;
  private col = 0;
  private strokesLeft = 0;
  private headYaw = 0;
  private headPitch = 0;
  private t = 0;
  private phaseWas: TeacherPhase | '' = '';
  chalkInHand = true;
  /** the chalk lying on the ledge while the teacher's hand is empty */
  private ledgeChalk: THREE.Mesh;

  constructor(
    scene: THREE.Object3D,
    x: number,
    groundY: number,
    private onStroke: () => void,
    private onChalkDown: () => void,
  ) {
    this.m = buildTeacherModel();
    this.root = this.m.root;
    this.boardZ = ROOM.zMin + 0.058;
    const ph = PLATFORM.height;
    this.trayY = ph + FRONT_BOARD.bottomAbovePlatform - 0.04 + 0.03; // just above the aluminium ledge
    this.trayZ = ROOM.zMin + 0.1;
    // stand so the shoulder is TEACHER.boardGap from the board (the shoulder pivot is at z = 0 in the model)
    this.base.set(x, groundY, this.boardZ + TEACHER.boardGap);
    this.root.position.copy(this.base);
    this.root.visible = false;
    scene.add(this.root);
    this.ledgeChalk = this.m.chalk.clone();
    this.ledgeChalk.visible = false;
    scene.add(this.ledgeChalk);
    const restPose = (s: number): ArmPose => ({ q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0, s * 0.065)), phi: 0.2 });
    this.rest = { r: restPose(1), l: restPose(-1) };
    this.applyArm(this.m.left, this.rest.l);
    this.applyArm(this.m.right, this.rest.r);
  }

  set visible(v: boolean) {
    this.root.visible = v;
    if (!v) this.ledgeChalk.visible = false;
  }

  /** a new round: standing at the board, about to pick up the chalk */
  reset() {
    this.setBody(0);
    this.t = 0;
    this.phaseWas = '';
    this.line = Math.floor(Math.random() * 3);
    this.col = 0;
    this.armNow = { q: this.rest.r.q.clone(), phi: this.rest.r.phi };
    this.chalkInHand = false; // picks it up first
    this.ledgeChalk.visible = false;
    this.applyArm(this.m.right, this.armNow);
    this.headYaw = this.headPitch = 0;
  }

  /**
   * `phase` and `u` (0..1 through it) come from the game; `body` is the game's turn angle (0 = facing the
   * board, π = facing the class), which is also the angle the judging uses.
   */
  update(dt: number, phase: TeacherPhase, u: number, body: number, sound: boolean) {
    this.t += dt;
    const entered = phase !== this.phaseWas;
    this.phaseWas = phase;
    this.setBody(body);
    const m = this.m;
    let headYaw = 0;
    let headPitch = 0;
    // the free (left) arm: hangs, a slight counter-swing while turning
    const swing = phase === 'turning' || phase === 'returning' ? Math.sin(Math.PI * u) * 0.08 : 0;
    this.applyArm(m.left, { q: _q.setFromEuler(new THREE.Euler(0.05 + swing, 0, -0.065)).clone(), phi: 0.2 + swing });

    if (phase === 'writing') {
      if (entered) this.beginWriting();
      this.writeStep(dt, sound);
      // look at the chalk
      const lookY = this.tip.y;
      const hx = this.tip.x - this.root.position.x;
      const hz = this.tip.z - this.root.position.z;
      headYaw = THREE.MathUtils.clamp(Math.atan2(-hx, -hz), -0.5, 0.5);
      headPitch = THREE.MathUtils.clamp(Math.atan2(lookY - (this.root.position.y + 1.64), Math.hypot(hx, hz)), -0.35, 0.3);
    } else if (phase === 'warning') {
      if (entered) {
        this.armFrom = { q: this.armNow.q.clone(), phi: this.armNow.phi };
        this.from.copy(this.tip);
        this.to.set(THREE.MathUtils.clamp(this.tip.x, this.root.position.x - 0.05, this.root.position.x + 0.3), this.trayY, this.trayZ);
      }
      const a = TEACHER.chalkDownAt;
      if (u < a) {
        // stop writing: the chalk leaves the board and goes down to the ledge (an arc, clear of the board)
        const k = ease(u / a);
        this.tip.lerpVectors(this.from, this.to, k);
        this.tip.z += Math.sin(Math.PI * k) * 0.06;
        this.reachRight(this.tip);
      } else {
        if (this.chalkInHand) {
          // the chalk is on the ledge: the empty hand starts back from where it is now
          this.chalkInHand = false;
          this.onChalkDown();
          // it lies on the ledge (along the board) where the hand put it
          this.ledgeChalk.position.set(this.tip.x, this.trayY - 0.011, this.trayZ);
          this.ledgeChalk.rotation.set(0, 0, Math.PI / 2);
          this.ledgeChalk.visible = true;
          this.armFrom = { q: this.armNow.q.clone(), phi: this.armNow.phi };
        }
        // the empty hand comes back to the side
        const k = ease((u - a) / (TEACHER.armRestAt - a));
        this.blendArm(this.armFrom, this.rest.r, k);
      }
      headPitch = -0.25 * (1 - ease((u - 0.3) / 0.4));
      headYaw = ease((u - 0.6) / 0.4) * 0.6; // the head turns first (no judging yet)
    } else if (phase === 'turning') {
      this.applyArm(m.right, { q: _q.setFromEuler(new THREE.Euler(0.05 - swing, 0, 0.065)).clone(), phi: 0.2 + swing });
      headYaw = 0.6 * (1 - ease(u * 1.15)); // the body catches up with the head
    } else if (phase === 'checking') {
      this.applyArm(m.right, this.rest.r);
      const s = Math.max(0, this.t - TEACHER.scanDelay);
      headYaw = THREE.MathUtils.degToRad(TEACHER.scanDeg) * Math.sin(s * 1.3) * ease(s / 0.6);
      headPitch = -0.06;
    } else {
      this.applyArm(m.right, { q: _q.setFromEuler(new THREE.Euler(0.05 - swing, 0, 0.065)).clone(), phi: 0.2 + swing });
      headYaw = -0.25 * Math.sin(Math.PI * u); // the head leads back toward the board
    }
    if (entered) this.t = 0;
    // smooth head motion (no jumps between phases)
    const kHead = 1 - Math.exp(-dt * 10);
    this.headYaw += (headYaw - this.headYaw) * kHead;
    this.headPitch += (headPitch - this.headPitch) * kHead;
    m.head.rotation.set(this.headPitch, this.headYaw, 0, 'YXZ');
    m.chalk.visible = this.chalkInHand;
  }

  // ----------------------------------------------------------------------------- writing
  private beginWriting() {
    // from wherever the arm is (at rest after turning back): reach down to the ledge for the chalk
    this.armFrom = { q: this.armNow.q.clone(), phi: this.armNow.phi };
    this.wPhase = 'pick';
    this.wT = 0;
    this.wLen = TEACHER.pickUpSec;
    // reach for the chalk left on the ledge (or a spot in front of the teacher at the first stroke)
    if (this.ledgeChalk.visible) this.to.set(this.ledgeChalk.position.x, this.trayY, this.trayZ);
    else this.to.set(this.root.position.x + 0.12, this.trayY, this.trayZ);
    this.strokesLeft = 0;
  }

  private nextCharStart(target: THREE.Vector3): THREE.Vector3 {
    const W = TEACHER.writeX;
    const H = TEACHER.writeY;
    const lines = Math.max(1, Math.floor((H[1] - H[0]) / TEACHER.lineStep) + 1);
    const x0 = this.base.x + W[0] + this.col * TEACHER.charStep;
    if (x0 > this.base.x + W[1]) {
      this.col = 0;
      this.line = (this.line + 1) % lines;
      return this.nextCharStart(target);
    }
    target.set(x0, this.root.position.y + H[1] - this.line * TEACHER.lineStep, this.boardZ);
    return target;
  }

  private planStroke() {
    const S = TEACHER.charSize;
    if (this.strokesLeft <= 0) {
      this.strokesLeft = 3 + Math.floor(Math.random() * 4);
      this.col++;
    }
    this.strokesLeft--;
    const c = this.nextCharStart(_w);
    // a stroke inside the character's box: horizontal, vertical or slanted
    const kind = Math.random();
    const a = new THREE.Vector3(c.x + rnd(0, S * 0.6), c.y - rnd(0, S * 0.6), this.boardZ);
    const b = a.clone();
    if (kind < 0.4) b.x += rnd(S * 0.3, S * 0.7);
    else if (kind < 0.75) b.y -= rnd(S * 0.3, S * 0.7);
    else {
      b.x += rnd(-S * 0.4, S * 0.4);
      b.y -= rnd(S * 0.25, S * 0.5);
    }
    return [a, b];
  }

  private writeStep(dt: number, sound: boolean) {
    this.wT += dt;
    const k = Math.min(1, this.wT / this.wLen);
    if (this.wPhase === 'pick') {
      // the hand goes down to the ledge; the chalk appears in the hand at the end
      const kk = ease(k);
      const target = this.reachPose(this.to);
      this.blendArm(this.armFrom, target, kk);
      this.tipFromArm();
      if (k >= 1) {
        this.chalkInHand = true;
        this.ledgeChalk.visible = false;
        const [a] = this.planStroke();
        this.from.copy(this.tip);
        this.to.copy(a);
        this.to.z += TEACHER.liftGap;
        this.wPhase = 'bring';
        this.wT = 0;
        this.wLen = TEACHER.bringSec;
      }
      return;
    }
    if (this.wPhase === 'bring' || this.wPhase === 'lift') {
      const kk = ease(k);
      this.tip.lerpVectors(this.from, this.to, kk);
      if (this.wPhase === 'bring') this.tip.z += Math.sin(Math.PI * kk) * 0.06;
      this.reachRight(this.tip);
      if (k >= 1) this.startStroke(sound);
      return;
    }
    // a stroke: the tip touches down in the first moment and then stays on the board surface
    this.tip.lerpVectors(this.from, this.to, k * k * (3 - 2 * k) * 0.3 + k * 0.7);
    this.tip.z = this.boardZ + TEACHER.liftGap * Math.max(0, 1 - k / 0.12);
    this.reachRight(this.tip);
    if (k >= 1) {
      const [a] = this.planStroke();
      this.from.copy(this.tip);
      this.to.copy(a).setZ(this.boardZ + TEACHER.liftGap);
      this.wPhase = 'lift';
      this.wT = 0;
      this.wLen = 0.05 + this.from.distanceTo(this.to) * 0.9;
    }
  }

  private startStroke(sound: boolean) {
    // the pen-down point is where the lift ended; draw from there
    const [, b] = this.planStrokeFrom(this.to);
    this.from.copy(this.to).setZ(this.boardZ);
    this.to.copy(b);
    this.wPhase = 'stroke';
    this.wT = 0;
    this.wLen = rnd(TEACHER.strokeSec[0], TEACHER.strokeSec[1]);
    if (sound) this.onStroke();
  }

  private planStrokeFrom(a: THREE.Vector3) {
    const S = TEACHER.charSize;
    const b = new THREE.Vector3(a.x, a.y, this.boardZ);
    const kind = Math.random();
    if (kind < 0.4) b.x += rnd(S * 0.3, S * 0.7);
    else if (kind < 0.75) b.y -= rnd(S * 0.3, S * 0.7);
    else {
      b.x += rnd(-S * 0.4, S * 0.4);
      b.y -= rnd(S * 0.25, S * 0.5);
    }
    return [a, b];
  }

  // ----------------------------------------------------------------------------- arms
  private applyArm(arm: TeacherArm, p: ArmPose) {
    arm.g.quaternion.copy(p.q);
    arm.fore.rotation.set(p.phi, 0, 0);
    if (arm === this.m.right) {
      this.armNow.q.copy(p.q);
      this.armNow.phi = p.phi;
    }
  }

  private blendArm(a: ArmPose, b: ArmPose, k: number) {
    this.applyArm(this.m.right, { q: a.q.clone().slerp(b.q, k), phi: a.phi + (b.phi - a.phi) * k });
  }

  /** where the chalk tip currently is (world) */
  private tipFromArm() {
    this.m.root.updateMatrixWorld(true);
    this.tip.copy(this.m.chalkTip);
    this.m.right.fore.localToWorld(this.tip);
  }

  private reachRight(worldTip: THREE.Vector3) {
    this.applyArm(this.m.right, this.reachPose(worldTip));
  }

  /**
   * Two-bone IK for the right arm: elbow bend φ from the shoulder–target distance, then the shoulder
   * rotation that points the arm at the target, twisted so the elbow hangs down and a little outward.
   */
  private reachPose(worldTip: THREE.Vector3): ArmPose {
    const m = this.m;
    m.root.updateMatrixWorld(true);
    const target = m.root.worldToLocal(_v.copy(worldTip));
    const S = m.right.g.position;
    const dir = target.sub(S); // root space (the arm's parent)
    const d = dir.length();
    const a = m.upperLen;
    const f = m.chalkTip;
    const reach = (phi: number) => {
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      return _e.set(0, -a + f.y * c - f.z * s, f.y * s + f.z * c);
    };
    let lo = 0;
    let hi = 2.6;
    if (reach(lo).length() <= d) hi = lo;
    else if (reach(hi).length() >= d) lo = hi;
    else
      for (let i = 0; i < 28; i++) {
        const mid = (lo + hi) / 2;
        if (reach(mid).length() > d) lo = mid;
        else hi = mid;
      }
    const phi = (lo + hi) / 2;
    const e = reach(phi).clone().normalize();
    const dn = dir.clone().normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(e, dn);
    // twist about the arm line so the elbow points toward the pole (down, out, slightly back)
    const elbow = new THREE.Vector3(0, -a, 0).applyQuaternion(q);
    const pole = new THREE.Vector3(0.55, -1, 0.25);
    const pe = elbow.addScaledVector(dn, -elbow.dot(dn));
    const pp = pole.addScaledVector(dn, -pole.dot(dn));
    if (pe.lengthSq() > 1e-8 && pp.lengthSq() > 1e-8) {
      pe.normalize();
      pp.normalize();
      const ang = Math.atan2(_w.crossVectors(pe, pp).dot(dn), pe.dot(pp));
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(dn, ang));
    }
    return { q, phi };
  }

  // ----------------------------------------------------------------------------- body turn
  /**
   * Turn `body` radians (CCW from above, toward the teacher's left). The first quarter pivots on the
   * left foot while the right foot steps; the second on the right foot while the left steps — so no foot
   * slides. The path depends only on the angle, so turning back retraces it exactly.
   */
  private setBody(body: number) {
    const m = this.m;
    const half = Math.PI / 2;
    const p = _v.copy(this.base);
    const rotAbout = (pos: THREE.Vector3, rootRot: number, footLocal: THREE.Vector3, ang: number) => {
      const foot = footLocal.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, rootRot).add(pos);
      const off = pos.clone().sub(foot).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ang);
      return foot.add(off);
    };
    const a1 = Math.min(body, half);
    let pos = rotAbout(p, 0, m.feet[0], a1);
    if (body > half) pos = rotAbout(pos, half, m.feet[1], body - half);
    m.root.position.copy(pos);
    m.root.rotation.set(0, body, 0);
    // stepping legs: right leg during the first quarter, left during the second
    const v1 = Math.min(1, body / half);
    const v2 = Math.max(0, Math.min(1, (body - half) / half));
    const lift = (v: number) => Math.sin(Math.PI * v);
    const [L, R] = m.legs;
    R.leg.rotation.x = 0.22 * lift(v1);
    R.knee.rotation.x = -0.42 * lift(v1);
    R.foot.rotation.x = 0.2 * lift(v1);
    L.leg.rotation.x = 0.22 * lift(v2);
    L.knee.rotation.x = -0.42 * lift(v2);
    L.foot.rotation.x = 0.2 * lift(v2);
  }
}
