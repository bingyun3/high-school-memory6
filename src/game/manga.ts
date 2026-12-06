import * as THREE from 'three';
import { MANGA, MY_DESK } from './config';
import type { Seat } from './builders/desks';
import { type PageSource, openLibrary } from './mangaBooks';

/**
 * 第三十一轮：桌洞漫画 —— 可以真正阅读的书（素材见 mangaBooks.ts）。
 *
 * 模型：两个半本（简单薄书体）+ 一张翻页用的纸，共 3 个网格；每个网格按面分组：页面、外封、纸边。
 *   每个页面面用自己的纹理（当前跨页的两页、翻页那张纸的两面），不为每页建模型。
 *   右开本（rtl）合上时左半本翻过来盖住，封面在左半本外侧；左开本相反。
 * 纹理：只解码封面、封底、当前跨页和前后各一个跨页；翻页时预载下一组，离开范围的立即释放（dispose）。
 * 两种阅读：
 *   桌前阅读 —— 书立在桌前，转头看黑板、窗外时书留在桌上；
 *   阅读模式（R）—— 书平滑拉到眼前，铺满画面；鼠标移动 = 平移页面（视角锁定，不会同时转头），
 *     滚轮或 + / − 缩放，V 在“跨页 / 单页”之间切换，A D / ← → 按书的阅读方向翻页；再按 R 退出，
 *     书回到桌前，视角回到进入前的方向。
 * 收起：Q 快速收起（阅读模式中会先退出）；起身前自动收好；翻页途中收起会先把那页翻完（瞬间）。
 * 进度：每本书最后看到的跨页存在本机（localStorage），下次拿出来接着看。
 */
export const MANGA_SOUND: { pageTurn: string | null; volume: number } = { pageTurn: null, volume: 0.12 };

// 第三十七轮：+ puttingDown / down（合着放在桌面上，退出阅读视角，但没藏好）/ pickingUp / hidingFromDesk
type State = 'stowed' | 'takingOut' | 'reading' | 'turning' | 'puttingAway' | 'puttingDown' | 'down' | 'pickingUp' | 'hidingFromDesk';
type View = 'spread' | 'first' | 'second'; // reading-mode view: whole spread, or one page (in reading order)

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// ----------------------------------------------------------------------------------- geometry
/** Quads with known vertex order (a = uv 0,0 · b = 1,0 · c = 1,1 · d = 0,1), grouped by material index. */
class QuadGeo {
  p: number[] = [];
  uv: number[] = [];
  groups: { start: number; count: number; mat: number }[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], mat: number) {
    const start = this.p.length / 3;
    for (const [q, u, v] of [
      [a, 0, 0],
      [b, 1, 0],
      [c, 1, 1],
      [a, 0, 0],
      [c, 1, 1],
      [d, 0, 1],
    ] as [number[], number, number][]) {
      this.p.push(q[0], q[1], q[2]);
      this.uv.push(u, v);
    }
    this.groups.push({ start, count: 6, mat });
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    // merge consecutive groups of one material
    const merged: { start: number; count: number; mat: number }[] = [];
    for (const q of this.groups) {
      const last = merged[merged.length - 1];
      if (last && last.mat === q.mat && last.start + last.count === q.start) last.count += q.count;
      else merged.push({ ...q });
    }
    for (const q of merged) g.addGroup(q.start, q.count, q.mat);
    return g;
  }
}

/** One half, page up. side +1: x ∈ [0, W]; −1: x ∈ [−W, 0]. y ∈ [y0, y0 + T]. Materials: 0 page, 1 outside cover, 2 edges/spine. */
function halfGeo(side: 1 | -1, W: number, H: number, T: number, y0: number) {
  const G = new QuadGeo();
  const y1 = y0 + T;
  const x0 = side > 0 ? 0 : -W;
  const x1 = side > 0 ? W : 0;
  const z0 = -H / 2;
  const z1 = H / 2;
  G.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0);
  // outside: ordered so that it reads upright once this half is folded over the other (closed book)
  G.quad([x1, y0, z1], [x0, y0, z1], [x0, y0, z0], [x1, y0, z0], 1);
  const xo = side > 0 ? x1 : x0;
  if (side > 0) G.quad([xo, y0, z1], [xo, y0, z0], [xo, y1, z0], [xo, y1, z1], 2);
  else G.quad([xo, y0, z0], [xo, y0, z1], [xo, y1, z1], [xo, y1, z0], 2);
  G.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 2);
  G.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 2);
  G.quad([0, y0, z0], [0, y0, z1], [0, y1, z1], [0, y1, z0], 2); // spine side
  return G.build();
}

