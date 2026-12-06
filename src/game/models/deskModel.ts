import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  type FurnitureMaterials,
  circleHole,
  fitWoodTexture,
  footCap,
  hexBolt,
  horizontalSlab,
  roundedRect,
  sidePlate,
  slotHole,
  tubeBetween,
} from './furnitureParts';

/**
 * 单人课桌样品尺寸（米）。来源：[照片] 用户提供的近照；[估算] 无实测，按地砖 0.8 m 与俯拍透视推算。
 * 局部坐标：X = 桌宽（左右），Z = 桌深，+Z 为学生坐的一侧（储物格开口方向），-Z 朝黑板；Y 向上。
 */
export const DESK_SPEC = {
  topW: 0.6, // [估算] 俯拍长宽比约 1.4（照片 3）
  topD: 0.43, // [估算]
  topY: 0.76, // [估算] 桌面高度
  topThickness: 0.022, // [估算]
  cornerR: 0.024, // [照片] 四角明显圆角
  groove: { len: 0.2, w: 0.016, depth: 0.008, fromFarEdge: 0.032, offsetX: 0.025 }, // [照片] 笔槽靠远离学生的一边、略偏右；[估算] 尺寸
  bodyHalfW: 0.255, // [估算] 金属桌身外侧到中心距离（桌面两侧各悬挑约 4–5 cm）
  bodyHalfD: 0.19, // [估算]
  upperBottomY: 0.598, // [照片] 上层储物格；[估算] 高度
  lowerBottomY: 0.44, // [照片] 下层储物格（比上层缩进）；[估算] 高度
  column: { half: 0.065, seamY: 0.28, legHalf: 0.05 }, // [照片] 侧面中部一根宽立柱：上套管 + 下腿，在约 0.28 m 处套接；[估算] 尺寸
  footLen: 0.46, // [估算] 地脚横管长度（前后方向）
  foot: { w: 0.04, h: 0.032 }, // [估算] 地脚管截面
};

