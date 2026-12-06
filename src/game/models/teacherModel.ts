import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 老师（第三十九轮）。来源：用户提供的“黑色套装老师模型初版”(teacherModel.mjs, photo-study-v1) 的层级和尺寸，
 * 在此基础上重新整理：
 * - 躯干收窄、肩线下斜，手臂枢轴内移，去掉鼓起的“肩球”，袖子从身体侧面接出；肘部用略小于袖口的过渡段；
 * - 眼睛：上眼皮盖住眼白上缘、加睫毛线和下眼睑，虹膜加大、眼白降低亮度——减轻瞪眼；鼻头、嘴唇收小；
 * - 头发：头顶加高、侧面短、后脑收到发际，前额刘海向一侧梳，用起伏代替细沟槽；
 * - 颜色：用顶点色区分部位（脸颊略红、下颌略暗、衣服接缝），每个刚性部位合并成 1–2 个网格；
 * - 衣服哑光（粗糙度 0.9），黑色夹克用深炭灰而不是纯黑，在教室灯光下仍能看出体积。
 * 这是简化的游戏角色：分段刚性关节，没有蒙皮，也不是照片级真人模型。
 * 单位米；脚底 y = 0；正面朝 −Z。
 */

export interface TeacherArm {
  g: THREE.Group; // shoulder pivot
  fore: THREE.Group; // elbow pivot (rotation.x bends the elbow)
  hand: THREE.Group;
}
export interface TeacherModel {
  root: THREE.Group;
  head: THREE.Group;
  hips: THREE.Group;
  right: TeacherArm;
  left: TeacherArm;
  legs: { leg: THREE.Group; knee: THREE.Group; foot: THREE.Group }[];
  chalk: THREE.Mesh;
  /** chalk tip in the right forearm's local space (for reaching the board) */
  chalkTip: THREE.Vector3;
  /** upper-arm length (shoulder pivot → elbow pivot) */
  upperLen: number;
  /** foot contact points in root space (left, right) */
  feet: [THREE.Vector3, THREE.Vector3];
}

/** sRGB hex colours of the parts (centralised for tuning under the classroom lights) */
export const TEACHER_COLORS = {
  jacket: '#69686a', // [照片] 黑色夹克。游戏的色调映射会压暗很深的颜色，所以反照率取深炭灰（约 0.14），画面上读作黑色而不是一片死黑
  jacketFold: '#5d5c5f',
  seam: '#6e7176',
  cuff: '#59585b',
  zip: '#8a8f93',
  trousers: '#5c5c62', // 深色长裤（同上，反照率约 0.11）
  trouserSeam: '#66666d',
  shoe: '#46494f',
  sole: '#b9b8b1',
  lace: '#4b5158',
  skin: '#d9b4a0',
  skinShade: '#c49c88',
  cheek: '#d6a495',
  lip: '#c08d80',
  earInner: '#b9897a',
  hair: '#2a2a2b',
  hairSheen: '#3c3c3e',
  brow: '#26221f',
  lash: '#1b1715',
  sclera: '#cdc3b6',
  iris: '#3a2d25',
  pupil: '#141414',
  frame: '#c6c4be', // [照片] 眼镜下框：细的浅色金属
  frameTop: '#8e9296', // [照片] 眼镜上框（眉框）：较粗的透明灰色
  lipLine: '#8f6559',
  stubble: '#a8917f', // [照片] 上唇淡淡的胡茬
  hairSide: '#3a3633', // 两侧和后面剃短，透出一点头皮
  chalk: '#efeadb',
};

type V3 = [number, number, number];
/** skull / face contour: [y, rx, rz, cx, cz] in the head's space (jaw → cheekbones → temples → crown) */
const HEAD_RINGS: number[][] = [
  // [照片] 圆脸：脸颊饱满、下半张脸较宽、下巴短而圆
  // the lower rings sit forward: behind the jaw the head narrows into the neck instead of bulging
  [0.048, 0.03, 0.024, 0, -0.03],
  [0.056, 0.051, 0.042, 0, -0.026],
  [0.07, 0.071, 0.054, 0, -0.019],
  [0.09, 0.084, 0.064, 0, -0.011],
  [0.112, 0.089, 0.072, 0, -0.004],
  [0.135, 0.09, 0.078, 0, 0.002],
  [0.158, 0.088, 0.08, 0, 0.003],
  [0.18, 0.086, 0.081, 0, 0.005],
  [0.2, 0.084, 0.08, 0, 0.007],
  [0.222, 0.08, 0.076, 0, 0.009],
  [0.243, 0.071, 0.066, 0, 0.011],
  [0.26, 0.054, 0.05, 0, 0.012],
  [0.272, 0.027, 0.025, 0, 0.012],
  [0.276, 0.002, 0.002, 0, 0.012],
];
const C = (hex: string) => new THREE.Color(hex);

