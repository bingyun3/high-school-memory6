import * as THREE from 'three';
import {
  CORRIDOR,
  AIR_CONDITIONERS,
  BACK_BOARD,
  OUTER_WINDOWS,
  RIGHT_WALL,
  ROOM,
  WALLS,
} from '../config';
import type { CollisionWorld } from '../collision';
import { InstanceBatch, boxFromTo, part, plane, unitBox } from '../helpers';
import { AC_SPEC, createAirConditioner } from '../models/acModel';
import { UV_PERIOD, type Materials } from '../materials';
import { backBoardWideTexture, classSignTexture, posterTexture } from '../textures';
import { CLASS_SHORT } from '../classData';

interface Opening {
  a0: number; // start along the wall
  a1: number;
  y0: number;
  y1: number;
}

/**
 * Builds a solid wall with rectangular holes. The wall is cut into a grid at every opening edge
 * and at the tile/paint line, so the lower part gets white tiles and the upper part paint, and the
 * opening reveals (窗洞/门洞侧壁) show the real wall thickness.
 *
 * axis 'x': wall runs along Z at constant X (left/right walls). axis 'z': runs along X (front/back).
 * inner: coordinate of the room-side face; outward: +1/-1 direction the thickness grows to.
 */
function buildWall(
  g: THREE.Object3D,
  M: Materials,
  axis: 'x' | 'z',
  inner: number,
  outward: 1 | -1,
  thickness: number,
  a0: number,
  a1: number,
  openings: Opening[],
) {
  const H = ROOM.height;
  const tile = WALLS.tileHeight;
  const as = [...new Set([a0, a1, ...openings.flatMap((o) => [o.a0, o.a1])])].sort((p, q) => p - q);
  const ys = [...new Set([0, tile, H, ...openings.flatMap((o) => [o.y0, o.y1])])].filter((y) => y >= 0 && y <= H).sort((p, q) => p - q);
  const outer = inner + outward * thickness;
  const isHole = (am: number, ym: number) => openings.some((o) => am > o.a0 && am < o.a1 && ym > o.y0 && ym < o.y1);

  for (let j = 0; j < ys.length - 1; j++) {
    const y0 = ys[j];
    const y1 = ys[j + 1];
    const ym = (y0 + y1) / 2;
    const tiled = y1 <= tile + 1e-6;
    const mat = tiled ? M.wallTile : M.paint;
    const period = tiled ? UV_PERIOD.wallTile : UV_PERIOD.paint;
    let runStart: number | null = null;
    for (let i = 0; i < as.length - 1; i++) {
      const solid = !isHole((as[i] + as[i + 1]) / 2, ym);
      if (solid && runStart === null) runStart = as[i];
      const end = !solid || i === as.length - 2;
      if (end && runStart !== null) {
        const runEnd = solid ? as[i + 1] : as[i];
        if (axis === 'x') boxFromTo(inner, y0, runStart, outer, y1, runEnd, mat, g, period);
        else boxFromTo(runStart, y0, inner, runEnd, y1, outer, mat, g, period);
        runStart = null;
      }
    }
  }
}

/**
 * 第二十三轮：墙角、梁与顶棚交接处的细亮线（漏光）修正。
 * 查出的原因：three.js 的阴影默认只用物体背面写深度。挡住太阳的前墙，写进阴影图的是它朝向室内的那一面——
 * 正好与相邻的右墙、贴在墙上的音箱/通知板、顶棚下的梁贴合。这些面和遮挡面深度几乎相同，于是在接缝处
 * 留下一条被“照亮”的细线（关掉直射光即消失；调 bias / normalBias / 柔化半径都不消失）。
 * 修法（局部，不改全局阴影参数）：在前墙、后墙、右墙和顶棚的实体里，离室内表面退后 5 cm 各放一块
 * 只投影、不可见的遮挡板。它的背面离室内表面足够远，接缝处的深度比较不再含糊。左墙只放在窗洞以外的实体部分。
 */
