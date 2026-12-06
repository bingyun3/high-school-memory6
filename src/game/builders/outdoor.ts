import * as THREE from 'three';
import { buildCampusCourtyard } from './campusCourtyard';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type SnowMode, createSnowfall } from './snowfall';
import { type CloudLook, createCloudSky, sunThroughAir } from './cloudSky';
import { CORRIDOR, COURTYARD, OUTER_WINDOWS, ROOM, WALLS } from '../config';

/**
 * Continuous seasonal courtyard. Updated against seven November videos supplied 2026-11-23:
 * ground-level pans establish grey/white elevations, red screens and square tree pits;
 * classroom-level pans establish near foliage and the service-block occlusion.
 * Video 8946 remains the winter weather reference. Dimensions and unobserved extensions
 * are estimates, not survey measurements. Exterior ground is estimated 8 m below class.
 */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * Sky light on outdoor surfaces (第二十轮: 0.62 → 0.46). Linear luminance of the opposite facade's shaded parapet
 * relative to the sky next to it, in the fixed sample shot: 0.22 at 0.62, 0.17 at 0.46; the autumn video (e7ab,
 * same facade, same side of the day) measures 0.17. (The overcast winter video measures 0.44: a flat grey sky.)
 * The sky dome itself is unchanged.
 */
const OUTDOOR_SKY_LIGHT = 0.46;
/** Light bounced up from the courtyard floor in the outdoor environment (see setSeason) [估算] */
const GROUND_BOUNCE = '#6e5048';
const GROUND_Y = -COURTYARD.groundBelowClass; // [用户] 教室在二楼
const WALL_OUT = ROOM.xMin - WALLS.exteriorThickness; // outer face of the window wall
/** tree limbs and leaves stay at least this far out from the wall (sway included) */
const WALL_LIMIT = WALL_OUT - 0.45;

// ------------------------------------------------------------------------------------- helpers
let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a: number, b: number) => a + (b - a) * rand();

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Outdoor materials: lit by the outdoor sky (own env map), hazed by distance, not by the indoor GI. */
function outdoorMat(p: THREE.MeshStandardMaterialParameters) {
  const m = new THREE.MeshStandardMaterial(p);
  m.userData.gi = true; // skip the classroom irradiance volume
  m.userData.outdoor = true;
  return m;
}



// ------------------------------------------------------------------------------------- textures
function redGroundTexture() {
  return canvasTex(1024, 1024, (g) => {
    // 第四十九轮 [照片 / 视频 665b] 院子的红色塑胶地面：偏暗、带一点紫调的砖红（阴天照片里约 #9a3e3a，晴天下午不能发粉）。
    // 原来的 #8c3530 在下午阳光和曝光下显得像粉红；底色再压暗，颗粒更细、更多，深浅交错。
    g.fillStyle = '#521815';
    g.fillRect(0, 0, 1024, 1024);
    // soft mottling a few metres across (worn / newer patches), drawn wrapped so the tile has no seam
    const blot = (x: number, y: number, r: number, c: string) => {
      for (const ox of [-1024, 0, 1024])
        for (const oy of [-1024, 0, 1024]) {
          const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          gr.addColorStop(0, c);
          gr.addColorStop(1, c.replace(/[\d.]+\)$/, '0)'));
          g.fillStyle = gr;
          g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        }
    };
    for (let i = 0; i < 22; i++) blot(rand() * 1024, rand() * 1024, rr(80, 260), rand() < 0.5 ? 'rgba(70,26,24,0.25)' : 'rgba(112,50,42,0.16)');
    // EPDM granules: dark, mid and a few pale grains (the pale ones read as dust in the photo)
    for (let i = 0; i < 60000; i++) {
      const v = rand();
      const c = v < 0.45 ? 'rgba(64,20,18,0.55)' : v < 0.9 ? 'rgba(118,40,34,0.5)' : v < 0.97 ? 'rgba(140,82,72,0.4)' : 'rgba(48,32,30,0.6)';
      g.fillStyle = c;
      const s = rand() < 0.8 ? 1.5 : 2.5;
      g.fillRect(rand() * 1024, rand() * 1024, s, s);
    }
  });
}

/**
 * 第四十九轮：院子地面上一张不重复的大图（覆盖 120 × 120 m，与落叶层同一位置）。
 * [推断] 墙脚、树池边、裙房脚下颜色更深（接地阴影 / 积灰）；大块的轻微深浅变化让地面不像同一块贴图反复平铺。
 * 用乘法混合叠在地面上，所以只会变暗，不改变受光。
 */
const PLAN = { size: 120, px: 1024 };
function planCanvas(cx: number, draw: (g: CanvasRenderingContext2D, toPx: (x: number, z: number) => [number, number], m: number) => void, srgb: boolean, fill: string) {
  return canvasTex(
    PLAN.px,
    PLAN.px,
    (g) => {
      g.fillStyle = fill;
      g.fillRect(0, 0, PLAN.px, PLAN.px);
      const k = PLAN.px / PLAN.size;
      // plane rotated −90° about X: canvas top row is z = −size/2, left column is x = cx − size/2
      draw(g, (x, z) => [(x - cx + PLAN.size / 2) * k, (z + PLAN.size / 2) * k], k);
    },
    srgb,
  );
}
/** a soft band along a wall: from (x0,z0) to (x1,z1), darkening toward the side given by (nx, nz) */
function wallBand(g: CanvasRenderingContext2D, toPx: (x: number, z: number) => [number, number], m: number, x0: number, z0: number, x1: number, z1: number, nx: number, nz: number, width: number, a: number, col = '0,0,0') {
  const [p0x, p0y] = toPx(x0, z0);
  const [p1x, p1y] = toPx(x1, z1);
  const w = width * m;
  const gr = g.createLinearGradient(p0x, p0y, p0x + nx * w, p0y + nz * w);
  gr.addColorStop(0, `rgba(${col},${a})`);
  gr.addColorStop(0.35, `rgba(${col},${a * 0.45})`);
  gr.addColorStop(1, `rgba(${col},0)`);
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(p0x, p0y);
  g.lineTo(p1x, p1y);
  g.lineTo(p1x + nx * w, p1y + nz * w);
  g.lineTo(p0x + nx * w, p0y + nz * w);
  g.closePath();
  g.fill();
}

