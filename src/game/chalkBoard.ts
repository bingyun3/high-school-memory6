import * as THREE from 'three';
import { HAND_SCALE, drawChalkHand, handFont, loadHandFont } from './handwriting';

/**
 * 黑板上的自由表达区（第十五轮）：玩家写下的文字或画的画，以粉笔笔迹的形式贴在黑板上。
 * 只有笔迹（透明背景），材质与黑板一样受室内光照（不自发光），贴在板面前 1.5 mm 并用多边形偏移，
 * 不会闪烁也不会悬空。内容保存在本浏览器（localStorage），刷新后恢复；暂不做多人共享。
 */
export interface Stroke {
  /** 'pen' draws, 'eraser' removes, 'clear' wipes everything drawn before it (undoable) */
  kind: 'pen' | 'eraser' | 'clear';
  color: string;
  /** line width as a fraction of the pad / zone width */
  width: number;
  /** points normalised to 0..1 across the pad (x right, y down) */
  pts: [number, number][];
}
export interface BoardContent {
  mode: 'text' | 'draw';
  text: string;
  strokes: Stroke[];
}

export const CHALK_COLORS = [
  { name: '白', value: '#f3f2ea' },
  { name: '浅黄', value: '#f2e49a' },
  { name: '浅蓝', value: '#a8d3ee' },
];
export const PEN_WIDTHS = [0.006, 0.012, 0.022];
export const ERASER_WIDTH = 0.05;

/** Is there anything visible in the strokes (after the last clear)? */
export function hasInk(strokes: Stroke[]) {
  let last = -1;
  strokes.forEach((s, i) => s.kind === 'clear' && (last = i));
  return strokes.slice(last + 1).some((s) => s.kind === 'pen' && s.pts.length > 0);
}
export function isEmpty(c: BoardContent) {
  return c.mode === 'text' ? c.text.trim() === '' : !hasInk(c.strokes);
}

/** Replay strokes onto a 2-D context of size w×h (used by the pad and by the board). */
export function drawStrokes(g: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number) {
  let start = 0;
  strokes.forEach((s, i) => s.kind === 'clear' && (start = i + 1));
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const s of strokes.slice(start)) {
    if (s.kind === 'clear' || s.pts.length === 0) continue;
    g.globalCompositeOperation = s.kind === 'eraser' ? 'destination-out' : 'source-over';
    g.strokeStyle = s.kind === 'eraser' ? '#000' : s.color;
    g.fillStyle = g.strokeStyle;
    g.lineWidth = s.width * w;
    if (s.pts.length === 1) {
      g.beginPath();
      g.arc(s.pts[0][0] * w, s.pts[0][1] * h, (s.width * w) / 2, 0, Math.PI * 2);
      g.fill();
      continue;
    }
    g.beginPath();
    g.moveTo(s.pts[0][0] * w, s.pts[0][1] * h);
    for (let i = 1; i < s.pts.length - 1; i++) {
      // smooth through midpoints
      const mx = ((s.pts[i][0] + s.pts[i + 1][0]) / 2) * w;
      const my = ((s.pts[i][1] + s.pts[i + 1][1]) / 2) * h;
      g.quadraticCurveTo(s.pts[i][0] * w, s.pts[i][1] * h, mx, my);
    }
    const l = s.pts[s.pts.length - 1];
    g.lineTo(l[0] * w, l[1] * h);
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}

/**
 * Lay out text in the chalk font. Prefers keeping each line the writer typed whole (largest size at which
 * every typed line fits); only if that would make the writing too small are long lines wrapped — CJK per
 * character, latin per word, and closing punctuation (，。！？…) never starts a line.
 */
function layoutText(g: CanvasRenderingContext2D, text: string, w: number, h: number) {
  const pad = w * 0.05;
  const maxW = w - pad * 2;
  const maxH = h - pad * 1.4;
  const paras = text.replace(/\r/g, '').split('\n');
  const closing = /^[，。！？、；：,.!?;:）)」』》…—]/;
  const tokens = (line: string) => line.match(/[\u3000-\u9fff\uff00-\uffef]|[^\s\u3000-\u9fff\uff00-\uffef]+|\s+/g) ?? [];
  const wrap = (wrapLines: boolean) => {
    const lines: string[] = [];
    for (const para of paras) {
      if (!wrapLines) {
        lines.push(para);
        continue;
      }
      let cur = '';
      for (const tk of tokens(para)) {
        if (g.measureText(cur + tk).width <= maxW || cur === '' || closing.test(tk)) cur += tk;
        else {
          lines.push(cur.trimEnd());
          cur = tk.trimStart();
        }
      }
      lines.push(cur);
    }
    return lines;
  };
  const fits = (lines: string[], size: number) => lines.length * size * 1.3 <= maxH && lines.every((l) => g.measureText(l).width <= maxW);
  const minUnwrapped = h * 0.1; // below this, wrapping long lines reads better than tiny writing
  for (const wrapLines of [false, true]) {
    for (let size = Math.round(h * 0.3); size >= (wrapLines ? 14 : minUnwrapped); size = Math.round(size * 0.94)) {
      // measure at the size the handwriting is really drawn (HAND_SCALE), with its ~3% tighter spacing
      g.font = `${size * HAND_SCALE * 1.02}px ${handFont()}`;
      const lines = wrap(wrapLines);
      if (fits(lines, size)) return { lines, size, lh: size * 1.3, pad };
    }
  }
  return { lines: [text.slice(0, 200)], size: 14, lh: 18, pad };
}