function addShadowInsets(g: THREE.Object3D) {
  const { xMin, xMax, zMin, zMax, height: H } = ROOM;
  const tInt = WALLS.interiorThickness;
  const tExt = WALLS.exteriorThickness;
  const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  mat.userData.gi = true; // not a visible surface: keep it out of the indirect-light patch
  const slab = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = true;
    m.receiveShadow = false;
    m.name = 'shadowInset';
    g.add(m);
  };
  const inset = 0.05;
  slab(xMin - tExt, 0, zMin - tInt + 0.02, xMax + tInt, H + 0.2, zMin - inset); // front wall
  slab(xMin - tExt, 0, zMax + inset, xMax + tInt, H + 0.2, zMax + tInt - 0.02); // back wall
  slab(xMax + inset, 0, zMin - tInt, xMax + tInt - 0.02, H + 0.2, zMax + tInt); // right (corridor) wall
  slab(xMin - tExt, H + inset, zMin - tInt, xMax + tInt, H + 0.22, zMax + tInt); // ceiling slab
  // left (window) wall: only its solid parts — below the sills, above the heads and the piers between the
  // windows — so the sunlight through the openings is untouched (the line along the foot of this wall,
  // under the radiators, was the same leak)
  const W = OUTER_WINDOWS;
  const lx0 = xMin - tExt + 0.02;
  const lx1 = xMin - inset;
  slab(lx0, 0, zMin - tInt, lx1, W.sill - 0.02, zMax + tInt);
  slab(lx0, W.head + 0.02, zMin - tInt, lx1, H + 0.2, zMax + tInt);
  const edges = [zMin - tInt, ...W.centersZ.flatMap((c) => [c - W.width / 2 - 0.02, c + W.width / 2 + 0.02]), zMax + tInt];
  for (let i = 0; i < edges.length; i += 2) slab(lx0, W.sill - 0.02, edges[i], lx1, W.head + 0.02, edges[i + 1]);
}

export function buildRoom(scene: THREE.Object3D, M: Materials, world: CollisionWorld) {
  const g = new THREE.Group();
  g.name = 'room';
  scene.add(g);
  const { xMin, xMax, zMin, zMax, height: H } = ROOM;
  const tExt = WALLS.exteriorThickness;
  const tInt = WALLS.interiorThickness;

  // floor (a thin slab so it can use world-space tile UVs)
  boxFromTo(xMin - tExt, -0.1, zMin - tInt, xMax + tInt, 0, zMax + tInt, M.floor, g, UV_PERIOD.floor, { cast: false });

  // ceiling slab
  const ceiling = boxFromTo(xMin - tExt, H, zMin - tInt, xMax + tInt, H + 0.25, zMax + tInt, M.ceiling, g, UV_PERIOD.paint);
  ceiling.name = 'ceilingSlab';

  // ---------- left wall: 3 outdoor window openings ----------
  const winOpenings = OUTER_WINDOWS.centersZ.map((c) => ({
    a0: c - OUTER_WINDOWS.width / 2,
    a1: c + OUTER_WINDOWS.width / 2,
    y0: OUTER_WINDOWS.sill,
    y1: OUTER_WINDOWS.head,
  }));
  buildWall(g, M, 'x', xMin, -1, tExt, zMin, zMax, winOpenings);

  // ---------- right wall: front door, corridor window, back door ----------
  const rw = RIGHT_WALL;
  const rightOpenings: Opening[] = [
    { a0: rw.frontDoor.z0, a1: rw.frontDoor.z1, y0: 0, y1: rw.frontDoor.leafHeight + rw.frontDoor.transom },
    { a0: rw.corridorWindow.z0, a1: rw.corridorWindow.z1, y0: rw.corridorWindow.sill, y1: rw.corridorWindow.head },
    { a0: rw.backDoor.z0, a1: rw.backDoor.z1, y0: 0, y1: rw.backDoor.leafHeight + rw.backDoor.transom },
  ];
  buildWall(g, M, 'x', xMax, 1, tInt, zMin, zMax, rightOpenings);

  // ---------- front and back walls (cover the corners) ----------
  buildWall(g, M, 'z', zMin, -1, tInt, xMin - tExt, xMax + tInt, []);
  buildWall(g, M, 'z', zMax, 1, tInt, xMin - tExt, xMax + tInt, []);

  addShadowInsets(g);

  buildOuterWindows(g, M);
  buildDoors(g, M);
  buildCorridorWindow(g, M);
  buildOutside(g, M);
  buildRadiators(g, M);
  buildBackWall(g);
  buildAirConditioners(g, world);

  // red fire standpipe beside the corridor window
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, H, 20), M.redPipe);
  pipe.position.set(xMax - 0.09, H / 2, rw.redPipeZ);
  pipe.castShadow = pipe.receiveShadow = true;
  g.add(pipe);
  world.addBox(pipe.position.x, pipe.position.z, 0.18, 0.18);
  // 班级牌挂在红色立管上，面向教室（[照片] 原照片牌子位置；牌子上的班名读 classData 里的 CLASS_SHORT）
  const sign = plane(0.3, 0.19, new THREE.MeshStandardMaterial({ map: classSignTexture(CLASS_SHORT), roughness: 0.5 }), g);
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(xMax - 0.165, 1.85, rw.redPipeZ);
  return g;
}

