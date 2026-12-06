import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import armUrl from '../assets/hands/arm_right.glb?url';

/**
 * 第一人称右手臂（第十一轮）。
 *
 * 手和前臂：Microsoft Rocketbox 写实人物库 Male_Adult_01 的右手+前臂（MIT 许可，来源与许可见
 * public/assets/hands/LICENSE-rocketbox.md），带完整骨骼（上臂、前臂、手、五指各三节）与蒙皮，
 * 颜色/法线/粗糙度贴图。由 src/sample/armexport.ts 从原始 FBX 截取导出为 src/assets/hands/arm_right.glb。
 *
 * 袖子：[照片] 校服为天蓝色运动外套，袖外侧一条深蓝色条纹、两侧细白边，深蓝色长罗纹袖口。
 * 袖子按手臂网格的实际粗细生成（有厚度、袖口有卷边），绑定在同一套骨骼上，随肘、腕弯曲。
 *
 * 姿势：肩点固定在“身体”上（只随身体位置和朝向，不随低头抬头）；手由捏合点驱动——给出世界空间的
 * 捏合目标和手的朝向，两骨 IK 求肘和腕，前臂分担一部分腕部旋转，手指在几个预计算姿势之间插值。
 */

// ---------------------------------------------------------------- uniform materials
const SLEEVE_BLUE = '#4fb3e6';
const NAVY = '#1b2547';

function sleeveTextures() {
  // u = around the sleeve (0.5 = outer/lateral side), v = along the sleeve
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = SLEEVE_BLUE;
  g.fillRect(0, 0, W, H);
  // fine knit: faint horizontal + vertical threads
  for (let y = 0; y < H; y += 2) {
    g.fillStyle = `rgba(255,255,255,${0.025 + 0.02 * Math.random()})`;
    g.fillRect(0, y, W, 1);
  }
  // navy stripe with white piping on the outside of the arm: ≈ 2.4 cm on a ≈ 30 cm circumference
  const sw = W * 0.08;
  const px = W * 0.011;
  g.fillStyle = '#f2f4f6';
  g.fillRect(W / 2 - sw / 2 - px, 0, sw + px * 2, H);
  g.fillStyle = NAVY;
  g.fillRect(W / 2 - sw / 2, 0, sw, H);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  // knit relief
  const b = document.createElement('canvas');
  b.width = b.height = 128;
  const bg = b.getContext('2d')!;
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) for (let x = 0; x < 128; x += 2) {
    const v = 110 + Math.random() * 60;
    bg.fillStyle = `rgb(${v},${v},${v})`;
    bg.fillRect(x + (y % 4 ? 1 : 0), y, 1, 1);
  }
  const bump = new THREE.CanvasTexture(b);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(70, 40);
  return { map, bump };
}

function cuffTextures() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = NAVY;
  g.fillRect(0, 0, 512, 16);
  // ribs: ~72 around the wrist
  for (let i = 0; i < 72; i++) {
    const x = (i / 72) * 512;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(x, 0, 2, 16);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(x + 3, 0, 2, 16);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const bc = document.createElement('canvas');
  bc.width = 512;
  bc.height = 4;
  const bg = bc.getContext('2d')!;
  for (let x = 0; x < 512; x++) {
    const v = 128 + 110 * Math.sin((x / 512) * 72 * Math.PI * 2);
    bg.fillStyle = `rgb(${v},${v},${v})`;
    bg.fillRect(x, 0, 1, 4);
  }
  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = THREE.RepeatWrapping;
  return { map, bump };
}

// ---------------------------------------------------------------- helpers
const FINGERS = [0, 1, 2, 3, 4]; // 0 thumb, 1 index … 4 little finger (3ds Max Biped naming)
const fingerBones = (f: number) => ['', '1', '2'].map((s) => `Bip01_R_Finger${f}${s}`);
const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

type Pose = Map<THREE.Bone, THREE.Quaternion>;

export interface FingerState {
  /** 0 = relaxed, 1 = open / ready */
  open: number;
  /** thumb and index close on the cloth */
  pinch: number;
  /** middle, ring and little finger close */
  close: number;
}

