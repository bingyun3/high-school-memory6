import * as THREE from 'three';

/**
 * 粉笔灰（第十七轮）：在“Show your idea”成功提交新内容时，从新写上的笔迹附近落下一小撮粉笔灰。
 *
 * - 细小的灰白颗粒（约 2.5–8 mm 的粉笔屑），数量有上限（MAX），从新笔迹里随机取一部分位置出发；
 * - 先被“拍”离板面一点点，然后在空气阻力下慢慢下落、淡出，1–2 秒结束，落不到地面；
 * - 是 3D 场景里的真实小面片：参与深度遮挡，用和教室一样的受光材质（直射光、阴影、间接光），不发光；
 * - 资源只建一次、反复复用；播放结束后隐藏并停止更新。
 */
const MAX = 140;

function dotTexture() {
  // a small, slightly irregular opaque flake with a short soft edge (not a glow)
  const s = 32;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, '#fff');
  grd.addColorStop(0.55, '#fff');
  grd.addColorStop(0.8, '#777');
  grd.addColorStop(1, '#000');
  g.fillStyle = grd;
  g.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = (s / 2) * (0.78 + 0.22 * Math.abs(Math.sin(i * 2.7)));
    g.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
  }
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class ChalkDust {
  readonly mesh: THREE.InstancedMesh;
  private readonly alpha: THREE.InstancedBufferAttribute;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly age = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  private readonly size = new Float32Array(MAX);
  private count = 0;
  private active = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();

  constructor(parent: THREE.Object3D, private readonly camera: THREE.Camera) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.alpha.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aDustAlpha', this.alpha);
    const mat = new THREE.MeshStandardMaterial({
      color: '#dcd9cf', // grey-white chalk
      roughness: 1,
      metalness: 0,
      alphaMap: dotTexture(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aDustAlpha;\nvarying float vDustAlpha;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDustAlpha = aDustAlpha;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDustAlpha;')
        .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vDustAlpha;');
    };
    mat.customProgramCacheKey = () => 'chalkdust';
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.name = 'chalk-dust';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
  }

  get playing() {
    return this.active;
  }

  /** Start a puff from these board points (world), `normal` pointing off the board into the room. */
  emit(points: THREE.Vector3[], normal: THREE.Vector3) {
    if (!points.length) return;
    const n = Math.min(MAX, points.length);
    const side = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const o = i * 3;
      this.pos[o] = p.x + normal.x * 0.003;
      this.pos[o + 1] = p.y;
      this.pos[o + 2] = p.z + normal.z * 0.003;
      const out = 0.025 + Math.random() * 0.07; // knocked a little off the board
      const lat = (Math.random() - 0.5) * 0.04;
      this.vel[o] = normal.x * out + side.x * lat;
      this.vel[o + 1] = -0.01 - Math.random() * 0.03;
      this.vel[o + 2] = normal.z * out + side.z * lat;
      // staggered start (the dust keeps trickling for a moment), 1–2 s in all
      this.age[i] = -Math.random() * 0.45;
      this.life[i] = 0.9 + Math.random() * 0.75;
      const big = Math.random() < 0.12;
      this.size[i] = big ? 0.0055 + Math.random() * 0.003 : 0.0026 + Math.random() * 0.0022;
      this.alpha.array[i] = 0;
    }
    this.count = n;
    this.mesh.count = n;
    this.mesh.visible = true;
    this.active = true;
    this.update(0);
  }

  update(dt: number) {
    if (!this.active) return;
    this.camera.getWorldQuaternion(this.q); // billboards: face the viewer, so they are lit like a speck
    let alive = 0;
    const a = this.alpha.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      this.age[i] += dt;
      const t = this.age[i];
      if (t >= this.life[i]) {
        a[i] = 0;
        this.sc.setScalar(0);
      } else {
        alive++;
        if (t > 0) {
          // slow fall under air drag (terminal ≈ 0.15 m/s), the outward push dies out quickly
          const drag = Math.exp(-3.2 * dt);
          this.vel[o] *= drag;
          this.vel[o + 2] *= drag;
          this.vel[o + 1] = this.vel[o + 1] * drag - 0.5 * dt;
          this.vel[o] += (Math.random() - 0.5) * 0.02 * dt; // faint air wobble
          this.vel[o + 2] += (Math.random() - 0.5) * 0.02 * dt;
          this.pos[o] += this.vel[o] * dt;
          this.pos[o + 1] += this.vel[o + 1] * dt;
          this.pos[o + 2] += this.vel[o + 2] * dt;
        }
        const k = t / this.life[i];
        a[i] = t <= 0 ? 0 : Math.min(1, t / 0.08) * (k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55) * 0.85;
        this.sc.setScalar(this.size[i]);
      }
      this.v.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]);
      this.m.compose(this.v, this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.needsUpdate = true;
    if (alive === 0) {
      // finished: hide and stop updating until the next submission
      this.active = false;
      this.mesh.visible = false;
      this.mesh.count = 0;
    }
  }
}