/* ------------------------------------------------------------------ */
/* Left wall windows: frame set back in the opening, deep tiled sill    */
/* ------------------------------------------------------------------ */
function buildOuterWindows(g: THREE.Group, M: Materials) {
  const W = OUTER_WINDOWS;
  const frameX = ROOM.xMin - WALLS.exteriorThickness + 0.09; // frame sits near the outer face
  const f = 0.055; // frame profile
  const fd = 0.07; // frame depth
  const frame = new InstanceBatch(unitBox, M.windowFrame);
  for (const c of W.centersZ) {
    const z0 = c - W.width / 2;
    const z1 = c + W.width / 2;
    const y0 = W.sill;
    const y1 = W.head;
    const transomY = y1 - W.transomFromTop;
    // outer ring
    frame.add(part(fd, f, W.width, frameX, y1 - f / 2, c));
    frame.add(part(fd, f, W.width, frameX, y0 + f / 2, c));
    frame.add(part(fd, y1 - y0, f, frameX, (y0 + y1) / 2, z0 + f / 2));
    frame.add(part(fd, y1 - y0, f, frameX, (y0 + y1) / 2, z1 - f / 2));
    // transom bar (上亮子 / 下推拉扇 分界)
    frame.add(part(fd, f, W.width, frameX, transomY, c));
    // upper fixed lights
    for (let i = 1; i < W.upperLights; i++) {
      frame.add(part(fd * 0.8, W.transomFromTop, f * 0.8, frameX, (transomY + y1) / 2, z0 + (i * W.width) / W.upperLights));
    }
    // lower sliding sashes: each sash has its own frame, alternate sashes sit on two tracks
    const sw = W.width / W.lowerSashes;
    for (let i = 0; i < W.lowerSashes; i++) {
      const sz0 = z0 + i * sw;
      const track = i % 2 === 0 ? -0.022 : 0.022;
      const sh = transomY - y0 - f;
      const sy = (y0 + transomY) / 2;
      frame.add(part(0.035, sh, 0.04, frameX + track, sy, sz0 + 0.02));
      frame.add(part(0.035, sh, 0.04, frameX + track, sy, sz0 + sw - 0.02));
      frame.add(part(0.035, 0.04, sw, frameX + track, y0 + f + 0.02, sz0 + sw / 2));
      frame.add(part(0.035, 0.04, sw, frameX + track, transomY - f / 2 - 0.02, sz0 + sw / 2));
    }
    const glass = plane(W.width - 0.1, y1 - y0 - 0.1, M.glass, g);
    glass.rotation.y = Math.PI / 2;
    glass.position.set(frameX, (y0 + y1) / 2, c);
    glass.castShadow = glass.receiveShadow = false;
    glass.renderOrder = 2;

    // deep interior sill board (白色窗台), slightly proud of the wall face
    boxFromTo(frameX + fd / 2, y0, z0 - 0.02, ROOM.xMin + 0.035, y0 + 0.025, z1 + 0.02, M.sill, g);
  }
  frame.build(g);

  // the long curtains (drawable) are built in ./curtains.ts
}



