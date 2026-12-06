import * as THREE from 'three';

/**
 * 讲桌柜里的体育用品（第十四轮），按真实尺寸建模：
 *  - 篮球：7 号球，周长约 75–78 cm → 直径 0.243 m。表面橙褐色，带颗粒凹凸；黑色球缝：两条互相
 *    垂直的大圆 + 两条各自位于半球内、与“赤道”大圆相交的弧形缝（常见的 8 片式球）。
 *  - 羽毛球拍：YONEX 造型（未指定型号，不写型号名）。总长 0.675 m（国际羽联上限 0.68 m）：
 *    拍框外缘约 0.25 × 0.20 m 的椭圆、中杆约 0.215 m、握柄约 0.19 m；八角形握把缠手胶，
 *    拍框和中杆印 YONEX 字样，拍面有横竖穿线。
 * 局部坐标：球拍沿 +Y（握柄底端在 y = 0，拍头顶端在 y = 0.675），拍面法线为 +Z。
 */
export const BALL_R = 0.243 / 2;
export const RACKET = { length: 0.675, headL: 0.25, headW: 0.2, frameR: 0.0055, shaftL: 0.215, shaftR: 0.0036, gripL: 0.19, gripR: 0.0128, throat: 0.02 };

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, img?: ImageData) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ------------------------------------------------------------------------------------ basketball
/** Distance (radians) from a direction to the nearest seam. */
function seamDistance(x: number, y: number, _z: number) {
  const curve = THREE.MathUtils.degToRad(52); // the curved seams circle the ±X axis at this angle
  const d1 = Math.abs(Math.asin(THREE.MathUtils.clamp(x, -1, 1))); // great circle x = 0
  const d2 = Math.abs(Math.asin(THREE.MathUtils.clamp(y, -1, 1))); // great circle y = 0 ("equator")
  const ax = Math.acos(THREE.MathUtils.clamp(Math.abs(x), -1, 1)); // angle to the nearer of ±X
  const d3 = Math.abs(ax - curve);
  return Math.min(d1, d2, d3);
}

export function basketballMaterial(variant: number) {
  const W = 1024;
  const H = 512;
  seed = 31 + variant * 7;
  const base = variant === 0 ? [196, 96, 44] : [184, 88, 42]; // [估算] 橙褐色，两只略有新旧差别
  const color = canvas(W, H, (g) => {
    const img = g.createImageData(W, H);
    for (let j = 0; j < H; j++) {
      const lat = Math.PI / 2 - (j / H) * Math.PI;
      for (let i = 0; i < W; i++) {
        const lon = (i / W) * Math.PI * 2;
        const x = Math.cos(lat) * Math.cos(lon);
        const y = Math.sin(lat);
        const z = Math.cos(lat) * Math.sin(lon);
        const d = seamDistance(x, y, z);
        const k = (j * W + i) * 4;
        // large-scale wear + fine pebble shading
        const wear = 0.92 + 0.08 * Math.sin(lon * 3 + variant) * Math.cos(lat * 2);
        const peb = 0.94 + rnd() * 0.1;
        let r = base[0] * wear * peb;
        let gg = base[1] * wear * peb;
        let b = base[2] * wear * peb;
        if (d < 0.012) {
          r = 28;
          gg = 24;
          b = 22; // rubber seam
        } else if (d < 0.02) {
          const t = (d - 0.012) / 0.008; // seam edge darkens into the groove
          r *= 0.55 + 0.45 * t;
          gg *= 0.55 + 0.45 * t;
          b *= 0.55 + 0.45 * t;
        }
        img.data[k] = r;
        img.data[k + 1] = gg;
        img.data[k + 2] = b;
        img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
  // bump: pebbles (≈ 2 mm bumps) and recessed seams
  const bump = canvas(W, H, (g) => {
    g.fillStyle = 'rgb(150,150,150)';
    g.fillRect(0, 0, W, H);
    for (let n = 0; n < 60000; n++) {
      const v = 160 + rnd() * 70;
      g.fillStyle = `rgb(${v},${v},${v})`;
      const i = rnd() * W;
      const j = rnd() * H;
      const lat = Math.PI / 2 - (j / H) * Math.PI;
      g.beginPath();
      g.ellipse(i, j, 1.3 / Math.max(0.2, Math.cos(lat)), 1.3, 0, 0, Math.PI * 2);
      g.fill();
    }
    const img = g.getImageData(0, 0, W, H);
    for (let j = 0; j < H; j++) {
      const lat = Math.PI / 2 - (j / H) * Math.PI;
      for (let i = 0; i < W; i++) {
        const lon = (i / W) * Math.PI * 2;
        const d = seamDistance(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
        if (d < 0.016) {
          const k = (j * W + i) * 4;
          img.data[k] = img.data[k + 1] = img.data[k + 2] = 20 + (d / 0.016) * 80;
        }
      }
    }
    g.putImageData(img, 0, 0);
  });
  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 1.6, roughness: 0.78, metalness: 0 });
}

export function createBasketball(variant: number) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 64, 40), basketballMaterial(variant));
  m.castShadow = m.receiveShadow = true;
  m.name = 'basketball';
  return m;
}

