import * as THREE from 'three';
import { drawChalkHand, loadHandFont } from './handwriting';
import { classTaskGroups, fixedClassRoles } from './classDuties';
import { classData } from './classData';

/* ------------------------------------------------------------------ */
/* Deterministic random so the classroom looks the same on every load  */
/* ------------------------------------------------------------------ */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rand = mulberry32(20261118);
export const rr = (a: number, b: number) => a + (b - a) * rand();
export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];

export const KAI = '"Kaiti SC","STKaiti","KaiTi","STKaiTi","Songti SC",serif';
export const HEI = '"PingFang SC","Heiti SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

interface TexOpts {
  srgb?: boolean;
  repeat?: [number, number];
}

export function canvasTexture(w: number, h: number, draw: Draw, opts: TexOpts = {}): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  t.anisotropy = 8;
  return t;
}

/* ------------------------------ wood ------------------------------ */
export function woodTexture(base = '#d2a468', repeat?: [number, number]) {
  return canvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) {
        const y = rand() * h;
        const amp = rr(2, 9);
        const f = rr(0.004, 0.02);
        const ph = rand() * 6;
        ctx.strokeStyle =
          rand() < 0.6 ? `rgba(110,60,20,${rr(0.04, 0.16)})` : `rgba(255,232,190,${rr(0.04, 0.12)})`;
        ctx.lineWidth = rr(0.5, 2.6);
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
          const yy = y + Math.sin(x * f + ph) * amp;
          if (x === 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      // lacquer wear: a few soft bright patches
      for (let i = 0; i < 6; i++) {
        const g = ctx.createRadialGradient(rand() * w, rand() * h, 0, rand() * w, rand() * h, rr(60, 180));
        g.addColorStop(0, 'rgba(255,240,210,0.08)');
        g.addColorStop(1, 'rgba(255,240,210,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    },
    { repeat },
  );
}

/* ------------------------------ floor ----------------------------- */
export const FLOOR_TILE = 0.8; // metres
export function floorTexture(repeat: [number, number]) {
  return canvasTexture(
    1024,
    1024,
    (ctx, w) => {
      const n = 2;
      const s = w / n;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const v = rr(-7, 7);
          ctx.fillStyle = `rgb(${172 + v},${177 + v},${182 + v})`; // [照片] 偏冷的浅灰方砖
          ctx.fillRect(i * s, j * s, s, s);
          for (let k = 0; k < 3500; k++) {
            ctx.fillStyle = rand() < 0.55 ? 'rgba(80,80,78,0.16)' : 'rgba(255,255,255,0.2)';
            ctx.fillRect(i * s + rand() * s, j * s + rand() * s, rr(1, 3), rr(1, 3));
          }
          for (let k = 0; k < 5; k++) {
            const cx = i * s + rand() * s;
            const cy = j * s + rand() * s;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr(40, 160));
            g.addColorStop(0, `rgba(120,115,105,${rr(0.03, 0.08)})`);
            g.addColorStop(1, 'rgba(120,115,105,0)');
            ctx.fillStyle = g;
            ctx.fillRect(i * s, j * s, s, s);
          }
        }
      ctx.strokeStyle = 'rgba(120,118,112,0.95)';
      ctx.lineWidth = 3;
      for (let i = 0; i < n; i++) {
        ctx.beginPath();
        ctx.moveTo(i * s + 1.5, 0);
        ctx.lineTo(i * s + 1.5, w);
        ctx.moveTo(0, i * s + 1.5);
        ctx.lineTo(w, i * s + 1.5);
        ctx.stroke();
      }
    },
    { repeat },
  );
}

