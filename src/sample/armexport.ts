import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Dev tool (not part of the game): cut the right hand + forearm out of the Rocketbox Male_Adult_01 avatar
 * (MIT, see public/assets/hands/LICENSE-rocketbox.md), crop its body textures to that part of the UV
 * layout and export one small skinned .glb. Run via scripts (puppeteer) → window.__export().
 */
const SRC = '/assets-src/rocketbox/';
const ARM = /^Bip01_R_(Forearm|Hand|Finger\d+)$/;

type Img = { data: Uint8Array; width: number; height: number };
const tga = new TGALoader();
const loadTga = (n: string) => new Promise<Img>((res) => tga.load(SRC + n, (t) => res(t.image as Img)));

/** Crop rows/cols of an RGBA image (row 0 = top = v 1) into a canvas, optionally scaled down. */
function crop(img: Img, c0: number, r0: number, c1: number, r1: number, maxSize: number, fn?: (d: Uint8ClampedArray) => void) {
  const w = c1 - c0, h = r1 - r0;
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  const ctx = src.getContext('2d')!;
  const id = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((r0 + y) * img.width + (c0 + x)) * 4, d = (y * w + x) * 4;
    id.data[d] = img.data[s]; id.data[d + 1] = img.data[s + 1]; id.data[d + 2] = img.data[s + 2]; id.data[d + 3] = 255;
  }
  fn?.(id.data);
  ctx.putImageData(id, 0, 0);
  const k = Math.min(1, maxSize / Math.max(w, h));
  const out = document.createElement('canvas');
  out.width = Math.round(w * k); out.height = Math.round(h * k);
  const o = out.getContext('2d')!;
  o.imageSmoothingQuality = 'high';
  o.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

async function run() {
  const fbx = await new Promise<THREE.Group>((res) => new FBXLoader().load(SRC + 'Male_Adult_01.fbx', res));
  const [color, normal, spec] = await Promise.all(['color', 'normal', 'specular'].map((n) => loadTga(`m002_body_${n}.tga`)));
  let mesh!: THREE.SkinnedMesh;
  fbx.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
  const geo = mesh.geometry;
  const mats = ([] as THREE.Material[]).concat(mesh.material);
  const bodyGroups = geo.groups.filter((g) => mats[g.materialIndex ?? 0].name.includes('body'));
  const armBone = new Set(mesh.skeleton.bones.map((b, i) => (ARM.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const armW = (v: number) => { let s = 0; for (let k = 0; k < 4; k++) if (armBone.has(si.getComponent(v, k))) s += sw.getComponent(v, k); return s; };
  const index = geo.index ? Array.from(geo.index.array) : [...Array(geo.attributes.position.count).keys()];
  const keep: number[] = [];
  for (const bg of bodyGroups) for (let t = bg.start; t < bg.start + bg.count; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (Math.min(armW(a), armW(b), armW(c)) > 0.5) keep.push(a, b, c);
  }
  // compact into a new non-indexed geometry, then weld
  let g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
    const src = geo.attributes[name] as THREE.BufferAttribute;
    const arr = new (src.array.constructor as any)(keep.length * src.itemSize);
    keep.forEach((v, i) => { for (let k = 0; k < src.itemSize; k++) arr[i * src.itemSize + k] = src.array[v * src.itemSize + k]; });
    g.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize, src.normalized));
  }
  g = mergeVertices(g, 1e-6);
  // UV crop window (+ padding for mip bleeding)
  const uv = g.attributes.uv as THREE.BufferAttribute;
  let u0 = 1, u1 = 0, v0 = 1, v1 = 0;
  for (let i = 0; i < uv.count; i++) { u0 = Math.min(u0, uv.getX(i)); u1 = Math.max(u1, uv.getX(i)); v0 = Math.min(v0, uv.getY(i)); v1 = Math.max(v1, uv.getY(i)); }
  const W = color.width, H = color.height, pad = 8;
  const c0 = Math.max(0, Math.floor(u0 * W) - pad), c1 = Math.min(W, Math.ceil(u1 * W) + pad);
  const r0 = Math.max(0, Math.floor((1 - v1) * H) - pad), r1 = Math.min(H, Math.ceil((1 - v0) * H) + pad);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * W - c0) / (c1 - c0), (uv.getY(i) * H - (H - r1)) / (r1 - r0));
  const tex = (cv: HTMLCanvasElement, srgb: boolean, mime: string) => {
    const t = new THREE.CanvasTexture(cv);
    t.flipY = true;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.userData.mimeType = mime;
    return t;
  };
  const MAX = 1024;
  const colorCv = crop(color, c0, r0, c1, r1, MAX);
  const normalCv = crop(normal, c0, r0, c1, r1, MAX);
  // glTF roughness lives in G (metalness in B): derive it from the specular map (shinier = smoother)
  const roughCv = crop(spec, c0, r0, c1, r1, 512, (d) => {
    for (let i = 0; i < d.length; i += 4) { const s = d[i] / 255; d[i] = 0; d[i + 1] = Math.round(255 * THREE.MathUtils.clamp(0.72 - 0.45 * s, 0.25, 0.85)); d[i + 2] = 0; }
  });
  const mat = new THREE.MeshStandardMaterial({ name: 'arm_skin', map: tex(colorCv, true, 'image/jpeg'), normalMap: tex(normalCv, false, 'image/png'), roughnessMap: tex(roughCv, false, 'image/jpeg'), roughness: 1, metalness: 0 });
  const arm = new THREE.SkinnedMesh(g, mat);
  arm.name = 'arm_right';
  arm.bind(mesh.skeleton, mesh.bindMatrix);
  mesh.parent!.add(arm);
  mesh.parent!.remove(mesh);
  const exporter = new GLTFExporter();
  const glb = (await exporter.parseAsync(fbx, { binary: true })) as ArrayBuffer;
  const b = new Uint8Array(glb);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { b64: btoa(s), tris: g.index!.count / 3, verts: g.attributes.position.count, crop: [c0, r0, c1, r1], tex: [colorCv.width, colorCv.height] };
}
(window as any).__export = run;
