import * as THREE from 'three';
import { OUTER_WINDOWS } from '../config';

/** Daylight showing through curtains that hang in front of the glass (scaled by clouds, see daylight). */
export const CURTAIN_BACKLIGHT = { value: 0.24 };

/**
 * 长布帘（第九轮重做）。[照片] 灰米色、低饱和的粗糙布料；顶部打褶收紧挂在帘杆上，向下自然垂落到接近地面；
 * 褶皱宽窄、深浅不一；收拢得越紧褶皱越密越深，拉开时褶皱更舒展；下摆略微外张、底边有起伏。
 *
 * 一幅窗帘是一整块连续的网格（不是一排独立的直板）：
 *  - 沿宽度方向用随机宽度的褶段拼出一条平滑的“褶皱曲线”，每段一个凸起或凹陷；
 *  - 褶深随高度变化：顶部打褶处深而密，中段略浅，下摆因重力略外张；
 *  - 叠加低频的整体弯曲，让布面不是笔直的平面。
 * 局部坐标：布面在 XY 平面，X = 宽度方向，Y 向上（y = 0 为底边），+Z 朝向室内。
 */
export interface CurtainPanelOptions {
  /** 在帘杆处占据的宽度（米）——收拢越紧越窄 */
  width: number;
  /** 从挂点到底边的高度（米） */
  height: number;
  /** 布料展开后的实际宽度与 width 之比（越大越密） */
  fullness: number;
  /** 随机种子，保证每幅帘的褶皱都不同 */
  seed: number;
  /** 收拢的一侧：-1 = 左边（-X）贴墙收拢，+1 = 右边，0 = 均匀 */
  gatherSide?: -1 | 0 | 1;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth fold profile: crest / trough nodes at random spacing with random depth, joined by cosine
 * interpolation, so the cloth curves continuously (no creases between folds).
 */
function makeFoldProfile(count: number, rand: () => number) {
  const n = count + 1;
  const xs: number[] = [0];
  for (let i = 1; i < n; i++) xs.push(xs[i - 1] + 0.55 + rand() * 0.9);
  const total = xs[n - 1];
  for (let i = 0; i < n; i++) xs[i] /= total;
  const ys = xs.map((_, i) => (i % 2 === 0 ? 1 : -1) * (0.55 + rand() * 0.75));
  return (u: number) => {
    const t = Math.min(1, Math.max(0, u));
    let i = 0;
    while (i < n - 2 && t > xs[i + 1]) i++;
    const f = (t - xs[i]) / (xs[i + 1] - xs[i] || 1);
    const k = (1 - Math.cos(Math.PI * f)) / 2;
    return ys[i] * (1 - k) + ys[i + 1] * k;
  };
}

export function createCurtainGeometry(o: CurtainPanelOptions) {
  const rand = mulberry32(o.seed);
  const segU = 160;
  const segV = 60;
  const geo = new THREE.PlaneGeometry(1, 1, segU, segV);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  // number of folds grows with how much fabric is bunched into the width
  const fabricWidth = o.width * o.fullness;
  const folds = Math.max(5, Math.round(fabricWidth / 0.105) | 1);
  const profile = makeFoldProfile(folds, rand); // upper / middle part
  const lowProfile = makeFoldProfile(folds + 1 + Math.floor(rand() * 2), rand); // folds split and merge lower down
  const topProfile = makeFoldProfile(Math.round(folds * 1.3), rand); // pinch pleats at the heading
  const drift = (rand() - 0.5) * 0.06; // folds wander sideways as they fall
  const baseDepth = (0.028 + 0.034 / Math.max(0.6, o.width)) * Math.min(1.6, o.fullness / 1.8); // tighter = deeper
  const swayA = (rand() - 0.5) * 0.05; // low-frequency drape bends
  const swayB = (rand() - 0.5) * 0.03;
  const hemPhase = rand() * 10;
  const gather = o.gatherSide ?? 0;

  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i); // 0..1 across
    const v = uv.getY(i); // 0 = bottom, 1 = top
    const down = 1 - v; // 0 at the rod, 1 at the hem

    // folds are slightly denser on the gathered side
    let uu = u;
    if (gather !== 0) {
      const g = gather > 0 ? u : 1 - u;
      const warped = Math.pow(g, 1 - 0.25 * (1 - down * 0.5));
      uu = gather > 0 ? warped : 1 - warped;
    }
    // fold depth: deep, tight pinch pleats at the top that relax a little, then open out near the hem
    const topBlend = Math.exp(-down * 14); // only the top ~10 cm follow the pleat tape
    const depthScale = 1.15 - 0.25 * Math.min(1, down * 2.2) + 0.35 * Math.pow(down, 3);
    const ud = uu + drift * down + 0.012 * Math.sin(down * 6 + u * 9);
    const lowMix = THREE.MathUtils.smoothstep(down, 0.35, 0.95);
    const body = profile(ud) * (1 - lowMix) + lowProfile(ud) * lowMix;
    const fold = body * (1 - topBlend) + topProfile(uu) * 1.2 * topBlend;
    const z = fold * baseDepth * depthScale + Math.sin(down * Math.PI * 0.9 + u * 2) * swayA * down + Math.sin(down * 5 + u * 7) * swayB * down;