/** The turning leaf on the right side (x ∈ [0, W]): material 0 its upper face, 1 its lower face. */
function leafGeo(W: number, H: number) {
  const G = new QuadGeo();
  G.quad([0, 0.0003, H / 2], [W, 0.0003, H / 2], [W, 0.0003, -H / 2], [0, 0.0003, -H / 2], 0);
  G.quad([W, 0.0001, H / 2], [0, 0.0001, H / 2], [0, 0.0001, -H / 2], [W, 0.0001, -H / 2], 1);
  return G.build();
}

// --------------------------------------------------------------------------------------- sound
let audio: AudioContext | null = null;
function playPaper() {
  try {
    if (MANGA_SOUND.pageTurn) {
      const a = new Audio(MANGA_SOUND.pageTurn);
      a.volume = MANGA_SOUND.volume;
      void a.play().catch(() => {});
      return;
    }
    audio ??= new AudioContext();
    const ctx = audio;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.22), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const t = i / d.length;
      d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * Math.min(1, t * 1.6)) ** 2 * (0.7 + 0.3 * Math.sin(t * 90));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = MANGA_SOUND.volume;
    src.connect(bp).connect(gain).connect(ctx.destination);
    src.start();
  } catch {
    /* no audio */
  }
}

// --------------------------------------------------------------------------------------- comic
export class Manga {
  state: State = 'stowed';
  /** current spread */
  spread = 0;
  readonly source: PageSource;
  readonly spreads: [number, number][]; // [left page, right page]; −1 = the inside of the cover (blank)
  /** reading mode (close-up): 0 at the desk … 1 in front of the eyes */
  close = 0;
  closeTarget = 0;
  view: View = 'spread';
  zoom = 1;
  private pan = new THREE.Vector2();
  private viewX = 0; // smoothed page offset of the single-page view
  private savedLook: { yaw: number; pitch: number } | null = null;
  private aimLook: { yaw: number; pitch: number } | null = null;

  private desk = new THREE.Group();
  private root = new THREE.Group();
  private fixedHalf: THREE.Mesh; // the half that stays (ltr: left, rtl: right)
  private flipHalf: THREE.Mesh; // the half that folds over to close the book
  private flipPivot = new THREE.Group();
  private leafPivot = new THREE.Group();
  private leaf: THREE.Mesh;
  private mats: { left: THREE.MeshStandardMaterial; right: THREE.MeshStandardMaterial; leafUp: THREE.MeshStandardMaterial; leafDown: THREE.MeshStandardMaterial; front: THREE.MeshStandardMaterial; back: THREE.MeshStandardMaterial; edge: THREE.MeshStandardMaterial };
  private blank: THREE.Texture;
  private cache = new Map<string, { tex: THREE.Texture | null; pending: Promise<THREE.Texture> }>();
  private t = 0;
  private turnDir = 0; // +1: the leaf goes right → left; −1: left → right
  private turnTo = 0;
  private queued = 0;
  private after: (() => void) | null = null;
  private readonly openAngle = 0.1;
  private readonly W: number;
  private readonly H: number;
  private readonly T = MANGA.half;
  private readonly rtl: boolean;
  private stowPos: THREE.Vector3;
  private readPos: THREE.Vector3;
  private readQuat = new THREE.Quaternion();
  private path: THREE.CatmullRomCurve3;
  private eyeLocal: THREE.Vector3;

