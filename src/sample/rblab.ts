import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Rocketbox 资产评估：整体、右手手背/手心/抓握（中性光）。 window.__rb.view(name) */
const SRC = '/assets-src/rocketbox/';
const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
container.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#7d8084');
const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room, 0.04).texture;
scene.environmentIntensity = 0.6;
const key = new THREE.DirectionalLight('#ffffff', 1.6);
key.position.set(0.5, 1, 0.8);
scene.add(key, new THREE.HemisphereLight('#ffffff', '#666666', 0.5));
const camera = new THREE.PerspectiveCamera(30, container.clientWidth / container.clientHeight, 0.01, 50);

const tga = new TGALoader();
const tex = (n: string, srgb: boolean) =>
  new Promise<THREE.Texture>((res) => tga.load(SRC + n, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; res(t); }));

const bones: Record<string, THREE.Bone> = {};
const rest = new Map<THREE.Bone, THREE.Quaternion>();
let model: THREE.Group;

Promise.all([
  new Promise<THREE.Group>((res) => new FBXLoader().load(SRC + 'Male_Adult_01.fbx', res)),
  tex('m002_body_color.tga', true),
  tex('m002_body_normal.tga', false),
  tex('m002_body_specular.tga', false),
]).then(([fbx, color, normal, spec]) => {
  model = fbx;
  const skin = new THREE.MeshPhysicalMaterial({ map: color, normalMap: normal, roughness: 0.55, specularIntensityMap: spec, specularIntensity: 0.6, sheen: 0.2, sheenColor: new THREE.Color('#ffc0a8'), sheenRoughness: 0.6 });
  // evaluation only: show just the right arm (the body is at x > -0.3 m)
  renderer.localClippingEnabled = true;
  skin.clippingPlanes = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), -0.3)];
  skin.clipShadows = true;
  fbx.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      const mats = ([] as THREE.Material[]).concat(m.material);
      m.material = mats.map((mm) => (mm.name.includes('body') ? skin : new THREE.MeshStandardMaterial({ color: '#555', transparent: true, opacity: 0.0 })));
      m.frustumCulled = false;
    }
    if ((o as THREE.Bone).isBone) { bones[o.name] = o as THREE.Bone; rest.set(o as THREE.Bone, o.quaternion.clone()); }
  });
  fbx.scale.setScalar(0.01); // FBX in centimetres
  scene.add(fbx);
  fbx.updateMatrixWorld(true);
  (window as any).__rb = { ready: true, view, dump, probe };
});

function dump() {
  const v = new THREE.Vector3();
  return ['Bip01_R_Forearm', 'Bip01_R_Hand', 'Bip01_R_Finger0', 'Bip01_R_Finger1', 'Bip01_R_Finger11', 'Bip01_R_Finger12', 'Bip01_R_Finger4']
    .map((n) => { bones[n].getWorldPosition(v); return n + ' ' + v.toArray().map((x) => x.toFixed(3)).join(','); }).join('\n');
}

