import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * 手部资产评估页（第十一轮第一阶段）：中性光下查看候选手部模型的手背、手心和抓握姿势。
 * window.__hand.setView('back' | 'palm' | 'grip')
 */
const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#7d8084');
const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room, 0.04).texture;
room.dispose();
scene.environmentIntensity = 0.6;
const key = new THREE.DirectionalLight('#ffffff', 1.6);
key.position.set(0.4, 1, 0.8);
scene.add(key, new THREE.HemisphereLight('#ffffff', '#666666', 0.5));

const camera = new THREE.PerspectiveCamera(30, container.clientWidth / container.clientHeight, 0.01, 10);
const skin = new THREE.MeshPhysicalMaterial({ color: '#d6a383', roughness: 0.55, sheen: 0.25, sheenColor: new THREE.Color('#ffb8a0'), sheenRoughness: 0.6 });
const hand = new THREE.Group();
scene.add(hand);
const bones: Record<string, THREE.Bone> = {};

new GLTFLoader().load('/assets-src/webxr-hand/generic-hand-right.glb', (gltf) => {
  gltf.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) m.material = skin;
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
  });
  hand.add(gltf.scene);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const c = box.getCenter(new THREE.Vector3());
  gltf.scene.position.sub(c);
  (window as unknown as { __hand: unknown }).__hand = { setView, ready: true, bones: Object.keys(bones), dump };
});

const rest = new Map<string, THREE.Quaternion>();
function pose(grip: boolean) {
  for (const [name, b] of Object.entries(bones)) {
    if (!rest.has(name)) rest.set(name, b.quaternion.clone());
    b.quaternion.copy(rest.get(name)!);
  }
  if (!grip) return;
  // pinch-grip on a curtain edge: thumb and index meet first, other fingers curl progressively less
  // The asset's joints are all siblings under the wrist (a flat list, not a parent→child chain),
  // so bending one joint must also carry every joint further out along that finger.
  const chain = (names: string[], rots: THREE.Quaternion[]) => {
    const D = new THREE.Matrix4(); // accumulated rigid motion of the finger so far (wrist space)
    const rest = new THREE.Matrix4();
    const cur = new THREE.Matrix4();
    names.forEach((n, i) => {
      const b = bones[n];
      if (!b) return;
      rest.compose(b.position, b.quaternion, b.scale);
      cur.multiplyMatrices(D, rest);
      if (rots[i]) cur.multiply(new THREE.Matrix4().makeRotationFromQuaternion(rots[i]));
      cur.decompose(b.position, b.quaternion, b.scale);
      D.multiplyMatrices(cur, rest.clone().invert());
    });
  };
  const flex = (a: number, side = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, side, 0));
  // pinch-grip on a curtain edge: index meets the thumb, the others curl progressively more
  const curl: Record<string, number[]> = {
    index: [0.75, 0.8, 0.4],
    middle: [0.85, 0.95, 0.5],
    ring: [0.95, 1.0, 0.55],
    pinky: [1.05, 1.05, 0.6],
  };
  for (const [f, [a, b2, c]] of Object.entries(curl)) {
    chain(
      ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((j) => `${f}-finger-${j}`),
      [new THREE.Quaternion(), flex(a), flex(b2), flex(c)],
    );
  }
  // thumb swings across the palm (opposition) and bends so its pad meets the side of the index
  chain(['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'], [flex(0.45, -0.55), flex(0.35), flex(0.45)]);
}

function setView(v: 'back' | 'palm' | 'grip') {
  pose(v === 'grip');
  // model frame: fingers point -Y, back of the hand faces +X, palm faces -X, thumb toward -Z
  const d = 0.42;
  camera.up.set(0, -1, 0); // fingers up in the image
  if (v === 'back') camera.position.set(d, 0, 0.02);
  else if (v === 'palm') camera.position.set(-d, 0, 0.02);
  else camera.position.set(-0.1, -0.06, -0.4);
  camera.lookAt(0, 0, 0);
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}

renderer.setAnimationLoop(() => renderer.render(scene, camera));

function dump() {
  hand.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const e = new THREE.Euler();
  return Object.entries(bones).map(([n, b]) => {
    b.getWorldPosition(v);
    e.setFromQuaternion(b.quaternion);
    const ax = new THREE.Vector3(0, 0, -1).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()));
    const f = (x: THREE.Vector3) => x.toArray().map((k) => k.toFixed(3)).join(',');
    return `${n.padEnd(34)} pos ${f(v)}  -Z ${f(ax)}  +Y ${f(up)}`;
  }).join('\n');
}
