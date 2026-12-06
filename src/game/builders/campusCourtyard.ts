import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COURTYARD } from '../config';

/**
 * 窗外庭院的建筑（第十九轮）。位置、尺寸全部来自 config.ts 的 COURTYARD（那里写明了哪些是录像看到的、哪些是估算）。
 *
 * 外观依据（楼下录像只用来补外观，不决定构图）：
 *  - 主楼 [视频 665b / 1584 / e7ab]：每层一条开敞外廊——灰色实心栏板（细灰砖），后面是凹进去、发暗的走廊和教室窗；
 *    每隔几跨一根贯通的墙垛；一楼是实墙开窗、底部浅色勒脚；屋顶有女儿墙。
 *  - 红色格栅 [视频 665b / 1584 / 8a55]：从地面通到屋顶、凸出墙面的大红色竖向格栅（中式回纹）；
 *    另有几条窄的砖红色细格条贴在墙垛上。
 *  - 左侧翼楼 [视频 665b / e7ab]：同样是外廊，但栏板是白色，远看成一条条白色横带。
 *  - 两楼之间往后退的一段 [视频 e7ab / 665b]：灰色墙垛 + 方窗 + 窗下白色板的格子立面。
 *  - 低楼 [视频 3687 / 0989 / d906 / 665b]：深灰砖，两层；山墙朝教室、无窗，挂一台空调和一根落水管；
 *    长边有两排窗；门前停着几辆带顶棚的电动车。
 *  - 地面 [视频]：红色铺装、方形树池（灰色路缘石）。
 * 看不清的部分（屋顶设备、楼里的东西、标语文字）一律简化，不编造。横幅只做成红底白色笔画，不写具体字。
 */