/** Biped finger frames: flexion toward the palm is +Z about each joint (measured by probe()). */
function pose(grip: boolean) {
  for (const [b, q] of rest) b.quaternion.copy(q);
  if (!grip) return;
  const W = window as any;
  const curl: [string, number[]][] = W.CURL ?? [['2', [0.95, 1.0, 0.5]], ['3', [1.05, 1.05, 0.55]], ['4', [1.15, 1.1, 0.6]]];
  for (const [f, angs] of curl) ['', '1', '2'].forEach((s, i) => bones[`Bip01_R_Finger${f}${s}`]?.rotateZ(angs[i]));
  // thumb: CCD IK so the thumb pad meets the pad of the index tip (opposition)
  model.updateMatrixWorld(true);
  const wp = (n: string) => bones[n].getWorldPosition(new THREE.Vector3());
  const tipOf = (a: string, b: string, k: number) => { const pa = wp(a), pb = wp(b); return pb.clone().add(pb.clone().sub(pa).multiplyScalar(k)); };
  const idxPad = wp('Bip01_R_Finger12').lerp(tipOf('Bip01_R_Finger11', 'Bip01_R_Finger12', 0.75), 0.55);
  // push the target a little toward the palm side so the pads (not the nails) meet
  const palmN = handNormal(); // points out of the palm
  idxPad.addScaledVector(palmN, 0.009);
  // CCD where every joint except the thumb base is a hinge about its local Z (the finger's flex axis)
  const ccd = (names: string[], tip: () => THREE.Vector3, target: THREE.Vector3, iters: number, freeBase: boolean) => {
    const chain = names.map((n) => bones[n]);
    for (let it = 0; it < iters; it++) {
      chain.forEach((b, ci) => {
        model.updateMatrixWorld(true);
        const bp = b.getWorldPosition(new THREE.Vector3());
        const wq = b.getWorldQuaternion(new THREE.Quaternion());
        let v1 = tip().sub(bp);
        let v2 = target.clone().sub(bp);
        const hinge = !(freeBase && ci === chain.length - 1);
        let q: THREE.Quaternion;
        if (hinge) {
          const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(wq);
          v1 = v1.projectOnPlane(axis).normalize();
          v2 = v2.projectOnPlane(axis).normalize();
          let ang = Math.atan2(new THREE.Vector3().crossVectors(v1, v2).dot(axis), v1.dot(v2));
          // limit range: current flex (relative to rest, about Z) stays within [-0.1, 1.7]
          const cur = new THREE.Euler().setFromQuaternion(rest.get(b)!.clone().invert().multiply(b.quaternion)).z;
          const thumb = b.name.startsWith('Bip01_R_Finger0');
          const next = THREE.MathUtils.clamp(cur + ang, thumb ? (window as any).TLO ?? -0.1 : -0.1, thumb ? (window as any).THI ?? 1.7 : 1.7);
          ang = THREE.MathUtils.clamp(next - cur, -0.2, 0.2);
          q = new THREE.Quaternion().setFromAxisAngle(axis, ang);
        } else {
          q = new THREE.Quaternion().setFromUnitVectors(v1.normalize(), v2.normalize());
          const a = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
          if (a > 0.15) q.slerp(new THREE.Quaternion(), 1 - 0.15 / a);
        }
        const pq = b.parent!.getWorldQuaternion(new THREE.Quaternion());
        b.quaternion.copy(pq.invert().multiply(q).multiply(wq));
      });
    }
    model.updateMatrixWorld(true);
  };
  const thumbTip = () => tipOf('Bip01_R_Finger01', 'Bip01_R_Finger02', 0.8);
  const indexPad = () => wp('Bip01_R_Finger12').lerp(tipOf('Bip01_R_Finger11', 'Bip01_R_Finger12', 0.75), 0.55).addScaledVector(palmN, 0.007);
  // index: one natural curl (ratio prox : mid : distal = 1 : 1.1 : 0.6), amount chosen so its pad sits
  // where the thumb can comfortably reach (≈ 85 % of the thumb's length from the thumb base)
  const thumbLen = wp('Bip01_R_Finger0').distanceTo(wp('Bip01_R_Finger01')) + wp('Bip01_R_Finger01').distanceTo(wp('Bip01_R_Finger02')) + wp('Bip01_R_Finger02').distanceTo(thumbTip());
  const idx = ['Bip01_R_Finger1', 'Bip01_R_Finger11', 'Bip01_R_Finger12'].map((n) => bones[n]);
  const setIdx = (k: number) => { idx.forEach((b, i) => b.quaternion.copy(rest.get(b)!).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), k * [1, 1.1, 0.6][i]))); model.updateMatrixWorld(true); };
  // cloth pinch (lateral pinch): index half-curled, the thumb pad presses the cloth against the
  // thumb-side of the index's middle phalanx — how a curtain edge is actually held
  const best = W.IDXK ?? 1.0;
  setIdx(best);
  const radial = wp('Bip01_R_Finger1').sub(wp('Bip01_R_Finger4')).normalize(); // toward the thumb side
  const tgt = wp('Bip01_R_Finger11').lerp(wp('Bip01_R_Finger12'), W.LERP ?? 0.5).addScaledVector(radial, W.RAD ?? 0.009).addScaledVector(palmN, W.PN ?? 0.006);
  W.__reach = [wp('Bip01_R_Finger0').distanceTo(tgt), wp('Bip01_R_Finger01').distanceTo(tgt)];
  ccd(['Bip01_R_Finger02', 'Bip01_R_Finger01', 'Bip01_R_Finger0'], thumbTip, tgt, 20, true);
  W.__log = ['k', best.toFixed(2), 'gap', thumbTip().distanceTo(tgt).toFixed(4), 'thumbLen', thumbLen.toFixed(3)];
  idxPad.copy(indexPad());
  W.__gap = tipOf('Bip01_R_Finger01', 'Bip01_R_Finger02', 0.8).distanceTo(idxPad);
}
(window as any).SGN = -1;

