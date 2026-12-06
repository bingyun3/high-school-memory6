import fontUrl from '../assets/fonts/ZhiMangXing-GB2312.woff2?url';

/**
 * 黑板粉笔手写字（第十七轮）。
 *
 * 字体：志莽行书 Zhi Mang Xing（行书手写，含简体中文、数字、拉丁字母）。
 *   来源 https://github.com/google/fonts/tree/main/ofl/zhimangxing （上游 https://github.com/googlefonts/zhimangxing），
 *   SIL Open Font License 1.1，Copyright 2018 The Zhi Mang Xing Project Authors（许可全文见
 *   src/assets/fonts/OFL-ZhiMangXing.txt）。随项目打包的是 GB2312 字符集子集（6763 个常用汉字 + 符号 + ASCII，
 *   WOFF2 约 2.3 MB），用 fontTools 生成；OFL 允许修改后再分发（未改名占用保留字体名的问题：子集只用于本项目内部）。
 *   缺字：①② 等带圈数字不在字体里，改为手画圆圈 + 手写数字。
 *
 * 它是与参考照片最接近的可用字体，不是对参考笔迹的复刻：原字体是毛笔行书、笔画偏粗，
 * 这里在绘制时把笔画边缘收细一圈、加轻微右上倾斜和逐字变化，再做粉笔颗粒。
 * 所有随机都由文字内容和位置决定（固定种子），刷新、重绘结果完全一样。
 */
export const HAND_FAMILY = 'HS3D Hand';
const FALLBACK = '"Kaiti SC","STKaiti","KaiTi","STKaiTi",serif';
let loading: Promise<boolean> | null = null;
let ok = false;
/** the handwriting is drawn this much larger than the nominal size (its glyphs sit small in the em box) */
export const HAND_SCALE = 1.14;
/** CSS font-family for measuring / for the editor's text box (handwriting if loaded, else Kaiti) */
export const handFont = () => (ok ? `"${HAND_FAMILY}", ${FALLBACK}` : FALLBACK);

/** Resolves true when the handwriting font is ready, false if it failed (then the fallback is used). */
export function loadHandFont() {
  if (!loading) {
    const face = new FontFace(HAND_FAMILY, `url(${fontUrl})`);
    loading = face.load().then(
      (f) => {
        document.fonts.add(f);
        ok = true;
        return true;
      },
      () => false,
    );
  }
  return loading;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) || 1;
}
function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩';

export interface ChalkHandOptions {
  /** warm chalk white by default; yellow for highlighted lines */
  color?: string;
  /** shrink to fit this width (never stretch) */
  maxWidth?: number;
  /** extra seed so identical texts in different places still differ */
  seed?: string;
}

/**
 * Write `text` in chalk handwriting with its baseline starting at (x, y). Draws on an offscreen layer
 * (so the stroke thinning and grain only touch this text) and composites it onto ctx.
 */
export function drawChalkHand(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, opt: ChalkHandOptions = {}) {
  const fam = ok ? `"${HAND_FAMILY}"` : FALLBACK;
  const color = opt.color ?? 'rgb(240,236,222)';
  const r = rng(hash(`${text}|${Math.round(x)}|${Math.round(y)}|${opt.seed ?? ''}`));
  // the handwriting runs a little larger than a printed face of the same size
  let s = size * (ok ? HAND_SCALE : 1);
  const measure = (sz: number) => {
    const m = document.createElement('canvas').getContext('2d')!;
    m.font = `${sz}px ${fam}`;
    let w = 0;
    for (const ch of text) w += (CIRCLED.includes(ch) ? sz * 0.95 : m.measureText(ch).width) * 0.97;
    return w;
  };
  if (opt.maxWidth) {
    const w = measure(s);
    if (w > opt.maxWidth) s *= opt.maxWidth / w;
  }
  const pad = Math.ceil(s * 0.6);
  const W = Math.ceil(measure(s) + pad * 2 + s * 0.4);
  const H = Math.ceil(s * 1.9);
  const layer = document.createElement('canvas');
  layer.width = W;
  layer.height = H;
  const g = layer.getContext('2d')!;
  g.font = `${s}px ${fam}`;
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  g.strokeStyle = '#000';
  g.lineJoin = 'round';
  const base = H * 0.68;
  let cx = pad;
  let drift = (r() - 0.5) * s * 0.04; // the whole line wanders a touch
  for (const ch of text) {
    const circled = CIRCLED.indexOf(ch);
    const w = circled >= 0 ? s * 0.95 : g.measureText(ch).width;
    drift += (r() - 0.5) * s * 0.035;
    g.save();
    // slight rise to the right, per-character baseline, angle and size variation, a forward slant
    g.translate(cx, base + drift - (cx - pad) * 0.025);
    g.rotate((r() - 0.5) * 0.07);
    const k = 1 + (r() - 0.5) * 0.1;
    g.scale(k, k);
    g.transform(1, 0, -0.1, 1, 0, 0);
    if (circled >= 0) {
      // ①② are not in the font: a hand-drawn ring and the digit
      g.lineWidth = s * 0.06;
      g.strokeStyle = '#fff';
      g.beginPath();
      g.ellipse(w * 0.47, -s * 0.33, w * 0.42, s * 0.4, -0.15, 0.3, Math.PI * 2 + 0.1);
      g.stroke();
      g.font = `${s * 0.62}px ${fam}`;
      g.fillText(String(circled + 1), w * 0.3, -s * 0.12);
      g.font = `${s}px ${fam}`;
      g.strokeStyle = '#000';
    } else {
      g.globalCompositeOperation = 'source-over';
      g.fillText(ch, 0, 0);
      if (ok) {
        // thin the brush strokes toward chalk width: erase a narrow band along every outline
        g.globalCompositeOperation = 'destination-out';
        g.lineWidth = s * 0.018;
        g.strokeText(ch, 0, 0);
      }
    }
    g.restore();
    cx += w * (0.9 + r() * 0.1);
  }
  // chalk: tint, then a grain that breaks a few specks out and varies opacity a little (no blur, no glow)
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) {
    if (!d[i]) continue;
    const v = r();
    d[i] = d[i] * (v < 0.045 ? 0.5 : v < 0.2 ? 0.8 : 0.9 + r() * 0.1);
  }
  g.putImageData(img, 0, 0);
  ctx.drawImage(layer, x - pad, y - base);
}
