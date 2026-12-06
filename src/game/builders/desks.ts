import * as THREE from 'three';
import { DESK, groupCenterX, groupWidth, rowZ, seatOffsetX } from '../config';
import type { CollisionWorld } from '../collision';
import { trs } from '../helpers';
import { DESK_SPEC, createDesk } from '../models/deskModel';
import { createFurnitureMaterials, createLacquerTop } from '../models/furnitureParts';
import { bakeByMaterial, instanceModel } from '../models/instancing';
import { STOOL_SPEC, createStool } from '../models/stoolModel';
import { HEI, rr } from '../textures';

/**
 * 课桌区：63 套确认过的课桌 + 方凳样品（src/game/models），用实例化渲染。
 * [用户] 3 大列 × 每列 3 个座位 × 7 排；每张课桌单独摆放、三张并排拼成一组；
 * 第一排中间一组紧挨讲台，左右两列与它对齐。
 */
/**
 * Plastic foot caps (第十六轮)：高饱和亮蓝 → 低饱和、中等偏深的灰蓝，塑料、柔和反光。
 * 先做样品：只有 FOOT_CAPS.sample 指定的那一张课桌和那一张方凳换成新颜色，其他仍是原来的蓝色；
 * 确认后把 sampleOnly 改为 false 即全部替换（每个实例另有 ±4 % 的轻微新旧差别）。
 */
export const FOOT_CAPS = {
  old: '#1d4fd6',
  color: '#5d6d80', // [估算] 灰蓝：H≈213°，S≈16 %，L≈43 %（阴影里不能接近纯黑）
  sampleOnly: false, // 第十六轮样品已确认，全部替换
  sample: { desk: 20, stool: 20 }, // 靠窗一组、最后一排、靠过道座位：脚下正好有后窗照进的光斑
};

/**
 * 桌面木纹（第二十轮，样品）：只有窗边一组里、离中间窗最近那一排的两张课桌（靠墙两个座位）用新的木纹和清漆，
 * 其他课桌仍是原来的。确认后把 sampleOnly 改为 false：全部课桌换新，每张随机取 6 种桌面之一。
 */
export const DESK_WOOD = {
  sampleOnly: false, // 第二十一轮样片：全部课桌换新木纹（固定机位里看得到整间教室）
  sampleNearZ: 0.7, // [估算] 中间窗（z = 0）旁、固定样片机位里那一排
};