/* ------------------------------ walls ----------------------------- */
/** White glazed wall tiles (墙裙). One texture period = 2 x 2 tiles. */
export function wallTileTexture() {
  return canvasTexture(
    512,
    768,
    (ctx, w, h) => {
      const cols = 2;
      const rows = 2;
      const tw = w / cols;
      const th = h / rows;
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const v = rr(-4, 3);
          const g = ctx.createLinearGradient(i * tw, j * th, (i + 1) * tw, (j + 1) * th);
          g.addColorStop(0, `rgb(${244 + v},${245 + v},${243 + v})`);
          g.addColorStop(1, `rgb(${236 + v},${238 + v},${237 + v})`);
          ctx.fillStyle = g;
          ctx.fillRect(i * tw, j * th, tw, th);
        }
      ctx.strokeStyle = 'rgba(170,172,170,0.9)';
      ctx.lineWidth = 3;
      for (let i = 0; i < cols; i++) {
        ctx.beginPath();
        ctx.moveTo(i * tw + 1.5, 0);
        ctx.lineTo(i * tw + 1.5, h);
        ctx.stroke();
      }
      for (let j = 0; j < rows; j++) {
        ctx.beginPath();
        ctx.moveTo(0, j * th + 1.5);
        ctx.lineTo(w, j * th + 1.5);
        ctx.stroke();
      }
    },
    { repeat: [1, 1] },
  );
}

/**
 * 墙面涂料（第二十轮）。原来是 9000 个 1–4 px 的小斑点（每 px ≈ 4 mm），站在 2 m 外看就是一层均匀的“沙粒”，
 * 而照片里的乳胶漆墙面在这个距离上看不到颗粒，只有很淡、很大的明暗起伏（滚涂的痕迹、轻微脏污）。
 * 现在只保留这种低频起伏；颗粒感交给光照本身。调试对照：window.WALLNOISE = 'old'（原斑点）或 'off'（纯色）。
 */
export function plasterTexture(repeat: [number, number], base = '#efede7') {
  const mode = (window as unknown as { WALLNOISE?: string }).WALLNOISE;
  return canvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      if (mode === 'off') return;
      if (mode === 'old') {
        for (let k = 0; k < 9000; k++) {
          ctx.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.05)';
          ctx.fillRect(rand() * w, rand() * h, rr(1, 4), rr(1, 4));
        }
        return;
      }
      // soft, large-scale unevenness (roller marks / faint grime), about ±1.5 % brightness: a tiny random grid
      // scaled up with smoothing (canvas gradients would be dithered by the browser into a fine regular pattern)
      const n = 8;
      const small = document.createElement('canvas');
      small.width = small.height = n + 1;
      const sg = small.getContext('2d')!;
      const vals: number[] = [];
      for (let i = 0; i < n * n; i++) vals.push(rr(-1, 1));
      for (let y = 0; y <= n; y++)
        for (let x = 0; x <= n; x++) {
          const v = vals[(y % n) * n + (x % n)]; // last row/column repeat the first: seamless when tiled
          sg.fillStyle = v < 0 ? `rgba(0,0,0,${(-v * 0.035).toFixed(4)})` : `rgba(255,255,255,${(v * 0.05).toFixed(4)})`;
          sg.fillRect(x, y, 1, 1);
        }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(small, 0.5, 0.5, n, n, 0, 0, w, h);
    },
    { repeat },
  );
}