/* ------------------------------------------------------------------ */
/* Right wall: grey steel doors with grid transoms, corridor window     */
/* ------------------------------------------------------------------ */
function buildDoors(g: THREE.Group, M: Materials) {
  const x = ROOM.xMax;
  const t = WALLS.interiorThickness;
  for (const d of [RIGHT_WALL.frontDoor, RIGHT_WALL.backDoor]) {
    const z0 = d.z0;
    const z1 = d.z1;
    const top = d.leafHeight + d.transom;
    const jamb = 0.05;
    const fx0 = x; // frame wraps the whole reveal
    const fx1 = x + t;
    // jambs + head (lining the reveal) and transom rail
    boxFromTo(fx0, 0, z0, fx1, top, z0 + jamb, M.doorFrame, g);
    boxFromTo(fx0, 0, z1 - jamb, fx1, top, z1, M.doorFrame, g);
    boxFromTo(fx0, top - jamb, z0, fx1, top, z1, M.doorFrame, g);
    boxFromTo(fx0, d.leafHeight, z0, fx1, d.leafHeight + 0.06, z1, M.doorFrame, g);
    // door leaf, set back toward the corridor side of the reveal
    const leafX = x + t * 0.55;
    boxFromTo(leafX - 0.022, 0.01, z0 + jamb, leafX + 0.022, d.leafHeight, z1 - jamb, M.doorSteel, g);
    // handle on the room side
    boxFromTo(leafX - 0.08, 0.98, z1 - jamb - 0.12, leafX - 0.022, 1.0, z1 - jamb - 0.02, M.aluminium, g, null, { cast: false });
    // transom: grid of steel bars + glass
    const ty0 = d.leafHeight + 0.06;
    const ty1 = top - jamb;
    const bars = new InstanceBatch(unitBox, M.doorFrame);
    for (let i = 1; i < 4; i++) bars.add(part(0.03, ty1 - ty0, 0.025, leafX, (ty0 + ty1) / 2, z0 + jamb + (i * (z1 - z0 - 2 * jamb)) / 4));
    bars.add(part(0.03, 0.025, z1 - z0 - 2 * jamb, leafX, (ty0 + ty1) / 2, (z0 + z1) / 2));
    bars.build(g);
    const glass = plane(z1 - z0 - 2 * jamb, ty1 - ty0, M.glass, g);
    glass.rotation.y = Math.PI / 2;
    glass.position.set(leafX, (ty0 + ty1) / 2, (z0 + z1) / 2);
    glass.castShadow = false;
  }
}

function buildCorridorWindow(g: THREE.Group, M: Materials) {
  const w = RIGHT_WALL.corridorWindow;
  const x = ROOM.xMax + WALLS.interiorThickness * 0.5;
  const f = 0.05;
  const frame = new InstanceBatch(unitBox, M.windowFrame);
  const len = w.z1 - w.z0;
  const zc = (w.z0 + w.z1) / 2;
  const yc = (w.sill + w.head) / 2;
  frame.add(part(0.07, f, len, x, w.head - f / 2, zc));
  frame.add(part(0.07, f, len, x, w.sill + f / 2, zc));
  for (let i = 0; i <= w.panes; i++) frame.add(part(0.07, w.head - w.sill, f, x + (i % 2 ? 0.02 : -0.02), yc, w.z0 + (i * len) / w.panes + (i === 0 ? f / 2 : i === w.panes ? -f / 2 : 0)));
  frame.build(g);
  const glass = plane(len - 0.1, w.head - w.sill - 0.1, M.glass, g);
  glass.rotation.y = Math.PI / 2;
  glass.position.set(x, yc, zc);
  glass.castShadow = false;
  // sill board on the room side
  boxFromTo(ROOM.xMax - 0.03, w.sill, w.z0, x, w.sill + 0.025, w.z1, M.sill, g);
}

function buildOutside(g: THREE.Group, M: Materials) {
  // the view through the outdoor windows is a 3-D campus now (builders/outdoor.ts)
  // a simple corridor behind the right wall so the corridor window and door transoms are not empty
  const cx = ROOM.xMax + WALLS.interiorThickness;
  const C = CORRIDOR;
  boxFromTo(cx, -0.1, ROOM.zMin - 2, cx + C.width, 0, ROOM.zMax + 2, M.floor, g, UV_PERIOD.floor, { cast: false });
  // 第四十六轮：the corridor's outer side is a waist-high parapet (an open school corridor), not a full-height
  // wall — through the high windows above the bookshelves one sees the campus and the sky beyond it
  // (outdoor.ts / campusCourtyard.ts build that side). The old wall was a flat self-lit white plane up to the
  // ceiling height, which showed as a white block with a hard straight edge against the sky.
  const parapet = new THREE.MeshStandardMaterial({ color: '#d6d7d2', roughness: 0.9 });
  const cap = new THREE.MeshStandardMaterial({ color: '#b8bbbb', roughness: 0.85 });
  boxFromTo(cx + C.width, 0, ROOM.zMin - 2, cx + C.width + C.parapetT, C.parapetH, ROOM.zMax + 2, parapet, g, null, { cast: false });
  boxFromTo(cx + C.width - 0.03, C.parapetH, ROOM.zMin - 2, cx + C.width + C.parapetT + 0.03, C.parapetH + 0.06, ROOM.zMax + 2, cap, g, null, { cast: false });
}