class Bin {
  matte: THREE.BufferGeometry[] = [];
  gloss: THREE.BufferGeometry[] = [];
}

export function buildTeacherModel(): TeacherModel {
  const K = TEACHER_COLORS;
  const root = new THREE.Group();
  root.name = 'teacher';
  const bins = new Map<THREE.Group, Bin>();
  const binOf = (g: THREE.Group) => {
    let b = bins.get(g);
    if (!b) bins.set(g, (b = new Bin()));
    return b;
  };
  const tmpM = new THREE.Matrix4();
  /** add a geometry (in `g`'s space) with a flat colour or a per-vertex colour function */
  const add = (g: THREE.Group, geo: THREE.BufferGeometry, color: string | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color), opts: { pos?: V3; scale?: V3; rot?: V3; gloss?: boolean } = {}) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(opts.rot ?? [0, 0, 0])));
    tmpM.compose(new THREE.Vector3(...(opts.pos ?? [0, 0, 0])), q, new THREE.Vector3(...(opts.scale ?? [1, 1, 1])));
    let x = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal') x.deleteAttribute(k);
    if (!x.attributes.normal) x.computeVertexNormals();
    x.applyMatrix4(tmpM);
    const pos = x.attributes.position;
    const nor = x.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    const flat = typeof color === 'string' ? C(color) : null;
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const c = flat ?? (color as (p: THREE.Vector3, n: THREE.Vector3) => THREE.Color)(p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nor, i));
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    x.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (opts.gloss ? binOf(g).gloss : binOf(g).matte).push(x);
    if (x !== geo) geo.dispose();
  };
  const sphere = (w = 16, h = 10) => new THREE.SphereGeometry(1, w, h);
  const ell = (g: THREE.Group, pos: V3, scale: V3, color: Parameters<typeof add>[2], o: { rot?: V3; gloss?: boolean; w?: number; h?: number } = {}) =>
    add(g, sphere(o.w ?? 16, o.h ?? 10), color, { pos, scale, rot: o.rot, gloss: o.gloss });
  const tube = (g: THREE.Group, pts: V3[], r: number, color: string, seg = 16, radial = 5, closed = false, gloss = false) =>
    add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, 'centripetal'), seg, r, radial, closed), color, { gloss });
  /** elliptical loft along y with caps; rings: [y, rx, rz, cx?, cz?]; `folds` adds soft cloth ripples */
  const loft = (g: THREE.Group, rings: number[][], color: Parameters<typeof add>[2], segs = 28, folds = 0) => {
    if (rings[0][0] > rings[rings.length - 1][0]) rings = [...rings].reverse();
    const P: number[] = [];
    const I: number[] = [];
    for (let j = 0; j < rings.length; j++) {
      const [y, rx, rz, cx = 0, cz = 0] = rings[j];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const f = 1 + folds * Math.sin(a * 5 + j * 1.3) * Math.sin((Math.PI * j) / (rings.length - 1));
        P.push(cx + rx * Math.cos(a) * f, y, cz + rz * Math.sin(a) * f);
      }
    }
    for (let j = 0; j < rings.length - 1; j++)
      for (let i = 0; i < segs; i++) {
        const a = j * segs + i;
        const b = j * segs + ((i + 1) % segs);
        I.push(a, a + segs, b, b, a + segs, b + segs);
      }
    const r0 = rings[0];
    const r1 = rings[rings.length - 1];
    const bot = P.length / 3;
    P.push(r0[3] ?? 0, r0[0], r0[4] ?? 0);
    const top = P.length / 3;
    P.push(r1[3] ?? 0, r1[0], r1[4] ?? 0);
    const off = (rings.length - 1) * segs;
    for (let i = 0; i < segs; i++) {
      I.push(bot, i, (i + 1) % segs);
      I.push(top, off + ((i + 1) % segs), off + i);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setIndex(I);
    geo.computeVertexNormals(); // smooth (indexed) normals before un-indexing
    add(g, geo, color);
  };
  const group = (name: string, parent: THREE.Object3D, p: V3) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(...p);
    parent.add(g);
    return g;
  };

  // ------------------------------------------------------------------ torso (jacket)
  const hips = group('hips', root, [0, 0.89, 0]);
  const jacketCol = (p: THREE.Vector3) => {
    // a little darker under the chest and toward the hem (soft folds read as tone, not as geometry)
    const c = C(K.jacket);
    const d = 0.06 * Math.max(0, Math.sin(p.y * 38 + Math.atan2(p.z, p.x) * 3)) * (p.y < 0.2 ? 1 : 0.4);
    return c.lerp(C(K.jacketFold), d * 6);
  };
  loft(
    hips,
    [
      [0, 0.168, 0.112],
      [0.03, 0.172, 0.116],
      [0.12, 0.17, 0.117],
      [0.22, 0.172, 0.12],
      [0.32, 0.18, 0.125],
      [0.4, 0.188, 0.123],
      [0.46, 0.194, 0.114],
      [0.5, 0.19, 0.101],
      [0.522, 0.172, 0.093],
      [0.545, 0.136, 0.081],
      [0.565, 0.1, 0.071],
      [0.58, 0.08, 0.066],
    ],
    jacketCol,
    36,
    0.008,
  );
  loft(hips, [[-0.004, 0.169, 0.113], [0.03, 0.174, 0.118]], K.cuff, 36); // ribbed hem
  loft(hips, [[0.54, 0.084, 0.074, 0, 0.002], [0.58, 0.076, 0.068, 0, 0.004], [0.61, 0.068, 0.062, 0, 0.006], [0.625, 0.066, 0.058, 0, 0.012]], K.jacket, 28); // stand collar, a little higher at the back
  tube(hips, [[0, 0.03, -0.119], [0, 0.2, -0.121], [0, 0.36, -0.128], [0, 0.47, -0.116], [0, 0.56, -0.081]], 0.002, K.zip, 20, 4);
  add(hips, new THREE.BoxGeometry(0.006, 0.016, 0.003), K.zip, { pos: [0, 0.48, -0.118] });
  for (const s of [-1, 1]) {
    tube(hips, [[s * 0.07, 0.535, -0.086], [s * 0.13, 0.51, -0.09], [s * 0.178, 0.48, -0.07]], 0.0014, K.seam, 10, 4); // yoke seam
    tube(hips, [[s * 0.085, 0.07, -0.113], [s * 0.115, 0.15, -0.115], [s * 0.13, 0.19, -0.1]], 0.0022, K.seam, 10, 4); // pocket welt
    tube(hips, [[s * 0.17, 0.04, 0], [s * 0.18, 0.22, 0.004], [s * 0.19, 0.42, 0.004]], 0.0012, K.seam, 10, 4); // side seam
  }

  // ------------------------------------------------------------------ head
  // 第三十九轮：按用户提供的三张照片调整（只参考脸和发型，衣服仍是黑色夹克）。简化卡通，不是肖像。
  const head = group('head', root, [0, 1.485, 0]);
  const skin = C(K.skin);
  const faceCol = (p: THREE.Vector3, n: THREE.Vector3) => {
    const c = skin.clone();
    // cheeks a touch warmer
    for (const s of [-1, 1]) {
      const d = Math.hypot(p.x - s * 0.05, p.y - 0.12, (p.z + 0.06) * 0.8);
      c.lerp(C(K.cheek), 0.4 * Math.max(0, 1 - d / 0.034));
    }
    // a light moustache shadow above the upper lip
    if (p.z < -0.062) {
      const m = Math.max(0, 1 - Math.abs(p.x) / 0.024) * THREE.MathUtils.smoothstep(p.y, 0.104, 0.109) * (1 - THREE.MathUtils.smoothstep(p.y, 0.115, 0.122));
      c.lerp(C(K.stubble), 0.55 * m);
    }
    // jaw underside, neck and the back of the head slightly darker (stops a plastic, evenly lit look)
    const under = THREE.MathUtils.smoothstep(-n.y, 0.2, 0.9);
    c.lerp(C(K.skinShade), 0.5 * under);
    // eye sockets: a hint of shade
    for (const s of [-1, 1]) {
      const d = Math.hypot(p.x - s * 0.037, p.y - 0.158, (p.z + 0.07) * 0.7);
      c.lerp(C(K.skinShade), 0.3 * Math.max(0, 1 - d / 0.024));
    }
    return c;
  };
  loft(head, [[-0.03, 0.054, 0.05, 0, 0.004], [0.02, 0.052, 0.049, 0, 0.004], [0.07, 0.056, 0.052, 0, 0.0]], faceCol, 24); // neck (a little thicker)
  loft(head, HEAD_RINGS, faceCol, 40);
  for (const s of [-1, 1]) {
    // ears: slightly larger and standing out a little
    ell(head, [s * 0.085, 0.145, 0.012], [0.012, 0.029, 0.018], faceCol, { rot: [0, s * -0.5, 0] });
    ell(head, [s * 0.093, 0.145, 0.01], [0.004, 0.017, 0.01], K.earInner, { rot: [0, s * -0.5, 0] });
    // eyes: narrow and relaxed, the upper lid covering the top of the eye
    const ex = s * 0.036;
    ell(head, [ex, 0.158, -0.0705], [0.0135, 0.0056, 0.0056], K.sclera, { gloss: true, w: 14, h: 8 });
    ell(head, [ex - s * 0.001, 0.1575, -0.0752], [0.0052, 0.0052, 0.0015], K.iris, { gloss: true, w: 12, h: 8 });
    ell(head, [ex - s * 0.001, 0.1575, -0.0763], [0.0023, 0.0023, 0.0007], K.pupil, { gloss: true, w: 10, h: 6 });
    ell(head, [ex, 0.1636, -0.0698], [0.0152, 0.0058, 0.0072], faceCol, { w: 14, h: 8 });
    tube(head, [[ex - s * 0.0142, 0.1592, -0.0715], [ex - s * 0.004, 0.1612, -0.0768], [ex + s * 0.008, 0.161, -0.0762], [ex + s * 0.0148, 0.1592, -0.071]], 0.0009, K.lash, 12, 4);
    tube(head, [[ex - s * 0.012, 0.1547, -0.0722], [ex, 0.1534, -0.0758], [ex + s * 0.012, 0.1547, -0.0722]], 0.0014, K.skin, 10, 4);
    // brows: straight, medium thick, rising slightly toward the outer end
    tube(head, [[s * 0.013, 0.1772, -0.0785], [s * 0.034, 0.1802, -0.0792], [s * 0.057, 0.1818, -0.0715]], 0.0029, K.brow, 12, 5);
  }
  // nose: straight bridge, a rounded tip and fairly broad wings
  ell(head, [0, 0.146, -0.0795], [0.009, 0.025, 0.011], faceCol);
  ell(head, [0, 0.1298, -0.0855], [0.0108, 0.0078, 0.0078], faceCol);
  for (const s of [-1, 1]) ell(head, [s * 0.0118, 0.1268, -0.0808], [0.0068, 0.0052, 0.0062], faceCol);
  // mouth: full lips (the lower one fuller), closed
  ell(head, [0, 0.1032, -0.0726], [0.0172, 0.0042, 0.0052], K.lip, { w: 16, h: 8 });
  ell(head, [0, 0.0955, -0.0716], [0.0158, 0.0054, 0.0056], K.lip, { w: 16, h: 8 });
  tube(head, [[-0.0175, 0.0998, -0.0722], [-0.008, 0.0992, -0.0772], [0, 0.0994, -0.078], [0.008, 0.0992, -0.0772], [0.0175, 0.0998, -0.0722]], 0.0009, K.lipLine, 16, 4);
  // glasses: browline frames — a thicker translucent grey top bar, a thin light metal lower rim
  const lens = (s: number, from: number, to: number): V3[] => {
    const arr: V3[] = [];
    const cx = s * 0.0385;
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const a = from + ((to - from) * i) / N;
      const x = cx + 0.0295 * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.35);
      const y = 0.158 + 0.0165 * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.45);
      arr.push([x, y, -0.088 + 0.014 * Math.pow(Math.abs(x) / 0.075, 2)]);
    }
    return arr;
  };
  for (const s of [-1, 1]) {
    tube(head, lens(s, Math.PI + 0.05, 2 * Math.PI - 0.05), 0.0009, K.frame, 36, 4, false, true); // lower rim
    tube(head, lens(s, 0.12, Math.PI - 0.12), 0.0026, K.frameTop, 30, 6, false, true); // brow bar
    tube(head, [[s * 0.066, 0.168, -0.077], [s * 0.084, 0.168, -0.046], [s * 0.09, 0.165, 0.006], [s * 0.087, 0.152, 0.02]], 0.0014, K.frameTop, 14, 4, false, true);
    ell(head, [s * 0.0105, 0.1505, -0.0838], [0.0026, 0.004, 0.0018], K.frame, { gloss: true, w: 8, h: 6 }); // nose pad
  }
  tube(head, [[-0.0105, 0.165, -0.0872], [0, 0.1668, -0.0885], [0.0105, 0.165, -0.0872]], 0.0011, K.frame, 8, 4, false, true);
  // hair: very short at the sides and back, fuller on top; the front brushed up and back with a slight
  // side sweep; temples a little receded. Built on the skull so it never floats or leaves gaps.
  {
    const ringsY = HEAD_RINGS;
    const headAt = (y: number) => {
      for (let k = 0; k < ringsY.length - 1; k++) {
        const [y0, rx0, rz0, , cz0] = ringsY[k];
        const [y1, rx1, rz1, , cz1] = ringsY[k + 1];
        if (y >= y0 && y <= y1) {
          const t = (y - y0) / (y1 - y0);
          return [rx0 + (rx1 - rx0) * t, rz0 + (rz1 - rz0) * t, (cz0 ?? 0) + ((cz1 ?? 0) - (cz0 ?? 0)) * t];
        }
      }
      return null;
    };
    const centre = new THREE.Vector3(0, 0.176, 0.01);
    const skull = (dir: THREE.Vector3) => {
      let lo = 0.02;
      let hi = 0.16;
      for (let i = 0; i < 24; i++) {
        const t = (lo + hi) / 2;
        const p = centre.clone().addScaledVector(dir, t);
        const e = headAt(p.y);
        const inside = e ? (p.x / e[0]) ** 2 + ((p.z - e[2]) / e[1]) ** 2 <= 1 : false;
        if (inside) lo = t;
        else hi = t;
      }
      return lo;
    };
    const P: number[] = [];
    const I: number[] = [];
    const cols: THREE.Color[] = [];
    const HS = 64;
    const HV = 18;
    const hair = C(K.hair);
    const sheen = C(K.hairSheen);
    const sideC = C(K.hairSide);
    const dir = new THREE.Vector3();
    for (let j = 0; j <= HV; j++)
      for (let i = 0; i <= HS; i++) {
        const a = (i / HS) * Math.PI * 2; // sin(a) = −1: the face side (−z)
        const sa = Math.sin(a);
        const front = Math.max(0, -sa);
        // hairline (polar angle from the crown): forehead ≈ 1.04, above the ears ≈ 1.6, nape ≈ 2.45
        let maxPhi = sa < 0 ? 1.6 - 0.56 * Math.pow(front, 1.3) : 1.6 + 0.85 * Math.pow(sa, 1.4);
        maxPhi -= 0.15 * Math.exp(-((Math.abs(a - 1.5 * Math.PI) - 0.62) ** 2) / 0.03); // receding temples (M shape)
        const v = j / HV;
        const phi = 0.02 + (maxPhi - 0.02) * v;
        const sweep = 0.08 * front * v * v; // brushed toward +x at the front
        dir.set(Math.sin(phi) * Math.cos(a - sweep), Math.cos(phi), Math.sin(phi) * Math.sin(a - sweep)).normalize();
        // the top: longer hair standing up; strongest toward the front (brushed up), the sides cropped close
        const topness = 1 - THREE.MathUtils.smoothstep(phi, 0.55 + 0.25 * front, 1.25 + 0.4 * front);
        const crop = THREE.MathUtils.smoothstep(phi, 1.05, 1.4) * (1 - front * 0.8);
        let thick = 0.0045 + 0.018 * topness * (0.7 + 0.5 * front) - 0.0015 * crop;
        // the front edge keeps some height (brushed up), other edges taper into the hairline
        const edge = THREE.MathUtils.smoothstep(v, 0.82, 1);
        thick *= 1 - edge * (0.75 - 0.6 * front);
        const tuft = (0.0026 * Math.sin(a * 9 + phi * 5) + 0.0016 * Math.sin(a * 17 - phi * 9)) * topness;
        const r = skull(dir) + 0.0012 + Math.max(0.0008, thick + tuft);
        P.push(centre.x + dir.x * r, centre.y + dir.y * r, centre.z + dir.z * r);
        const sh = 0.5 + 0.5 * Math.sin(a * 9 + phi * 5);
        cols.push(hair.clone().lerp(sheen, sh * topness).lerp(sideC, 0.6 * crop * (1 - topness)));
      }
    for (let j = 0; j < HV; j++)
      for (let i = 0; i < HS; i++) {
        const q = j * (HS + 1) + i;
        const c = q + HS + 1;
        I.push(q, q + 1, c, q + 1, c + 1, c);
      }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    hg.setIndex(I);
    hg.computeVertexNormals();
    let vi = 0;
    add(head, hg, () => cols[hg.index!.array[vi++]]);
    for (const s of [-1, 1]) ell(head, [s * 0.08, 0.165, 0.004], [0.006, 0.016, 0.012], K.hairSide); // short sideburns
  }

  // ------------------------------------------------------------------ legs
  const legs: TeacherModel['legs'] = [];
  for (const s of [-1, 1]) {
    const leg = group(s < 0 ? 'leg_L' : 'leg_R', root, [s * 0.088, 0.91, 0.006]);
    loft(leg, [[0.03, 0.084, 0.086], [-0.06, 0.084, 0.087], [-0.16, 0.076, 0.079], [-0.29, 0.064, 0.067], [-0.41, 0.057, 0.06]], K.trousers, 24, 0.012);
    tube(leg, [[s * 0.072, -0.06, 0], [s * 0.066, -0.18, 0], [s * 0.055, -0.36, 0]], 0.0012, K.trouserSeam, 8, 4);
    const knee = group(s < 0 ? 'knee_L' : 'knee_R', leg, [0, -0.39, 0]);
    ell(knee, [0, 0, 0.002], [0.056, 0.06, 0.058], K.trousers);
    loft(knee, [[0.03, 0.057, 0.059], [-0.06, 0.059, 0.062], [-0.17, 0.055, 0.058], [-0.29, 0.05, 0.053], [-0.37, 0.049, 0.05], [-0.41, 0.052, 0.051], [-0.423, 0.054, 0.053]], K.trousers, 24, 0.012);
    for (let k = 0; k < 2; k++) tube(knee, [[-0.035, -0.335 - k * 0.02, -0.03], [0, -0.343 - k * 0.02, -0.052], [0.036, -0.335 - k * 0.02, -0.03]], 0.0016, K.trouserSeam, 8, 4);
    const foot = group(s < 0 ? 'foot_L' : 'foot_R', knee, [0, -0.417, -0.024]); // sole bottom at y ≈ 0 (the study floated 1.4 cm)
    ell(foot, [0, -0.083, -0.035], [0.058, 0.019, 0.138], K.sole);
    ell(foot, [0, -0.052, -0.03], [0.054, 0.04, 0.13], K.shoe);
    ell(foot, [0, -0.028, -0.04], [0.033, 0.018, 0.06], K.shoe);
    for (let k = 0; k < 4; k++) tube(foot, [[-0.026, -0.009 - k * 0.003, -0.03 - k * 0.014], [0, -0.006 - k * 0.003, -0.037 - k * 0.014], [0.026, -0.009 - k * 0.003, -0.03 - k * 0.014]], 0.0015, K.lace, 6, 4);
    legs.push({ leg, knee, foot });
  }

  // ------------------------------------------------------------------ arms
  const UPPER = 0.285;
  const arm = (s: number): TeacherArm => {
    // pivot moved in (0.242 → 0.19) and down; the sleeve grows out of the jacket's side, no shoulder ball
    const g = group(s > 0 ? 'arm_R' : 'arm_L', root, [s * 0.19, 1.395, 0.0]);
    ell(g, [s * 0.006, -0.03, 0], [0.054, 0.046, 0.06], K.jacket); // deltoid under the cloth: below the shoulder line
    loft(g, [[0.012, 0.048, 0.054], [-0.03, 0.057, 0.061], [-0.1, 0.055, 0.059], [-0.19, 0.05, 0.054], [-0.27, 0.046, 0.05], [-0.3, 0.045, 0.048]], K.jacket, 24, 0.016);
    tube(g, [[s * 0.056, -0.04, 0], [s * 0.056, -0.15, 0], [s * 0.046, -0.27, 0]], 0.0012, K.seam, 8, 4);
    const fore = group(s > 0 ? 'forearm_R' : 'forearm_L', g, [0, -UPPER, 0]);
    ell(fore, [0, 0, 0.003], [0.044, 0.046, 0.048], K.jacket); // elbow, smaller than the sleeve ends
    loft(fore, [[0.035, 0.043, 0.046], [-0.04, 0.047, 0.05], [-0.14, 0.042, 0.046], [-0.22, 0.036, 0.04], [-0.25, 0.035, 0.038]], K.jacket, 22, 0.014);
    loft(fore, [[-0.248, 0.035, 0.038], [-0.27, 0.033, 0.035], [-0.28, 0.031, 0.033]], K.cuff, 20); // knit cuff
    for (let k = 0; k < 2; k++) tube(fore, [[-0.034, -0.17 - k * 0.025, -0.01], [0, -0.18 - k * 0.024, -0.042], [0.033, -0.17 - k * 0.025, -0.01]], 0.0011, K.jacketFold, 8, 4);
    const hand = group(s > 0 ? 'hand_R' : 'hand_L', fore, [0, -0.282, 0]);
    ell(hand, [0, -0.006, 0], [0.025, 0.022, 0.022], faceCol);
    ell(hand, [0, -0.038, 0.002], [0.032, 0.04, 0.018], faceCol);
    for (let f = 0; f < 4; f++) {
      const x = (f - 1.5) * 0.0145;
      const len = [0.04, 0.047, 0.044, 0.034][f];
      const curl = s > 0 ? 0.9 : 0.3; // the right hand holds chalk
      const q = new THREE.Euler(curl, 0, 0);
      const base = new THREE.Vector3(x, -0.07, 0.004);
      const d = new THREE.Vector3(0, -1, 0).applyEuler(q);
      ell(hand, base.clone().addScaledVector(d, len * 0.3).toArray() as V3, [0.0078, len * 0.32, 0.0085], faceCol, { rot: [curl, 0, 0], w: 8, h: 6 });
      const d2 = new THREE.Vector3(0, -1, 0).applyEuler(new THREE.Euler(curl * 1.8, 0, 0));
      ell(hand, base.clone().addScaledVector(d, len * 0.6).addScaledVector(d2, len * 0.25).toArray() as V3, [0.0072, len * 0.26, 0.0078], faceCol, { rot: [curl * 1.8, 0, 0], w: 8, h: 6 });
    }
    ell(hand, [-s * 0.028, -0.04, 0.014], [0.011, 0.024, 0.011], faceCol, { rot: [0.5, 0, -s * 0.5], w: 8, h: 6 }); // thumb (palm side)
    return { g, fore, hand };
  };
  const right = arm(1);
  const left = arm(-1);

  // chalk: held between thumb and fingers on the palm side, pointing past the fingertips
  const chalkDir = new THREE.Vector3(0, -0.75, 0.66).normalize();
  const chalkCentre = new THREE.Vector3(0, -0.345, 0.03);
  const chalkLen = 0.058;
  const chalk = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, chalkLen, 8), new THREE.MeshStandardMaterial({ color: K.chalk, roughness: 0.98 }));
  chalk.name = 'chalk';
  chalk.position.copy(chalkCentre);
  chalk.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), chalkDir);
  chalk.castShadow = true;
  right.fore.add(chalk);
  const chalkTip = chalkCentre.clone().addScaledVector(chalkDir, chalkLen / 2);

  // ------------------------------------------------------------------ merge per rigid part
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  matte.name = 'teacher-matte';
  const gloss = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 });
  gloss.name = 'teacher-gloss';
  for (const [g, b] of bins) {
    for (const [list, mat] of [
      [b.matte, matte],
      [b.gloss, gloss],
    ] as const) {
      if (!list.length) continue;
      const geo = mergeGeometries(list, false)!;
      list.forEach((x) => x.dispose());
      const m = new THREE.Mesh(geo, mat);
      m.name = `${g.name}_${mat.name}`;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
  }
  const feet: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(-0.088, 0, -0.05), new THREE.Vector3(0.088, 0, -0.05)];
  root.updateMatrixWorld(true);
  return { root, head, hips, right, left, legs, chalk, chalkTip, upperLen: UPPER, feet };
}
