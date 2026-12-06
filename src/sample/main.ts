import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createDesk } from '../game/models/deskModel';
import { createFurnitureMaterials } from '../game/models/furnitureParts';
import { createStool } from '../game/models/stoolModel';
import { floorTexture, wallTileTexture } from '../game/textures';

/**
 * 课桌 / 方凳样品展示页（独立于教室场景，不影响游戏）。
 * 打开 /sample.html 查看；window.__sample.setView('desk'|'stool'|'both', 'front'|'side'|'oblique') 切换视角。
 */
const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d9dcdf');
const pmrem = new THREE.PMREMGenerator(renderer);
const room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room, 0.04).texture;
room.dispose();
pmrem.dispose();
scene.environmentIntensity = 0.42;

const camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.02, 30);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// ---- surroundings like the photos: grey square floor tiles, white wall tiles ----
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const floorMap = floorTexture([6 / 1.6, 6 / 1.6]);
floorMap.anisotropy = maxAniso;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshStandardMaterial({ map: floorMap, color: '#aeb6bf', roughness: 0.32 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const wallMap = wallTileTexture();
wallMap.repeat.set(6 / 0.6, 2.4 / 0.9);
const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.4), new THREE.MeshStandardMaterial({ map: wallMap, roughness: 0.18 }));
wall.position.set(0, 1.2, -1.1);
wall.receiveShadow = true;
scene.add(wall);

// ---- lights: soft sky fill + window light from the left ----
scene.add(new THREE.HemisphereLight('#eef3f8', '#8d8b86', 0.55));
const sun = new THREE.DirectionalLight('#fff3e2', 2.6);
sun.position.set(-2.5, 3.2, 1.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 10 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.01;
sun.shadow.radius = 4;
scene.add(sun);
const fill = new THREE.DirectionalLight('#e9f0ff', 0.6);
fill.position.set(2, 2.5, 2.5);
scene.add(fill);

// ---- samples ----
const M = createFurnitureMaterials();
for (const t of [M.textures.topWood.map, M.textures.seatWood.map]) t.anisotropy = maxAniso;
const desk = createDesk(M);
desk.position.set(-0.4, 0, 0);
scene.add(desk);
const stool = createStool(M);
stool.position.set(0.45, 0, 0.12);
scene.add(stool);

type Target = 'desk' | 'stool' | 'both';
type View = 'front' | 'side' | 'oblique';
const VIEWS: Record<Target, { center: THREE.Vector3; cams: Record<View, THREE.Vector3> }> = {
  desk: {
    center: new THREE.Vector3(-0.4, 0.43, 0),
    cams: { front: new THREE.Vector3(0, 0.12, 1.45), side: new THREE.Vector3(-1.45, 0.12, 0.02), oblique: new THREE.Vector3(0.85, 0.75, 1.05) },
  },
  stool: {
    center: new THREE.Vector3(0.45, 0.24, 0.12),
    cams: { front: new THREE.Vector3(0, 0.1, 1.0), side: new THREE.Vector3(1.0, 0.1, 0.0), oblique: new THREE.Vector3(0.65, 0.6, 0.75) },
  },
  both: {
    center: new THREE.Vector3(0, 0.38, 0.05),
    cams: { front: new THREE.Vector3(0, 0.25, 2.0), side: new THREE.Vector3(-2.0, 0.3, 0.3), oblique: new THREE.Vector3(1.25, 1.05, 1.55) },
  },
};

function setView(target: Target, view: View) {
  desk.visible = target !== 'stool';
  stool.visible = target !== 'desk';
  const v = VIEWS[target];
  controls.target.copy(v.center);
  camera.position.copy(v.center).add(v.cams[view]);
  camera.lookAt(v.center);
  controls.update();
}

const bar = document.getElementById('bar')!;
const labels: Record<Target, string> = { desk: '课桌', stool: '方凳', both: '全部' };
const viewLabels: Record<View, string> = { front: '正面', side: '侧面', oblique: '斜视' };
for (const t of ['both', 'desk', 'stool'] as Target[])
  for (const v of ['front', 'side', 'oblique'] as View[]) {
    const b = document.createElement('button');
    b.textContent = `${labels[t]}·${viewLabels[v]}`;
    b.onclick = () => setView(t, v);
    bar.appendChild(b);
  }
setView('both', 'oblique');

window.addEventListener('resize', () => {
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
});

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

(window as unknown as { __sample: unknown }).__sample = { setView, ready: true };