// ------------------------------------------------------------------------------------ racket
export interface RacketStyle {
  frame: string;
  accent: string;
  text: string; // colour of the YONEX lettering
  grip: string;
  strings: string;
}
/** three different colourways so each racket can be told apart */
export const RACKET_STYLES: RacketStyle[] = [
  { frame: '#1d2f6b', accent: '#f07a1a', text: '#ffffff', grip: '#1b1b1d', strings: '#f4f1e6' },
  { frame: '#f2f2ef', accent: '#1a1a1a', text: '#111111', grip: '#e9e9e4', strings: '#dfe7f0' },
  { frame: '#b3172b', accent: '#1a1a1a', text: '#ffffff', grip: '#c21b2f', strings: '#f3f0dc' },
];

function yonexDecal(style: RacketStyle, w: number, h: number) {
  const c = canvas(w, h, (g) => {
    g.fillStyle = style.frame;
    g.fillRect(0, 0, w, h);
    g.fillStyle = style.accent;
    g.fillRect(0, 0, w, h * 0.12);
    g.fillRect(0, h * 0.88, w, h * 0.12);
    g.fillStyle = style.text;
    g.font = `900 ${Math.round(h * 0.62)}px "Arial Black", Helvetica, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('YONEX', w / 2, h * 0.53);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function stringTexture(style: RacketStyle) {
  const S = 512;
  const c = canvas(S, S, (g) => {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = style.strings;
    g.lineWidth = 2.2;
    const mains = 22;
    const crosses = 24;
    for (let i = 0; i <= mains; i++) {
      const x = (i / mains) * S;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, S);
      g.stroke();
    }
    for (let j = 0; j <= crosses; j++) {
      const y = (j / crosses) * S;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(S, y);
      g.stroke();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function gripTexture(style: RacketStyle) {
  const c = canvas(64, 256, (g) => {
    g.fillStyle = style.grip;
    g.fillRect(0, 0, 64, 256);
    // overlapping wraps of grip tape (diagonal bands)
    for (let y = -64; y < 256 + 64; y += 22) {
      g.strokeStyle = 'rgba(0,0,0,0.28)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(64, y + 18);
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.beginPath();
      g.moveTo(0, y + 3);
      g.lineTo(64, y + 21);
      g.stroke();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createRacket(style: RacketStyle) {
  const R = RACKET;
  const g = new THREE.Group();
  g.name = 'racket';
  const frameMat = new THREE.MeshStandardMaterial({ color: style.frame, roughness: 0.32, metalness: 0.15 });
  const accentMat = new THREE.MeshStandardMaterial({ color: style.accent, roughness: 0.35, metalness: 0.1 });
  const headCY = R.length - R.headL / 2;
  const a = R.headW / 2; // semi-axis across
  const b = R.headL / 2; // semi-axis along the racket

  // frame: a tube around the oval, slightly squarer at the top like modern isometric heads
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const sq = s > 0 ? 1 + 0.06 * Math.pow(Math.abs(c), 2) * s : 1; // isometric shoulders
    pts.push(new THREE.Vector3(a * c * sq, headCY + b * s, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  const frame = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, R.frameR, 8, true), frameMat);
  frame.scale.z = 0.75; // frame profile is deeper across than through the face
  g.add(frame);
  // strings: an oval bed just inside the frame
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, a - R.frameR * 0.9, b - R.frameR * 0.9, 0, Math.PI * 2, false, 0);
  const bedGeo = new THREE.ShapeGeometry(shape, 48);
  bedGeo.computeBoundingBox();
  const bb = bedGeo.boundingBox!;
  const uv = bedGeo.attributes.uv as THREE.BufferAttribute;
  const pos = bedGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
  const bed = new THREE.Mesh(bedGeo, new THREE.MeshStandardMaterial({ map: stringTexture(style), alphaTest: 0.35, transparent: false, side: THREE.DoubleSide, roughness: 0.5 }));
  bed.position.y = headCY;
  bed.castShadow = true;
  g.add(bed);
  // throat: two short arms from the bottom of the frame into the shaft (T-joint)
  const throatTop = R.length - R.headL + 0.004;
  const shaftTop = throatTop - R.throat;
  for (const sx of [-1, 1]) {
    const from = new THREE.Vector3(sx * a * 0.42, throatTop + 0.012, 0);
    const to = new THREE.Vector3(0, shaftTop, 0);
    const len = from.distanceTo(to);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(R.frameR * 0.75, R.shaftR * 1.2, len, 8), frameMat);
    arm.position.copy(from).add(to).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
    g.add(arm);
  }
  // shaft with the YONEX lettering running along it
  const shaftBottom = shaftTop - R.shaftL;
  const shaftGeo = new THREE.CylinderGeometry(R.shaftR, R.shaftR * 1.15, R.shaftL, 12, 1);
  const shaftTex = yonexDecal(style, 512, 64);
  shaftTex.center.set(0.5, 0.5);
  shaftTex.rotation = Math.PI / 2; // text along the shaft
  shaftTex.repeat.set(1, 2);
  shaftTex.wrapT = THREE.RepeatWrapping;
  const shaft = new THREE.Mesh(shaftGeo, new THREE.MeshStandardMaterial({ map: shaftTex, roughness: 0.3, metalness: 0.2 }));
  shaft.position.y = shaftBottom + R.shaftL / 2;
  g.add(shaft);
  // YONEX on both sides of the frame (printed on the face side, along the straight-ish flanks)
  const decalMat = new THREE.MeshStandardMaterial({ map: yonexDecal(style, 512, 96), roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.085, R.frameR * 1.5), decalMat);
      d.position.set(sx * (a + 0.0002), headCY - 0.01, sz * (R.frameR * 0.75 + 0.0004));
      d.rotation.set(0, sz < 0 ? Math.PI : 0, (sx * Math.PI) / 2);
      g.add(d);
    }
  }
  // cone (joint) between shaft and handle, the handle with grip tape, and the butt cap
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(R.shaftR * 1.2, R.gripR * 0.82, 0.03, 12), accentMat);
  cone.position.y = shaftBottom - 0.012;
  g.add(cone);
  const gripGeo = new THREE.CylinderGeometry(R.gripR, R.gripR * 1.05, R.gripL - 0.03, 8, 1);
  const grip = new THREE.Mesh(gripGeo, new THREE.MeshStandardMaterial({ map: gripTexture(style), roughness: 0.85 }));
  grip.position.y = (R.gripL - 0.03) / 2 + 0.008;
  g.add(grip);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(R.gripR * 1.1, R.gripR * 1.1, 0.008, 8), accentMat);
  cap.position.y = 0.004;
  g.add(cap);
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.castShadow = m.receiveShadow = true;
  });
  return g;
}

/** Sample points on a racket's solid parts (local space), for overlap checks. */
export function racketSamplePoints() {
  const R = RACKET;
  const pts: { p: THREE.Vector3; r: number }[] = [];
  const headCY = R.length - R.headL / 2;
  for (let i = 0; i < 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    pts.push({ p: new THREE.Vector3((R.headW / 2) * Math.cos(t), headCY + (R.headL / 2) * Math.sin(t), 0), r: R.frameR });
  }
  for (let y = 0; y <= R.length - R.headL; y += 0.01) pts.push({ p: new THREE.Vector3(0, y, 0), r: y < R.gripL ? R.gripR * 1.1 : R.shaftR * 1.3 });
  // the string bed as a thin disc
  for (let i = 0; i < 40; i++) {
    const u = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd());
    pts.push({ p: new THREE.Vector3((R.headW / 2 - 0.01) * rr * Math.cos(u), headCY + (R.headL / 2 - 0.01) * rr * Math.sin(u), 0), r: 0.001 });
  }
  return pts;
}