/** Deterministic pseudo-random (so the chalk grain does not change between renders). */
function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/**
 * Render content as chalk onto `canvas` (transparent background): slight hand jitter per character,
 * then a grain mask that breaks the strokes up like chalk on a board.
 */
export async function renderChalk(canvas: HTMLCanvasElement, c: BoardContent) {
  const w = canvas.width;
  const h = canvas.height;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  if (isEmpty(c)) return;
  if (c.mode === 'text') {
    // typed ideas: the same chalk handwriting as the fixed board writing (handwriting.ts already adds
    // the per-character variation and the grain); Kaiti if the font cannot be loaded
    await loadHandFont();
    const L = layoutText(g, c.text, w, h);
    let y = L.pad + L.size;
    L.lines.forEach((line, i) => {
      if (line.trim()) drawChalkHand(g, line, L.pad, y, L.size, { maxWidth: w - L.pad * 2, seed: `idea${i}` });
      y += L.lh;
    });
    return;
  }
  // drawings keep the player's own strokes; only a chalk grain is added
  drawStrokes(g, c.strokes, w, h);
  const grain = document.createElement('canvas');
  grain.width = w;
  grain.height = h;
  const gg = grain.getContext('2d')!;
  const img = gg.createImageData(w, h);
  const r = rng(97);
  for (let i = 0; i < w * h; i++) {
    const v = r();
    img.data[i * 4 + 3] = v < 0.07 ? 90 : v < 0.22 ? 195 : 240 + Math.floor(r() * 15);
  }
  gg.putImageData(img, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(grain, 0, 0);
  g.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------------------------------------
export interface ChalkZone {
  id: 'back' | 'front';
  label: string;
  /** world centre, outward normal (into the room), size (m) */
  center: THREE.Vector3;
  normal: THREE.Vector3;
  width: number;
  height: number;
  aspect: number;
  content: BoardContent | null;
  set(c: BoardContent | null): Promise<void>;
  mesh: THREE.Mesh;
  /** the zone's chalk layer (transparent canvas) */
  canvas: HTMLCanvasElement;
}

/** Copy of the zone's ink coverage (alpha channel), to find what a submission adds. */
export function inkSnapshot(z: ChalkZone) {
  const c = z.canvas;
  return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
}

/**
 * Up to `n` random world points on ink that is new since `before` (or clearly stronger than it):
 * where the chalk dust of a fresh submission comes from.
 */
export function newInkPoints(z: ChalkZone, before: Uint8ClampedArray | null, n: number) {
  const c = z.canvas;
  const after = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  const hits: number[] = [];
  for (let y = 0; y < c.height; y += 2)
    for (let x = 0; x < c.width; x += 2) {
      const i = (y * c.width + x) * 4 + 3;
      if (after[i] > 110 && after[i] - (before ? before[i] : 0) > 80) hits.push(y * c.width + x);
    }
  const pts: THREE.Vector3[] = [];
  z.mesh.updateMatrixWorld();
  for (let k = 0; k < n && hits.length; k++) {
    const j = Math.floor(Math.random() * hits.length);
    const idx = hits[j];
    hits[j] = hits[hits.length - 1];
    hits.pop();
    const u = (idx % c.width) / c.width;
    const v = Math.floor(idx / c.width) / c.height;
    pts.push(z.mesh.localToWorld(new THREE.Vector3((u - 0.5) * z.width, (0.5 - v) * z.height, 0)));
  }
  return pts;
}

const KEY = (id: string) => `hs3d.board.${id}`;

/**
 * A free-expression zone on a board face. `center` is on the board surface; the strokes sit 1.5 mm in
 * front of it. The mesh's material is a lit, rough material like the board (no emission).
 */
export function createChalkZone(opts: { id: 'back' | 'front'; label: string; center: THREE.Vector3; normal: THREE.Vector3; width: number; height: number }, parent: THREE.Object3D): ChalkZone {
  const aspect = opts.width / opts.height;
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = Math.round(1440 / aspect);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(opts.width, opts.height), mat);
  mesh.name = `chalk-${opts.id}`;
  mesh.position.copy(opts.center).addScaledVector(opts.normal, 0.0015);
  mesh.lookAt(mesh.position.clone().add(opts.normal));
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  parent.add(mesh);
  const zone: ChalkZone = {
    ...opts,
    aspect,
    mesh,
    canvas,
    content: null,
    async set(c) {
      zone.content = c && !isEmpty(c) ? c : null;
      try {
        if (zone.content) localStorage.setItem(KEY(zone.id), JSON.stringify(zone.content));
        else localStorage.removeItem(KEY(zone.id));
      } catch {
        /* private mode / storage blocked: keep it for this session only */
      }
      await renderChalk(canvas, zone.content ?? { mode: 'text', text: '', strokes: [] });
      tex.needsUpdate = true;
    },
  };
  // restore what this browser saved before
  try {
    const saved = localStorage.getItem(KEY(zone.id));
    if (saved) {
      const c = JSON.parse(saved) as BoardContent;
      if (c && (c.mode === 'text' || c.mode === 'draw')) void zone.set(c);
    }
  } catch {
    /* ignore broken or blocked storage */
  }
  return zone;
}
