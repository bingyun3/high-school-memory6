import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  type FurnitureMaterials,
  circleHole,
  fitWoodTexture,
  hexBolt,
  horizontalSlab,
  roundedRect,
  sidePlate,
  tubeBetween,
} from './furnitureParts';

/**
 * 无靠背方凳样品（第三版，按用户补拍的正侧面照片重做）。
 * 局部坐标：X = 凳面长边，两个侧架在 X 两端、位于凳面两条短边下方；Z = 凳面短边；Y 向上。
 * 来源：[照片] 补拍的方凳端面 / 侧面 / 斜视照片；[估算] 无实测，按照片中各部件相对比例推算。
 */
export const STOOL_SPEC = {
  seatW: 0.38, // [估算] 凳面长边
  seatD: 0.28, // [估算] 凳面短边（侧架所在的边）
  seatY: 0.44, // [估算] 凳面高度
  seatThickness: 0.024, // [照片] 凳面较厚、四边圆润；[估算] 数值
  cornerR: 0.03, // [照片]
  boltInsetX: 0.04, // [照片] 4 颗圆头螺栓压在两个侧架上方
  boltInsetZ: 0.06,
  frameX: 0.155, // [照片] 侧架几乎贴着凳面两端；[估算] 数值
  // [照片] 侧架上部是一大块冲压钢板，宽度约为凳面短边的 3/4，上沿圆角外扩，往下略收，
  // 底边中间向上缩进；高度约占凳面以下空间的一半
  plate: { topHalf: 0.105, bottomHalf: 0.085, height: 0.22, depth: 0.036, notch: 0.016 },
  // [照片] 板面两条凸起竖筋，调节孔和螺栓都在竖筋上，正对下面两条腿
  ribZ: 0.058,
  ribHalf: 0.02,
  // [照片] 两条竖直扁管腿（不外撇）
  leg: { w: 0.024, d: 0.038 }, // 正面看较宽的扁管
  // [照片] 地脚管离地，两端由 L 形塑料脚套包住并落地
  foot: { len: 0.23, w: 0.026, h: 0.044, y: 0.048 }, // [用户/照片] 地脚管是较粗的长圆管（竖向长圆截面）
  // [照片] 两根扁横撑：高的靠后、紧贴侧架下沿；低的靠前，顶面磨出锈带
  bars: { upperY: 0.19, lowerY: 0.135, w: 0.034, d: 0.02 },
};

const roundR = (a: number, b: number) => Math.min(a, b) * 0.42;