/** Fallen leaves on the paving (autumn): small yellow / brown specks, scattered. Colour comes from the map. */
function leafLitterTexture() {
  return canvasTex(512, 512, (g) => {
    g.clearRect(0, 0, 512, 512);
    const cols = ['#d6ad35', '#c99a2c', '#8a5b38', '#b48a3a', '#e0c25a'];
    for (let i = 0; i < 1500; i++) {
      g.save();
      g.translate(rand() * 512, rand() * 512);
      g.rotate(rand() * Math.PI);
      g.fillStyle = cols[Math.floor(rand() * cols.length)];
      g.beginPath();
      g.ellipse(0, 0, 1.6 + rand() * 1.6, 3 + rand() * 2.5, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });
}

function snowPatchTexture() {
  return canvasTex(
    512,
    512,
    (g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, 512, 512);
      // thin, broken dusting: snow lies in the texture of the ground, not a white sheet
      for (let i = 0; i < 2600; i++) {
        const x = rand() * 512;
        const y = rand() * 512;
        const r = rr(2, 16);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const a = rr(0.15, 0.55);
        gr.addColorStop(0, `rgba(255,255,255,${a})`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    false,
  );
}



/** A façade with storeys of windows; `bays` describes each bay's window style. */
function facadeTexture(opts: { w: number; h: number; floors: number; bays: number; wall: string; frame: string; glass: string[]; panel?: string; seed: number }) {
  seed = opts.seed;
  return canvasTex(opts.w, opts.h, (g) => {
    g.fillStyle = opts.wall;
    g.fillRect(0, 0, opts.w, opts.h);
    // faint panel joints / staining
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(0,0,0,${rr(0.02, 0.06)})`;
      g.fillRect(rand() * opts.w, rand() * opts.h, rr(20, 80), 2);
    }
    const fh = opts.h / opts.floors;
    const bw = opts.w / opts.bays;
    for (let f = 0; f < opts.floors; f++) {
      for (let b = 0; b < opts.bays; b++) {
        const x = b * bw + bw * 0.12;
        const y = f * fh + fh * 0.22;
        const ww = bw * 0.76;
        const wh = fh * 0.52;
        g.fillStyle = opts.frame;
        g.fillRect(x - 3, y - 3, ww + 6, wh + 6);
        const glass = opts.glass[Math.floor(rand() * opts.glass.length)];
        g.fillStyle = glass;
        g.fillRect(x, y, ww, wh);
        // mullions + some curtains / blinds behind the glass (varied, so no two bays read the same)
        g.fillStyle = opts.frame;
        const n = 2 + Math.floor(rand() * 2);
        for (let k = 1; k < n; k++) g.fillRect(x + (ww * k) / n - 1.5, y, 3, wh);
        if (rand() < 0.45) {
          g.fillStyle = `rgba(230,225,210,${rr(0.25, 0.6)})`;
          g.fillRect(x + rand() * ww * 0.5, y, ww * rr(0.2, 0.5), wh);
        }
        if (opts.panel && rand() < 0.35) {
          g.fillStyle = opts.panel;
          g.fillRect(x, y + wh + 4, ww, fh * 0.12);
        }
      }
    }
  });
}



/** One heart-shaped (catalpa-like) leaf, light grey so per-instance colour sets the season's tint. */
function leafTexture() {
  return canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = '#e8e8e8';
    g.beginPath();
    g.moveTo(64, 120);
    g.bezierCurveTo(10, 90, 4, 34, 36, 16);
    g.bezierCurveTo(52, 8, 62, 20, 64, 30);
    g.bezierCurveTo(66, 20, 76, 8, 92, 16);
    g.bezierCurveTo(124, 34, 118, 90, 64, 120);
    g.fill();
    g.strokeStyle = 'rgba(120,120,120,0.55)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(64, 118);
    g.lineTo(64, 28);
    for (let i = 0; i < 4; i++) {
      const y = 100 - i * 18;
      g.moveTo(64, y);
      g.lineTo(34, y - 16);
      g.moveTo(64, y);
      g.lineTo(94, y - 16);
    }
    g.stroke();
    // soft shading toward the edge
    const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.15)');
    gr.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
}

/** A pinnate (ash-like) compound leaf: a stalk with paired small leaflets, light grey for instance tint. */
function pinnateLeafTexture() {
  return canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = '#bdbdbd';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(64, 124);
    g.lineTo(64, 10);
    g.stroke();
    g.fillStyle = '#e6e6e6';
    const leaflet = (x: number, y: number, a: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.beginPath();
      g.ellipse(0, -14, 7, 15, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    for (let i = 0; i < 4; i++) {
      const y = 104 - i * 24;
      leaflet(64, y, -1.05);
      leaflet(64, y, 1.05);
    }
    leaflet(64, 16, 0);
  });
}

/** A drooping cluster of long, narrow dried leaves (tree B), light grey for instance tint. */
function droopLeafTexture() {
  return canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = '#e2e2e2';
    for (const [x, a] of [[40, 0.25], [58, 0.08], [76, -0.1], [94, -0.28]] as const) {
      g.save();
      g.translate(x + 4, 8);
      g.rotate(a);
      g.beginPath();
      g.ellipse(0, 52, 9, 50, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.strokeStyle = 'rgba(110,110,110,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(30, 4);
    g.lineTo(100, 4);
    g.stroke();
  });
}

/** Distant tree silhouettes for the background belts: leafy and bare variants. */
function farTreeTexture(bare: boolean) {
  return canvasTex(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256);
    seed = bare ? 77 : 78;
    g.strokeStyle = '#4a3f36';
    const branch = (x: number, y: number, a: number, len: number, w: number, d: number) => {
      const x2 = x + Math.cos(a) * len;
      const y2 = y - Math.sin(a) * len;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x2, y2);
      g.stroke();
      if (d > 0) for (let i = 0; i < 2 + (rand() < 0.4 ? 1 : 0); i++) branch(x2, y2, a + rr(-0.6, 0.6), len * rr(0.6, 0.78), w * 0.65, d - 1);
    };
    branch(128, 256, Math.PI / 2, 70, 9, 6);
    if (!bare) {
      for (let i = 0; i < 900; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 95;
        const x = 128 + Math.cos(a) * r;
        const y = 105 + Math.sin(a) * r * 0.8;
        g.fillStyle = `rgba(${200 + rr(-30, 30)},${210 + rr(-30, 30)},${200 + rr(-30, 30)},0.85)`;
        g.beginPath();
        g.arc(x, y, rr(3, 7), 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

// ------------------------------------------------------------------------------------- wind
/** Same sway for branches, leaves and their shadows: grows with height above the ground. */
const WIND_GLSL = `
uniform float uWindTime;
uniform float uWindGust;
vec3 outdoorWind( vec3 p ) {
  float h = clamp( ( p.y - (${GROUND_Y.toFixed(1)}) ) / 12.0, 0.0, 1.0 );
  float amp = h * h;
  float a = sin( uWindTime * 1.1 + p.x * 0.35 + p.z * 0.45 ) * 0.6 + sin( uWindTime * 1.9 + p.z * 0.9 + p.y * 0.6 ) * 0.4;
  float b = sin( uWindTime * 1.5 + p.x * 0.8 + 1.3 );
  return vec3( b * 0.35, a * 0.12, a ) * 0.09 * amp * uWindGust;
}
`;
const FLUTTER_GLSL = `
vec3 leafFlutter( vec3 p ) {
  float h = fract( sin( dot( floor( p * 9.0 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
  return vec3( sin( uWindTime * 7.3 + h * 6.28 ), sin( uWindTime * 8.9 + h * 3.1 ), cos( uWindTime * 6.1 + h * 5.0 ) ) * 0.014 * uWindGust;
}
`;

function windPatch(m: THREE.Material, uniforms: Record<string, THREE.IUniform>, flutter: boolean) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WIND_GLSL + (flutter ? FLUTTER_GLSL : '')).replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      {
        vec3 wp = ( modelMatrix * mvPosition ).xyz;
        vec3 off = outdoorWind( wp )${flutter ? ' + leafFlutter( wp )' : ''};
        mvPosition.xyz += ( vec4( off, 0.0 ) * modelMatrix ).xyz;
      }
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  m.customProgramCacheKey = () => 'outdoorWind' + (flutter ? 'F' : '');
}

// ------------------------------------------------------------------------------------- trees
interface Seg {
  a: THREE.Vector3;
  b: THREE.Vector3;
  r0: number;
  r1: number;
  level: number;
}

/** Deciduous tree: forked trunk, leaders, branches and fine twigs (recursive, seeded). */
function growTree(base: THREE.Vector3, height: number, spread: number, treeSeed: number, maxLevel = 7) {
  seed = treeSeed;
  const segs: Seg[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (a: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, level: number) => {
    // three sub-segments that wander a little, so limbs and twigs are never ruler-straight
    const rEnd = r * 0.7;
    let p0 = a;
    let d = dir.clone();
    const wob = level < 2 ? 0.12 : 0.3;
    for (let k = 0; k < 3; k++) {
      d = d.add(new THREE.Vector3(rr(-wob, wob), rr(-wob * 0.4, wob * 0.6), rr(-wob, wob))).normalize();
      let p1 = p0.clone().addScaledVector(d, len / 3);
      // never grow into the building: limbs that reach the wall turn back outward
      if (p1.x > WALL_LIMIT) {
        d.x = -Math.abs(d.x) - 0.4;
        d.normalize();
        p1 = p0.clone().addScaledVector(d, len / 3);
        p1.x = Math.min(p1.x, WALL_LIMIT);
      }
      const ra = r + ((rEnd - r) * k) / 3;
      const rb = r + ((rEnd - r) * (k + 1)) / 3;
      segs.push({ a: p0, b: p1, r0: ra, r1: rb, level });
      // side twigs sprouting along the outer limbs (the fine, dense tips seen in the video)
      if (level >= 3 && level < maxLevel - 1 && rand() < 0.42) {
        const sd = d.clone().add(new THREE.Vector3(rr(-1, 1), rr(-0.2, 0.8), rr(-1, 1))).normalize();
        grow(p1, sd, len * rr(0.35, 0.55), rb * 0.6, Math.min(maxLevel, level + 2));
      }
      p0 = p1;
    }
    const b = p0;
    const bend = d;
    if (level >= maxLevel) return;
    // 第四十九轮 [照片 / 视频 665b]：院子里的树是一根主干往上延续（主枝），侧枝从它身上分出去、明显更细，
    // 不再是每一级都平均分成三根同样粗的圆柱（那样看起来像几根圆柱拼成的 Y）。
    const kids = level === 0 ? 3 + (rand() < 0.5 ? 1 : 0) : level < 3 ? 3 : rand() < 0.45 ? 3 : 2;
    const az0 = rand() * Math.PI * 2;
    for (let i = 0; i < kids; i++) {
      const leader = i === 0;
      const az = leader ? rand() * Math.PI * 2 : az0 + (i / (kids - 1)) * Math.PI * 2 + rr(-0.45, 0.45);
      const tilt = leader ? rr(0.08, level === 0 ? 0.22 : 0.32) : level === 0 ? rr(0.6, 0.95) : rr(0.5, 0.95);
      // perpendicular to the parent
      const side = new THREE.Vector3(1, 0, 0);
      if (Math.abs(bend.x) > 0.9) side.set(0, 0, 1);
      const p = side.cross(bend).normalize().applyAxisAngle(bend, az);
      const nd = bend.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(p, Math.sin(tilt));
      // crown shape: limbs reach up and out; outer twigs droop a little
      nd.addScaledVector(up, level < 3 ? 0.22 : -0.06).normalize();
      const lenK = leader ? rr(0.7, 0.84) : rr(0.55, 0.76) * (level === 0 ? spread : 1);
      const rK = leader ? rr(0.74, 0.82) : rr(0.46, 0.6);
      grow(b, nd, len * lenK, rEnd * rK, level + 1);
    }
  };
  // [照片] 校园里十来年的树：干径约 20 cm（原来约 32 cm），分枝点 2.5–3 m
  grow(base, up.clone().add(new THREE.Vector3(rr(-0.07, 0.07), 0, rr(-0.07, 0.07))).normalize(), height * 0.34, height * 0.0125, 0);
  return segs;
}

/** 第四十九轮 [照片] 树皮：灰褐色，干基略深、带一点泥色，细枝偏暖褐；每段颜色略有出入（不再是统一的近黑色）。 */
const BARK = { trunk: new THREE.Color('#6d655c'), base: new THREE.Color('#4e4740'), limb: new THREE.Color('#625950'), twig: new THREE.Color('#58493e') };
function branchGeometry(segs: Seg[], baseY: number) {
  const geos: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  for (const s of segs) {
    const len = s.a.distanceTo(s.b);
    const radial = s.level === 0 ? 10 : s.level < 2 ? 7 : s.level < 4 ? 5 : 3;
    const g = new THREE.CylinderGeometry(Math.max(s.r1, 0.0015), Math.max(s.r0, 0.002), len, radial, 1, s.level >= 4);
    // snow may lie on the bark's sides only: the end caps (where segments meet) would show as white rings
    const sides = (radial + 1) * 2; // torso vertices come first in CylinderGeometry
    const snowable = new Float32Array(g.attributes.position.count);
    snowable.fill(1, 0, Math.min(sides, snowable.length));
    g.setAttribute('aSnowable', new THREE.BufferAttribute(snowable, 1));
    const q = new THREE.Quaternion().setFromUnitVectors(up, s.b.clone().sub(s.a).normalize());
    g.applyQuaternion(q);
    const c = s.a.clone().add(s.b).multiplyScalar(0.5);
    g.translate(c.x, c.y, c.z);
    g.deleteAttribute('uv');
    if (s.level === 0) col.copy(BARK.base).lerp(BARK.trunk, THREE.MathUtils.clamp((c.y - baseY) / 1.6, 0, 1));
    else if (s.level < 3) col.copy(BARK.limb);
    else col.copy(BARK.twig);
    col.multiplyScalar(0.92 + 0.16 * rand());
    const cols = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < cols.length; i += 3) {
      cols[i] = col.r;
      cols[i + 1] = col.g;
      cols[i + 2] = col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geos.push(g);
  }
  return mergeGeometries(geos)!;
}

// ------------------------------------------------------------------------------------- seasons
interface SeasonLook {
  skyZenith: string;
  skyHorizon: string;
  overcast: number; // 0 clear … 1 fully overcast
  fog: string;
  fogDensity: number;
  leaves: number; // share of leaf slots in use
  leafScale: number;
  leafColors: [string, number][]; // colour, weight
  farLeafy: boolean;
  farTint: string;
  snow: boolean;
  groundSnow: number;
  groundWet: number;
}
export const SEASONS: Record<Season, SeasonLook> = {
  // [推断] 春：同一批树长出嫩绿的小叶，疏密不一，仍能看到枝干；空气清透
  // 第二十七轮：春季雾 0.0042 → 0.0018。雾色是很亮的天色，0.0042 时 45 m 外的对面楼背光面和走廊暗部被抬起一层
  // 灰（关掉雾对比可见）；晴朗春日能见度几十公里，45 m 处几乎没有空气感。现在：近树 ≈0%，对面楼 ≈0.7%，150 m 外 ≈7%
  // 第二十五轮：春 — 清透的蓝天（顶部更蓝、近地平线浅），云更少更薄；嫩叶已经长出六成，叶片约成叶八成大
  spring: { skyZenith: '#5f97dc', skyHorizon: '#cfe1ef', overcast: 0.04, fog: '#d9e4ee', fogDensity: 0.0018, leaves: 0.62, leafScale: 0.8, leafColors: [['#a9cc6a', 3], ['#8fbf55', 3], ['#c3d98a', 2]], farLeafy: true, farTint: '#b9d48f', snow: false, groundSnow: 0, groundWet: 0 },
  // [推断] 夏：树冠茂密、叶色深浅不一，挡住更多后方楼体
  summer: { skyZenith: '#6b9fdc', skyHorizon: '#d8e6f1', overcast: 0.1, fog: '#d6e1ea', fogDensity: 0.0035, leaves: 1, leafScale: 1, leafColors: [['#4f7f2f', 4], ['#3f6b28', 3], ['#6a9440', 2], ['#5a8a36', 2]], farLeafy: true, farTint: '#6f9a55', snow: false, groundSnow: 0, groundWet: 0 },
  // [照片] 秋：黄绿混杂、少量褐色，叶子较稀
  autumn: { skyZenith: '#7ea8d8', skyHorizon: '#e6ecef', overcast: 0.15, fog: '#e2e4e2', fogDensity: 0.0045, leaves: 0.55, leafScale: 0.9, leafColors: [['#c9c23a', 4], ['#8fa83e', 3], ['#d9b330', 2], ['#6f8f3a', 2], ['#9a6a35', 1]], farLeafy: true, farTint: '#c2b56a', snow: false, groundSnow: 0, groundWet: 0 },
  // [视频] 冬：落叶、细枝清楚，灰白阴天，飘雪，地面薄薄一层不连续的雪
  winter: { skyZenith: '#c3c7cc', skyHorizon: '#e2e3e5', overcast: 1, fog: '#d3d6da', fogDensity: 0.0062, leaves: 0, leafScale: 0.9, leafColors: [['#8a6a40', 1]], farLeafy: false, farTint: '#8a8078', snow: true, groundSnow: 0.2, groundWet: 0.5 },
};

// ------------------------------------------------------------------------------- sky (第二十六轮)
export type SkyPreset = 'afternoon' | 'dusk';
/**
 * Cloud looks [估算]: cloud types and heights chosen to match the reference photos, not measured.
 * A 春季下午（参考照片 5）：积云为主、云底平、顶部成团，几公里的大团块之间留出大片蓝天，远处压向地平线；
 * B 傍晚晚霞（参考照片 6）：较高、较薄的高积云 / 层积云碎块，加一层高空薄云；低太阳只照亮朝西、较高的云边。
 * 夏、秋下午沿用同一套体积云，只换云量和类型（夏季积云更多更高，秋季更稀、更多高空薄云）。
 */
const CLOUDS: Record<'spring' | 'summer' | 'autumn' | 'dusk', CloudLook> = {
  spring: { bottom: 1.4, top: 3.6, coverage: 0.5, density: 180, type: 0.85, weatherScale: 36, baseScale: 6.5, detail: 0.5, cirrus: 0.07, sunScale: 1.2, ambient: 0.4, wind: [0.0045, -0.003] },
  summer: { bottom: 1.5, top: 4.4, coverage: 0.52, density: 32, type: 1, weatherScale: 40, baseScale: 7, detail: 0.32, cirrus: 0.08, sunScale: 1.6, ambient: 1, wind: [0.004, -0.0025] },
  autumn: { bottom: 1.8, top: 3.4, coverage: 0.4, density: 26, type: 0.6, weatherScale: 34, baseScale: 6, detail: 0.4, cirrus: 0.3, sunScale: 1.6, ambient: 1, wind: [0.005, -0.003] },
  dusk: { bottom: 2.6, top: 3.9, coverage: 0.6, density: 70, type: 0.3, weatherScale: 30, baseScale: 5, detail: 0.5, cirrus: 0.4, sunScale: 2.1, ambient: 0.65, wind: [0.0035, -0.002] },
};
/** The dome's own colours (the indirect-light solver keeps the calibrated SEASONS sky colours, see Game). */
const DOME: Record<'spring' | 'summer' | 'autumn' | 'dusk', { zenith: string; horizon: string; warm: string; warmAmt: number; glow: number; disc: number }> = {
  // 照片 5：顶部深而透的蓝，越近地平线越浅、略带白
  spring: { zenith: '#2a70c4', horizon: '#b4cfe6', warm: '#fff0dc', warmAmt: 0, glow: 0.25, disc: 40 },
  summer: { zenith: '#3470cf', horizon: '#bcd3ea', warm: '#fff0dc', warmAmt: 0, glow: 0.25, disc: 40 },
  autumn: { zenith: '#4a7fcc', horizon: '#cddbe8', warm: '#fff0dc', warmAmt: 0, glow: 0.25, disc: 40 },
  // 照片 6：天顶灰蓝，太阳一侧近地平线是淡奶油—桃色，其余方向仍是灰蓝
  dusk: { zenith: '#30405a', horizon: '#5c636e', warm: '#94694a', warmAmt: 0.7, glow: 0.5, disc: 18 },
};
/** Dusk: sky light on the room and the outdoor surfaces relative to the season's afternoon sky [估算]. */
export const DUSK_SKY_LIGHT = {
  zenith: 0.42,
  horizon: 0.38,
  // the open sky overhead is still blue after the sun has gone behind the buildings; only the low western sky is warm
  zenTint: new THREE.Color(0.92, 0.96, 1.06),
  horTint: new THREE.Color(1.04, 0.98, 0.92),
};

/**
 * Per-species overrides (第十九轮, from the November videos): the ash-like trees (C, D) turn clear yellow and
 * drop early — C is already half bare; tree B keeps its dried brown clusters. Seasons not listed use SEASONS.
 */
/** 第二十五轮 spring leaf palette: inner (shaded, deeper) and outer (sunlit, young yellow-green) */
const SPRING_INNER = ['#3f6d2a', '#4b7a2f', '#557f33', '#466f2c'];
const SPRING_OUTER = ['#a9cf4a', '#b9d95a', '#9cc843', '#c4dd6b'];
const tmpC = new THREE.Color();

const SPECIES_SEASON: Partial<Record<'catalpa' | 'ash' | 'droop', Partial<Record<Season, { share?: number; colors?: [string, number][] }>>>> = {
  ash: { autumn: { share: 0.5, colors: [['#e2b62a', 4], ['#d9c048', 3], ['#c99a22', 2], ['#b7b542', 1]] } },
  droop: { autumn: { share: 0.5, colors: [['#7a4c33', 4], ['#8c5d3c', 3], ['#6a4330', 2], ['#9c7048', 1]] } },
};

// ------------------------------------------------------------------------------------- build
export function buildOutdoor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const root = new THREE.Group();
  root.name = 'outdoor';
  scene.add(root);
  // the classroom materials must not be hazed by the outdoor fog
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (m) for (const mm of ([] as THREE.Material[]).concat(m)) (mm as THREE.MeshStandardMaterial).fog = false;
  });
  const windU = { uWindTime: { value: 0 }, uWindGust: { value: 0.5 } };
  const outdoorMats: THREE.MeshStandardMaterial[] = [];
  const om = (p: THREE.MeshStandardMaterialParameters) => {
    const m = outdoorMat(p);
    outdoorMats.push(m);
    return m;
  };

  // ---- sky dome (第二十六轮): volumetric clouds cached in a cube map (builders/cloudSky.ts); winter keeps the
  // previous overcast sky. Drawn after the opaque scene (depth-tested at the far dome), so only the pixels that
  // really show sky are shaded.
  const cloudSky = createCloudSky(renderer);
  const skyMat = cloudSky.material;
  const skyU = skyMat.uniforms as Record<string, THREE.IUniform>;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 48, 24), skyMat);
  sky.renderOrder = 10;
  sky.frustumCulled = false;
  root.add(sky);

  // ---- ground: red rubber surface everywhere below, a grey apron along our building, white lines
  const groundTex = redGroundTexture();
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(40, 40);
  const groundMat = om({ map: groundTex, roughness: 1, color: '#ffffff' });
  // 第四十九轮：塑胶颗粒面几乎没有镜面反射；原来斜着看远处时，天空的反光把红色冲淡成粉红 [推断]
  groundMat.userData.skyVis = 0.7;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WALL_OUT - 105, GROUND_Y, 0);
  ground.receiveShadow = true;
  root.add(ground);
  const concrete = om({ color: '#8f9294', roughness: 0.95 });
  // 第四十八轮 [草图]：our block runs from the top block (leftWing.z) to ownEndZ; past that is the open exit
  const OWN_Z0 = COURTYARD.ownEndZ, OWN_Z1 = COURTYARD.leftWing.z;
  const OWN_LEN = OWN_Z1 - OWN_Z0, OWN_MID = (OWN_Z0 + OWN_Z1) / 2;
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(3.2, OWN_LEN), concrete);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(WALL_OUT - 1.6, GROUND_Y + 0.01, OWN_MID);
  root.add(apron);
  // fallen leaves on the paving and in the tree pits [视频 11 月：地面散落黄叶、棕叶] — autumn, a few in winter
  const litterMat = new THREE.MeshStandardMaterial({ map: leafLitterTexture(), roughness: 0.9, transparent: true, depthWrite: false, opacity: 0 });
  litterMat.userData.gi = true;
  outdoorMats.push(litterMat);
  litterMat.map!.wrapS = litterMat.map!.wrapT = THREE.RepeatWrapping;
  litterMat.map!.repeat.set(36, 36);
  const litter = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), litterMat);
  litter.rotation.x = -Math.PI / 2;
  litter.position.set(WALL_OUT - 50, GROUND_Y + 0.04, 0);
  litter.receiveShadow = true;
  root.add(litter);

  // 第四十九轮：footprints of what stands on the courtyard (from COURTYARD in config.ts), for the leaf drifts and
  // the contact shading below. d = distance out from our window wall.
  const PCX = WALL_OUT - 50;
  const C = COURTYARD;
  const X = (d: number) => WALL_OUT - d;
  const pits = C.trees.map((t) => ({ x: X(t.d), z: t.z, pit: t.pit, h: t.h }));
  // [x0, z0, x1, z1, nx, nz]: wall foot from (x0,z0) to (x1,z1), (nx, nz) points into the courtyard (canvas axes = world x, z)
  const walls: [number, number, number, number, number, number][] = [
    [WALL_OUT, C.ownEndZ, WALL_OUT, C.leftWing.z, -1, 0], // our own block
    [X(C.leftWing.dTo), C.leftWing.z, WALL_OUT, C.leftWing.z, 0, -1], // the top block
    [X(C.main.d), C.main.zTo, X(C.main.d), C.main.zFrom, 1, 0], // the opposite block
    [X(C.connector.d), C.connector.zTo, X(C.connector.d), C.connector.zFrom, 1, 0], // its small recess
    [X(C.annex.dFrom), C.annex.zTo, X(C.annex.dFrom), C.annex.zFrom, 1, 0], // the annex front
    [X(C.main.d), C.annex.zFrom, X(C.annex.dFrom), C.annex.zFrom, 0, 1], // annex ends
    [X(C.annex.dFrom), C.annex.zTo, X(C.main.d), C.annex.zTo, 0, -1],
    [X(C.hedge.dTo), C.leftWing.z - C.hedge.off - C.hedge.w / 2, X(C.hedge.dFrom), C.leftWing.z - C.hedge.off - C.hedge.w / 2, 0, -1], // hedge
  ];

  // [照片 / 视频 665b] 秋天的落叶不是均匀撒满：树池里和树下最多，墙脚、角落被风吹成一条条，开阔处稀稀落落。
  seed = 4049;
  const litterDensity = planCanvas(
    PCX,
    (g, toPx, m) => {
      // sparse scatter over the open paving: small irregular patches
      for (let i = 0; i < 900; i++) {
        const x = rand() * PLAN.px, y = rand() * PLAN.px, r = rr(0.4, 1.6) * m;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(255,255,255,${rr(0.08, 0.3)})`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      // under each tree: dense around the pit, thinning out over a crown's width, a little downwind (−X, away from us)
      for (const t of pits) {
        const [px, py] = toPx(t.x - 0.8, t.z);
        const r = (t.h * 0.42) * m;
        const gr = g.createRadialGradient(px, py, 0, px, py, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)');
        gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(px - r, py - r, r * 2, r * 2);
        // clumps
        for (let k = 0; k < 14; k++) {
          const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r * 0.9;
          const cx = px + Math.cos(a) * d, cy = py + Math.sin(a) * d, cr = rr(0.4, 1.2) * m;
          const c = g.createRadialGradient(cx, cy, 0, cx, cy, cr);
          c.addColorStop(0, 'rgba(255,255,255,0.8)');
          c.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = c;
          g.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
        }
      }
      // drifts along the wall feet, broken into lengths
      for (const [x0, z0, x1, z1, nx, nz] of walls) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        for (let u = 0; u < len; u += rr(1.5, 5)) {
          const f = u / len;
          const piece = Math.min(len - u, rr(1.2, 4));
          const g2 = (f2: number) => [x0 + (x1 - x0) * f2, z0 + (z1 - z0) * f2] as [number, number];
          const [ax, az] = g2(f), [bx, bz] = g2(f + piece / len);
          wallBand(g, toPx, m, ax, az, bx, bz, nx, nz, rr(0.5, 1.4), rr(0.35, 0.85), '255,255,255');
        }
      }
    },
    false,
    '#000',
  );
  litterMat.alphaMap = litterDensity; // the leaf texture still repeats; where it lies comes from this one big map
  litterMat.needsUpdate = true;

  // contact shading: darker paving at the foot of the walls, around the tree pits and under the hedge, plus broad,
  // faint unevenness so the paving does not read as one texture tiled [推断]
  seed = 5049;
  const contact = planCanvas(
    PCX,
    (g, toPx, m) => {
      for (let i = 0; i < 40; i++) {
        const x = rand() * PLAN.px, y = rand() * PLAN.px, r = rr(4, 14) * m;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(0,0,0,${rr(0.04, 0.1)})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (const [x0, z0, x1, z1, nx, nz] of walls) {
        wallBand(g, toPx, m, x0, z0, x1, z1, nx, nz, 2.6, 0.24);
        wallBand(g, toPx, m, x0, z0, x1, z1, nx, nz, 0.45, 0.26); // the tight contact line
      }
      for (const t of pits) {
        if (!t.pit) continue;
        const [px, py] = toPx(t.x, t.z);
        const r = 2.1 * m;
        const gr = g.createRadialGradient(px, py, 1.1 * m, px, py, r);
        gr.addColorStop(0, 'rgba(0,0,0,0.22)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(px - r, py - r, r * 2, r * 2);
      }
    },
    false, // linear values: what is drawn is what multiplies
    '#fff',
  );
  // drawn as (1 − darkness): the canvas holds white minus the shading
  const contactMat = new THREE.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, fog: false, toneMapped: false });
  contactMat.polygonOffset = true;
  contactMat.polygonOffsetFactor = -2;
  const contactMesh = new THREE.Mesh(new THREE.PlaneGeometry(PLAN.size, PLAN.size), contactMat);
  contactMesh.rotation.x = -Math.PI / 2;
  contactMesh.position.set(PCX, GROUND_Y + 0.05, 0);
  contactMesh.renderOrder = 1;
  root.add(contactMesh);
  // thin, patchy snow on the ground (winter only)
  const snowGroundMat = new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.85, transparent: true, alphaMap: snowPatchTexture(), opacity: 0, depthWrite: false });
  snowGroundMat.userData.gi = true;
  outdoorMats.push(snowGroundMat);
  (snowGroundMat.alphaMap as THREE.Texture).wrapS = (snowGroundMat.alphaMap as THREE.Texture).wrapT = THREE.RepeatWrapping;
  (snowGroundMat.alphaMap as THREE.Texture).repeat.set(30, 30);
  const snowGround = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), snowGroundMat);
  snowGround.rotation.x = -Math.PI / 2;
  snowGround.position.set(WALL_OUT - 105, GROUND_Y + 0.02, 0);
  root.add(snowGround);

  // ---- our own building below and beside the classroom (seen when looking down / sideways)
  // 第四十七轮：the classroom is on the second floor, so only the ground floor is below the windows
  const belowH = COURTYARD.groundBelowClass;
  const ownFacade = facadeTexture({ w: 1024, h: 256, floors: 1, bays: 6, wall: '#d9d6cf', frame: '#c9c9c4', glass: ['#46525a', '#3d4850', '#52606a'], seed: 21 });
  const ownMat = om({ map: ownFacade, roughness: 0.85 });
  ownFacade.wrapS = THREE.RepeatWrapping;
  ownFacade.repeat.x = OWN_LEN / 36;
  const own = new THREE.Mesh(new THREE.PlaneGeometry(OWN_LEN, belowH), ownMat);
  own.rotation.y = -Math.PI / 2;
  own.position.set(WALL_OUT - 0.002, GROUND_Y + belowH / 2, OWN_MID);
  root.add(own);
  // the outer wall face of our floor around the windows, and the parapet / floors above
  const ownUpper = om({ color: '#dcd9d2', roughness: 0.9 });
  const upper = new THREE.Mesh(new THREE.PlaneGeometry(36, 6), ownUpper);
  upper.rotation.y = -Math.PI / 2;
  upper.position.set(WALL_OUT - 0.002, ROOM.height + 3, 0);
  root.add(upper);
  for (const zEnd of [-1, 1]) {
    const seg = new THREE.Mesh(new THREE.PlaneGeometry(36 / 2 - ROOM.zMax, ROOM.height + 0.4), ownUpper);
    seg.rotation.y = -Math.PI / 2;
    seg.position.set(WALL_OUT - 0.002, ROOM.height / 2, zEnd * (ROOM.zMax + (18 - ROOM.zMax) / 2));
    root.add(seg);
  }

  // November courtyard footage supersedes the old single-angle building estimates.
  // 第四十六轮：also the campus on the corridor side, beyond the corridor's outer parapet (room.ts)
  const EAST_X = ROOM.xMax + WALLS.interiorThickness + CORRIDOR.width + CORRIDOR.parapetT;
  buildCampusCourtyard(root, om, WALL_OUT, GROUND_Y, EAST_X);
  // ground on that side (the paving below the corridor, mostly hidden: the windows look up)
  const eastGround = new THREE.Mesh(new THREE.PlaneGeometry(140, 220), groundMat);
  eastGround.rotation.x = -Math.PI / 2;
  eastGround.position.set(EAST_X - 0.3 + 70, GROUND_Y, 0);
  eastGround.receiveShadow = true;
  root.add(eastGround);

  // ---- distant tree belts (crossed cards), leafy or bare texture per season
  const farLeafy = farTreeTexture(false);
  const farBare = farTreeTexture(true);
  const farMat = om({ map: farLeafy, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 });
  const farGeo = mergeGeometries([new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(Math.PI / 2)])!;
  const farPos: [number, number, number][] = [];
  seed = 91;
  // 第四十八轮 [草图]：behind the top block (tree tops over its roof), behind the opposite block, and out past
  // the open exit in front of the far blocks (kept beyond the courtyard so the exit still reads open)
  for (let i = 0; i < 20; i++) farPos.push([WALL_OUT - rr(10, 50), rr(7, 10), rr(46, 60)]);
  for (let i = 0; i < 22; i++) farPos.push([WALL_OUT - rr(56, 75), rr(8, 11), rr(-40, 40)]);
  for (let i = 0; i < 18; i++) farPos.push([WALL_OUT - rr(4, 40), rr(6, 9), rr(-76, -62)]);
  const far = new THREE.InstancedMesh(farGeo, farMat, farPos.length);
  const m4 = new THREE.Matrix4();
  farPos.forEach(([x, h, z], i) => {
    m4.compose(new THREE.Vector3(x, GROUND_Y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr(0, Math.PI)), new THREE.Vector3(h * 0.85, h, h * 0.85));
    far.setMatrixAt(i, m4);
  });
  root.add(far);
  // 第四十六轮：tall trees on the corridor side — the same far-tree cards (and the same seasonal material),
  // tall enough that their crowns show just above the high windows' sill line
  {
    const T = COURTYARD.east.trees;
    seed = 137;
    const eastFar = new THREE.InstancedMesh(farGeo, farMat, T.count);
    for (let i = 0; i < T.count; i++) {
      const h = rr(T.h[0], T.h[1]);
      const z = T.z[0] + ((i + rand() * 0.8) / T.count) * (T.z[1] - T.z[0]);
      m4.compose(new THREE.Vector3(EAST_X + rr(T.d[0], T.d[1]), GROUND_Y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr(0, Math.PI)), new THREE.Vector3(h * 0.7, h, h * 0.7));
      eastFar.setMatrixAt(i, m4);
    }
    root.add(eastFar);
  }

  // ---- near trees: 3-D trunk, limbs and twigs; leaves are instanced cards on the outer twigs
  const barkMat = om({ color: '#ffffff', vertexColors: true, roughness: 0.95 });
  windPatch(barkMat, windU, false);
  const barkDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  windPatch(barkDepth, windU, false);
  // positions: COURTYARD.trees in config.ts (A–D, what each is based on is noted there)
  const trees = COURTYARD.trees.map((t) => ({ ...t, base: new THREE.Vector3(WALL_OUT - t.d, GROUND_Y, t.z) }));

  type Species = 'catalpa' | 'ash' | 'droop';
  // exp: how exposed the leaf is in its crown (outer twigs, upper crown → 1; inner, lower → 0)
  type Slot = { p: THREE.Vector3; dir: THREE.Vector3; key: number; exp: number };
  const slotsBy: Record<Species, Slot[]> = { catalpa: [], ash: [], droop: [] };
  for (const t of trees) {
    const segs = growTree(t.base, t.h, t.spread, t.seed, t.level);
    const mesh = new THREE.Mesh(branchGeometry(segs, t.base.y), barkMat);
    mesh.castShadow = true;
    mesh.customDepthMaterial = barkDepth;
    root.add(mesh);
    seed = t.seed * 7 + 3;
    for (const s of segs) {
      if (s.level < t.level - 3) continue;
      const n = Math.round((s.level >= t.level - 1 ? 4 : 3) * t.leafDensity);
      for (let i = 0; i < n; i++) {
        const k = rand();
        const p = s.a.clone().lerp(s.b, k);
        const key = rand();
        if (p.x > WALL_LIMIT - 0.2) continue;
        const outerLevel = (s.level - (t.level - 3)) / 3;
        const heightFrac = THREE.MathUtils.clamp((p.y - t.base.y) / t.h, 0, 1);
        const exp = THREE.MathUtils.clamp(0.4 * outerLevel + 0.45 * heightFrac + 0.3 * (rand() - 0.3), 0, 1);
        slotsBy[t.species].push({ p, dir: s.b.clone().sub(s.a).normalize(), key, exp });
      }
    }
  }
  /**
   * 第二十五轮（春季）：嫩叶的背光透光。迎着太阳看（教室朝西，午后正是如此）时，叶片把一部分阳光透过来，
   * 颜色是叶子本色乘偏暖的阳光；只取叶片自己的颜色（树冠内部的深色叶透得少），强度有上限，不会变成透明玻璃。
   * 只在春季开启（uLeafTrans），其他季节为 0，外观不变。
   */
  const leafU = { uLeafTrans: { value: 0 }, uSunWorld: { value: new THREE.Vector3(-0.8, 0.4, -0.3) }, uLeafTransCol: { value: new THREE.Color(0, 0, 0) } };
  function addLeafTranslucency(m: THREE.Material) {
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      Object.assign(sh.uniforms, leafU);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLeafTrans; uniform vec3 uSunWorld; uniform vec3 uLeafTransCol;')
        .replace(
          '#include <opaque_fragment>',
          `{
            vec3 sunV = normalize( ( viewMatrix * vec4( uSunWorld, 0.0 ) ).xyz );
            float back = pow( max( dot( normalize( -vViewPosition ), sunV ), 0.0 ), 3.0 );
            // 第二十七轮：only a leaf the sun really reaches glows through — one in the shade of the leaves in front
            // of it (toward the sun) stays a deep green; the light that comes through is a deeper, more saturated
            // green than the leaf's lit face
            float leafSun = 1.0;
            #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
              leafSun = receiveShadow ? getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
            #endif
            vec3 through = diffuseColor.rgb * diffuseColor.rgb * 2.2; // twice-filtered by the leaf
            outgoingLight += through * uLeafTransCol * ( 0.02 + 0.9 * back ) * leafSun * uLeafTrans;
          }
          #include <opaque_fragment>`,
        );
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|leafTrans';
  }

  // one instanced mesh per leaf type (catalpa hearts, ash compound leaves, B's drooping dried clusters)
  const leafTex: Record<Species, THREE.Texture> = { catalpa: leafTexture(), ash: pinnateLeafTexture(), droop: droopLeafTexture() };
  const leafSize: Record<Species, number> = { catalpa: 0.17, ash: 0.24, droop: 0.26 };
  const leafSets = (Object.keys(slotsBy) as Species[]).map((sp) => {
    const slots = slotsBy[sp];
    const mat = om({ map: leafTex[sp], alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.65 });
    windPatch(mat, windU, true);
    addLeafTranslucency(mat);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: 0.5, side: THREE.DoubleSide });
    windPatch(depth, windU, true);
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(leafSize[sp], leafSize[sp]), mat, Math.max(1, slots.length));
    mesh.customDepthMaterial = depth;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, slots.length) * 3), 3);
    root.add(mesh);
    // order the slots once by a random key so each season just uses the first N (no reallocation)
    slots.sort((x, y) => x.key - y.key);
    return { sp, slots, mesh };
  });

  // ---- falling snow (第二十四轮): three GPU-animated layers outside the wall, see builders/snowfall.ts
  const snowfall = createSnowfall(root, WALL_OUT, GROUND_Y);
  let snowMode: SnowMode = 'heavy'; // winter default: heavy snow

  // ---- lying snow on surfaces that face the sky (第二十四轮): a light patch on the materials marked
  // userData.snowable (roof tops, copings, kerbs, tree-pit soil, cart roofs, the bark of the trees) — only
  // where the surface faces up, with a little noise so it is broken, never on walls, glass or trunk sides.
  const snowCoverU = { uSnowCover: { value: 0 } };
  const addSnowCover = (m: THREE.Material, perVertex = false) => {
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.uniforms.uSnowCover = snowCoverU.uSnowCover;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSnowW; varying float vSnowOk;' + (perVertex ? '\nattribute float aSnowable;' : ''))
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ vec4 sw = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\nsw = instanceMatrix * sw;\n#endif\nvSnowW = ( modelMatrix * sw ).xyz; vSnowOk = ' + (perVertex ? 'aSnowable' : '1.0') + '; }');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSnowCover; varying vec3 vSnowW; varying float vSnowOk;\nfloat snowHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            float up = inverseTransformDirection( normal, viewMatrix ).y;
            float n = snowHash( floor( vSnowW.xz * 9.0 ) ) * 0.5 + snowHash( floor( vSnowW.xz * 2.3 ) ) * 0.5;
            float cover = smoothstep( 0.55, 0.85, up ) * smoothstep( 1.0 - uSnowCover, 1.15 - uSnowCover, n + 0.15 );
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.88, 0.9 ), cover * step( 0.001, uSnowCover ) * step( 0.5, vSnowOk ) );
          }`,
        );
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|snowcover' + (perVertex ? 'v' : '');
    m.needsUpdate = true;
  };
  for (const m of outdoorMats) if (m.userData.snowable) addSnowCover(m);
  addSnowCover(barkMat, true);

  // snow in the window openings: the outer reveal below each window (between the outer wall face and the frame)
  const revealSnowMat = om({ color: '#e3e6ea', roughness: 0.9 });
  const reveal = new THREE.Group();
  for (const zc of OUTER_WINDOWS.centersZ) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, OUTER_WINDOWS.width - 0.02), revealSnowMat);
    m.position.set(WALL_OUT + 0.045, OUTER_WINDOWS.sill + 0.006, zc);
    m.receiveShadow = true;
    reveal.add(m);
  }
  root.add(reveal);

  /** Look of the current snow state: haze over distance, how much snow lies, how much the sun gets through. */
  const SNOW_LOOK: Record<SnowMode, { fog: number; ground: number; cover: number; reveal: boolean }> = {
    heavy: { fog: 0.0125, ground: 0.6, cover: 0.85, reveal: true },
    light: { fog: 0.0085, ground: 0.38, cover: 0.5, reveal: true },
    off: { fog: 0.0062, ground: 0.2, cover: 0.25, reveal: false },
  };

  // ---- outdoor image-based light: the sky + ground as an environment for the outdoor materials only
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT: THREE.WebGLRenderTarget | null = null;
  const envScene = new THREE.Scene();
  // the outdoor surfaces are lit by the smooth sky gradient (the calibrated SEASONS colours, darker and warmer at
  // dusk), not by the cloud picture: their brightness stays as tuned, and no cloud pattern shows in reflections
  const envMat = skyMat.clone();
  envMat.uniforms.uClassic.value = 1;
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envMat);
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(9.5, 32), new THREE.MeshBasicMaterial({ color: GROUND_BOUNCE }));
  envGround.rotation.x = -Math.PI / 2;
  envGround.position.y = -1.2;
  envScene.add(envSky, envGround);

  let season: Season = 'autumn';
  let skyPreset: SkyPreset = 'afternoon';
  const elevOf = (d: THREE.Vector3) => Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
  const cloudSun = new THREE.Color();
  /** The sky light colours (zenith, horizon) the indoor solver and the outdoor surfaces use. */
  const giSky = (s: Season) => {
    const L = SEASONS[s];
    const zen = new THREE.Color(L.skyZenith);
    const hor = new THREE.Color(L.skyHorizon);
    if (skyPreset === 'dusk' && s !== 'winter') {
      zen.multiply(DUSK_SKY_LIGHT.zenTint).multiplyScalar(DUSK_SKY_LIGHT.zenith);
      hor.multiply(DUSK_SKY_LIGHT.horTint).multiplyScalar(DUSK_SKY_LIGHT.horizon);
    }
    return { zen, hor };
  };
  const applySkyLook = (s: Season, sunDir: THREE.Vector3) => {
    const L = SEASONS[s];
    const g = giSky(s);
    const eu = envMat.uniforms;
    eu.uZenith.value.copy(g.zen);
    eu.uHorizon.value.copy(g.hor);
    eu.uOvercast.value = L.overcast;
    eu.uCloudAmt.value = 0;
    eu.uSunDir.value.copy(sunDir);
    // the courtyard floor in the outdoor light: sunlit in the afternoon, only skylit (and darker) once the sun
    // is behind the buildings
    // 第二十七轮：#9a4a40 (the sunlit red surface itself) → the courtyard's average as seen from a tree: red floor,
    // much of it in the shade of the trees and the buildings, the grey apron [估算]. The saturated red lit every leaf
    // underside rust-brown when looking up through the window.
    (envGround.material as THREE.MeshBasicMaterial).color.set(GROUND_BOUNCE).multiplyScalar(skyPreset === 'dusk' && s !== 'winter' ? 0.3 : 1);
    if (s === 'winter') {
      cloudSky.setClassic(true, L.overcast, 0.55, new THREE.Color(L.skyZenith), new THREE.Color(L.skyHorizon));
      skyU.uSunDir.value.copy(sunDir);
      return;
    }
    cloudSky.setClassic(false, 0, 0);
    const key = skyPreset === 'dusk' ? 'dusk' : s;
    const D = DOME[key];
    sunThroughAir(elevOf(sunDir), cloudSun);
    cloudSky.setLook(
      CLOUDS[key],
      {
        zenith: new THREE.Color(D.zenith),
        horizon: new THREE.Color(D.horizon),
        warm: new THREE.Color(D.warm),
        warmAmt: D.warmAmt,
        glow: D.glow,
        disc: D.disc,
        sunCol: cloudSun,
        groundCol: new THREE.Color(0.16, 0.12, 0.11),
      },
      sunDir,
      { clearSun: true },
    );
  };
  const fog = new THREE.FogExp2('#ffffff', 0.006);
  scene.fog = fog;

  const api = {
    root,
    get season() {
      return season;
    },
    /** Switch the season: only leaves, weather, ground state and colours change; nothing is rebuilt. */
    setSeason(s: Season, sunDir: THREE.Vector3) {
      season = s;
      const L = SEASONS[s];
      applySkyLook(s, sunDir);
      fog.color.set(L.fog);
      // dusk: the air is lit by the darker evening sky, not the afternoon's (a bright veil would lift every shadow)
      if (skyPreset === 'dusk' && s !== 'winter') fog.color.multiply(DUSK_SKY_LIGHT.horTint).multiplyScalar(DUSK_SKY_LIGHT.horizon);
      fog.density = L.fogDensity;
      // leaves: first N slots per species, season colours (a species may override them), season size
      const col = new THREE.Color();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      seed = 123;
      for (const set of leafSets) {
        const over = SPECIES_SEASON[set.sp]?.[s];
        const colors = over?.colors ?? L.leafColors;
        const n = Math.round(set.slots.length * (over?.share ?? L.leaves));
        set.mesh.count = n;
        set.mesh.visible = n > 0;
        const total = colors.reduce((a, [, w]) => a + w, 0);
        for (let i = 0; i < n; i++) {
          const sl = set.slots[i];
          let pick = rand() * total;
          let c = colors[0][0];
          for (const [cc, w] of colors) {
            if ((pick -= w) <= 0) {
              c = cc;
              break;
            }
          }
          col.set(c).multiplyScalar(0.85 + rand() * 0.3);
          if (s === 'spring') {
            // 第二十五轮：young leaves — sunlit outer leaves yellow-green and light, inner leaves deeper green
            const inner = SPRING_INNER[(rand() * SPRING_INNER.length) | 0];
            const outer = SPRING_OUTER[(rand() * SPRING_OUTER.length) | 0];
            // 第二十七轮：inside the crown a leaf sees little open sky — deeper (0.82 → 0.68 at the core)
            col.set(inner).lerp(tmpC.set(outer), sl.exp).multiplyScalar(0.68 + 0.46 * sl.exp + rand() * 0.12);
          }
          set.mesh.setColorAt(i, col);
          if (set.sp === 'droop') {
            // dried clusters hang from the twig: mostly upright card, turned about the vertical
            e.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, Math.PI + (rand() - 0.5) * 0.6);
          } else e.set(rand() * Math.PI, rand() * Math.PI * 2, rand() * Math.PI);
          q.setFromEuler(e);
          const sc = L.leafScale * (0.75 + rand() * 0.55);
          m4.compose(sl.p.clone().addScaledVector(sl.dir, 0.05), q, new THREE.Vector3(sc, sc, sc));
          set.mesh.setMatrixAt(i, m4);
        }
        set.mesh.instanceMatrix.needsUpdate = true;
        if (set.mesh.instanceColor) set.mesh.instanceColor.needsUpdate = true;
      }
      farMat.map = L.farLeafy ? farLeafy : farBare;
      farMat.color.set(L.farTint);
      farMat.needsUpdate = true;
      // 第二十五轮 spring only: young leaves let backlight through; leaf edges anti-aliased
      leafU.uLeafTrans.value = s === 'spring' ? 1 : 0;
      for (const set of leafSets) {
        const m = set.mesh.material as THREE.MeshStandardMaterial;
        const a2c = s === 'spring';
        if (m.alphaToCoverage !== a2c) {
          m.alphaToCoverage = a2c; // MSAA coverage instead of a hard alpha cut: less shimmer when walking
          m.needsUpdate = true;
        }
        // leaves inside the crown lie in the shade of the outer ones (spring; other seasons unchanged)
        if (set.mesh.receiveShadow !== a2c) {
          set.mesh.receiveShadow = a2c;
          m.needsUpdate = true;
        }
      }
      // winter: falling snow, haze and lying snow follow the snow setting; other seasons: none
      const look = L.snow ? SNOW_LOOK[snowMode] : null;
      snowfall.setMode(L.snow ? snowMode : 'off');
      fog.density = look ? look.fog : L.fogDensity;
      snowGroundMat.opacity = look ? look.ground : L.groundSnow;
      snowCoverU.uSnowCover.value = look ? look.cover : 0;
      reveal.visible = !!look?.reveal;
      // 第四十九轮：春、夏地上没有黄叶；冬天只剩墙脚、树池里少量残叶
      litterMat.opacity = { spring: 0, summer: 0, autumn: 1, winter: 0.22 }[s];
      litter.visible = litterMat.opacity > 0;
      groundMat.roughness = 1 - 0.4 * L.groundWet; // damp ground in winter
      groundMat.color.setScalar(1 - 0.18 * L.groundWet);
      // outdoor sky light for the outdoor materials
      const next = pmrem.fromScene(envScene, 0, 0.1, 30, { size: 64 });
      for (const m of outdoorMats) {
        m.envMap = next.texture;
        m.envMapIntensity = OUTDOOR_SKY_LIGHT * ((m.userData.skyVis as number | undefined) ?? 1); // the open sky lights the outdoors; recesses see less of it
      }
      // 第二十七轮 spring: a leaf in a crown sees about four fifths of the open sky on average [估算] (the rest is
      // other leaves): less flat fill, so lit young leaves and shaded deeper green separate
      if (s === 'spring') for (const set of leafSets) (set.mesh.material as THREE.MeshStandardMaterial).envMapIntensity *= 0.8;
      envRT?.dispose();
      envRT = next;
    },
    update(dt: number, gust: number, windOn: boolean, sunDir: THREE.Vector3, sunFactor: number, cloudsMove = false) {
      // the classic (winter) sky dims a little with the sun; the cloud sky's brightness is the clouds' own
      cloudSky.setBright(cloudSky.classic ? 0.88 + 0.12 * sunFactor : 1);
      if (windOn) windU.uWindTime.value += dt;
      windU.uWindGust.value = gust;
      skyU.uSunDir.value.copy(sunDir);
      if (!cloudSky.classic) {
        cloudSky.setSun(sunDir);
        sunThroughAir(elevOf(sunDir), cloudSun);
        cloudSky.setSunColor(cloudSun);
        cloudSky.update(dt, cloudsMove);
      }
      leafU.uSunWorld.value.copy(sunDir);
      leafU.uLeafTransCol.value.setRGB(1.0, 0.92, 0.74).multiplyScalar(0.4 * sunFactor);
    },
    get skyPreset() {
      return skyPreset;
    },
    /** 第二十六轮: afternoon / dusk sky (the sun position itself is set by the daylight). */
    setSky(p: SkyPreset) {
      skyPreset = p; // applied by the next setSeason (Game.applySeason)
    },
    /** Sky light colours for the indoor solver (afternoon: the calibrated season colours). */
    giSky() {
      return giSky(season);
    },
    /** 0..1 share of the sun hidden by the clouds in the picture right now. */
    get sunBlock() {
      return cloudSky.sunBlock;
    },
    setCloudQuality(q: 'high' | 'smooth') {
      cloudSky.setQuality(q);
    },
    cloudSky,
    get snowMode() {
      return snowMode;
    },
    /** Winter snow: 'heavy' (default), 'light' or 'off'. Takes effect in winter only. */
    setSnow(m: SnowMode, sunDir: THREE.Vector3) {
      snowMode = m;
      api.setSeason(season, sunDir);
    },
    setSnowQuality(q: 'high' | 'smooth') {
      snowfall.setQuality(q);
    },
    /** Per frame, after update(): the snowfall needs the camera for its flake sizes. */
    updateSnow(dt: number, gust: number, camera: THREE.PerspectiveCamera, viewportH: number) {
      snowfall.update(dt, gust, camera, viewportH, fog, skyU.uHorizon.value);
    },
    /** For checks: GPU-side objects that a season switch could leak. */
    debugCounts() {
      let branchTris = 0;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.material === barkMat) branchTris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
      });
      return { leaves: leafSets.reduce((a, l) => a + l.mesh.count, 0), slots: leafSets.reduce((a, l) => a + l.slots.length, 0), branchTris };
    },
  };
  return api;
}