function colorFootCaps(capMat: THREE.MeshStandardMaterial, meshes: THREE.InstancedMesh[]) {
  // colours go per instance; the shared material stays white so it only multiplies by 1
  capMat.color.set('#ffffff');
  capMat.roughness = 0.52; // moulded plastic: a soft sheen, no metal look
  capMat.metalness = 0;
  const oldC = new THREE.Color(FOOT_CAPS.old);
  const newC = new THREE.Color(FOOT_CAPS.color);
  let seed = 19;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const m of meshes) {
    if (m.material !== capMat) continue;
    const isDesk = m.name === 'deskInstances';
    const sampleIdx = isDesk ? FOOT_CAPS.sample.desk : FOOT_CAPS.sample.stool;
    for (let i = 0; i < m.count; i++) {
      const useNew = !FOOT_CAPS.sampleOnly || i === sampleIdx;
      const c = (useNew ? newC : oldC).clone().multiplyScalar(useNew ? 0.96 + rnd() * 0.08 : 1);
      m.setColorAt(i, c);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}

/** 第二十八轮：one student stool, where it really stands (with its small random offset), for sitting down. */
export interface Seat {
  id: string; // "g{group}r{row}s{seat}"
  group: number;
  row: number;
  seat: number;
  /** stool centre (m) and its turn about the vertical */
  x: number;
  z: number;
  yaw: number;
  /** centre of the desk in front of it */
  deskZ: number;
  /** that desk exactly as placed (its own tiny offset and turn) */
  desk: { x: number; z: number; yaw: number };
  /** x of the group's left / right edge, and the z of the free strip behind this row's stools */
  groupMinX: number;
  groupMaxX: number;
  gapZ: number;
}

export function buildDesks(scene: THREE.Object3D, world: CollisionWorld) {
  const g = new THREE.Group();
  g.name = 'desks';
  scene.add(g);

  const FM = createFurnitureMaterials();
  // one detailed template of each, baked into one geometry per material
  const desk = bakeByMaterial(createDesk(FM));
  const stool = bakeByMaterial(createStool(FM));

  const seats: Seat[] = [];
  const deskMatrices: THREE.Matrix4[] = [];
  const stoolMatrices: THREE.Matrix4[] = [];
  const halfTopD = DESK_SPEC.topD / 2;
  const stoolHalfD = STOOL_SPEC.seatD / 2;

  for (let gi = 0; gi < DESK.groups; gi++) {
    const gx = groupCenterX(gi);
    for (let r = 0; r < DESK.rows; r++) {
      const z = rowZ(r);
      for (let s = 0; s < DESK.perGroup; s++) {
        const x = gx + seatOffsetX(s);
        // desks pushed together are almost, but not perfectly, aligned
        const dX = x + rr(-0.002, 0.002);
        const dZ = z + rr(-0.004, 0.004);
        const dYaw = rr(-0.006, 0.006);
        deskMatrices.push(trs(dX, 0, dZ, 0, dYaw, 0));
        // stools are pulled out a little differently by every student
        const sx = x + rr(-0.03, 0.03);
        const sz = z + DESK.stoolOffset + rr(-0.02, 0.05);
        const syaw = rr(-0.12, 0.12);
        stoolMatrices.push(trs(sx, 0, sz, 0, syaw, 0));
        // the free strip behind this row: between the stools' collision edge and the next row's desk fronts
        const stoolBack = z + DESK.stoolOffset + stoolHalfD + 0.06;
        const nextFront = rowZ(r + 1) - halfTopD;
        const extraBehind = r === DESK.rows - 1 && gi === DESK.extraBack.group; // 第四十五轮：a pair stands behind this row
        const gapZ = r < DESK.rows - 1 || extraBehind ? (stoolBack + nextFront) / 2 : stoolBack + 0.2;
        seats.push({ id: `g${gi}r${r}s${s}`, group: gi, row: r, seat: s, x: sx, z: sz, yaw: syaw, deskZ: z, desk: { x: dX, z: dZ, yaw: dYaw }, groupMinX: gx - groupWidth() / 2 - 0.02, groupMaxX: gx + groupWidth() / 2 + 0.02, gapZ });
      }
      // one collision block per 3-desk group: desks + stools
      const front = z - halfTopD;
      const back = z + DESK.stoolOffset + stoolHalfD + 0.06;
      world.addBox(gx, (front + back) / 2, groupWidth() + 0.04, back - front).tag = 'deskGroup';
    }
  }

  // 第四十五轮：two more desks + stools behind the last row of the window column (same models, same rules)
  {
    const E = DESK.extraBack;
    const gx = groupCenterX(E.group);
    const r = DESK.rows; // one row pitch behind the last row
    const z = rowZ(r);
    const xs = E.seats.map((s) => gx + seatOffsetX(s));
    const minX = Math.min(...xs) - DESK.width / 2;
    const maxX = Math.max(...xs) + DESK.width / 2;
    for (const s of E.seats) {
      const x = gx + seatOffsetX(s);
      const dX = x + rr(-0.002, 0.002);
      const dZ = z + rr(-0.004, 0.004);
      const dYaw = rr(-0.006, 0.006);
      deskMatrices.push(trs(dX, 0, dZ, 0, dYaw, 0));
      const sx = x + rr(-0.03, 0.03);
      const sz = z + DESK.stoolOffset + rr(-0.02, 0.05);
      const syaw = rr(-0.12, 0.12);
      stoolMatrices.push(trs(sx, 0, sz, 0, syaw, 0));
      const stoolBack = z + DESK.stoolOffset + stoolHalfD + 0.06;
      seats.push({ id: `g${E.group}r${r}s${s}`, group: E.group, row: r, seat: s, x: sx, z: sz, yaw: syaw, deskZ: z, desk: { x: dX, z: dZ, yaw: dYaw }, groupMinX: minX - 0.02, groupMaxX: maxX + 0.02, gapZ: stoolBack + 0.2 });
    }
    // collision by the real shapes (not one block for desks + stools): the two desks side by side, then each stool.
    // The window-side strip stays open past the back corner's air conditioner.
    world.addBox((minX + maxX) / 2, z, maxX - minX + 0.04, DESK.depth + 0.02).tag = 'deskGroup';
    for (const st of seats.slice(-E.seats.length)) world.addBox(st.x, st.z + 0.03, STOOL_SPEC.seatW + 0.04, STOOL_SPEC.seatD + 0.12).tag = 'deskGroup';
    // the red “督学桌” label on the left desk's top-left corner (as seen by the student sitting there, facing the board)
    const left = seats[seats.length - E.seats.length];
    g.add(duxueSticker(left.desk));
  }

  // which desks get the new wood (the sample pair, or all once confirmed)
  let nearGroup = 0;
  for (let gi = 1; gi < DESK.groups; gi++) if (groupCenterX(gi) < groupCenterX(nearGroup)) nearGroup = gi;
  let nearRow = 0;
  for (let r = 1; r < DESK.rows; r++) if (Math.abs(rowZ(r) - DESK_WOOD.sampleNearZ) < Math.abs(rowZ(nearRow) - DESK_WOOD.sampleNearZ)) nearRow = r;
  const isNew = (i: number) => {
    if (!DESK_WOOD.sampleOnly) return true;
    const gi = Math.floor(i / (DESK.rows * DESK.perGroup));
    const r = Math.floor(i / DESK.perGroup) % DESK.rows;
    const s = i % DESK.perGroup;
    return gi === nearGroup && r === nearRow && s < 2;
  };
  const newIdx = deskMatrices.map((_, i) => i).filter(isNew);
  const oldIdx = deskMatrices.map((_, i) => i).filter((i) => !isNew(i));
  const lac = createLacquerTop(0.62, 0.46);
  const newDesk = new Map<THREE.Material, THREE.BufferGeometry>();
  for (const [m, geo] of desk) {
    const nm = m === FM.deskTop ? lac.top : m === FM.woodEdge ? lac.edge : m;
    const ng = geo.clone();
    if (nm === lac.top) {
      // one panel cell per desk instance (6 different tops)
      const cell = new Float32Array(newIdx.length * 2);
      newIdx.forEach((_, k) => cell.set(lac.cellOffset((k * 5 + 2) % lac.cells), k * 2));
      ng.setAttribute('aWoodCell', new THREE.InstancedBufferAttribute(cell, 2));
    }
    newDesk.set(nm, ng);
  }
  const deskMeshes = [
    ...(oldIdx.length ? instanceModel(desk, oldIdx.map((i) => deskMatrices[i]), g, 'deskInstances') : []),
    ...instanceModel(newDesk, newIdx.map((i) => deskMatrices[i]), g, 'deskInstancesNewWood'),
  ];
  const stoolMeshes = instanceModel(stool, stoolMatrices, g, 'stoolInstances');
  colorFootCaps(FM.blueCap, [...deskMeshes, ...stoolMeshes]);
  g.userData.seats = seats;
  return g;
}

/**
 * 第四十五轮：“督学桌”贴纸——红底黄字的横向长方形标签，平贴在桌面左上角
 * （坐在桌前面向黑板时的左上角：x 小的一侧、靠黑板的一侧）。
 * 文字朝向坐着的学生（字的上方指向黑板），不镜像；离桌面 0.4 mm，再加多边形偏移，不会闪烁。
 */
/** 尺寸按用户手绘图：约占桌面宽度、深度的四分之一，左边和上边各留一条窄边（桌面 0.6 × 0.43 m，圆角 2.4 cm） */
export const DUXUE_STICKER = { w: 0.155, h: 0.11, margin: 0.012 };
function duxueSticker(desk: { x: number; z: number; yaw: number }) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = Math.round((768 * DUXUE_STICKER.h) / DUXUE_STICKER.w);
  const ctx = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  // red label with slightly rounded corners and a thin darker edge
  ctx.fillStyle = '#c61f24';
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(110,10,14,0.6)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(3, 3, W - 6, H - 6, 16);
  ctx.stroke();
  ctx.fillStyle = '#ffd43b';
  ctx.font = `bold ${Math.round(Math.min(H * 0.5, W * 0.24))}px ${HEI}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('督学桌', W / 2, H * 0.53);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(DUXUE_STICKER.w, DUXUE_STICKER.h), mat);
  m.name = 'duxueSticker';
  // lying flat, face up; the text's top points toward the board (−z), read from the student's side (+z)
  m.rotation.x = -Math.PI / 2;
  const S = DUXUE_STICKER;
  const lx = -DESK_SPEC.topW / 2 + S.margin + S.w / 2; // the student's left (−x)
  const lz = -DESK_SPEC.topD / 2 + S.margin + S.h / 2; // the far side, toward the board (−z)
  const holder = new THREE.Group();
  holder.position.set(desk.x, DESK_SPEC.topY + 0.0004, desk.z);
  holder.rotation.y = desk.yaw;
  m.position.set(lx, 0, lz);
  m.receiveShadow = true;
  holder.add(m);
  return holder;
}