export function createDesk(M: FurnitureMaterials) {
  const S = DESK_SPEC;
  const desk = new THREE.Group();
  desk.name = 'deskSample';

  // ---------------- wooden top: rounded corners, rounded upper edge, pen groove ----------------
  fitWoodTexture(M.textures.topWood.map, 0.62, 0.46);
  fitWoodTexture(M.textures.topWood.roughnessMap, 0.62, 0.46);
  const bevel = 0.004;
  const upperT = S.groove.depth; // the upper layer carries the groove as a hole, its depth = groove depth
  const lowerT = S.topThickness - upperT;
  const yLowerTop = S.topY - upperT;
  // shape y points toward the board (-Z): the groove sits near the far edge, away from the student
  const grooveY = S.topD / 2 - S.groove.fromFarEdge;
  const upperShape = roundedRect(S.topW - bevel * 2, S.topD - bevel * 2, S.cornerR - bevel) as THREE.Shape;
  upperShape.holes.push(slotHole(S.groove.offsetX, grooveY, S.groove.len, S.groove.w + bevel * 2));
  const upper = new THREE.Mesh(
    horizontalSlab(upperShape, upperT - bevel * 2 + 0.002, yLowerTop - 0.002, { size: bevel, thickness: bevel, segments: 3 }),
    [M.deskTop, M.woodEdge],
  );
  const lower = new THREE.Mesh(horizontalSlab(roundedRect(S.topW, S.topD, S.cornerR) as THREE.Shape, lowerT, S.topY - S.topThickness), [M.deskTop, M.woodEdge]);
  for (const m of [upper, lower]) {
    m.castShadow = m.receiveShadow = true;
    desk.add(m);
  }

  // ---------------- grey steel body ----------------
  const t = 0.004; // sheet thickness
  const yUnderTop = S.topY - S.topThickness;
  const hw = S.bodyHalfW;
  const hd = S.bodyHalfD;
  const steel = M.steel;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material = steel) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    desk.add(m);
    return m;
  };
  const panel = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = steel) => {
    const m = add(new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.45), mat);
    m.position.set(x, y, z);
    return m;
  };

  // [照片] each side has a wide stamped column running from under the top to the floor: an upper
  // sleeve (with pressed grooves) that overlaps a lower leg piece at a visible seam; the compartment
  // side plates hang on this column and stick out in front of and behind it.
  const C = S.column;
  const lowerFront = hd - 0.045; // lower compartment is set back from the student side
  // compartment side plates with a pressed border
  const boxSide = (z0: number, z1: number, y0: number, y1: number, sx: number) => {
    panel(t, y1 - y0, z1 - z0, sx * (hw - t / 2), (y0 + y1) / 2, (z0 + z1) / 2);
    const bx = sx * (hw + 0.0012);
    const inset = 0.012;
    panel(0.0024, 0.006, z1 - z0 - inset * 2, bx, y1 - inset, (z0 + z1) / 2);
    panel(0.0024, 0.006, z1 - z0 - inset * 2, bx, y0 + inset, (z0 + z1) / 2);
    for (const zz of [z0 + inset, z1 - inset]) panel(0.0024, y1 - y0 - inset * 2, 0.006, bx, (y0 + y1) / 2, zz);
  };

  // upper sleeve: holes in its lower part [照片]
  const sleeve = new THREE.Shape();
  sleeve.moveTo(-C.half, yUnderTop);
  sleeve.lineTo(C.half, yUnderTop);
  sleeve.lineTo(C.half, C.seamY);
  sleeve.lineTo(-C.half, C.seamY);
  sleeve.closePath();
  for (let i = 0; i < 4; i++) {
    sleeve.holes.push(circleHole(-0.03, C.seamY + 0.022 + i * 0.024, 0.0045));
    sleeve.holes.push(circleHole(0.03, C.seamY + 0.022 + i * 0.024, 0.0045));
  }
  // lower leg piece: slightly narrower, widening a little where it is welded to the foot tube
  const leg = new THREE.Shape();
  leg.moveTo(-C.legHalf, C.seamY + 0.05);
  leg.lineTo(C.legHalf, C.seamY + 0.05);
  leg.lineTo(C.legHalf, 0.09);
  leg.lineTo(C.legHalf + 0.02, S.foot.h + 0.004);
  leg.lineTo(-C.legHalf - 0.02, S.foot.h + 0.004);
  leg.lineTo(-C.legHalf, 0.09);
  leg.closePath();
  for (let i = 0; i < 3; i++) leg.holes.push(circleHole(0, 0.13 + i * 0.026, 0.004));

  for (const sx of [-1, 1] as const) {
    boxSide(-hd, hd, S.upperBottomY - 0.012, yUnderTop, sx); // upper compartment
    boxSide(-hd, lowerFront, S.lowerBottomY - 0.012, S.upperBottomY - 0.012, sx); // lower compartment

    const outer = sx * (hw + 0.006); // the sleeve sits proud of the compartment sides
    add(sidePlate(sleeve, t, outer, sx > 0 ? -1 : 1));
    // U-channel flanges of the sleeve, folded inward
    for (const fz of [-1, 1]) panel(0.03, yUnderTop - C.seamY, t, sx * (hw + 0.006 - 0.015), (yUnderTop + C.seamY) / 2, fz * (C.half - t / 2));
    // pressed vertical grooves and the stepped shoulder at the compartment line [照片]
    for (const gz of [-0.04, 0.04]) panel(0.0025, yUnderTop - C.seamY - 0.12, 0.007, sx * (hw + 0.0072), (yUnderTop + C.seamY + 0.1) / 2, gz, M.darkSteel);
    panel(0.004, 0.008, C.half * 2 - 0.01, sx * (hw + 0.0078), S.upperBottomY - 0.012, 0);
    panel(0.004, 0.008, C.half * 2 - 0.01, sx * (hw + 0.0078), S.lowerBottomY - 0.012, 0);

    // lower leg, overlapped by the sleeve at the seam
    add(sidePlate(leg, t, sx * (hw + 0.002), sx > 0 ? -1 : 1));
    for (const fz of [-1, 1]) {
      const a = new THREE.Vector3(sx * (hw - 0.013), C.seamY + 0.05, fz * (C.legHalf - t / 2));
      const b = new THREE.Vector3(sx * (hw - 0.013), 0.09, fz * (C.legHalf - t / 2));
      desk.add(tubeBetween(a, b, 0.028, t, steel, 0.0012));
    }
    // folded edge along the student side of the upper compartment
    panel(0.016, yUnderTop - S.upperBottomY + 0.012, 0.006, sx * (hw - 0.008), (yUnderTop + S.upperBottomY - 0.012) / 2, hd - 0.003);
  }

  // back panel (board side) closes both compartments, with two pressed ribs
  panel(hw * 2 - 0.004, yUnderTop - S.lowerBottomY + 0.02, t, 0, (yUnderTop + S.lowerBottomY) / 2 - 0.01, -hd + t / 2);
  for (const ry of [S.upperBottomY + 0.07, S.lowerBottomY + 0.08]) panel(hw * 2 - 0.08, 0.012, 0.004, 0, ry, -hd - 0.001);

  // upper compartment floor (layer 1) with an up-turned front lip
  panel(hw * 2 - 0.006, t, hd * 2 - 0.01, 0, S.upperBottomY, 0);
  panel(hw * 2 - 0.006, 0.022, t, 0, S.upperBottomY + 0.009, hd - 0.004);
  // lower compartment (layer 2): set back from the student side, with its own front lip
  panel(hw * 2 - 0.006, t, lowerFront + hd, 0, S.lowerBottomY, (lowerFront - hd) / 2);
  panel(hw * 2 - 0.006, 0.03, t, 0, S.lowerBottomY + 0.013, lowerFront);
  // apron under the top on the student side (the strip above the upper opening)
  panel(hw * 2 - 0.006, 0.02, t, 0, yUnderTop - 0.01, hd - 0.002);

  // ---------------- feet, bolts, cross tube ----------------
  for (const sx of [-1, 1] as const) {
    const x = sx * (hw - 0.01);
    desk.add(tubeBetween(new THREE.Vector3(x, S.foot.h / 2 + 0.004, -S.footLen / 2 + 0.02), new THREE.Vector3(x, S.foot.h / 2 + 0.004, S.footLen / 2 - 0.02), S.foot.w, S.foot.h, steel));
    // blue plastic caps on both ends of the foot [照片]
    desk.add(footCap(M.blueCap, x, -S.footLen / 2 + 0.02, -1, S.foot.w, S.foot.h));
    desk.add(footCap(M.blueCap, x, S.footLen / 2 - 0.02, 1, S.foot.w, S.foot.h));
    // bolts: two pairs on the sleeve over the seam, one on each compartment line [照片]
    const bx = sx * (hw + 0.006);
    for (const [bz, by] of [
      [-0.03, C.seamY + 0.012],
      [0.03, C.seamY + 0.012],
      [-0.045, S.lowerBottomY + 0.02],
      [0.045, S.lowerBottomY + 0.02],
      [0, S.upperBottomY + 0.03],
    ])
      desk.add(hexBolt(M.boltSteel, bx, by, bz, sx));
  }
  // cross tube tying the two lower legs together, toward the board side
  desk.add(tubeBetween(new THREE.Vector3(-hw + 0.02, 0.2, -C.legHalf + 0.012), new THREE.Vector3(hw - 0.02, 0.2, -C.legHalf + 0.012), 0.035, 0.022, steel));

  return desk;
}