  constructor(parent: THREE.Object3D, seat: Seat, eyeWorld: THREE.Vector3) {
    this.source = openLibrary();
    const B = this.source.book;
    this.W = B.size.w;
    this.H = B.size.h;
    this.rtl = B.direction === 'rtl';
    this.spreads = this.layout();
    this.spread = Math.min(this.loadProgress(), this.spreads.length - 1);

    this.desk.name = 'mangaDesk';
    this.desk.position.set(seat.desk.x, 0, seat.desk.z);
    this.desk.rotation.y = seat.desk.yaw;
    parent.add(this.desk);
    this.desk.add(this.root);
    this.desk.updateMatrixWorld(true);
    this.root.name = 'manga';

    // materials: one per face that shows its own page; the paper edges share one
    const paper = document.createElement('canvas');
    paper.width = paper.height = 8;
    const pg = paper.getContext('2d')!;
    pg.fillStyle = '#f4f0e6';
    pg.fillRect(0, 0, 8, 8);
    this.blank = new THREE.CanvasTexture(paper);
    this.blank.colorSpace = THREE.SRGBColorSpace;
    const m = () => new THREE.MeshStandardMaterial({ map: this.blank, emissiveMap: this.blank, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.82, metalness: 0 });
    this.mats = { left: m(), right: m(), leafUp: m(), leafDown: m(), front: m(), back: m(), edge: new THREE.MeshStandardMaterial({ color: '#ece6d8', roughness: 0.9 }) };

    const { W, H, T } = this;
    // ltr: the right half folds over the left (front cover outside the right half); rtl: mirrored
    const left = new THREE.Mesh(halfGeo(-1, W, H, T, this.rtl ? -T : 0), [this.mats.left, this.rtl ? this.mats.front : this.mats.back, this.mats.edge]);
    const right = new THREE.Mesh(halfGeo(1, W, H, T, this.rtl ? 0 : -T), [this.mats.right, this.rtl ? this.mats.back : this.mats.front, this.mats.edge]);
    this.fixedHalf = this.rtl ? right : left;
    this.flipHalf = this.rtl ? left : right;
    this.leaf = new THREE.Mesh(leafGeo(W, H), [this.mats.leafUp, this.mats.leafDown]);
    for (const x of [left, right, this.leaf]) {
      x.castShadow = true;
      x.receiveShadow = true;
    }
    this.root.add(this.fixedHalf, this.flipPivot, this.leafPivot);
    this.flipPivot.position.y = T;
    this.flipPivot.add(this.flipHalf);
    this.leafPivot.position.y = T + 0.0006;
    this.leafPivot.add(this.leaf);
    this.leaf.visible = false;

    const S = MY_DESK.mangaSlot;
    this.stowPos = new THREE.Vector3(S.x, 0.6, S.z);
    const R = MANGA.read;
    this.readPos = new THREE.Vector3(R.x, R.y, R.z);
    this.eyeLocal = this.desk.worldToLocal(eyeWorld.clone());
    const n = this.eyeLocal.clone().sub(this.readPos).normalize();
    const up = n.clone().cross(new THREE.Vector3(1, 0, 0)).normalize();
    const xa = up.clone().cross(n).normalize();
    this.readQuat.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xa, n, up.clone().negate()));
    this.path = new THREE.CatmullRomCurve3(
      [this.stowPos.clone(), new THREE.Vector3(S.x - 0.01, 0.605, S.z + 0.17), new THREE.Vector3(0.04, 0.63, 0.35), new THREE.Vector3(0.02, 0.9, 0.34), this.readPos.clone()],
      false,
      'centripetal',
    );
    this.closeBook();
    this.pose(0);
    // only the outside of the closed book is needed while it is in the desk
    void this.tex('cover').then((t) => (this.mats.front.map = t));
    void this.tex('back').then((t) => (this.mats.back.map = t));
  }

  // ---------------------------------------------------------------------------- pages and memory
  /** Spreads [left, right] from the page count, the reading direction and the first page's side. */
  private layout() {
    const n = this.source.count;
    const B = this.source.book;
    const out: [number, number][] = [];
    // reading order of the slots: rtl → right then left; ltr → left then right
    const slots: number[] = [];
    const firstAlone = (B.direction === 'rtl' && B.firstPageSide === 'left') || (B.direction === 'ltr' && B.firstPageSide === 'right');
    if (firstAlone) slots.push(-1);
    for (let i = 0; i < n; i++) slots.push(i);
    if (slots.length % 2) slots.push(-1);
    for (let i = 0; i < slots.length; i += 2) {
      const [a, b] = [slots[i], slots[i + 1]];
      out.push(B.direction === 'rtl' ? [b, a] : [a, b]);
    }
    return out;
  }

  private key(w: 'cover' | 'back' | number) {
    return String(w);
  }

  /** A texture for a page (decoded on demand, cached). −1 = blank paper. */
  private tex(w: 'cover' | 'back' | number): Promise<THREE.Texture> {
    if (w === -1) return Promise.resolve(this.blank);
    const k = this.key(w);
    const hit = this.cache.get(k);
    if (hit) return hit.pending;
    const entry: { tex: THREE.Texture | null; pending: Promise<THREE.Texture> } = { tex: null, pending: null! };
    entry.pending = this.source.load(w).then((canvas) => {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      entry.tex = t;
      return t;
    });
    this.cache.set(k, entry);
    return entry.pending;
  }

  /** Keep the cover, the back, this spread and the spreads either side; free everything else. */
  private trim() {
    const keep = new Set(['cover', 'back']);
    for (let s = this.spread - 1; s <= this.spread + 1; s++) {
      const sp = this.spreads[s];
      if (sp) for (const p of sp) if (p >= 0) keep.add(this.key(p));
    }
    if (this.state === 'turning') for (const p of this.spreads[this.turnTo]) if (p >= 0) keep.add(this.key(p));
    for (const [k, e] of this.cache) {
      if (keep.has(k)) continue;
      if (e.tex) {
        e.tex.dispose();
        this.cache.delete(k);
      }
    }
    // preload the neighbours
    for (let s = this.spread - 1; s <= this.spread + 1; s++) {
      const sp = this.spreads[s];
      if (sp) for (const p of sp) void this.tex(p);
    }
  }

  private setFace(mat: THREE.MeshStandardMaterial, page: number) {
    mat.userData.page = page;
    const hit = page === -1 ? this.blank : this.cache.get(this.key(page))?.tex;
    if (hit) return this.apply(mat, hit); // already decoded (preloaded): no blank frame
    this.apply(mat, this.blank);
    void this.tex(page).then((t) => {
      // still the page this face should show?
      if (mat.userData.page === page) this.apply(mat, t);
    });
  }
  /** the page image is also its own (weak) light: printed paper must stay white enough to read */
  private apply(mat: THREE.MeshStandardMaterial, t: THREE.Texture) {
    mat.map = t;
    mat.emissiveMap = t;
  }

  private showSpread(i: number) {
    this.setFace(this.mats.left, this.spreads[i][0]);
    this.setFace(this.mats.right, this.spreads[i][1]);
  }

  /** GPU memory of the decoded page images now (RGBA + mipmaps), MB */
  get textureMB() {
    let b = 0;
    for (const [, e] of this.cache) if (e.tex) b += (e.tex.image as HTMLCanvasElement).width * (e.tex.image as HTMLCanvasElement).height * 4 * 1.33;
    return Math.round(b / 1e5) / 10;
  }

  /** Decoded page textures right now (for checks). */
  get loadedPages() {
    return [...this.cache].filter(([, e]) => e.tex).map(([k]) => k);
  }

  // ------------------------------------------------------------------------------------- progress
  private progressKey() {
    return `hs3d.manga.${this.source.book.id}.spread`;
  }
  private loadProgress() {
    try {
      return Math.max(0, parseInt(localStorage.getItem(this.progressKey()) ?? '0', 10) || 0);
    } catch {
      return 0;
    }
  }
  private saveProgress() {
    try {
      localStorage.setItem(this.progressKey(), String(this.spread));
    } catch {
      /* storage blocked: progress lasts this session only */
    }
  }

  // ------------------------------------------------------------------------------------- posing
  private closeBook() {
    this.flipPivot.rotation.z = this.rtl ? -Math.PI : Math.PI;
  }
  /** how far the book is open: 0 closed … 1 open */
  private setOpen(o: number) {
    const open = this.openAngle * (1 - this.close); // lies flat in reading mode
    const closed = Math.PI;
    const a = closed + (open - closed) * o;
    this.flipPivot.rotation.z = this.rtl ? -a : a;
  }

  /**
   * Desk pose along the take-out (u = 0 in the compartment … 1 open at the desk): the closed comic arrives at the
   * reading place by u = 0.78 with its cover toward the eyes, holds a moment, then opens (0.84 → 1).
   */
  private deskPose(u: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
    const m = Math.min(1, Math.max(0, u / 0.78));
    pos.copy(this.path.getPoint(m));
    quat.identity().slerp(this.readQuat, ease((m - 0.45) / 0.55));
  }
  private pose(u: number) {
    this.deskPose(u, this.root.position, this.root.quaternion);
    this.setOpen(ease((u - 0.84) / 0.16));
  }

  /** In front of the camera, filling the view (reading mode), as a desk-local pose. */
  private closePose(camera: THREE.PerspectiveCamera, pos: THREE.Vector3, quat: THREE.Quaternion) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const aspect = camera.aspect;
    const single = this.view !== 'spread';
    const cw = single ? this.W : 2 * this.W;
    // leave room for the info line at the top and the buttons at the bottom
    const fitD = Math.max((this.H * 1.24) / (2 * tanV), (cw * 1.08) / (2 * tanV * aspect));
    const d = fitD / this.zoom;
    // pan limits: the page can be moved until its edge reaches the middle of the view
    const visW = d * tanV * aspect;
    const visH = d * tanV;
    const mx = Math.max(0, cw / 2 - visW * 0.92);
    const my = Math.max(0, this.H / 2 - visH * 0.92);
    this.pan.x = THREE.MathUtils.clamp(this.pan.x, -mx, mx);
    this.pan.y = THREE.MathUtils.clamp(this.pan.y, -my, my);
    // camera space: book normal toward the camera (+Z), page top up (+Y)
    const camQ = camera.getWorldQuaternion(new THREE.Quaternion());
    const local = new THREE.Vector3(-this.viewX + this.pan.x, this.pan.y, -d);
    const world = camera.localToWorld(local.clone());
    const bookCam = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)));
    const worldQ = camQ.multiply(bookCam);
    const deskQ = this.desk.getWorldQuaternion(new THREE.Quaternion()).invert();
    pos.copy(this.desk.worldToLocal(world));
    quat.copy(deskQ.multiply(worldQ));
  }

  // ------------------------------------------------------------------------------------- actions
  get out() {
    return this.state !== 'stowed';
  }
  get busy() {
    return ['takingOut', 'puttingAway', 'turning', 'puttingDown', 'pickingUp', 'hidingFromDesk'].includes(this.state);
  }
  /**
   * What a look from the front would see: 'hidden' only once it is fully in the compartment;
   * 'desk' while it lies on the desk or is on its way down / into the desk; 'holding' while it is in the hands.
   */
  get exposure(): 'hidden' | 'desk' | 'holding' {
    if (this.state === 'stowed') return 'hidden';
    if (this.state === 'puttingDown' || this.state === 'down' || this.state === 'puttingAway' || this.state === 'hidingFromDesk') return 'desk';
    return 'holding';
  }

  // ---- 第三十七轮：放下 / 拿起 / 从桌面藏好 —— short tweens between poses (desk-local)
  private tw: { p0: THREE.Vector3; q0: THREE.Quaternion; o0: number; p1: THREE.Vector3; q1: THREE.Quaternion; o1: number; path: THREE.CatmullRomCurve3 | null; dur: number; then: State } | null = null;
  private afterTween: 'hide' | null = null;
  private openNow = 0;
  private startTween(p1: THREE.Vector3, q1: THREE.Quaternion, o1: number, dur: number, state: State, then: State, path: THREE.CatmullRomCurve3 | null = null) {
    this.tw = { p0: this.root.position.clone(), q0: this.root.quaternion.clone(), o0: this.openNow, p1, q1, o1, path, dur, then };
    this.state = state;
    this.t = 0;
  }
  private downPose() {
    const D = MANGA.down;
    return { p: new THREE.Vector3(D.x, D.y, D.z), q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), D.yaw) };
  }

  /** Short press while reading: lay it on the desk, closed (leaves the reading view; not hidden). */
  putDown() {
    if (this.state === 'turning') this.finishTurn();
    if (this.state !== 'reading') return false;
    this.queued = 0;
    if (this.closeTarget > 0) this.closeTarget = 0; // back to the normal view (the head turns back on its own)
    const d = this.downPose();
    this.startTween(d.p, d.q, 0, MANGA.putDown, 'puttingDown', 'down');
    return true;
  }

  /** Short press while it lies on the desk: pick it up and go on reading. */
  pickUp() {
    if (this.state !== 'down') return false;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    this.deskPose(1, p, q);
    this.startTween(p, q, 1, MANGA.pickUp, 'pickingUp', 'reading');
    return true;
  }

  /** Long press: into the desk compartment, from wherever it is (reading, reading mode, or on the desk). */
  hide(then?: () => void): boolean {
    if (then) this.after = then;
    if (this.state === 'stowed') {
      const f = this.after;
      this.after = null;
      f?.();
      return true;
    }
    if (this.state === 'puttingDown' || this.state === 'pickingUp') {
      this.afterTween = 'hide'; // finish this short move, then go into the desk
      return true;
    }
    if (this.state === 'down') {
      const S = MY_DESK.mangaSlot;
      const from = this.root.position.clone();
      const path = new THREE.CatmullRomCurve3(
        [from, new THREE.Vector3(from.x - 0.01, 0.84, 0.3), new THREE.Vector3(0.04, 0.63, 0.36), new THREE.Vector3(S.x - 0.01, 0.605, S.z + 0.17), this.stowPos.clone()],
        false,
        'centripetal',
      );
      this.startTween(this.stowPos.clone(), new THREE.Quaternion(), 0, MANGA.hideFromDesk, 'hidingFromDesk', 'stowed', path);
      return true;
    }
    return this.putAway();
  }

  /** the comic has landed: on the desk, or fully in the compartment (sound / HUD feedback) */
  onLand: ((where: 'down' | 'stowed') => void) | null = null;

  /** Back in the compartment: free the inner pages, run what waited for it. */
  private finishStow() {
    const was = this.state;
    this.state = 'stowed';
    if (was !== 'stowed') this.onLand?.('stowed');
    this.pose(0);
    this.closeBook();
    this.openNow = 0;
    for (const [k, e] of this.cache) if (k !== 'cover' && k !== 'back' && e.tex) (e.tex.dispose(), this.cache.delete(k));
    const f = this.after;
    this.after = null;
    f?.();
  }
  /** in (or moving into / out of) reading mode */
  get closeUp() {
    return this.closeTarget > 0 || this.close > 0;
  }
  get pageLabel() {
    const one = this.singlePage;
    if (one) return `第 ${one} 页 / 共 ${this.source.count} 页`;
    const [l, r] = this.spreads[this.spread];
    const s = [l, r].filter((p) => p >= 0).map((p) => p + 1);
    return s.length ? `第 ${s.sort((a, b) => a - b).join('–')} 页 / 共 ${this.source.count} 页` : '封面内页';
  }

  takeOut() {
    if (this.state !== 'stowed') return false;
    this.showSpread(this.spread);
    this.trim();
    this.state = 'takingOut';
    this.t = 0;
    return true;
  }

  /** Quick put-away (leaves reading mode first); `then` runs once it is back in the compartment. */
  putAway(then?: () => void): boolean {
    if (this.state === 'stowed') {
      then?.();
      return true;
    }
    if (then) this.after = then;
    if (this.state === 'puttingAway' || this.state === 'hidingFromDesk') return true;
    if (this.state === 'down' || this.state === 'puttingDown' || this.state === 'pickingUp') return this.hide();
    if (this.state === 'takingOut') {
      const done = Math.min(1, this.t / MANGA.takeOut);
      this.state = 'puttingAway';
      this.t = (1 - done) * MANGA.putAway;
      return true;
    }
    if (this.state === 'turning') this.finishTurn();
    this.queued = 0;
    if (this.closeUp) {
      // out of reading mode first; the put-away follows on its own (see update)
      this.closeTarget = 0;
      this.pendingPutAway = true;
      return true;
    }
    this.state = 'puttingAway';
    this.t = 0;
    return true;
  }
  private pendingPutAway = false;

  /** Reading mode on / off (R). `look` = the head's yaw/pitch now, restored on the way out. */
  toggleCloseUp(look: { yaw: number; pitch: number }) {
    if (this.state !== 'reading' && this.state !== 'turning') return;
    if (this.closeTarget === 0) {
      this.closeTarget = 1;
      this.savedLook = { ...look };
      // aim at the book on the desk: it then comes up toward the eyes
      const c = this.desk.localToWorld(this.readPos.clone());
      const e = this.desk.localToWorld(this.eyeLocal.clone());
      const dv = c.sub(e);
      this.aimLook = { yaw: Math.atan2(-dv.x, -dv.z), pitch: Math.atan2(dv.y, Math.hypot(dv.x, dv.z)) * 0.55 };
      this.zoom = 1;
      this.pan.set(0, 0);
      // 第三十五轮：reading mode opens on one page (clearest), the first printed page of this spread
      this.view = this.pagesOf(this.spread)[0] ?? 'spread';
    } else this.closeTarget = 0;
  }

  /** The single-page views of a spread that hold a printed page, in reading order (blank inside covers skipped). */
  private pagesOf(spread: number): View[] {
    const sp = this.spreads[spread];
    if (!sp) return [];
    const slot = (v: View) => (v === 'first' ? (this.rtl ? sp[1] : sp[0]) : this.rtl ? sp[0] : sp[1]);
    return (['first', 'second'] as View[]).filter((v) => slot(v) >= 0);
  }

  /** Reading mode: move the page (mouse), zoom (wheel, + −), spread / single page (V). */
  panBy(dxPx: number, dyPx: number, camera: THREE.PerspectiveCamera, viewportH: number) {
    if (this.closeTarget !== 1) return;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const single = this.view !== 'spread';
    const cw = single ? this.W : 2 * this.W;
    const d = Math.max((this.H * 1.24) / (2 * tanV), (cw * 1.08) / (2 * tanV * camera.aspect)) / this.zoom;
    const mPerPx = (2 * d * tanV) / viewportH;
    // the page follows the mouse
    this.pan.x += dxPx * mPerPx;
    this.pan.y -= dyPx * mPerPx;
  }
  zoomBy(f: number) {
    if (this.closeTarget !== 1) return;
    this.zoom = THREE.MathUtils.clamp(this.zoom * f, 1, 3);
  }
  cycleView() {
    if (this.closeTarget !== 1) return;
    this.view = this.view === 'spread' ? 'first' : this.view === 'first' ? 'second' : 'spread';
    this.pan.set(0, 0);
  }
  /** x of the page shown alone, in book coordinates (first / second in reading order) */
  private viewTarget() {
    if (this.view === 'spread' || this.closeTarget === 0) return 0;
    const firstOnRight = this.rtl;
    const right = this.view === 'first' ? firstOnRight : !firstOnRight;
    return (right ? 1 : -1) * (this.W / 2);
  }

  /** Next / previous page in reading order (single-page view walks through both pages of a spread). */
  next(dir: 1 | -1) {
    const single = this.closeTarget === 1 && this.view !== 'spread';
    if (single && this.state === 'reading') {
      // within the spread first (skipping a blank inside cover)
      const pv = this.pagesOf(this.spread);
      const i = pv.indexOf(this.view);
      const j = i + dir;
      if (i >= 0 && j >= 0 && j < pv.length) return void (this.view = pv[j]);
    }
    const did = this.turn(dir);
    if (did && single) {
      const pv = this.pagesOf(this.turnTo);
      this.view = (dir > 0 ? pv[0] : pv[pv.length - 1]) ?? 'spread';
    }
  }

  /** Page number (1-based) shown in single-page reading mode, or null. */
  get singlePage() {
    if (this.closeTarget !== 1 || this.view === 'spread') return null;
    const sp = this.spreads[this.spread];
    const p = this.view === 'first' ? (this.rtl ? sp[1] : sp[0]) : this.rtl ? sp[0] : sp[1];
    return p >= 0 ? p + 1 : null;
  }
  /** Turn toward the book's left (−1) or right (+1) side: the keys follow the page, not the reading order. */
  side(s: -1 | 1) {
    // ltr: the right side is ahead; rtl: the left side is ahead
    this.next((this.rtl ? -s : s) as 1 | -1);
  }

  private turn(dir: 1 | -1) {
    if (this.state === 'turning') {
      this.queued = dir;
      return false;
    }
    if (this.state !== 'reading') return false;
    const to = this.spread + dir;
    if (to < 0 || to >= this.spreads.length) return false;
    // which way the leaf goes: forward in an ltr book (or back in rtl) lifts the right page over to the left
    this.turnDir = (dir > 0) !== this.rtl ? 1 : -1;
    this.turnTo = to;
    this.state = 'turning';
    this.t = 0;
    const cur = this.spreads[this.spread];
    const nxt = this.spreads[to];
    if (this.turnDir > 0) {
      this.setFace(this.mats.leafUp, cur[1]);
      this.setFace(this.mats.leafDown, nxt[0]);
      this.setFace(this.mats.right, nxt[1]);
      this.leafPivot.rotation.z = this.openAngle * (1 - this.close);
    } else {
      this.setFace(this.mats.leafDown, cur[0]);
      this.setFace(this.mats.leafUp, nxt[1]);
      this.setFace(this.mats.left, nxt[0]);
      this.leafPivot.rotation.z = Math.PI;
    }
    this.leaf.visible = true;
    this.trim();
    playPaper();
    return true;
  }

  private finishTurn() {
    this.spread = this.turnTo;
    this.showSpread(this.spread);
    this.leaf.visible = false;
    this.leafPivot.position.y = this.T + 0.0006;
    this.state = 'reading';
    this.saveProgress();
    this.trim();
  }

  // --------------------------------------------------------------------------------------- frame
  /**
   * Before the seat applies the camera: in / out of reading mode the head turns by itself.
   * Returns true while the head is driven here (mouse look is off in reading mode).
   */
  driveLook(dt: number, look: { yaw: number; pitch: number }) {
    if (!this.closeUp) return false;
    const k = 1 - Math.exp(-dt * 7);
    const target = this.closeTarget === 1 ? this.aimLook : this.savedLook;
    if (target) {
      look.yaw += wrap(target.yaw - look.yaw) * k;
      look.pitch += (target.pitch - look.pitch) * k;
    }
    return true;
  }

  /** After the camera is placed. Nothing happens while the comic is in the desk. */
  update(dt: number, camera: THREE.PerspectiveCamera) {
    if (this.state === 'stowed') return;
    // reading mode blend
    if (this.close !== this.closeTarget) {
      const sp = dt / 0.45;
      this.close = this.closeTarget > this.close ? Math.min(1, this.close + sp) : Math.max(0, this.close - sp);
      if (this.close === 0) {
        this.savedLook = null;
        if (this.pendingPutAway) {
          this.pendingPutAway = false;
          this.state = 'puttingAway';
          this.t = 0;
        }
      }
    }
    this.viewX += (this.viewTarget() - this.viewX) * Math.min(1, dt * 8);
    const glow = 0.12 + 0.5 * ease(this.close);
    for (const mm of [this.mats.left, this.mats.right, this.mats.leafUp, this.mats.leafDown]) mm.emissiveIntensity = glow;
    this.t += dt;
    if (this.state === 'takingOut') {
      const u = this.t / MANGA.takeOut;
      this.pose(ease(u));
      if (u >= 1) this.state = 'reading';
    } else if (this.state === 'puttingAway') {
      const u = this.t / MANGA.putAway;
      this.pose(1 - ease(u));
      if (u >= 1) this.finishStow();
      return;
    } else if (this.tw && (this.state === 'puttingDown' || this.state === 'pickingUp' || this.state === 'hidingFromDesk')) {
      const w = this.tw;
      const u = Math.min(1, this.t / w.dur);
      const e = ease(u);
      if (w.path) this.root.position.copy(w.path.getPoint(e));
      else this.root.position.lerpVectors(w.p0, w.p1, e);
      this.root.quaternion.slerpQuaternions(w.q0, w.q1, e);
      this.openNow = w.o0 + (w.o1 - w.o0) * e;
      this.setOpen(this.openNow);
      if (u >= 1) {
        this.tw = null;
        if (w.then === 'stowed') return this.finishStow();
        this.state = w.then;
        if (w.then === 'down') this.onLand?.('down');
        if (this.afterTween === 'hide') {
          this.afterTween = null;
          this.hide();
        }
      }
      return;
    } else if (this.state === 'down') {
      return;
    } else if (this.state === 'turning') {
      const u = Math.min(1, this.t / MANGA.turn);
      const e = ease(u);
      const open = this.openAngle * (1 - this.close);
      this.leafPivot.rotation.z = this.turnDir > 0 ? open + (Math.PI - open) * e : Math.PI + (open - Math.PI) * e;
      this.leafPivot.position.y = this.T + 0.0006 + 0.004 * Math.sin(Math.PI * u);
      if (u >= 1) {
        this.finishTurn();
        if (this.queued) {
          const q = this.queued as 1 | -1;
          this.queued = 0;
          this.next(q);
        }
      }
    }
    if (this.state === 'reading' || this.state === 'turning') {
      // at the desk, or blended toward the close-up in front of the eyes
      const dp = new THREE.Vector3();
      const dq = new THREE.Quaternion();
      this.deskPose(1, dp, dq);
      if (this.close > 0) {
        camera.updateMatrixWorld();
        const cp = new THREE.Vector3();
        const cq = new THREE.Quaternion();
        this.closePose(camera, cp, cq);
        const k = ease(this.close);
        dp.lerp(cp, k);
        dq.slerp(cq, k);
      }
      this.root.position.copy(dp);
      this.root.quaternion.copy(dq);
      if (this.state === 'reading') this.setOpen(1);
      this.openNow = 1;
    }
  }

  /** Book and edition for the UI. */
  get info() {
    const B = this.source.book;
    return { label: B.label, rtl: this.rtl, placeholder: this.source.placeholder, missing: this.source.missing, page: this.pageLabel, zoom: this.zoom, view: this.view, texMB: this.textureMB };
  }
}