function buildRadiators(g: THREE.Group, M: Materials) {
  const fins = new InstanceBatch(unitBox, M.whiteMetal);
  const pipes = new InstanceBatch(unitBox, M.whiteMetal);
  for (const zc of OUTER_WINDOWS.centersZ) {
    const len = 1.3;
    const n = Math.floor(len / 0.065);
    for (let i = 0; i < n; i++) fins.add(part(0.08, 0.56, 0.035, ROOM.xMin + 0.07, 0.42, zc - len / 2 + i * 0.065));
    pipes.add(part(0.04, 0.04, len, ROOM.xMin + 0.07, 0.15, zc));
    pipes.add(part(0.04, 0.04, len, ROOM.xMin + 0.07, 0.69, zc));
  }
  fins.build(g);
  pipes.build(g);
}

function buildBackWall(g: THREE.Group) {
  const z = ROOM.zMax;
  const b = BACK_BOARD;
  const w = b.xTo - b.xFrom;
  const cx = (b.xFrom + b.xTo) / 2;
  const y = b.bottom + b.height / 2;
  // brown wooden frame [照片]
  const frameMat = new THREE.MeshStandardMaterial({ color: '#6e4d32', roughness: 0.55 });
  const f = b.frame;
  boxFromTo(b.xFrom - f, b.bottom - f, z - 0.035, b.xTo + f, b.bottom + b.height + f, z, frameMat, g);
  // the board face (the frame box sits behind it; the face is inset into the frame)
  const board = plane(w, b.height, new THREE.MeshStandardMaterial({ map: backBoardWideTexture(w, b.height), roughness: 0.85 }), g);
  board.rotation.y = Math.PI;
  board.position.set(cx, y, z - 0.037);
  // chalk ledge
  boxFromTo(b.xFrom, b.bottom - f - 0.02, z - 0.08, b.xTo, b.bottom - f, z - 0.035, frameMat, g);
  // two sheets of paper stuck on the empty middle part [照片]
  const paperMat = new THREE.MeshStandardMaterial({ color: '#f4f3ee', roughness: 0.9, side: THREE.DoubleSide });
  for (const [px, py, pw, ph] of [
    [b.xTo - w * 0.235, y + 0.42, 0.21, 0.3],
    [b.xTo - w * 0.27, y + 0.08, 0.26, 0.19],
  ]) {
    const p = plane(pw, ph, paperMat, g);
    p.rotation.y = Math.PI;
    p.position.set(px, py, z - 0.041);
  }
  // blue-framed notice between the board and the back door corner [照片]
  const poster = plane(0.42, 0.62, new THREE.MeshStandardMaterial({ map: posterTexture(), roughness: 0.6 }), g);
  poster.rotation.y = Math.PI;
  poster.position.set((b.xTo + ROOM.xMax) / 2 + 0.05, 2.25, z - 0.012);
}

function buildAirConditioners(g: THREE.Group, world: CollisionWorld) {
  const { w, d } = AC_SPEC;
  for (const ac of AIR_CONDITIONERS) {
    // facing direction: away from the left wall (+X) and away from the corner's end wall
    const a = THREE.MathUtils.degToRad(ac.angleDeg); // angle between the facing and the +X axis
    const fx = Math.cos(a);
    const fz = -ac.cornerZ * Math.sin(a);
    const yaw = Math.atan2(fx, fz); // the model faces +Z
    // place it so the two back corners keep `wallGap` from both walls
    const right = new THREE.Vector2(Math.cos(yaw), -Math.sin(yaw)); // local +X in world (x, z)
    const fwd = new THREE.Vector2(Math.sin(yaw), Math.cos(yaw)); // local +Z in world (x, z)
    let minX = Infinity;
    let extZ = 0;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const px = right.x * sx * (w / 2) + fwd.x * sz * (d / 2);
        const pz = right.y * sx * (w / 2) + fwd.y * sz * (d / 2);
        minX = Math.min(minX, px);
        extZ = ac.cornerZ > 0 ? Math.max(extZ, pz) : Math.min(extZ, pz);
      }
    const cx = ROOM.xMin + ac.wallGap - minX;
    const cz = (ac.cornerZ > 0 ? ROOM.zMax - ac.wallGap : ROOM.zMin + ac.wallGap) - extZ;
    const unit = createAirConditioner();
    unit.position.set(cx, 0, cz);
    unit.rotation.y = yaw;
    g.add(unit);
    const span = (w + d) * Math.SQRT1_2; // axis-aligned size of the 45° footprint
    world.addBox(cx, cz, span, span);
  }
}