function handNormal() {
  const hand = bones['Bip01_R_Hand'].getWorldPosition(new THREE.Vector3());
  const mid = bones['Bip01_R_Finger2'].getWorldPosition(new THREE.Vector3());
  const along = mid.clone().sub(hand).normalize();
  const thumb = bones['Bip01_R_Finger4'].getWorldPosition(new THREE.Vector3()).sub(bones['Bip01_R_Finger1'].getWorldPosition(new THREE.Vector3()));
  return new THREE.Vector3().crossVectors(along, thumb).normalize();
}
function view(v: string) {
  pose(v.startsWith('grip'));
  model.updateMatrixWorld(true);
  const hand = bones['Bip01_R_Hand'].getWorldPosition(new THREE.Vector3());
  const mid = bones['Bip01_R_Finger2'].getWorldPosition(new THREE.Vector3());
  const c = hand.clone().lerp(mid, 0.6);
  // hand frame: along = wrist→fingers; normal from the thumb side
  const along = mid.clone().sub(hand).normalize();
  const thumb = bones['Bip01_R_Finger0'].getWorldPosition(new THREE.Vector3()).sub(hand);
  const side = thumb.clone().sub(along.clone().multiplyScalar(thumb.dot(along))).normalize();
  const nrm = new THREE.Vector3().crossVectors(along, side).normalize();
  camera.up.copy(along);
  const d = v.startsWith('grip') ? 0.3 : 0.4;
  if (v === 'full') { camera.up.set(0, 1, 0); camera.position.set(0, 1.0, 4.2); camera.lookAt(0, 0.9, 0); }
  else {
    let dir = nrm.clone();
    if (v === 'palm') dir.negate();
    if (v === 'grip') dir = side.clone().multiplyScalar(0.85).add(nrm.clone().multiplyScalar(-0.35)).normalize();
    if (v === 'gripside') dir = side.clone();
    if (v === 'gripback') dir = nrm.clone().multiplyScalar(0.75).add(side.clone().multiplyScalar(0.6)).normalize();
    if (v === 'back2') dir = nrm.clone().negate();
    camera.position.copy(c).addScaledVector(dir, d);
    camera.lookAt(c);
  }
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(() => renderer.render(scene, camera));

/** Which way does a -Z rotation bend the middle finger: toward the palm or the back of the hand? */
function probe() {
  for (const [b, q] of rest) b.quaternion.copy(q);
  model.updateMatrixWorld(true);
  const n = handNormal(); // out of the palm: a correct flex moves the tip this way (> 0)
  const tip = () => bones['Bip01_R_Finger22'].getWorldPosition(new THREE.Vector3());
  const t0 = tip();
  bones['Bip01_R_Finger2'].rotateZ(0.6);
  model.updateMatrixWorld(true);
  const d = tip().sub(t0).dot(n);
  // also where the camera of each view sits relative to the hand normal
  return { tipMoveTowardPalm: d.toFixed(4), normal: n.toArray().map((x) => x.toFixed(2)) };
}