type MaterialFactory = (p: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial;

/** A facade frame: u runs along the facade, y up, n out of the facade (toward the viewer). */
interface Frame {
  o: THREE.Vector3; // facade point at u = 0, ground level
  U: THREE.Vector3;
  N: THREE.Vector3;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

let s0 = 1;
const rnd = () => ((s0 = (s0 * 16807) % 2147483647) / 2147483647);

/** Fine grey facing brick (≈0.24 × 0.06 m), 4 m per texture repeat. */
function greyBrickTexture() {
  s0 = 417;
  return canvasTex(512, 512, (g) => {
    g.fillStyle = '#7f858b';
    g.fillRect(0, 0, 512, 512);
    const bh = 512 / 64; // 64 courses in 4 m
    const bw = 512 / 16.6;
    for (let r = 0; r < 64; r++)
      for (let c = -1; c < 18; c++) {
        const v = 132 + Math.floor(rnd() * 16);
        g.fillStyle = `rgb(${v},${v + 5},${v + 10})`;
        g.fillRect(c * bw + (r % 2) * bw * 0.5 + 0.6, r * bh + 0.6, bw - 1.2, bh - 1.2);
      }
  });
}

/** Dark grey brick of the low wing, 2 m per repeat (courses clearly visible at ~20 m in the videos). */
function darkBrickTexture() {
  s0 = 911;
  return canvasTex(512, 512, (g) => {
    g.fillStyle = '#4a4f55';
    g.fillRect(0, 0, 512, 512);
    const bh = 512 / 32;
    const bw = 512 / 8.3;
    for (let r = 0; r < 32; r++)
      for (let c = -1; c < 10; c++) {
        const v = 78 + Math.floor(rnd() * 18);
        g.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
        g.fillRect(c * bw + (r % 2) * bw * 0.5 + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
  });
}

/** Narrow terracotta lattice strip: horizontal slats with dark gaps (1 m wide × 2 m per repeat). */
function terracottaTexture() {
  return canvasTex(64, 128, (g) => {
    g.fillStyle = '#3a2a24';
    g.fillRect(0, 0, 64, 128);
    g.fillStyle = '#b25a3f';
    for (let y = 0; y < 128; y += 8) g.fillRect(0, y, 64, 5);
    g.fillRect(0, 0, 6, 128);
    g.fillRect(58, 0, 6, 128);
  });
}

/** Red banner boards: abstract white brush marks only (the real wording cannot be read in the videos). */
function bannerTexture() {
  s0 = 77;
  return canvasTex(256, 64, (g) => {
    g.fillStyle = '#c3261f';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#f4eee6';
    for (let i = 0; i < 6; i++) {
      const x = 14 + i * 40;
      for (let k = 0; k < 4; k++) g.fillRect(x + rnd() * 16, 14 + rnd() * 30, 4 + rnd() * 14, 3 + rnd() * 4);
    }
  });
}

export function buildCampusCourtyard(parent: THREE.Group, material: MaterialFactory, wallX: number, groundY: number, eastX?: number) {
  const C = COURTYARD;
  const FH = C.storey;
  const campus = new THREE.Group();
  campus.name = 'reference-campus-courtyard';
  parent.add(campus);

  // ---------------------------------------------------------------- materials
  const greyBrick = greyBrickTexture();
  const wall = material({ map: greyBrick, roughness: 0.9 });
  const wallLight = material({ map: greyBrick, color: '#c4c8cc', roughness: 0.9 }); // the setback block reads paler
  const whiteBand = material({ color: '#dcdedb', roughness: 0.85 });
  // Sky visibility (第二十轮): outdoor surfaces are lit by the sky environment, which ignores occlusion, so a
  // wall at the back of a 2 m deep corridor got as much sky as the open facade and the galleries read flat.
  // userData.skyVis scales that sky light (outdoor.ts applies it): roughly the share of sky the surface sees.
  // 第四十九轮 [照片 / 视频 665b]：走廊里的墙是浅灰抹灰，不是深色；窗玻璃反射天空和对面楼，呈灰蓝色，
  // 而不是一块块纯黑的洞。玻璃更亮、带一点金属反射，窗洞四周加浅色铝合金窗框和中梃。
  const recess = material({ color: '#8a8e90', roughness: 0.95 }); // corridor back wall (pale render, in shade)
  recess.userData.skyVis = 0.32;
  const glass = ['#3b4954', '#46555f', '#34414b', '#52616b'].map((color) => material({ color, roughness: 0.12, metalness: 0.35 }));
  const mullion = material({ color: '#c3c7c9', roughness: 0.45, metalness: 0.2 }); // light aluminium window frames
  const corridorGlass = ['#33404a', '#3d4b55', '#2e3a43', '#47565f'].map((color) => {
    const m = material({ color, roughness: 0.12, metalness: 0.35 });
    m.userData.skyVis = 0.4;
    return m;
  });
  const corridorDoor = material({ color: '#59616a', roughness: 0.5, metalness: 0.15 });
  corridorDoor.userData.skyVis = 0.35;
  const soffit = material({ map: greyBrickTexture(), roughness: 0.9 }); // slab undersides and corridor-facing faces
  soffit.userData.skyVis = 0.45;
  const coping = material({ color: '#b8bbbb', roughness: 0.85 });
  const roof = material({ color: '#7e8282', roughness: 0.95 });
  // the gallery parapet caps sit under the floor slab above: no lying snow there (see snowable below)
  const parapetCap = material({ color: '#b8bbbb', roughness: 0.85 });
  const plinth = material({ color: '#d4d6d2', roughness: 0.85 });
  const red = material({ color: '#b5392e', roughness: 0.7 }); // [照片] 红色格栅：正红偏砖色，哑光
  const terracotta = material({ map: terracottaTexture(), roughness: 0.8 });
  const darkBrick = material({ map: darkBrickTexture(), roughness: 0.92 });
  const ac = material({ color: '#dcded8', roughness: 0.6 });
  const pipe = material({ color: '#c9ccc8', roughness: 0.6 });
  const banner = material({ map: bannerTexture(), roughness: 0.7 });
  const soil = material({ color: '#5d5040', roughness: 1 });
  const curb = material({ color: '#b4b4ac', roughness: 0.9 });
  const cartBody = material({ color: '#3f4b49', roughness: 0.55 });
  const cartRoof = material({ color: '#e6e6e0', roughness: 0.6 });
  const tyre = material({ color: '#1d1d1d', roughness: 0.8 });
  const hedge = material({ color: '#3f5a33', roughness: 0.95 }); // [照片] trimmed box hedge

  // 第二十四轮：surfaces open to the sky where winter snow may lie (outdoor.ts adds it where they face up)
  for (const m of [coping, roof, curb, soil, cartRoof]) m.userData.snowable = true;

  // ---------------------------------------------------------------- geometry batching
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const m4 = new THREE.Matrix4();
  const Y = new THREE.Vector3(0, 1, 0);
  /** UVs in metres / texture size, so brick scale is the same on every face. */
  const scaleUV = (g: THREE.BoxGeometry, w: number, h: number, d: number, tex: number) => {
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const size: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++)
      for (let k = 0; k < 4; k++) {
        const i = f * 4 + k;
        uv.setXY(i, (uv.getX(i) * size[f][0]) / tex, (uv.getY(i) * size[f][1]) / tex);
      }
  };
  const texSize = (m: THREE.Material) => (m === darkBrick ? 2 : m === terracotta ? 2 : 4);
  /** A box in a facade frame: [u0,u1] × [y0,y1] × [n0,n1] (n > 0 = in front of the facade). */
  const fbox = (F: Frame, u0: number, u1: number, y0: number, y1: number, n0: number, n1: number, m: THREE.Material) => {
    const w = Math.abs(u1 - u0), h = y1 - y0, d = n1 - n0;
    if (w <= 0 || h <= 0 || d <= 0) return;
    const g = new THREE.BoxGeometry(w, h, d);
    scaleUV(g, w, h, d, texSize(m));
    const c = F.o.clone().addScaledVector(F.U, (u0 + u1) / 2).addScaledVector(Y, groundY + (y0 + y1) / 2).addScaledVector(F.N, (n0 + n1) / 2);
    m4.makeBasis(F.U, Y, F.N).setPosition(c);
    g.applyMatrix4(m4);
    const list = batches.get(m) ?? [];
    list.push(g);
    batches.set(m, list);
  };
  const frameAt = (x: number, z: number, U: THREE.Vector3, N: THREE.Vector3): Frame => ({ o: new THREE.Vector3(x, 0, z), U, N });

  /** a window's light frame: outer frame, one mullion, one transom (in front of the glass at n) */
  const winFrame = (F: Frame, u0: number, u1: number, y0: number, y1: number, n: number, mullions = 1) => {
    const t = 0.07, n0 = n, n1 = n + 0.05;
    fbox(F, u0 - t, u1 + t, y0 - t, y0, n0, n1 + 0.03, mullion); // sill
    fbox(F, u0 - t, u1 + t, y1, y1 + t, n0, n1, mullion);
    fbox(F, u0 - t, u0, y0, y1, n0, n1, mullion);
    fbox(F, u1, u1 + t, y0, y1, n0, n1, mullion);
    for (let k = 1; k <= mullions; k++) {
      const u = u0 + ((u1 - u0) * k) / (mullions + 1);
      fbox(F, u - t / 2, u + t / 2, y0, y1, n0, n1, mullion);
    }
    const ty = y0 + (y1 - y0) * 0.72;
    fbox(F, u0, u1, ty - t / 2, ty + t / 2, n0, n1, mullion);
  };

  // ---------------------------------------------------------------- facade styles
  /** Open-gallery block (main block, left wing): solid parapet band per floor, dark recessed corridor behind. */
  const gallery = (F: Frame, len: number, floors: number, band: THREE.Material, depth: number) => {
    const top = floors * FH;
    // the building mass behind the corridor (occludes, shows on the roof line)
    fbox(F, 0, len, 0, top, -depth, -2.0, wall);
    // ground floor: solid wall with a window row and a pale plinth
    fbox(F, 0, len, 0.45, FH, -0.2, 0, wall);
    fbox(F, 0, len, 0, 0.45, -0.2, 0.04, plinth);
    for (let u = 1.2; u + 2.4 < len; u += 3.6) {
      fbox(F, u, u + 2.4, 1.0, 2.75, 0, 0.02, glass[Math.floor(u) % glass.length]);
      winFrame(F, u, u + 2.4, 1.0, 2.75, 0.02, 2);
      // the wall stands proud around the window (reveal ≈ 15 cm deep), a pale stone sill below
      fbox(F, u - 0.18, u + 2.58, 2.75 + 0.07, 2.75 + 0.25, 0, 0.16, wall);
      fbox(F, u - 0.18, u - 0.07, 0.93, 2.82, 0, 0.16, wall);
      fbox(F, u + 2.47, u + 2.58, 0.93, 2.82, 0, 0.16, wall);
      fbox(F, u - 0.22, u + 2.62, 0.86, 0.93, 0, 0.22, coping);
    }
    for (let f = 1; f < floors; f++) {
      const y = f * FH;
      fbox(F, 0, len, y, y + 0.3, -2.0, 0.05, wall); // floor slab edge
      fbox(F, 0, len, y - 0.02, y, -1.95, -0.02, soffit); // the corridor ceiling below it (sees little sky)
      fbox(F, 0, len, y + 0.3, y + 1.15, -0.15, 0, band); // parapet
      fbox(F, 0, len, y + 1.15, y + 1.21, -0.18, 0.03, parapetCap);
      fbox(F, 0, len, y + 0.3, y + FH, -2.1, -1.95, recess); // corridor back wall
      // classroom windows and doors on the corridor wall
      for (let u = 0.9; u + 2.6 < len; u += 3.6) {
        const gi = (f * 3 + Math.floor(u / 3.6)) % glass.length;
        if (Math.floor(u / 3.6) % 4 === 1) fbox(F, u + 0.6, u + 1.6, y + 0.3, y + 2.45, -1.95, -1.9, corridorDoor); // door
        else {
          fbox(F, u, u + 2.6, y + 1.25, y + 2.75, -1.95, -1.92, corridorGlass[gi]);
          winFrame(F, u, u + 2.6, y + 1.25, y + 2.75, -1.92, 2);
        }
      }
    }
    fbox(F, 0, len, top, top + 0.3, -2.0, 0.05, wall);
    // corridor-height piers every ~7.2 m, through all floors
    const piers = Math.max(2, Math.round(len / 7.2) + 1);
    for (let i = 0; i < piers; i++) {
      const u = (i * (len - 0.6)) / (piers - 1);
      fbox(F, u, u + 0.6, FH, top + 0.3, -2.0, 0.08, wall);
    }
    // roof parapet + coping
    fbox(F, 0, len, top + 0.3, top + 1.1, -0.25, 0.05, wall);
    fbox(F, 0, len, top + 1.1, top + 1.18, -0.28, 0.08, coping);
    fbox(F, 0, len, top + 0.3, top + 1.1, -depth, -depth + 0.25, wall);
  };

  /** Grid facade: grey pilasters, square windows, white panel under each window. */
  const grid = (F: Frame, len: number, floors: number, depth: number, far = false) => {
    const top = floors * FH;
    fbox(F, 0, len, 0, top + 0.9, -depth, 0, wallLight);
    const bays = Math.max(1, Math.round(len / 3.4));
    const bw = len / bays;
    for (let f = 0; f < floors; f++) {
      const y = f * FH;
      for (let b = 0; b < bays; b++) {
        const u = b * bw;
        fbox(F, u + 0.45, u + bw - 0.45, y + 1.05, y + 2.85, 0, 0.03, glass[(f + b) % glass.length]);
        if (!far) winFrame(F, u + 0.45, u + bw - 0.45, y + 1.05, y + 2.85, 0.03, 1);
        fbox(F, u + 0.45, u + bw - 0.45, y + 0.2, y + 0.98, 0, 0.04, whiteBand);
      }
      fbox(F, 0, len, y, y + 0.2, 0, 0.12, wallLight);
    }
    for (let b = 0; b <= bays; b++) fbox(F, b * bw - 0.25, b * bw + 0.25, 0, top + 0.9, 0, 0.18, wallLight);
    fbox(F, 0, len, top + 0.9, top + 0.98, -0.1, 0.22, coping);
  };

  /** Big red lattice (中式回纹): outer frame, two inner stiles, rails, short offset rails between them. */
  const lattice = (F: Frame, u: number, height: number) => {
    // chunky bars, as in 665b / 1584: the strip reads mostly red with rectangular openings
    const w = 1.7, n0 = 0.12, n1 = 0.38, t = 0.2;
    for (const x of [0, 0.55, 0.95, w - t]) fbox(F, u + x, u + x + t, 0.4, height, n0, n1, red);
    for (let y = 0.4, k = 0; y < height; y += 0.62, k++) {
      fbox(F, u, u + w, y, y + 0.16, n0, n1, red);
      // offset short rails between the stiles give the 回-like rhythm seen in the videos
      if (k % 2) fbox(F, u + 0.55, u + 1.15, y + 0.33, y + 0.45, n0, n1, red);
      else {
        fbox(F, u, u + 0.75, y + 0.33, y + 0.45, n0, n1, red);
        fbox(F, u + 0.95, u + w, y + 0.33, y + 0.45, n0, n1, red);
      }
    }
    fbox(F, u, u + w, height - 0.12, height, n0, n1, red);
  };

  // ---------------------------------------------------------------- buildings
  // main block: facade toward the classroom (+X), u runs toward −Z from its left end
  const main = frameAt(wallX - C.main.d, C.main.zFrom, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));
  const mainLen = C.main.zFrom - C.main.zTo;
  gallery(main, mainLen, C.main.floors, wall, 14);
  const mainTop = C.main.floors * FH + 1.1;
  for (const z of C.lattices) lattice(main, C.main.zFrom - z - 0.8, mainTop + 0.4);
  // narrow terracotta strips on a few piers
  for (const u of [9.4, 23.8]) fbox(main, u, u + 0.6, 0.45, mainTop - 0.8, 0.08, 0.2, terracotta);

  // setback block between the main block's left end and the left wing
  const con = frameAt(wallX - C.connector.d, C.connector.zFrom, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));
  grid(con, C.connector.zFrom - C.connector.zTo, C.connector.floors, 12);
  // the setback's side walls, closing the gap to the main block's facade
  fbox(main, -0.01, 0.4, 0, mainTop, -(C.connector.d - C.main.d), 0, wall);

  // 第四十八轮 [草图]：the top block, joined to our own block (d = 0) and running across to the opposite block.
  // Facade faces −Z (toward the courtyard), u runs away from us (−X).
  const LW = C.leftWing;
  const left = frameAt(wallX - LW.dFrom, LW.z, new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1));
  gallery(left, LW.dTo - LW.dFrom, LW.floors, whiteBand, 12);
  // a row of red banner boards on the second-floor parapet (wording not legible: abstract marks only)
  for (let i = 0; i < 6; i++) fbox(left, 14 + i * 1.15, 15.05 + i * 1.15, 2 * FH + 0.42, 2 * FH + 1.0, 0.02, 0.05, banner);

  // [草图] the block at the foot of the opposite block, toward the exit (the “D” in the sketch).
  // 第四十九轮 [用户照片：二楼窗口看出去的雪景] 它是方方正正的深灰砖盒子，两层高（屋顶高过二楼的视线，约到对面楼三层楼板）；
  // 朝我们的一面是整片无窗的砖墙，只挂一台空调外机和它的冷凝水管，左端转角有落水管；墙脚一圈浅灰水泥散水。
  const A = C.annex;
  {
    const x1 = wallX - A.dFrom; // its front, toward us
    const depth = C.main.d - A.dFrom + 0.05; // back against the opposite block
    const L = A.zFrom - A.zTo;
    const front = frameAt(x1, A.zFrom, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));
    fbox(front, 0, L, 0, A.height, -depth, 0, darkBrick);
    // roof: flat, a thin parapet coping round the edge
    fbox(front, 0.15, L - 0.15, A.height - 0.02, A.height + 0.03, -depth + 0.15, -0.15, roof);
    fbox(front, -0.08, L + 0.08, A.height, A.height + 0.12, -0.25, 0.08, coping);
    fbox(front, -0.08, 0.25, A.height, A.height + 0.12, -depth, 0, coping);
    fbox(front, L - 0.25, L + 0.08, A.height, A.height + 0.12, -depth, 0, coping);
    // pale concrete apron round the foot [照片]
    fbox(front, -0.9, L + 0.9, 0, 0.1, 0, 0.9, curb);
    // one wall AC unit with its drain pipe, a quarter of the way along [照片]; corner downpipes
    const ua = L * 0.24;
    fbox(front, ua, ua + 0.85, 3.0, 3.6, 0, 0.32, ac);
    fbox(front, ua + 0.38, ua + 0.44, 1.0, 3.0, 0.02, 0.06, pipe);
    fbox(front, 0.12, 0.25, 0, A.height, 0.02, 0.13, pipe);
    fbox(front, L - 0.25, L - 0.12, 0, A.height, 0.02, 0.13, pipe);
    // [视频 665b] the end toward the exit has two rows of windows
    const endF = frameAt(x1, A.zTo, new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1));
    for (let f = 0; f < 2; f++)
      for (let u = 1.4; u + 1.8 < depth - 1; u += 3.2) {
        const y = 0.9 + f * 4.1;
        fbox(endF, u, u + 1.8, y, y + 2.0, 0, 0.03, glass[(f + Math.floor(u)) % glass.length]);
        winFrame(endF, u, u + 1.8, y, y + 2.0, 0.03, 1);
      }
  }

  // electric carts with canopies, parked in front of the annex [视频 3687 / d906：原来停在低楼山墙前]
  const cart = (x: number, z: number) => {
    const F = frameAt(x, z, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0));
    fbox(F, -0.55, 0.55, 0.28, 1.05, -1.0, 1.0, cartBody);
    fbox(F, -0.6, 0.6, 1.62, 1.72, -1.05, 1.05, cartRoof);
    for (const [u, n] of [[-0.5, 0.95], [0.45, 0.95], [-0.5, -0.95], [0.45, -0.95]]) fbox(F, u, u + 0.05, 1.05, 1.62, n - 0.03, n + 0.03, cartBody);
    fbox(F, -0.5, 0.5, 1.08, 1.55, 0.93, 0.95, glass[1]); // windscreen
    for (const [u, n] of [[-0.62, 0.6], [0.52, 0.6], [-0.62, -0.6], [0.52, -0.6]]) fbox(F, u, u + 0.1, 0, 0.42, n - 0.21, n + 0.21, tyre);
  };
  for (const [d, z] of [[A.dFrom - 2.2, -9.0], [A.dFrom - 2.5, -10.4], [A.dFrom - 2.1, -11.8]]) cart(wallX - d, z);

  // [草图] beyond the exit: the corner of another block (far east) and [简化] a row of blocks far to the south,
  // so the red paving does not run on to the horizon
  const FE = C.farEast;
  grid(frameAt(wallX - FE.d, FE.zFrom, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)), FE.zFrom - FE.zTo, FE.floors, 12, true);
  const FS = C.farSouth;
  grid(frameAt(wallX - FS.dTo, FS.z, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)), FS.dTo - FS.dFrom, FS.floors, 10, true);
  // [照片] a low hedge along the foot of the top block
  {
    const H = C.hedge;
    const hz = LW.z - H.off;
    const level = frameAt(0, 0, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1));
    fbox(level, wallX - H.dTo, wallX - H.dFrom, 0, H.h, hz - H.w / 2, hz + H.w / 2, hedge);
  }

  // square tree pits under the courtyard trees
  const flat = frameAt(0, 0, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1));
  for (const t of C.trees) {
    if (!t.pit) continue;
    const x = wallX - t.d, z = t.z;
    fbox(flat, x - 1.05, x + 1.05, 0, 0.03, z - 1.05, z + 1.05, soil);
    for (const s of [-1, 1]) {
      fbox(flat, x + s * 1.1 - 0.08, x + s * 1.1 + 0.08, 0, 0.06, z - 1.18, z + 1.18, curb);
      fbox(flat, x - 1.18, x + 1.18, 0, 0.06, z + s * 1.1 - 0.08, z + s * 1.1 + 0.08, curb);
    }
  }

  // ---------------------------------------------------------------- one mesh per material
  const flush = (into: THREE.Group, castShadow = true) => {
    for (const [m, parts] of batches) {
      const merged = mergeGeometries(parts)!;
      parts.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, m);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      into.add(mesh);
    }
    batches.clear();
  };
  flush(campus);

  // ---------------------------------------------------------------- 第四十六轮：the corridor side (+X)
  // seen through the high windows above the bookshelves: the same kinds of teaching blocks with the same
  // materials, facing the corridor (−X). Batched separately from the courtyard: one batch spanning both sides
  // of our building would never be frustum-culled, so each side is only drawn when one looks toward it.
  if (eastX !== undefined) {
    const E = C.east;
    // far away: one glass tone each instead of four (fewer materials = fewer draw calls on phones)
    glass.splice(1);
    corridorGlass.splice(1);
    const toward = new THREE.Vector3(-1, 0, 0);
    const along = new THREE.Vector3(0, 0, 1); // U × up = N (right-handed): (0,0,1) × (0,1,0) = (−1,0,0)
    const eg = frameAt(eastX + E.gallery.d, E.gallery.zFrom, along, toward);
    gallery(eg, E.gallery.zTo - E.gallery.zFrom, E.gallery.floors, whiteBand, 14);
    for (const b of E.grids) grid(frameAt(eastX + b.d, b.zFrom, along, toward), b.zTo - b.zFrom, b.floors, 14, true);
    const east = new THREE.Group();
    east.name = 'campus-corridor-side';
    campus.add(east);
    flush(east, false); // their shadows would only fall on the far side of the corridor: not cast
  }
  return campus;
}