/** One right arm in first person. Load is asynchronous; `ready` tells when it can be posed. */
export class FirstPersonArm {
  /** follows the body: player position and yaw, but not the head's pitch */
  readonly body = new THREE.Group();
  ready = false;
  private model!: THREE.Group;
  private bones: Record<string, THREE.Bone> = {};
  private rest: Pose = new Map();
  private poses: Record<'relax' | 'open' | 'pinch' | 'grip', Pose> = { relax: new Map(), open: new Map(), pinch: new Map(), grip: new Map() };
  private pinchLocal = new THREE.Vector3(); // contact point between thumb and index, in hand-bone space
  // hand-bone space directions: knuckles, thumb side, the squeeze (thumb pad → index) and where held
  // material leaves the pinch (back through the thumb–index web)
  private alongLocal = new THREE.Vector3();
  private radialLocal = new THREE.Vector3();
  private squeezeLocal = new THREE.Vector3();
  private exitLocal = new THREE.Vector3();
  /** fingertips (index, middle, ring, little) in the grip pose, relative to the pinch, hand-bone space */
  private tipsLocal: THREE.Vector3[] = [];
  /** shoulder in body space (x right, y up, −z forward), relative to the eye */
  readonly shoulder = new THREE.Vector3(0.17, -0.25, 0.07);
  private meshes: THREE.SkinnedMesh[] = [];

  constructor(scene: THREE.Scene, onReady?: () => void) {
    this.body.name = 'first-person-arm';
    this.body.visible = false;
    scene.add(this.body);
    new GLTFLoader().load(armUrl, (gltf) => {
      this.setup(gltf.scene);
      this.ready = true;
      onReady?.();
    });
  }

