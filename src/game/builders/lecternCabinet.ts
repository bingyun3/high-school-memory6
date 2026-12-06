import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BALL_R, RACKET, RACKET_STYLES, createBasketball, createRacket } from '../models/sportsGear';

/**
 * 讲桌老师一侧的小柜（第十四轮）：把原来实心的讲桌身改成真正的柜体，柜门作为独立部件绕铰链转动。
 * [照片] 柜门在朝黑板一面、锁和拉手在右侧 → 铰链在左侧（从老师一侧看）。
 * [估算] 柜内净尺寸约 0.576（宽）× 0.496（高）× 0.54（深）m，板厚 12 mm。
 *
 * 柜内：两个 7 号篮球（直径 0.243 m）错开放在柜底右侧；三只 YONEX 羽毛球拍（全长 0.675 m，比柜内任何
 * 一条边都长）斜靠在左侧：握柄底端顶在柜底前角，拍头靠在后上方——柜内左半边对角线约 0.74 m，
 * 放得下全尺寸球拍，不需要缩小。三只略微错开角度，叠靠在一起，都能看清。
 *
 * 局部坐标（讲桌组内）：y = 0 为讲台面，−Z 为老师一侧（柜门），讲桌宽 lw、深 ld、高 lh（不含桌面）。
 */
export interface LecternCabinet {
  /** door centre and outward normal in world space (for the interaction prompt) */
  doorCenter: THREE.Vector3;
  hingeWorld: THREE.Vector3;
  outward: THREE.Vector3;
  doorWidth: number;
  isOpen: boolean;
  isMoving: boolean;
  toggle(): boolean;
  update(dt: number): void;
  /** for checks: cavity box in world space and the items */
  cavityWorld: THREE.Box3;
  items: THREE.Object3D[];
}

export const CABINET_OPEN_DEG = 105; // clear of the lectern's own side; swings into the walkway behind it