    // width: gathered at the rod, flaring slightly toward the hem
    const flare = 1 + 0.1 * Math.pow(down, 1.5);
    const x = (u - 0.5) * o.width * flare + (gather !== 0 ? -gather * 0.03 * Math.pow(down, 2) * (1 - Math.abs(u - 0.5) * 2) : 0);
    // hem: gently uneven bottom edge; the fabric hangs a little lower in the troughs
    const hem = down > 0.985 ? (Math.sin(u * 23 + hemPhase) * 0.008 + Math.sin(u * 7) * 0.006 - fold * 0.006) : 0;
    const y = v * o.height + hem;
    pos.setXYZ(i, x, y, z);

    // subtle large-scale tone variation (dust, fading) so panels never look stamped
    const tone = 0.96 + 0.04 * Math.sin(u * 4.1 + o.seed) * Math.sin(v * 3.3 + o.seed * 0.7) - 0.03 * topBlend;
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = tone;
    // texture coordinates in metres of flat fabric, so the weave keeps its real size
    uv.setXY(i, u * fabricWidth, v * o.height);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Low-saturation grey-beige woven fabric: fine weave texture, rough, soft sheen, opaque. */
export function createCurtainMaterial() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c2bdb3'; // [照片] grey-beige (第二十一轮：#c8bda8 偏奶油黄，照片 94 实测是更灰的米色)
  ctx.fillRect(0, 0, S, S);
  const rand = mulberry32(42);
  // plain weave: thin alternating warp/weft threads with slight irregularity
  for (let y = 0; y < S; y += 2) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,250,240' : '60,55,45'},${0.04 + rand() * 0.05})`;
    ctx.fillRect(0, y, S, 1);
  }
  for (let x = 0; x < S; x += 2) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,250,240' : '60,55,45'},${0.03 + rand() * 0.05})`;
    ctx.fillRect(x, 0, 1, S);
  }
  // slubs: occasional thicker thread segments
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '235,228,212' : '120,112,98'},0.18)`;
    ctx.fillRect(rand() * S, Math.floor(rand() * S / 2) * 2, 6 + rand() * 18, 1);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1 / 0.09, 1 / 0.09); // one texture tile = 9 cm of fabric (fine, not a visible pattern)
  map.anisotropy = 8;

  // the same weave as a bump map for tiny relief that breaks up highlights
  const bump = map.clone();
  bump.colorSpace = THREE.NoColorSpace;
  bump.needsUpdate = true;

  const mat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    map,
    vertexColors: true,
    roughness: 0.93,
    metalness: 0,
    bumpMap: bump,
    bumpScale: 0.25,
    sheen: 0.35, // soft brushed sheen at grazing angles, not a plastic highlight
    sheenColor: new THREE.Color('#d9d1c2'),
    sheenRoughness: 0.75,
    side: THREE.DoubleSide,
    // thin double-sided cloth: render only one side into the shadow map to avoid self-shadow blotches
    shadowSide: THREE.BackSide,
  });
  // Daylight through the cloth: where a panel hangs in front of the glass, the sunlit outside face shows
  // through as a soft, even glow on the room side (the fabric is not see-through; its weave just lets
  // some light pass). [估算] about a fifth of the cloth's own colour.
  const W = OUTER_WINDOWS;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWinZ = { value: new THREE.Vector3(...W.centersZ) };
    sh.uniforms.uWinHalf = { value: W.width / 2 };
    sh.uniforms.uWinY = { value: new THREE.Vector2(W.sill, W.head) };
    sh.uniforms.uBacklight = CURTAIN_BACKLIGHT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uWinZ; uniform float uWinHalf; uniform vec2 uWinY; varying float vGlass;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float dz = min(min(abs(wp.z - uWinZ.x), abs(wp.z - uWinZ.y)), abs(wp.z - uWinZ.z));
          float inZ = 1.0 - smoothstep(uWinHalf - 0.06, uWinHalf + 0.06, dz);
          float inY = smoothstep(uWinY.x - 0.08, uWinY.x + 0.08, wp.y) * (1.0 - smoothstep(uWinY.y - 0.08, uWinY.y + 0.08, wp.y));
          vGlass = inZ * inY;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBacklight; varying float vGlass;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uBacklight * vGlass;');
  };
  return mat;
}

/** Curtain hooks / gliders along the top edge (small dark beads under the rod). */
export function createCurtainHooks(width: number, count: number, mat: THREE.Material) {
  const geo = new THREE.SphereGeometry(0.008, 8, 6);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    m.makeTranslation((i / (count - 1) - 0.5) * width, 0, 0);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/**
 * A curtain panel that can be drawn: one geometry for the gathered (open) state with a morph target
 * for the spread-out (closed) state. The same amount of fabric is used in both, so the folds simply
 * relax and spread as the panel is pulled across. `anchor` keeps the wall-side (outer) edge fixed:
 * 'min' = outer edge at local x = 0 and the panel extends to +x, 'max' = extends to -x.
 */
export function createCurtainMorphGeometry(open: CurtainPanelOptions, closedWidth: number, anchor: 'min' | 'max') {
  const fabric = open.width * open.fullness;
  const g0 = createCurtainGeometry(open);
  const g1 = createCurtainGeometry({ ...open, width: closedWidth, fullness: fabric / closedWidth });
  const dir = anchor === 'min' ? 1 : -1;
  g0.translate((dir * open.width) / 2, 0, 0);
  g1.translate((dir * closedWidth) / 2, 0, 0);
  g0.morphAttributes.position = [g1.attributes.position as THREE.BufferAttribute];
  g0.morphAttributes.normal = [g1.attributes.normal as THREE.BufferAttribute];
  g1.dispose();
  g0.computeBoundingSphere();
  // the bounding volume must cover both states for frustum culling
  if (g0.boundingSphere) g0.boundingSphere.radius += Math.abs(closedWidth - open.width);
  return g0;
}