/* ---------------------------- blackboard -------------------------- */
function chalkSmudge(ctx: CanvasRenderingContext2D, w: number, h: number, amount = 1) {
  for (let i = 0; i < 70 * amount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = rr(30, 160);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(230,235,225,${rr(0.015, 0.05)})`);
    g.addColorStop(1, 'rgba(230,235,225,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // erasing strokes
  for (let i = 0; i < 25 * amount; i++) {
    ctx.strokeStyle = `rgba(220,225,215,${rr(0.015, 0.04)})`;
    ctx.lineWidth = rr(20, 50);
    ctx.beginPath();
    const x = rand() * w;
    const y = rand() * h;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + rr(-120, 120), y + rr(-30, 30), x + rr(-250, 250), y + rr(-30, 30));
    ctx.stroke();
  }
}


export function boardTexture(w: number, h: number, base: string, draw?: Draw) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    chalkSmudge(ctx, w, h);
    draw?.(ctx, w, h);
  });
}

/**
 * A board whose writing is chalk handwriting (第十七轮, see handwriting.ts). `draw` paints the board and
 * its yellow lines and queues every piece of writing with `hand(...)`; the writing goes on last, over a
 * snapshot of the rest, so it is redrawn in the handwriting font once that has loaded (Kaiti until then,
 * and for good if loading fails).
 */
type Hand = (ctx: CanvasRenderingContext2D) => void;
export function handBoardTexture(w: number, h: number, base: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number, hand: (f: Hand) => void) => void) {
  const hand: Hand[] = [];
  let snap: HTMLCanvasElement | null = null;
  const tex = boardTexture(w, h, base, (ctx) => {
    draw(ctx, w, h, (f) => hand.push(f));
    snap = document.createElement('canvas');
    snap.width = w;
    snap.height = h;
    snap.getContext('2d')!.drawImage(ctx.canvas, 0, 0);
    hand.forEach((f) => f(ctx));
  });
  void loadHandFont().then((ok) => {
    if (!ok || !snap) return;
    const c = tex.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(snap, 0, 0);
    hand.forEach((f) => f(g));
    snap = null;
    tex.needsUpdate = true;
  });
  return tex;
}

// 第十七轮：前黑板两侧贴图 1024×668 → 1536×1002（K = 1.5），坐标仍按原 1024 宽的布局写，乘 K。
const K = 1.5;
const YELLOW_CHALK = 'rgb(236,224,160)';

export function frontBoardLeft() {
  return handBoardTexture(1024 * K, 668 * K, '#22362b', (ctx, _w, h, hand) => {
    // duty grid column like the photo
    ctx.strokeStyle = 'rgba(225,200,90,0.8)';
    ctx.lineWidth = 3 * K;
    const cols = 2;
    const rows = 10;
    const cw = 52 * K;
    const x0 = 30 * K;
    const y0 = 20 * K;
    const rh = (h - 40 * K) / rows;
    for (let c = 0; c <= cols; c++) {
      ctx.beginPath();
      ctx.moveTo(x0 + c * cw, y0);
      ctx.lineTo(x0 + c * cw, h - y0);
      ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + r * rh);
      ctx.lineTo(x0 + cols * cw, y0 + r * rh);
      ctx.stroke();
    }
    const days = ['一', '二', '三', '四', '五', '六', '日', '一', '二', '三'];
    for (let r = 0; r < rows; r++) hand((g) => drawChalkHand(g, days[r], 40 * K, y0 + r * rh + rh * 0.72, 32 * K, { maxWidth: cw - 14 * K, color: 'rgb(226,222,208)' }));
  });
}

export function frontBoardRight() {
  return handBoardTexture(1024 * K, 668 * K, '#22362b', (ctx, _w, _h, hand) => {
    // homework lines: subject prefix in the same hand, continuation lines indented; maths in yellow chalk
    const line = (t: string, y: number, size: number, color?: string) => hand((g) => drawChalkHand(g, t, 40 * K, y * K, size * K, { maxWidth: 860 * K, color }));
    line('语：《屈原列传》小测，下午交', 130, 56);
    line('　　《过秦论》小测，明天交', 220, 56);
    line('英：① 大本 Unit 10 写完', 350, 58);
    line('　　② 报纸一版', 440, 58);
    line('数：限时练 P46', 570, 54, YELLOW_CHALK);
    // vertical subject column at the far right edge
    ctx.strokeStyle = 'rgba(225,200,90,0.8)';
    ctx.lineWidth = 3 * K;
    ctx.strokeRect(930 * K, 20 * K, 74 * K, 628 * K);
    ['语', '数', '英', '物', '化', '生'].forEach((s, i) => hand((g) => drawChalkHand(g, s, 944 * K, (90 + i * 100) * K, 44 * K, { maxWidth: 50 * K })));
  });
}

/* ------------------------------ banner ---------------------------- */
function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.382;
    const a = rot - Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
}

export function bannerTexture() {
  return canvasTexture(2048, 192, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f4e8c8');
    g.addColorStop(1, '#ead9b0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c9171e';
    ctx.font = `bold 128px ${KAI}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText('崇文  尚德', w * 0.25, h * 0.54);
    ctx.fillText('砺志  慕远', w * 0.75, h * 0.54);
    // national flag
    const fw = 240;
    const fh = 160;
    const fx = w / 2 - fw / 2;
    const fy = h / 2 - fh / 2;
    ctx.fillStyle = '#de2910';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.fillStyle = '#ffde00';
    const u = fw / 30;
    star(ctx, fx + 5 * u, fy + 5 * u, 3 * u);
    const small: [number, number][] = [
      [10, 2],
      [12, 4],
      [12, 7],
      [10, 9],
    ];
    for (const [sx, sy] of small) {
      const rot = Math.atan2(5 - sy, 5 - sx) + Math.PI / 2;
      star(ctx, fx + sx * u, fy + sy * u, u, rot);
    }
  });
}