export function buildLecternCabinet(
  lectern: THREE.Group,
  dims: { lw: number; ld: number; lh: number; cabinet: { w: number; h: number; bottom: number } },
  mats: { steel: THREE.Material; steelDark: THREE.Material; brass: THREE.Material; seam: THREE.Material },
): LecternCabinet {
  const { lw, ld, lh, cabinet: C } = dims;
  const T = 0.012; // board thickness
  const bodyD = ld - 0.02;
  const zFront = -bodyD / 2; // body front face (teacher side)
  const zBack = bodyD / 2;
  const ox = C.w / 2 - 0.01; // opening half-width
  const y0 = C.bottom;
  const y1 = C.bottom + C.h;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = lectern) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const S = mats.steel;
  // outer body without the cabinet volume: two rounded side blocks + plain fill around the opening
  const sideW = lw / 2 - 0.01 - ox;
  for (const sx of [-1, 1]) add(new RoundedBoxGeometry(sideW, lh - 0.035, bodyD, 2, 0.02), S, sx * (ox + sideW / 2), (lh - 0.035) / 2, 0);
  add(new THREE.BoxGeometry(ox * 2, y0, bodyD), S, 0, y0 / 2, 0);
  add(new THREE.BoxGeometry(ox * 2, lh - 0.035 - y1, bodyD), S, 0, (y1 + lh - 0.035) / 2, 0);
  add(new THREE.BoxGeometry(ox * 2, C.h, 0.028), S, 0, (y0 + y1) / 2, zBack - 0.014);
  // interior lining: floor, sides, top and back boards (painted steel inside, a touch darker)
  const lining = new THREE.MeshStandardMaterial({ color: '#9a9e9b', roughness: 0.7, metalness: 0.15 });
  lining.userData.giScale = 0.5;
  const inX = ox - T;
  const inBack = zBack - 0.028 - T;
  const depth = inBack - zFront;
  add(new THREE.BoxGeometry(ox * 2, T, depth), lining, 0, y0 + T / 2, zFront + depth / 2);
  add(new THREE.BoxGeometry(ox * 2, T, depth), lining, 0, y1 - T / 2, zFront + depth / 2);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(T, C.h - 2 * T, depth), lining, sx * (inX + T / 2), (y0 + y1) / 2, zFront + depth / 2);
  add(new THREE.BoxGeometry(ox * 2, C.h, T), lining, 0, (y0 + y1) / 2, inBack + T / 2);
  // door frame gaps (the dark seam around the door) stay on the body
  const fz = zFront - 0.002;
  for (const [w, h, x, y] of [
    [C.w + 0.01, 0.004, 0, y1 + 0.004],
    [C.w + 0.01, 0.004, 0, y0 - 0.004],
    [0.004, C.h + 0.01, -C.w / 2 - 0.004, (y0 + y1) / 2],
    [0.004, C.h + 0.01, C.w / 2 + 0.004, (y0 + y1) / 2],
  ])
    add(new THREE.BoxGeometry(w, h, 0.004), mats.seam, x, y, fz);

  // ---- door on its hinge (left edge seen from the teacher side = −X), opening outward (−Z)
  const hinge = new THREE.Group();
  hinge.position.set(-C.w / 2, 0, zFront - 0.012);
  lectern.add(hinge);
  const leaf = add(new RoundedBoxGeometry(C.w, C.h, 0.012, 2, 0.004), S, C.w / 2, (y0 + y1) / 2, 0.006, hinge);
  const innerPlate = new THREE.Mesh(new THREE.BoxGeometry(C.w - 0.04, C.h - 0.04, 0.002), lining);
  innerPlate.position.set(C.w / 2, (y0 + y1) / 2, 0.0125);
  hinge.add(innerPlate);
  const lock = add(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 16), mats.brass, C.w - 0.06, y1 - 0.07, -0.006, hinge);
  lock.rotation.x = Math.PI / 2;
  add(new RoundedBoxGeometry(0.012, 0.09, 0.018, 2, 0.004), mats.steelDark, C.w - 0.06, (y0 + y1) / 2 - 0.04, -0.008, hinge); // handle
  // two small hinge knuckles
  for (const y of [y0 + 0.07, y1 - 0.07]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 10), mats.steelDark, 0, y, 0.006, hinge);
  void leaf;

  // ---- contents
  const items: THREE.Object3D[] = [];
  const floorY = y0 + T;
  const balls = [
    { x: inX - BALL_R - 0.006, z: zFront + BALL_R + 0.026 }, // front right
    { x: inX - BALL_R - 0.062, z: inBack - BALL_R - 0.004 }, // back, a little further left: staggered
  ];
  balls.forEach((b, i) => {
    const ball = createBasketball(i);
    ball.position.set(b.x, floorY + BALL_R, b.z);
    ball.rotation.set(0.4 + i * 1.1, 0.7 + i * 2.3, 0.2 + i * 0.6);
    ball.traverse((o) => ((o as THREE.Mesh).material as THREE.Material) && (((o as THREE.Mesh).material as THREE.Material).userData.giScale = 0.5));
    lectern.add(ball);
    items.push(ball);
  });
  // rackets: butt on the floor at the front-left, leaning back so the head rests near the back-top;
  // the faces tip up toward the door so the string beds and lettering are visible when it opens
  // each racket is placed from its head end (near the back, under the top) and its butt end is solved
  // so the full 0.675 m length is kept; `lift` stacks them along the face normal, `roll` varies them
  // all three butts stand on the cabinet floor; they differ in sideways lean and in how far back the
  // head rests (each next one a little more upright), so the heads stack without touching
  const rackets = [
    { xb: -inX + 0.03, xt: -inX + 0.2, back: 0.034, roll: 0.0 },
    { xb: -inX + 0.07, xt: -inX + 0.255, back: 0.06, roll: 0.09 },
    { xb: -inX + 0.11, xt: -inX + 0.31, back: 0.086, roll: -0.07 },
  ];
  rackets.forEach((r, i) => {
    const rk = createRacket(RACKET_STYLES[i]);
    const tip = new THREE.Vector3(r.xt, y1 - T - 0.032, inBack - r.back);
    const buttY = floorY + RACKET.gripR * 1.1 - 0.0035; // cap edge touches the floor
    const dy = tip.y - buttY;
    // the butt must stay behind the closed door: if the racket would reach past it, it leans more sideways
    const dzMax = tip.z - (zFront + RACKET.gripR * 1.2 + 0.004);
    const dx = Math.max(tip.x - r.xb, Math.sqrt(Math.max(0, RACKET.length ** 2 - dy * dy - dzMax * dzMax)));
    tip.x = r.xb + dx;
    const dz = Math.sqrt(Math.max(0, RACKET.length ** 2 - dy * dy - dx * dx));
    const butt = new THREE.Vector3(r.xb, buttY, tip.z - dz);
    const dir = tip.clone().sub(butt).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    // face normal: perpendicular to the shaft, tipped toward the door (−Z) and up, then a small roll
    const nWanted = new THREE.Vector3(0, 0, -1).projectOnPlane(dir).normalize();
    const nNow = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const twist = Math.atan2(new THREE.Vector3().crossVectors(nNow, nWanted).dot(dir), nNow.dot(nWanted));
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, twist + r.roll));
    rk.quaternion.copy(q);
    rk.position.copy(butt);
    rk.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) (m.material as THREE.Material).userData.giScale = 0.5;
    });
    lectern.add(rk);
    items.push(rk);
  });

  // ---- animation and world-space helpers
  lectern.updateMatrixWorld(true);
  const cavityWorld = new THREE.Box3(new THREE.Vector3(-inX, floorY, zFront), new THREE.Vector3(inX, y1 - T, inBack)).applyMatrix4(lectern.matrixWorld);
  const doorCenter = new THREE.Vector3(0, (y0 + y1) / 2, zFront - 0.006).applyMatrix4(lectern.matrixWorld);
  const hingeWorld = new THREE.Vector3().setFromMatrixPosition(hinge.matrixWorld);
  const outward = new THREE.Vector3(0, 0, -1).transformDirection(lectern.matrixWorld);
  const openRad = THREE.MathUtils.degToRad(CABINET_OPEN_DEG);
  let angle = 0;
  let target = 0;
  const api: LecternCabinet = {
    doorCenter,
    hingeWorld,
    outward,
    doorWidth: C.w,
    cavityWorld,
    items,
    get isOpen() {
      return target > 0;
    },
    get isMoving() {
      return Math.abs(angle - target) > 1e-3;
    },
    toggle() {
      if (api.isMoving) return false; // ignore presses while the door is swinging
      target = target > 0 ? 0 : openRad;
      return true;
    },
    update(dt) {
      if (!api.isMoving) return;
      // eased swing: fast start, soft stop (about 0.7 s for the full arc)
      const step = Math.max(0.35 * dt, Math.abs(target - angle) * (1 - Math.exp(-6 * dt)));
      angle += Math.sign(target - angle) * Math.min(step, Math.abs(target - angle));
      hinge.rotation.y = angle;
    },
  };
  return api;
}