export function createStool(M: FurnitureMaterials) {
  const S = STOOL_SPEC;
  const stool = new THREE.Group();
  stool.name = 'stoolSample';
  const add = <T extends THREE.Object3D>(o: T) => {
    o.traverse((c) => ((c as THREE.Mesh).castShadow = (c as THREE.Mesh).receiveShadow = true));
    stool.add(o);
    return o;
  };
  const rbox = (w: number, h: number, d: number, r: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, r > 0.004 ? 2 : 1, r), mat);
    m.position.set(x, y, z);
    return add(m);
  };

  // ---------------- wooden seat ----------------
  fitWoodTexture(M.textures.seatWood.map, 0.36, 0.28);
  fitWoodTexture(M.textures.seatWood.roughnessMap, 0.36, 0.28);
  const bevel = 0.007;
  const seatShape = roundedRect(S.seatW - bevel * 2, S.seatD - bevel * 2, S.cornerR - bevel) as THREE.Shape;
  add(new THREE.Mesh(horizontalSlab(seatShape, S.seatThickness - bevel * 2, S.seatY - S.seatThickness, { size: bevel, thickness: bevel, segments: 3 }), [M.seatTop, M.woodEdge]));
  const domeGeo = new THREE.SphereGeometry(0.009, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  domeGeo.scale(1, 0.35, 1);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const d = new THREE.Mesh(domeGeo, M.darkSteel);
      d.position.set(sx * (S.seatW / 2 - S.boltInsetX), S.seatY - 0.0005, sz * (S.seatD / 2 - S.boltInsetZ));
      stool.add(d);
    }

  // ---------------- stamped side plate (face drawn in the Z–Y plane) ----------------
  const P = S.plate;
  const t = 0.003;
  const yTop = S.seatY - S.seatThickness;
  const yBot = yTop - P.height;
  const face = new THREE.Shape();
  face.moveTo(-P.topHalf + 0.02, yTop);
  face.lineTo(P.topHalf - 0.02, yTop);
  face.quadraticCurveTo(P.topHalf, yTop, P.topHalf, yTop - 0.025); // rounded shoulder
  face.lineTo(P.bottomHalf, yBot + 0.012);
  face.quadraticCurveTo(P.bottomHalf, yBot, P.bottomHalf - 0.012, yBot);
  // bottom edge: lower under the two legs, notched up in the middle
  face.lineTo(S.ribZ - S.ribHalf - 0.006, yBot);
  face.lineTo(S.ribZ - S.ribHalf - 0.018, yBot + P.notch);
  face.lineTo(-S.ribZ + S.ribHalf + 0.018, yBot + P.notch);
  face.lineTo(-S.ribZ + S.ribHalf + 0.006, yBot);
  face.lineTo(-P.bottomHalf + 0.012, yBot);
  face.quadraticCurveTo(-P.bottomHalf, yBot, -P.bottomHalf, yBot + 0.012);
  face.lineTo(-P.topHalf, yTop - 0.025);
  face.quadraticCurveTo(-P.topHalf, yTop, -P.topHalf + 0.02, yTop);
  // one column of adjustment holes on each rib [照片]
  for (const rz of [-S.ribZ, S.ribZ])
    for (let i = 0; i < 6; i++) face.holes.push(circleHole(rz, yTop - 0.04 - i * 0.026, 0.0055));

  for (const sx of [-1, 1] as const) {
    const x = sx * S.frameX;
    const outer = x + sx * (P.depth / 2);
    const mat = sx < 0 ? M.rustySteel : M.steel; // one side rusty, like the photographed stool
    add(new THREE.Mesh(sidePlate(face, t, outer, sx > 0 ? -1 : 1), mat));
    // folded flanges along both side edges (the plate is a shallow tray, seen wrapping the corner)
    for (const sz of [-1, 1]) {
      const a = new THREE.Vector3(x, yTop - 0.025, sz * (P.topHalf - t / 2));
      const b = new THREE.Vector3(x, yBot + 0.012, sz * (P.bottomHalf - t / 2));
      add(tubeBetween(a, b, P.depth, t, mat, 0.0012));
    }
    rbox(P.depth + 0.006, 0.004, (P.topHalf - 0.01) * 2, 0.0015, mat, x, yTop - 0.002, 0); // top flange under the seat
    // raised ribs around the hole columns (holes stay visible through the gap between the strips)
    for (const rz of [-S.ribZ, S.ribZ])
      for (const side of [-1, 1]) rbox(0.004, P.height - 0.03, 0.008, 0.0015, mat, outer + sx * 0.002, yBot + (P.height - 0.03) / 2 + 0.008, rz + side * (S.ribHalf - 0.004));
    // embossed oval badge and short slot in the middle of the plate [照片]
    const badge = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0025, 5, 20), mat);
    badge.scale.set(1, 1.45, 1);
    badge.rotation.y = Math.PI / 2;
    badge.position.set(outer + sx * 0.0015, yTop - 0.085, 0);
    add(badge);
    rbox(0.004, 0.03, 0.007, 0.0015, M.darkSteel, outer + sx * 0.001, yTop - 0.16, 0);
    // two hex bolts per rib: one mid-column, one at the bottom [照片]
    for (const rz of [-S.ribZ, S.ribZ])
      for (const by of [yTop - 0.04 - 3 * 0.026, yBot + 0.02]) add(hexBolt(M.boltSteel, outer, by, rz, sx, 0.0065));

    // ---------------- vertical flat legs, foot tube, L-shaped caps ----------------
    for (const sz of [-1, 1]) {
      const z = sz * S.ribZ;
      add(tubeBetween(new THREE.Vector3(x, S.foot.y, z), new THREE.Vector3(x, yBot + 0.06, z), S.leg.w, S.leg.d, M.steel, 0.007));
    }
    const fz = S.foot.len / 2;
    add(tubeBetween(new THREE.Vector3(x, S.foot.y, -fz + 0.01), new THREE.Vector3(x, S.foot.y, fz - 0.01), S.foot.w, S.foot.h, M.steel, S.foot.w * 0.48)); // stadium cross-section
    for (const sz of [-1, 1]) {
      // one-piece plastic boot: slides over the tube end and reaches down to the floor [照片]
      const capH = S.foot.y + S.foot.h / 2 + 0.005;
      rbox(S.foot.w + 0.01, capH, 0.046, (S.foot.w + 0.01) * 0.46, M.blueCap, x, capH / 2, sz * (fz + 0.004)); // rounded, long-oval boot
    }
  }

  // ---------------- two flat cross bars between the legs of the two frames ----------------
  const B = S.bars;
  add(tubeBetween(new THREE.Vector3(-S.frameX, B.upperY, -S.ribZ), new THREE.Vector3(S.frameX, B.upperY, -S.ribZ), B.w, B.d, M.steel, roundR(B.w, B.d)));
  add(tubeBetween(new THREE.Vector3(-S.frameX, B.lowerY, S.ribZ), new THREE.Vector3(S.frameX, B.lowerY, S.ribZ), B.w, B.d, M.steel, roundR(B.w, B.d)));
  // worn, rusty footrest strip on top of the lower bar [照片]
  rbox(S.frameX * 2 - 0.04, 0.003, 0.012, 0.001, M.rustySteel, 0, B.lowerY + B.w / 2 + 0.001, S.ribZ);

  return stool;
}