export function sloganStripTexture() {
  return canvasTexture(2048, 48, (ctx, w, h) => {
    ctx.fillStyle = '#25a046';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 30px ${HEI}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(
      '我展示 I show    我提问 I question    我回答 I answer    我质疑 I doubt    我补充 I add    我纠错 I correct',
      w / 2,
      h / 2 + 1,
    );
  });
}


export function classSignTexture(text: string) {
  return canvasTexture(256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#d9272e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffd56b';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#fff6d0';
    ctx.font = `bold 84px ${HEI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 4);
  });
}

export function clockFaceTexture() {
  return canvasTexture(512, 512, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = '#fbfbf8';
    ctx.beginPath();
    ctx.arc(c, c, c, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const big = i % 5 === 0;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(a);
      ctx.fillRect(-(big ? 4 : 1.5), -c + 14, big ? 8 : 3, big ? 28 : 12);
      ctx.restore();
    }
    ctx.font = `bold 52px ${HEI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 1; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.fillText(String(i), c + Math.sin(a) * (c - 90), c - Math.cos(a) * (c - 90));
    }
  });
}

/* ------------------------------ outside --------------------------- */
export function outsideTexture() {
  return canvasTexture(2048, 1024, (ctx, w, h) => {
    const horizon = h * 0.58;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#6fa6e0');
    sky.addColorStop(0.7, '#b9d4ee');
    sky.addColorStop(1, '#e6eef4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);
    // clouds
    for (let i = 0; i < 40; i++) {
      const cx = rand() * w;
      const cy = rr(0.08, 0.45) * h;
      for (let k = 0; k < 8; k++) {
        const r = rr(30, 90);
        const g = ctx.createRadialGradient(cx + k * 30, cy + rr(-15, 15), 0, cx + k * 30, cy, r);
        g.addColorStop(0, 'rgba(255,255,255,0.55)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx + k * 30 - r, cy - r, r * 2, r * 2);
      }
    }
    // distant buildings
    for (let x = 0; x < w; ) {
      const bw = rr(60, 180);
      const bh = rr(40, 200);
      const v = Math.floor(rr(185, 220));
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, horizon - bh, bw, bh + 5);
      ctx.fillStyle = 'rgba(120,140,160,0.35)';
      for (let yy = horizon - bh + 10; yy < horizon - 8; yy += 14)
        for (let xx = x + 8; xx < x + bw - 10; xx += 16) ctx.fillRect(xx, yy, 8, 7);
      x += bw + rr(10, 80);
    }
    // ground and trees
    ctx.fillStyle = '#8c9a7a';
    ctx.fillRect(0, horizon, w, h - horizon);
    for (let i = 0; i < 700; i++) {
      const x = rand() * w;
      const y = horizon + rr(-40, h - horizon);
      const r = rr(18, 60) * (0.6 + (y - horizon) / (h - horizon));
      const gv = Math.floor(rr(80, 140));
      ctx.fillStyle = `rgba(${gv - 40},${gv},${gv - 50},0.85)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/* ------------------------------ fabric ---------------------------- */
export function curtainTexture() {
  return canvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#cfa652';
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 2) {
        ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,235,170' : '120,85,20'},${rr(0.03, 0.09)})`;
        ctx.fillRect(x, 0, 2, h);
      }
      for (let y = 0; y < h; y += 2) {
        ctx.fillStyle = `rgba(90,60,10,${rr(0.0, 0.05)})`;
        ctx.fillRect(0, y, w, 1);
      }
    },
    { repeat: [2, 4] },
  );
}

export function slottedAngleTexture() {
  return canvasTexture(
    64,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#f3f3f0';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#6b6e70';
      for (let y = 12; y < h; y += 32) {
        ctx.beginPath();
        ctx.ellipse(w / 2, y, 7, 11, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    { repeat: [1, 8] },
  );
}

export function posterTexture() {
  return canvasTexture(600, 800, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#3d8ad6');
    g.addColorStop(1, '#8fd0f2');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fdfdfb';
    ctx.fillRect(30, 120, w - 60, h - 160);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 64px ${HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('班 级 公 约', w / 2, 85);
    const rows: [string, string][] = [
      ['求学', '不时冷时热，要持之以恒；'],
      ['言行', '不浮躁轻妄，要稳重踏实；'],
      ['律己', '不放纵自流，要防微杜渐；'],
      ['待人', '不狭隘争斗，要豁达利他；'],
      ['遇挫', '不自暴自弃，要自强不息；'],
      ['受荣', '不骄傲自满，要谦虚谨慎。'],
    ];
    ctx.textAlign = 'left';
    rows.forEach(([a, b], i) => {
      const y = 200 + i * 95;
      ctx.fillStyle = '#d0262c';
      ctx.font = `bold 34px ${HEI}`;
      ctx.fillText(a, 55, y);
      ctx.fillStyle = '#333';
      ctx.font = `30px ${HEI}`;
      ctx.fillText(b, 140, y);
    });
  });
}

export function screenTexture() {
  return canvasTexture(1024, 576, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0b0e12');
    g.addColorStop(1, '#151a20');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/* ------------------------------------------------------------------ */
/* Front wall, right of the board (照片：前黑板右侧)                   */
/* ------------------------------------------------------------------ */


/** Two posters side by side: 社会主义核心价值观 + 学习金字塔. */
export function coreValuesPosterTexture() {
  return canvasTexture(1100, 850, (ctx, w, h) => {
    // left half
    const lw = w * 0.5;
    ctx.fillStyle = '#fbf6ef';
    ctx.fillRect(0, 0, lw, h);
    const top = ctx.createLinearGradient(0, 0, lw, 0);
    top.addColorStop(0, '#c0161c');
    top.addColorStop(1, '#e8524a');
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(lw, 0);
    ctx.lineTo(lw, 70);
    ctx.quadraticCurveTo(lw * 0.5, 170, 0, 110);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd24a';
    star(ctx, 40, 40, 16);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#3a2a2a';
    ctx.font = `bold 30px ${HEI}`;
    ctx.fillText('社会主义', lw * 0.33, 250);
    ctx.fillStyle = '#c0161c';
    ctx.font = `bold 72px ${KAI}`;
    ctx.fillText('核心', lw * 0.66, 245);
    ctx.fillStyle = '#3a2a2a';
    ctx.font = `bold 32px ${HEI}`;
    ctx.fillText('价值观', lw * 0.74, 290);
    ctx.fillStyle = '#c0161c';
    ctx.font = `bold 44px ${HEI}`;
    ['富强 民主 文明 和谐', '自由 平等 公正 法治', '爱国 敬业 诚信 友善'].forEach((t, i) => ctx.fillText(t, lw / 2, 385 + i * 78));
    // red skyline at the bottom
    ctx.fillStyle = '#c0161c';
    ctx.fillRect(0, h - 120, lw, 120);
    ctx.fillStyle = '#a8121a';
    for (let x = 20; x < lw - 40; x += 70) ctx.fillRect(x, h - 160 - (x % 3) * 18, 50, 60);
    ctx.fillStyle = '#ffd24a';
    ctx.beginPath();
    ctx.arc(lw * 0.6, h - 60, 26, 0, Math.PI * 2);
    ctx.fill();

    // right half: learning pyramid
    const rx = lw;
    ctx.fillStyle = '#2f8a43';
    ctx.fillRect(rx, 0, w - lw, h);
    ctx.fillStyle = '#ffe27a';
    ctx.font = `bold 58px ${HEI}`;
    ctx.fillText('学习金字塔', rx + (w - lw) / 2, 80);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `16px ${HEI}`;
    ctx.fillText('学习效果在两周以后还记住的内容（平均学习保持率）', rx + (w - lw) / 2, 120);
    const levels: [string, string][] = [
      ['听讲', '5%'],
      ['阅读', '10%'],
      ['视听', '20%'],
      ['演示', '30%'],
      ['讨论', '50%'],
      ['实践', '75%'],
      ['教授给他人', '90%'],
    ];
    const px = rx + (w - lw) * 0.42;
    const py0 = 160;
    const ph = 580;
    const pw = (w - lw) * 0.72;
    levels.forEach(([name, pct], i) => {
      const y0 = py0 + (i * ph) / levels.length;
      const y1 = py0 + ((i + 1) * ph) / levels.length;
      const half0 = (pw / 2) * (y0 - py0) / ph;
      const half1 = (pw / 2) * (y1 - py0) / ph;
      ctx.fillStyle = i < 4 ? '#f6e7a8' : '#f2d77a';
      ctx.beginPath();
      ctx.moveTo(px - half0, y0);
      ctx.lineTo(px + half0, y0);
      ctx.lineTo(px + half1, y1 - 3);
      ctx.lineTo(px - half1, y1 - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#4a3a10';
      ctx.font = `bold ${i < 2 ? 16 : 20}px ${HEI}`;
      ctx.fillText(name, px, (y0 + y1) / 2 + 8);
      ctx.fillStyle = '#ffe27a';
      ctx.font = `bold 22px ${HEI}`;
      ctx.fillText(pct, rx + (w - lw) * 0.9, (y0 + y1) / 2 + 8);
    });
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = `15px ${HEI}`;
    ctx.fillText('被动学习 ↑    主动学习 ↓', rx + (w - lw) / 2, h - 50);
  });
}

/** Paper on a clipboard: 'notice' = printed text, 'alphabet' = Aa Bb Cc chart. */
export function clipboardTexture(kind: 'notice' | 'alphabet' | 'blank') {
  return canvasTexture(300, 400, (ctx, w, h) => {
    ctx.fillStyle = '#8b6a45';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fbfbf7';
    ctx.fillRect(14, 40, w - 28, h - 54);
    ctx.fillStyle = '#b9bcc0';
    ctx.fillRect(w / 2 - 50, 8, 100, 40); // metal clip
    ctx.fillStyle = '#7d8084';
    ctx.fillRect(w / 2 - 50, 40, 100, 6);
    ctx.fillStyle = '#333';
    if (kind === 'blank') {
      // 第四十四轮: the notice paper is a separate sheet on top (classNotices.ts)
    } else if (kind === 'notice') {
      ctx.font = `bold 15px ${HEI}`;
      ctx.textAlign = 'center';
      ctx.fillText('教室安全管理规定', w / 2, 82);
      ctx.fillStyle = 'rgba(60,60,60,0.75)';
      for (let i = 0; i < 16; i++) ctx.fillRect(30, 100 + i * 16, (w - 60) * (i % 5 === 4 ? 0.6 : 1), 4);
      ctx.fillStyle = '#c0161c';
      ctx.beginPath();
      ctx.arc(w - 70, h - 50, 20, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.font = `bold 17px ${HEI}`;
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      letters.forEach((L, i) => {
        const c = i % 4;
        const r = Math.floor(i / 4);
        ctx.strokeStyle = 'rgba(80,80,80,0.5)';
        ctx.strokeRect(24 + c * 64, 62 + r * 44, 60, 40);
        ctx.fillText(`${L}${L.toLowerCase()}`, 36 + c * 64, 88 + r * 44);
      });
    }
  });
}

/** 班务栏 notice board with pinned sheets. */
export function banwuTexture() {
  return canvasTexture(1640, 1460, (raw, w0, h0) => {
    const ctx = raw;
    ctx.scale(2, 2);
    const w = w0 / 2, h = h0 / 2;
    ctx.fillStyle = '#f4f2f2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c9c4c6';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    // plum blossom branch
    ctx.strokeStyle = '#6b4a3a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(10, 20);
    ctx.quadraticCurveTo(80, 60, 160, 40);
    ctx.stroke();
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = `rgba(226,${120 + i * 6},${150 + i * 4},0.9)`;
      ctx.beginPath();
      ctx.arc(20 + i * 17, 30 + Math.sin(i) * 14, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#2d4f8a';
    ctx.font = `bold 46px ${HEI}`;
    ctx.textAlign = 'center';
    ctx.fillText('班  务  栏', w / 2, 70);
    const sheets: [number, number, number, number][] = [
      [30, 110, 245, 330],
      [290, 110, 245, 330],
      [550, 110, 240, 330],
      [30, 470, 360, 230],
      [420, 470, 360, 230],
    ];
    const tasks = classTaskGroups.map(({ task, students }) => [task, students.join('、')] as const);
    const sheetContents: { title: string; entries: readonly (readonly [string, string])[] }[] = [
      { title: '课代表及班干部', entries: fixedClassRoles },
      { title: '班级任务（暂定）', entries: tasks.slice(0, 3) },
      { title: '班级任务（暂定）', entries: tasks.slice(3, 6) },
      { title: '班级任务（暂定）', entries: tasks.slice(6, 8) },
      { title: '班级任务（暂定）', entries: tasks.slice(8, 10) },
    ];
    sheets.forEach(([x, y, sw, sh], index) => {
      ctx.fillStyle = '#fdfdfb';
      ctx.fillRect(x, y, sw, sh);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#263c58';
      ctx.font = `bold 16px ${HEI}`;
      ctx.fillText(sheetContents[index].title, x + sw / 2, y + 27, sw - 18);
      ctx.textAlign = 'left';
      ctx.strokeStyle = 'rgba(90,90,90,0.22)';
      ctx.lineWidth = .7;
      // fixed spacing: text never touches a rule; names sit in fixed columns
      const rule = (yy: number) => {
        ctx.beginPath();
        ctx.moveTo(x + 9, yy);
        ctx.lineTo(x + sw - 9, yy);
        ctx.stroke();
      };
      let base = y + 54; // first baseline
      for (const [role, names] of sheetContents[index].entries) {
        ctx.fillStyle = '#263746';
        if (index === 0) {
          // 职务：姓名 (one row each, 26 px apart, a rule 9 px under the text)
          ctx.font = `bold 14px ${HEI}`;
          ctx.fillText(`${role}：${names}`, x + 12, base, sw - 24);
          rule(base + 9);
          base += 26;
        } else {
          // 任务名, then its five people in two rows of fixed columns
          ctx.font = `bold 14px ${HEI}`;
          ctx.fillText(role, x + 12, base, sw - 24);
          ctx.font = `14px ${HEI}`;
          const people = names.split('、');
          const colW = 72;
          people.forEach((n, k) => ctx.fillText(n, x + 12 + (k % 3) * colW, base + 23 + Math.floor(k / 3) * 21, colW - 6));
          rule(base + 23 + 21 + 10);
          base += 23 + 21 + 10 + 22;
        }
      }
      ctx.fillStyle = '#c33';
      ctx.beginPath();
      ctx.arc(x + sw / 2, y + 6, 5, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

/** Round grille of a small wall speaker. */
export function speakerGrilleTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f1f1ee';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c9cbcc';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 92, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8f9396';
    ctx.lineWidth = 3;
    for (let y = 46; y < 212; y += 10) {
      const half = Math.sqrt(Math.max(0, 92 * 92 - (y - h / 2) ** 2));
      ctx.beginPath();
      ctx.moveTo(w / 2 - half, y);
      ctx.lineTo(w / 2 + half, y);
      ctx.stroke();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Back blackboard (照片：后黑板)：班级日志 | 空白 | 督学公示           */
/* ------------------------------------------------------------------ */
export function backBoardWideTexture(widthM: number, heightM: number) {
  // 第十七轮：360 → 480 px/m，让手写粉笔字斜看也清楚（7.6 m × 1.5 m → 3648×720，约 10 MB + mip）
  const ppm = 480;
  const W = Math.round(widthM * ppm);
  const H = Math.round(heightM * ppm);
  return handBoardTexture(W, H, '#244a37', (ctx, w, h, hand) => {
    const yl = 'rgba(232,210,100,0.9)';
    ctx.strokeStyle = yl;
    ctx.lineWidth = Math.round((3 * ppm) / 360);
    // long yellow guide line across the top
    ctx.beginPath();
    ctx.moveTo(w * 0.2, h * 0.08);
    ctx.lineTo(w * 0.83, h * 0.08);
    ctx.stroke();

    // ---- left: 班级日志 table ----
    const lx = 14;
    const lwid = w * 0.19;
    const rows = ['值日班长', '卫生', '早读', '站读', '练字', '唱歌', '宣讲', '总结'];
    const content = [`${classData.dutyLeader}　值周班长：${classData.weekLeader}`, '干净整洁 摆放整齐', '书声琅琅 精神饱满', '目标明确 专注认真', '坐姿端正 练字认真', '歌声嘹亮 振奋精神', '同学分享：自律与坚持', '天道酬勤'];
    const top = h * 0.05;
    const rh = (h * 0.9) / (rows.length + 1);
    ctx.strokeRect(lx, top, lwid, rh * (rows.length + 1));
    hand((g) => drawChalkHand(g, '班级日志', lx + lwid * 0.36, top + rh * 0.74, Math.round(rh * 0.6), { maxWidth: lwid * 0.5 }));
    for (let i = 0; i <= rows.length; i++) {
      ctx.beginPath();
      ctx.moveTo(lx, top + rh * (i + 1));
      ctx.lineTo(lx + lwid, top + rh * (i + 1));
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(lx + lwid * 0.22, top + rh);
    ctx.lineTo(lx + lwid * 0.22, top + rh * (rows.length + 1));
    ctx.stroke();
    rows.forEach((r, i) => {
      const y = top + rh * (i + 1.75);
      const m = rh * 0.1;
      hand((g) => drawChalkHand(g, r, lx + m, y, Math.round(rh * (r.length > 2 ? 0.42 : 0.52)), { maxWidth: lwid * 0.22 - m * 2 }));
      hand((g) => drawChalkHand(g, content[i], lx + lwid * 0.22 + m * 1.5, y, Math.round(rh * 0.46), { maxWidth: lwid * 0.78 - m * 3 }));
    });

    // ---- right: 督学公示 table ----
    const rwid = w * 0.17;
    const rx = w - rwid - 14;
    const subj = ['语文', '数学', '英语', '历史', '政治', '生物'];
    const type = ['讲评课', '新授课', '讲评课', '新授课', '讲评课', '新授课'];
    const hw = ['小本限时练5', '大本P46 第5讲', '同步学案 P2-3', '课时练 P14-16', '精练 P28-33', '大小本 P98'];
    const rTop = h * 0.08;
    const rrh = (h * 0.86) / (subj.length + 2);
    ctx.strokeRect(rx, rTop, rwid, rrh * (subj.length + 2));
    const cols = [0, 0.24, 0.5, 1];
    for (let i = 1; i <= subj.length + 1; i++) {
      ctx.beginPath();
      ctx.moveTo(rx, rTop + rrh * i);
      ctx.lineTo(rx + rwid, rTop + rrh * i);
      ctx.stroke();
    }
    for (const c of cols.slice(1, 3)) {
      ctx.beginPath();
      ctx.moveTo(rx + rwid * c, rTop + rrh);
      ctx.lineTo(rx + rwid * c, rTop + rrh * (subj.length + 2));
      ctx.stroke();
    }
    // 第十七轮：字为粉笔手写（handwriting.ts），表格线仍是上面的黄线，单独画。
    // 层级：标题最大，表头/科目其次，课型、作业略小；每格限宽，不出格。
    const m = rrh * 0.12; // cell margin
    const cell = (c0: number, c1: number) => rwid * (cols[c1] - cols[c0]) - m * 2;
    const fs = Math.round(rrh * 0.5);
    hand((g) => drawChalkHand(g, '督学公示', rx + rwid * 0.3, rTop + rrh * 0.74, Math.round(rrh * 0.6), { maxWidth: rwid * 0.6 }));
    hand((g) => drawChalkHand(g, '科目', rx + m, rTop + rrh * 1.72, fs, { maxWidth: cell(0, 1) }));
    hand((g) => drawChalkHand(g, '课型', rx + rwid * cols[1] + m, rTop + rrh * 1.72, fs, { maxWidth: cell(1, 2) }));
    hand((g) => drawChalkHand(g, '今日作业', rx + rwid * cols[2] + m * 2, rTop + rrh * 1.72, fs, { maxWidth: cell(2, 3) }));
    subj.forEach((s, i) => {
      const y = rTop + rrh * (i + 2.72);
      hand((g) => drawChalkHand(g, s, rx + m, y, fs, { maxWidth: cell(0, 1) }));
      hand((g) => drawChalkHand(g, type[i], rx + rwid * cols[1] + m, y, Math.round(fs * 0.92), { maxWidth: cell(1, 2) }));
      hand((g) => drawChalkHand(g, hw[i], rx + rwid * cols[2] + m, y, Math.round(fs * 0.88), { maxWidth: cell(2, 3) }));
    });
  });
}