  private setup(root: THREE.Group) {
    this.model = root;
    // the avatar faces +Z with its right arm along −X; the body rig faces −Z with right = +X
    root.rotation.y = Math.PI;
    root.scale.setScalar(0.01); // exported in the avatar's centimetres
    this.body.add(root);
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bones[o.name] = o as THREE.Bone;
        this.rest.set(o as THREE.Bone, o.quaternion.clone());
      }
    });
    let arm!: THREE.SkinnedMesh;
    root.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) arm = o as THREE.SkinnedMesh;
    });
    const src = arm.material as THREE.MeshStandardMaterial;
    arm.material = new THREE.MeshPhysicalMaterial({
      map: src.map,
      normalMap: src.normalMap,
      roughnessMap: src.roughnessMap,
      roughness: 1,
      metalness: 0,
      // a soft forward-scatter sheen reads as skin rather than plastic
      sheen: 0.25,
      sheenColor: new THREE.Color('#ffc4ad'),
      sheenRoughness: 0.55,
    });
    this.body.updateMatrixWorld(true);
    this.buildSleeve(arm);
    this.meshes.push(arm);
    for (const m of this.meshes) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.receiveShadow = true;
    }
    this.buildPoses();
  }

  /**
   * A bone's bind-pose position in the skinned mesh's geometry space (vertices and bones are related by
   * the bind matrix, not by the mesh's current transform).
   */
  private bindPos(mesh: THREE.SkinnedMesh, name: string) {
    const i = mesh.skeleton.bones.findIndex((b) => b.name === name);
    const p = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert());
    return p.applyMatrix4(mesh.bindMatrix.clone().invert());
  }

  /**
   * Sleeve + ribbed cuff, built in the arm mesh's bind space from the bone chain and the actual girth of
   * the forearm mesh, skinned to the same skeleton (upper arm → elbow blend → forearm).
   */
  private buildSleeve(arm: THREE.SkinnedMesh) {
    const S = this.bindPos(arm, 'Bip01_R_UpperArm');
    const E = this.bindPos(arm, 'Bip01_R_Forearm');
    const Wr = this.bindPos(arm, 'Bip01_R_Hand');
    const foreLen = E.distanceTo(Wr);
    const cm = foreLen / 26; // bind space is in avatar units; the forearm is ≈ 26 cm
    const bones = arm.skeleton.bones;
    const bi = (n: string) => bones.findIndex((b) => b.name === n);
    const iU = bi('Bip01_R_UpperArm');
    const iF = bi('Bip01_R_Forearm');

    // girth of the forearm skin around its axis, per angle, as a function of distance from the wrist
    const pos = arm.geometry.attributes.position;
    const fAxis = E.clone().sub(Wr).normalize();
    // ring frame: e1 = lateral side (+Y in the T-pose, palm down), e2 = forward
    // the avatar's up (+Y of the bind pose) expressed in geometry space
    const up = new THREE.Vector3(0, 1, 0).transformDirection(arm.bindMatrix.clone().invert());
    const frame = (t: THREE.Vector3) => {
      const e1 = up.clone().projectOnPlane(t).normalize();
      const e2 = new THREE.Vector3().crossVectors(t, e1).normalize();
      return { e1, e2 };
    };
    const { e1: fe1, e2: fe2 } = frame(fAxis);
    const BINS = 24;
    const girth = (dFromWrist: number) => {
      const r = new Array(BINS).fill(0);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).sub(Wr);
        const a = v.dot(fAxis);
        if (Math.abs(a - dFromWrist) > 1.3 * cm) continue;
        v.addScaledVector(fAxis, -a);
        const ang = Math.atan2(v.dot(fe2), v.dot(fe1));
        const b = Math.round(((ang / (Math.PI * 2) + 1) % 1) * BINS) % BINS;
        r[b] = Math.max(r[b], v.length());
      }
      const avg = r.filter((x) => x > 0);
      const mean = avg.length ? avg.reduce((a, b) => a + b, 0) / avg.length : 3 * cm;
      return (ang: number) => {
        const f = ((ang / (Math.PI * 2) + 1) % 1) * BINS;
        const a = Math.floor(f) % BINS;
        const b = (a + 1) % BINS;
        const ra = r[a] || mean;
        const rb = r[b] || mean;
        return ra + (rb - ra) * (f - Math.floor(f));
      };
    };

    // --- sleeve body: shoulder → elbow → just above the cuff
    const cuffLen = 6.5 * cm;
    const cuffEnd = 0.8 * cm; // distance of the cuff's open end from the wrist joint
    const cuffStart = cuffEnd + cuffLen;
    const upperLen = S.distanceTo(E);
    const total = upperLen + foreLen - cuffStart + 0.9 * cm; // tucks 9 mm into the cuff
    const ringsN = 64;
    const SEG = 40;
    const uAxis = E.clone().sub(S).normalize();
    const point = (s: number) => (s < upperLen ? S.clone().addScaledVector(uAxis, s) : E.clone().addScaledVector(fAxis.clone().negate(), s - upperLen));
    const tangent = (s: number) => {
      const k = smooth(upperLen - 5 * cm, upperLen + 5 * cm, s);
      return uAxis.clone().lerp(fAxis.clone().negate(), k).normalize();
    };
    const girthCache = new Map<number, (a: number) => number>();
    const foreGirth = (d: number) => {
      const key = Math.round(d / cm);
      if (!girthCache.has(key)) girthCache.set(key, girth(key * cm));
      return girthCache.get(key)!;
    };
    const P: number[] = [];
    const UV: number[] = [];
    const SI: number[] = [];
    const SW: number[] = [];
    const I: number[] = [];
    const rng = (n: number) => {
      const x = Math.sin(n * 127.1) * 43758.5453;
      return x - Math.floor(x);
    };
    for (let ri = 0; ri <= ringsN; ri++) {
      const s = (ri / ringsN) * total;
      const c = point(s);
      const t = tangent(s);
      const { e1, e2 } = frame(t);
      const dWrist = upperLen + foreLen - s; // distance from the wrist along the arm
      // elbow blend for skinning
      const wF = smooth(upperLen - 4 * cm, upperLen + 4 * cm, s);
      for (let si = 0; si <= SEG; si++) {
        const ang = (si / SEG) * Math.PI * 2;
        let r: number;
        if (s < upperLen - 3 * cm) {
          r = THREE.MathUtils.lerp(5.4, 4.7, s / upperLen) * cm; // upper arm (no skin there to measure)
        } else {
          const skin = foreGirth(THREE.MathUtils.clamp(dWrist, 1 * cm, foreLen - 2 * cm))(ang);
          const loose = skin + THREE.MathUtils.lerp(0.75, 1.05, smooth(cuffStart + 4 * cm, foreLen, dWrist)) * cm;
          r = s < upperLen ? Math.max(loose, 4.7 * cm) : loose;
        }
        // folds: compression ridges on the inner elbow, soft diagonal folds along the forearm,
        // and stacked rings where the extra length bunches above the cuff
        const inner = Math.max(0, -Math.sin(ang)); // the elbow crease faces forward in the T-pose
        const elbowZone = Math.exp(-(((s - upperLen) / (5 * cm)) ** 2));
        let fold = 0.05 * elbowZone * inner * Math.sin(s / (1.1 * cm) + 2.5 * Math.cos(ang));
        fold += 0.018 * Math.sin(s / (3.2 * cm) + ang * 2 + rng(3) * 6) * smooth(upperLen, upperLen + 6 * cm, s);
        const bunch = smooth(cuffStart + 8 * cm, cuffStart + 1.5 * cm, dWrist);
        fold += 0.06 * bunch * Math.sin(dWrist / (1.25 * cm) + 0.9 * Math.sin(ang * 2 + 1.3) + rng(7) * 6);
        // gathered into the cuff over the last centimetre
        const tuck = smooth(cuffStart + 1.2 * cm, cuffStart - 0.6 * cm, dWrist);
        r = r * (1 + fold);
        r = THREE.MathUtils.lerp(r, foreGirth(cuffStart)(ang) + 0.5 * cm, tuck);
        const p = c.clone().addScaledVector(e1, Math.cos(ang) * r).addScaledVector(e2, Math.sin(ang) * r);
        P.push(p.x, p.y, p.z);
        UV.push(si / SEG + 0.5, (s / cm) / 30);
        SI.push(iU, iF, 0, 0);
        SW.push(1 - wF, wF, 0, 0);
      }
    }
    for (let ri = 0; ri < ringsN; ri++) for (let si = 0; si < SEG; si++) {
      const a = ri * (SEG + 1) + si;
      const b = a + SEG + 1;
      I.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    geo.setIndex(I);
    geo.computeVertexNormals();
    const st = sleeveTextures();
    const sleeve = new THREE.SkinnedMesh(
      geo,
      new THREE.MeshPhysicalMaterial({ map: st.map, bumpMap: st.bump, bumpScale: 0.6, roughness: 0.62, sheen: 0.45, sheenColor: new THREE.Color('#d9f1ff'), sheenRoughness: 0.5, side: THREE.DoubleSide }),
    );
    sleeve.name = 'sleeve';

    // --- ribbed cuff: elastic band around the wrist with a rolled, thick open end
    const CP: number[] = [];
    const CUV: number[] = [];
    const CSI: number[] = [];
    const CSW: number[] = [];
    const CI: number[] = [];
    const { e1, e2 } = frame(fAxis.clone().negate());
    const thick = 0.45 * cm;
    // profile (distance from the wrist, radius offset over the skin): outer surface → rounded lip → inside
    const prof: [number, number][] = [];
    const NO = 14;
    for (let i = 0; i <= NO; i++) {
      const k = i / NO;
      const d = cuffStart - k * cuffLen;
      const bulge = 0.12 * cm * Math.sin(k * Math.PI); // band is slightly fuller in the middle
      prof.push([d, THREE.MathUtils.lerp(0.62, 0.42, k) * cm + thick + bulge]);
    }
    for (let i = 1; i <= 6; i++) {
      const a = (i / 6) * Math.PI;
      prof.push([cuffEnd - Math.sin(a) * thick * 0.55, 0.42 * cm + thick / 2 + (Math.cos(a) * thick) / 2]);
    }
    prof.push([cuffEnd + 1.6 * cm, 0.5 * cm]);
    for (const [pi, [d, off]] of prof.entries()) {
      const c = Wr.clone().addScaledVector(fAxis, d);
      const skinR = foreGirth(Math.max(1 * cm, d));
      for (let si = 0; si <= SEG; si++) {
        const ang = (si / SEG) * Math.PI * 2;
        const r = skinR(ang) + off;
        const p = c.clone().addScaledVector(e1, Math.cos(ang) * r).addScaledVector(e2, Math.sin(ang) * r);
        CP.push(p.x, p.y, p.z);
        CUV.push(si / SEG, pi / prof.length);
        CSI.push(iF, 0, 0, 0);
        CSW.push(1, 0, 0, 0);
      }
    }
    for (let ri = 0; ri < prof.length - 1; ri++) for (let si = 0; si < SEG; si++) {
      const a = ri * (SEG + 1) + si;
      const b = a + SEG + 1;
      CI.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const cgeo = new THREE.BufferGeometry();
    cgeo.setAttribute('position', new THREE.Float32BufferAttribute(CP, 3));
    cgeo.setAttribute('uv', new THREE.Float32BufferAttribute(CUV, 2));
    cgeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(CSI, 4));
    cgeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(CSW, 4));
    cgeo.setIndex(CI);
    cgeo.computeVertexNormals();
    const ct = cuffTextures();
    const cuff = new THREE.SkinnedMesh(cgeo, new THREE.MeshPhysicalMaterial({ map: ct.map, bumpMap: ct.bump, bumpScale: 1.2, roughness: 0.8, sheen: 0.3, sheenColor: new THREE.Color('#5a6a9a'), side: THREE.DoubleSide }));
    cuff.name = 'cuff';
    for (const m of [sleeve, cuff]) {
      arm.parent!.add(m);
      m.position.copy(arm.position);
      m.quaternion.copy(arm.quaternion);
      m.scale.copy(arm.scale);
      m.bind(arm.skeleton, arm.bindMatrix);
      this.meshes.push(m);
    }
  }

  // ------------------------------------------------------------ finger poses
  private resetBones() {
    for (const [b, q] of this.rest) b.quaternion.copy(q);
  }

  private snapshot(): Pose {
    const p: Pose = new Map();
    for (const f of FINGERS) for (const n of fingerBones(f)) p.set(this.bones[n], this.bones[n].quaternion.clone());
    return p;
  }

  /** Biped finger frames: flexion toward the palm is +Z about each joint (measured in the hand lab). */
  private curl(f: number, a: [number, number, number]) {
    fingerBones(f).forEach((n, i) => this.bones[n].quaternion.copy(this.rest.get(this.bones[n])!).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a[i])));
  }

  private buildPoses() {
    const wp = (n: string) => this.bones[n].getWorldPosition(new THREE.Vector3());
    const tipOf = (a: string, b: string, k: number) => {
      const pa = wp(a);
      const pb = wp(b);
      return pb.clone().add(pb.clone().sub(pa).multiplyScalar(k));
    };
    const upd = () => this.model.updateMatrixWorld(true);
    // relaxed: the natural cascade of a resting hand
    this.resetBones();
    this.curl(1, [0.18, 0.22, 0.12]);
    this.curl(2, [0.24, 0.28, 0.14]);
    this.curl(3, [0.3, 0.34, 0.16]);
    this.curl(4, [0.36, 0.38, 0.18]);
    this.curl(0, [0.05, 0.12, 0.1]);
    this.poses.relax = this.snapshot();
    // open / ready: fingers nearly straight, thumb away from the index
    this.resetBones();
    this.curl(1, [0.08, 0.12, 0.06]);
    this.curl(2, [0.1, 0.14, 0.08]);
    this.curl(3, [0.14, 0.16, 0.1]);
    this.curl(4, [0.18, 0.2, 0.1]);
    this.curl(0, [-0.08, 0.02, 0.02]);
    this.poses.open = this.snapshot();
    // grip: index half curled, thumb pad solved onto the side of the index's middle phalanx (lateral
    // pinch — how cloth is held), the other three folded progressively more
    this.resetBones();
    this.curl(1, [1.0, 1.1, 0.6]);
    this.curl(2, [0.95, 1.0, 0.5]);
    this.curl(3, [1.05, 1.05, 0.55]);
    this.curl(4, [1.15, 1.1, 0.6]);
    upd();
    const hand = wp('Bip01_R_Hand');
    const along = wp('Bip01_R_Finger2').sub(hand).normalize();
    const side = wp('Bip01_R_Finger4').sub(wp('Bip01_R_Finger1'));
    const palmN = new THREE.Vector3().crossVectors(along, side).normalize(); // out of the palm
    const radial = wp('Bip01_R_Finger1').sub(wp('Bip01_R_Finger4')).normalize();
    const tgt = wp('Bip01_R_Finger11').lerp(wp('Bip01_R_Finger12'), 0.5).addScaledVector(radial, 0.009).addScaledVector(palmN, 0.006);
    const thumbTip = () => tipOf('Bip01_R_Finger01', 'Bip01_R_Finger02', 0.8);
    const chain = ['Bip01_R_Finger02', 'Bip01_R_Finger01', 'Bip01_R_Finger0'].map((n) => this.bones[n]);
    for (let it = 0; it < 20; it++) {
      chain.forEach((b, ci) => {
        upd();
        const bp = b.getWorldPosition(new THREE.Vector3());
        const wq = b.getWorldQuaternion(new THREE.Quaternion());
        let v1 = thumbTip().sub(bp);
        let v2 = tgt.clone().sub(bp);
        let q: THREE.Quaternion;
        if (ci < chain.length - 1) {
          // thumb IP / MP joints are hinges (flex +Z, −0.1 … 1.7 rad)
          const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(wq);
          v1 = v1.projectOnPlane(axis).normalize();
          v2 = v2.projectOnPlane(axis).normalize();
          let ang = Math.atan2(new THREE.Vector3().crossVectors(v1, v2).dot(axis), v1.dot(v2));
          const cur = new THREE.Euler().setFromQuaternion(this.rest.get(b)!.clone().invert().multiply(b.quaternion)).z;
          ang = THREE.MathUtils.clamp(THREE.MathUtils.clamp(cur + ang, -0.1, 1.7) - cur, -0.2, 0.2);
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
    upd();
    this.poses.grip = this.snapshot();
    // contact point (between thumb pad and index) in hand-bone space: what the hand aims at the cloth
    const Hb = this.bones['Bip01_R_Hand'];
    const toLocalDir = (v: THREE.Vector3) => v.clone().applyQuaternion(Hb.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
    const pinchW = thumbTip().lerp(tgt, 0.5);
    this.pinchLocal.copy(Hb.worldToLocal(pinchW.clone()));
    this.squeezeLocal.copy(toLocalDir(tgt.clone().sub(thumbTip())));
    const palmC = wp('Bip01_R_Hand').lerp(wp('Bip01_R_Finger2'), 0.6);
    // a hook grip on an edge: the cloth runs from the pinch back through the thumb–index web
    this.exitLocal.copy(toLocalDir(palmC.clone().sub(pinchW)));
    this.alongLocal.copy(toLocalDir(wp('Bip01_R_Finger2').sub(wp('Bip01_R_Hand'))));
    this.tipsLocal = [1, 2, 3, 4].map((f) => Hb.worldToLocal(tipOf(`Bip01_R_Finger${f}1`, `Bip01_R_Finger${f}2`, 0.8)).sub(this.pinchLocal));
    this.radialLocal.copy(toLocalDir(wp('Bip01_R_Finger1').sub(wp('Bip01_R_Finger4'))));
    // pinch = grip for thumb + index, the other fingers still relaxed
    this.poses.pinch = new Map(this.poses.grip);
    for (const f of [2, 3, 4]) for (const n of fingerBones(f)) this.poses.pinch.set(this.bones[n], this.poses.relax.get(this.bones[n])!.clone());
    this.resetBones();
    upd();
  }

  private applyFingers(s: FingerState) {
    const q = new THREE.Quaternion();
    for (const f of FINGERS) {
      for (const n of fingerBones(f)) {
        const b = this.bones[n];
        q.copy(this.poses.relax.get(b)!).slerp(this.poses.open.get(b)!, s.open);
        if (f <= 1) q.slerp(this.poses.pinch.get(b)!, s.pinch);
        else q.slerp(this.poses.grip.get(b)!, s.close);
        b.quaternion.copy(q);
      }
    }
  }

  // ------------------------------------------------------------ posing
  /**
   * Pose the arm for this frame.
   * @param eye camera world position, @param yaw body yaw (radians)
   * @param pinchTarget world point the thumb/index contact should be at
   * @param along world direction of the hand (wrist → knuckles), @param radial world direction of the thumb side
   */
  pose(eye: THREE.Vector3, yaw: number, pinchTarget: THREE.Vector3, along: THREE.Vector3, radial: THREE.Vector3, fingers: FingerState) {
    if (!this.ready) return;
    this.body.visible = true;
    this.body.position.copy(eye);
    this.body.rotation.set(0, yaw, 0);
    this.body.updateMatrixWorld(true);
    this.resetBones();
    // put the avatar's shoulder joint on the body's shoulder point
    const U = this.bones['Bip01_R_UpperArm'];
    const F = this.bones['Bip01_R_Forearm'];
    const H = this.bones['Bip01_R_Hand'];
    this.model.position.set(0, 0, 0);
    this.model.updateMatrixWorld(true);
    const cur = this.body.worldToLocal(U.getWorldPosition(new THREE.Vector3()));
    this.model.position.copy(this.shoulder).sub(cur);
    this.applyFingers(fingers);
    this.model.updateMatrixWorld(true);

    // desired hand orientation from the rest frame
    const wp = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
    const hand0 = wp(H);
    const along0 = wp(this.bones['Bip01_R_Finger2']).sub(hand0).normalize();
    const radial0 = wp(this.bones['Bip01_R_Finger1']).sub(wp(this.bones['Bip01_R_Finger4'])).projectOnPlane(along0).normalize();
    const basis = (a: THREE.Vector3, r: THREE.Vector3) => {
      const rr = r.clone().projectOnPlane(a).normalize();
      return new THREE.Matrix4().makeBasis(a, rr, new THREE.Vector3().crossVectors(a, rr));
    };
    const restQ = H.getWorldQuaternion(new THREE.Quaternion());
    const pinch0 = H.localToWorld(this.pinchLocal.clone()).sub(hand0);
    const S = wp(U);
    const E0 = wp(F);
    const a = S.distanceTo(E0);
    const b = E0.distanceTo(hand0);
    const pole = new THREE.Vector3(0.75, -0.6, 0.25).applyQuaternion(this.body.quaternion);
    let Rq = new THREE.Quaternion().setFromRotationMatrix(basis(along.clone().normalize(), radial).multiply(basis(along0, radial0).transpose()));
    let E = new THREE.Vector3();
    let W = new THREE.Vector3();
    // solve, then if the wrist would bend more than ~35° off the forearm, turn the hand back toward the
    // forearm (keeping its roll) and solve again
    for (let pass = 0; pass < 3; pass++) {
      const wristT = pinchTarget.clone().sub(pinch0.clone().applyQuaternion(Rq));
      const toT = wristT.clone().sub(S);
      const d = THREE.MathUtils.clamp(toT.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
      const dir = toT.normalize();
      const perp = pole.clone().projectOnPlane(dir).normalize();
      const cosA = (a * a + d * d - b * b) / (2 * a * d);
      E = S.clone().addScaledVector(dir, a * cosA).addScaledVector(perp, a * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
      W = S.clone().addScaledVector(dir, d);
      const fore = W.clone().sub(E).normalize();
      const handAlong = along0.clone().applyQuaternion(Rq);
      const bend = handAlong.angleTo(fore);
      const MAX = 0.62;
      if (bend <= MAX + 1e-3) break;
      const axis = new THREE.Vector3().crossVectors(handAlong, fore).normalize();
      Rq = new THREE.Quaternion().setFromAxisAngle(axis, bend - MAX).multiply(Rq);
    }
    const Qh = Rq.clone().multiply(restQ);
    const aim = (bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3, target: THREE.Vector3) => {
      const q = new THREE.Quaternion().setFromUnitVectors(to.clone().sub(from).normalize(), target.clone().sub(from).normalize());
      const wq = bone.getWorldQuaternion(new THREE.Quaternion());
      const pq = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(pq.invert().multiply(q).multiply(wq));
      this.model.updateMatrixWorld(true);
    };
    aim(U, S, E0, E);
    aim(F, wp(F), wp(H), W);
    // the forearm takes half of the hand's roll about its own axis (pronation / supination happens
    // along the whole forearm, not in the wrist), which keeps the wrist skin from twisting
    const Fq = F.getWorldQuaternion(new THREE.Quaternion());
    const handLocal = Fq.clone().invert().multiply(Qh);
    const rel = handLocal.clone().multiply(this.rest.get(H)!.clone().invert());
    const axisF = H.position.clone().normalize();
    const proj = axisF.clone().multiplyScalar(new THREE.Vector3(rel.x, rel.y, rel.z).dot(axisF));
    const twist = new THREE.Quaternion(proj.x, proj.y, proj.z, rel.w).normalize();
    F.quaternion.multiply(new THREE.Quaternion().slerp(twist, 0.5));
    this.model.updateMatrixWorld(true);
    H.quaternion.copy(F.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(Qh));
    this.model.updateMatrixWorld(true);
  }

  /**
   * Hand directions (world `along`, `radial` for pose()) that put the pinch's squeeze along `squeeze`
   * (thumb → index) and let the held material leave the hand along `exit`.
   */
  holdFrame(squeeze: THREE.Vector3, exit: THREE.Vector3) {
    const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
      const an = a.clone().normalize();
      const bn = b.clone().projectOnPlane(an).normalize();
      return new THREE.Matrix4().makeBasis(an, bn, new THREE.Vector3().crossVectors(an, bn));
    };
    const m = basis(squeeze, exit).multiply(basis(this.squeezeLocal, this.exitLocal).transpose());
    return { along: this.alongLocal.clone().transformDirection(m), radial: this.radialLocal.clone().transformDirection(m) };
  }

  /**
   * Choose how the hand holds a vertical cloth edge. Searched over squeeze directions (thumb on the near
   * face or behind the cloth, within ±60° of the cloth normal) and the roll about them; scored by
   * (1) fingers behind / inside the cloth, not in front of it or past its free edge, (2) a straight wrist
   * relative to an estimated forearm, (3) a mild preference for the thumb on the near (visible) face.
   * Returns world `along` / `radial` for pose().
   */
  holdFrameAuto(free: THREE.Vector3, room: THREE.Vector3, shoulderW: THREE.Vector3, pinchW: THREE.Vector3, bodyQ: THREE.Quaternion) {
    // forearm estimate: elbow hangs below / outside the shoulder → hand line
    const elbowGuess = shoulderW.clone().lerp(pinchW, 0.5).add(new THREE.Vector3(0.6, -0.75, 0.2).applyQuaternion(bodyQ).multiplyScalar(0.11));
    const fore = pinchW.clone().sub(elbowGuess).normalize();
    const basis = (a: THREE.Vector3, b: THREE.Vector3) => {
      const an = a.clone().normalize();
      const bn = b.clone().projectOnPlane(an).normalize();
      return new THREE.Matrix4().makeBasis(an, bn, new THREE.Vector3().crossVectors(an, bn));
    };
    const local = basis(this.squeezeLocal, this.exitLocal).transpose();
    const n = room.clone().normalize();
    const t1 = new THREE.Vector3(0, 1, 0);
    const t2 = new THREE.Vector3().crossVectors(n, t1).normalize();
    let best = { score: Infinity, along: new THREE.Vector3(), radial: new THREE.Vector3() };
    const m = new THREE.Matrix4();
    const tip = new THREE.Vector3();
    for (const sign of [-1, 1]) {
      for (let pi = 0; pi <= 4; pi++) {
        const polar = (pi / 4) * (Math.PI / 3);
        for (let ai = 0; ai < (pi === 0 ? 1 : 8); ai++) {
          const az = (ai / 8) * Math.PI * 2;
          // squeeze (thumb → index): sign −1 = thumb on the room side pressing toward the window
          const sq = n.clone().multiplyScalar(sign * Math.cos(polar)).addScaledVector(t1, Math.sin(polar) * Math.cos(az)).addScaledVector(t2, Math.sin(polar) * Math.sin(az)).normalize();
          const ref = Math.abs(sq.y) < 0.9 ? t1.clone() : t2.clone();
          for (let ri = 0; ri < 36; ri++) {
            const exit = ref.clone().projectOnPlane(sq).normalize().applyAxisAngle(sq, (ri / 36) * Math.PI * 2);
            m.copy(basis(sq, exit)).multiply(local);
            const along = this.alongLocal.clone().transformDirection(m);
            const bend = along.angleTo(fore);
            let score = bend + 10 * Math.max(0, bend - 0.7) + (sign > 0 ? 0.35 : 0) + 0.3 * polar;
            for (const t of this.tipsLocal) {
              tip.copy(t).transformDirection(m).multiplyScalar(t.length());
              score += 30 * Math.max(0, tip.dot(free) + 0.004); // not past the free edge
              score += 30 * Math.max(0, tip.dot(n) - 0.012); // not in front of the cloth
            }
            if (score < best.score) best = { score, along, radial: this.radialLocal.clone().transformDirection(m) };
          }
        }
      }
    }
    return best;
  }

  /** The shoulder joint in world space (valid after pose()). */
  shoulderWorld(eye: THREE.Vector3, yaw: number, out = new THREE.Vector3()) {
    return out.copy(this.shoulder).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(eye);
  }

  /** The forearm as a segment (wrist → elbow, world), valid after pose(): what the cloth must make room for. */
  forearmWorld() {
    const w = this.bones['Bip01_R_Hand'].getWorldPosition(new THREE.Vector3());
    const e = this.bones['Bip01_R_Forearm'].getWorldPosition(new THREE.Vector3());
    return { wrist: w, elbow: e };
  }

  /** Where the pinch contact currently is (world). */
  pinchWorld(out = new THREE.Vector3()) {
    return out.copy(this.pinchLocal).applyMatrix4(this.bones['Bip01_R_Hand'].matrixWorld);
  }

  hide() {
    this.body.visible = false;
  }
}
