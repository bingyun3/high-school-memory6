import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MY_DESK } from '../config';
import { handFont, loadHandFont } from '../handwriting';
import { DESK_SPEC } from '../models/deskModel';
import { HEI, KAI } from '../textures';
import type { Seat } from './desks';

/**
 * 第二十九轮：玩家座位（SEATING.mySeat）课桌上的书和文具 —— 样品，只布置这一张。
 *
 * 物品：统编《语文》、人教 A 版《数学》、《5年高考3年模拟》（厚）叠在左上角，彼此错开；中间一本摊开的错题本，
 * 上沿压着一张对折过的模拟试卷；右上角一本《试题调研》小册子；右侧一支笔和一个笔袋。桌洞上层留出漫画的位置
 * （空的 Object3D “mangaSlot”，后续“拿出 / 收回”用）。
 *
 * 做法（性能）：所有书、本子、试卷共用一张 2048² 的贴图集和一种材质，几何合并成一个网格（1 次绘制 + 1 次阴影）；
 * 笔和笔袋用顶点色合并成另一个网格。没有逐页模型：纸边是贴图里的细密页层。不新增灯光。
 *
 * 封面：原创的通用设计，只写书名和“普通高中教科书”这类通用字样，不画出版社标识、ISBN 或条码。可替换：
 * 在 COVER_IMAGES 里给某本书填一张图片（import 进来的 URL，正面朝上、上沿在上），加载后会画进对应的封面区域。
 * 内页：原创题目版式、手写演算和红笔订正（不是任何真实教材或试卷的内容）。
 */
export type BookKey = 'chinese' | 'math' | 'wuSan' | 'diaoyan';
export const COVER_IMAGES: Partial<Record<BookKey, string>> = {};

const B = MY_DESK.books;
const ATLAS = 2048; // width
const ATLAS_H = 1536; // height (everything fits: 2048 × 1536, ≈ 16 MB on the GPU with mipmaps)
const PX = 2400; // atlas pixels per metre on the covers
const PPX = 3000; // … on the open notebook and the test paper (finer print)

// --------------------------------------------------------------------------------- atlas layout
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const px = (m: number, k = PX) => Math.round(m * k);
const L = (() => {
  const r: Record<string, Rect> = {};
  let x = 0;
  const row1: [string, number, number][] = [
    ['wuSan', px(B.wuSan.w), px(B.wuSan.d)],
    ['wuSanSpine', px(B.wuSan.t), px(B.wuSan.d)],
    ['chinese', px(B.chinese.w), px(B.chinese.d)],
    ['chineseSpine', px(B.chinese.t), px(B.chinese.d)],
    ['math', px(B.math.w), px(B.math.d)],
    ['mathSpine', px(B.math.t), px(B.math.d)],
    ['diaoyan', px(B.diaoyan.w), px(B.diaoyan.d)],
    ['diaoyanSpine', px(B.diaoyan.t), px(B.diaoyan.d)],
  ];
  for (const [k, w, h] of row1) {
    r[k] = { x, y: 0, w, h };
    x += w + 4;
  }
  // page-edge strips, one per book (its own cover colour along both sides), and small solid patches
  let y = 700;
  for (const k of ['wuSan', 'chinese', 'math', 'diaoyan', 'note'] as const) {
    const t = k === 'note' ? MY_DESK.notebook.t : B[k].t;
    const h = Math.max(10, px(t));
    r[`${k}Edge`] = { x: 0, y, w: 600, h };
    y += h + 4;
  }
  const solids = ['white', 'kraft', 'yellow', 'pink', 'backBlue', 'backGreen', 'backCream', 'backOrange'];
  solids.forEach((k, i) => (r[k] = { x: 610 + i * 40, y: 700, w: 32, h: 32 }));
  // the open notebook (two pages) and the folded test paper (the half that shows)
  const nw = px(MY_DESK.notebook.w, PPX);
  const nd = px(MY_DESK.notebook.d, PPX);
  r.noteL = { x: 0, y: 900, w: nw, h: nd };
  r.noteR = { x: nw + 4, y: 900, w: nw, h: nd };
  r.paper = { x: 2 * nw + 12, y: 900, w: px(MY_DESK.paper.d, PPX), h: px(MY_DESK.paper.w / 2, PPX) };
  return r;
})();

/** UV rectangle of an atlas region (canvas y grows down; the texture is flipped). */
function uv(k: string, inset = 0.5) {
  const r = L[k];
  return { u0: (r.x + inset) / ATLAS, u1: (r.x + r.w - inset) / ATLAS, v0: 1 - (r.y + r.h - inset) / ATLAS_H, v1: 1 - (r.y + inset) / ATLAS_H };
}
type UV = ReturnType<typeof uv>;

// ----------------------------------------------------------------------------------- drawing
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COVER = {
  chinese: { bg: '#e8e1cf', band: '#5f7f6a', ink: '#2f3a33', back: 'backCream' },
  math: { bg: '#d6e3ea', band: '#3f6f93', ink: '#203445', back: 'backBlue' },
  wuSan: { bg: '#f2f3f5', band: '#2a5fae', ink: '#17305a', back: 'backBlue' },
  diaoyan: { bg: '#f4efe6', band: '#c8512e', ink: '#4a1f12', back: 'backOrange' },
} as const;

function drawCover(g: CanvasRenderingContext2D, k: BookKey) {
  const r = L[k];
  const C = COVER[k];
  const R = rng(k.length * 7919 + r.w);
  g.save();
  g.translate(r.x, r.y);
  const { w, h } = r;
  g.fillStyle = C.bg;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (k === 'chinese') {
    // quiet ink-wash hills and a title block
    g.fillStyle = C.band;
    g.globalAlpha = 0.18;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.moveTo(0, h * (0.78 + i * 0.05));
      for (let x = 0; x <= w; x += 8) g.lineTo(x, h * (0.7 + i * 0.06) - Math.sin(x / (40 + i * 25) + i) * h * 0.04);
      g.lineTo(w, h);
      g.lineTo(0, h);
      g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = C.ink;
    g.font = `600 ${w * 0.065}px ${HEI}`;
    g.fillText('普通高中教科书', w / 2, h * 0.12);
    g.font = `${w * 0.24}px ${KAI}`;
    g.fillText('语文', w / 2, h * 0.32);
  } else if (k === 'math') {
    g.strokeStyle = C.band;
    g.globalAlpha = 0.35;
    g.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.arc(w * 0.75, h * 0.72, w * (0.12 + i * 0.07), Math.PI * 0.9, Math.PI * 1.9);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(w * 0.1, h * 0.92);
    for (let x = 0; x <= 1; x += 0.02) g.lineTo(w * (0.1 + x * 0.8), h * (0.92 - 0.35 * x * x));
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = C.ink;
    g.font = `600 ${w * 0.065}px ${HEI}`;
    g.fillText('普通高中教科书', w / 2, h * 0.12);
    g.font = `600 ${w * 0.22}px ${HEI}`;
    g.fillText('数学', w / 2, h * 0.31);
    g.font = `600 ${w * 0.08}px ${HEI}`;
    g.fillText('A 版', w / 2, h * 0.43);
  } else if (k === 'wuSan') {
    g.fillStyle = C.band;
    g.fillRect(0, 0, w, h * 0.34);
    g.fillStyle = '#ffffff';
    g.font = `800 ${w * 0.13}px ${HEI}`;
    g.fillText('5年高考', w / 2, h * 0.1);
    g.fillText('3年模拟', w / 2, h * 0.23);
    g.fillStyle = C.ink;
    g.font = `600 ${w * 0.075}px ${HEI}`;
    g.fillText('高考总复习', w / 2, h * 0.42);
    g.font = `800 ${w * 0.2}px ${HEI}`;
    g.fillText('数学', w / 2, h * 0.6);
    g.fillStyle = C.band;
    g.fillRect(w * 0.1, h * 0.84, w * 0.8, 3);
  } else {
    g.fillStyle = C.band;
    g.fillRect(0, h * 0.06, w, h * 0.2);
    g.fillStyle = '#fff8ef';
    g.font = `800 ${w * 0.15}px ${HEI}`;
    g.fillText('试题调研', w / 2, h * 0.16);
    g.fillStyle = C.ink;
    g.font = `600 ${w * 0.1}px ${HEI}`;
    g.fillText('数学', w / 2, h * 0.4);
  }
  // wear: a few light scuffs near the edges and the corners rubbed paler (not the same on every book)
  const wear = { chinese: 0.6, math: 0.3, wuSan: 1, diaoyan: 0.5 }[k];
  g.globalCompositeOperation = 'screen';
  for (let i = 0; i < 40 * wear; i++) {
    const side = R();
    const x = side < 0.5 ? R() * w : side < 0.75 ? R() * w * 0.06 : w - R() * w * 0.06;
    const y = side < 0.25 ? R() * h * 0.05 : side < 0.5 ? h - R() * h * 0.05 : R() * h;
    g.strokeStyle = `rgba(255,255,255,${0.08 + R() * 0.15})`;
    g.lineWidth = 0.6 + R();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (R() - 0.5) * 14, y + (R() - 0.5) * 6);
    g.stroke();
  }
  const cg = g.createRadialGradient(w, h, 0, w, h, w * 0.18);
  cg.addColorStop(0, `rgba(255,255,255,${0.35 * wear})`);
  cg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = cg;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  g.restore();
}

function drawSpine(g: CanvasRenderingContext2D, k: BookKey, title: string) {
  const r = L[`${k}Spine`];
  const C = COVER[k];
  g.save();
  g.translate(r.x, r.y);
  g.fillStyle = k === 'wuSan' ? C.band : C.bg;
  g.fillRect(0, 0, r.w, r.h);
  // vertical title, characters upright, stacked top to bottom
  const size = Math.min(r.w * 0.62, 30);
  if (size >= 7) {
    g.fillStyle = k === 'wuSan' ? '#ffffff' : C.ink;
    g.font = `700 ${size}px ${HEI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    [...title].forEach((ch, i) => g.fillText(ch, r.w / 2, r.h * 0.1 + i * size * 1.15));
  } else {
    g.fillStyle = C.band;
    g.fillRect(0, r.h * 0.08, r.w, r.h * 0.2);
  }
  // spine wear: the 5·3 is opened most — pale creases along its length
  if (k === 'wuSan') {
    const R = rng(53);
    for (let i = 0; i < 9; i++) {
      const x = r.w * (0.15 + R() * 0.7);
      g.strokeStyle = `rgba(255,255,255,${0.25 + R() * 0.3})`;
      g.lineWidth = 0.8 + R() * 0.8;
      g.beginPath();
      const y0 = R() * r.h;
      g.moveTo(x, y0);
      g.lineTo(x + (R() - 0.5) * 3, y0 + 30 + R() * 160);
      g.stroke();
    }
  }
  g.restore();
}

/** Page edge: fine warm-white page layers, the cover's colour along both sides. */
function drawEdge(g: CanvasRenderingContext2D, k: string, cover: string) {
  const r = L[`${k}Edge`];
  const R = rng(r.y * 31 + 7);
  g.save();
  g.translate(r.x, r.y);
  g.fillStyle = '#efe7d8';
  g.fillRect(0, 0, r.w, r.h);
  for (let y = 1; y < r.h - 1; y += 1) {
    if (R() < 0.55) continue;
    g.fillStyle = `rgba(120,105,85,${0.06 + R() * 0.14})`;
    g.fillRect(0, y, r.w, 1);
  }
  // a little grime and unevenness along the length
  for (let i = 0; i < 18; i++) {
    g.fillStyle = `rgba(110,95,80,${0.015 + R() * 0.025})`;
    g.fillRect(R() * r.w, 0, 4 + R() * 24, r.h);
  }
  const c = Math.max(1, Math.round(r.h * 0.06));
  g.fillStyle = cover;
  g.fillRect(0, 0, r.w, c);
  g.fillRect(0, r.h - c, r.w, c);
  g.restore();
}

/** Handwriting: the project's handwriting font, ink colour, slight per-character wobble. */
function hand(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, seed: number) {
  const R = rng(seed);
  g.save();
  g.fillStyle = color;
  g.font = `${size}px ${handFont()}`;
  g.textBaseline = 'alphabetic';
  let cx = x;
  for (const ch of text) {
    g.save();
    g.translate(cx, y + (R() - 0.5) * size * 0.08);
    g.rotate((R() - 0.5) * 0.08 - 0.03);
    g.fillText(ch, 0, 0);
    g.restore();
    cx += g.measureText(ch).width * (0.92 + R() * 0.08);
  }
  g.restore();
  return cx;
}

function drawNotebook(g: CanvasRenderingContext2D) {
  const blue = '#1f2f6b';
  const red = '#c8231d';
  for (const side of ['noteL', 'noteR'] as const) {
    const r = L[side];
    g.save();
    g.translate(r.x, r.y);
    g.fillStyle = '#f6f2e8';
    g.fillRect(0, 0, r.w, r.h);
    // ruled lines every 7.5 mm, a margin line
    const step = 0.0085 * PPX; // ruled every 8.5 mm
    g.strokeStyle = 'rgba(90,130,170,0.45)';
    g.lineWidth = 1;
    for (let y = step * 3.4; y < r.h - step * 0.5; y += step) {
      g.beginPath();
      g.moveTo(r.w * 0.05, y);
      g.lineTo(r.w * 0.95, y);
      g.stroke();
    }
    g.strokeStyle = 'rgba(200,90,90,0.5)';
    g.beginPath();
    const mx = side === 'noteL' ? r.w * 0.12 : r.w * 0.1;
    g.moveTo(mx, 0);
    g.lineTo(mx, r.h);
    g.stroke();
    // the inner edge darkens a little toward the gutter
    const gx = side === 'noteL' ? r.w : 0;
    const gr = g.createLinearGradient(gx, 0, side === 'noteL' ? r.w - 40 : 40, 0);
    gr.addColorStop(0, 'rgba(80,70,55,0.22)');
    gr.addColorStop(1, 'rgba(80,70,55,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, r.w, r.h);
    const line = (i: number) => step * 3.4 + i * step - 5;
    const x0 = mx + 10;
    const s = 22;
    if (side === 'noteL') {
      g.fillStyle = 'rgba(60,60,60,0.75)';
      g.font = `600 22px ${HEI}`;
      g.fillText('错题本', r.w * 0.42, step * 1.1);
      hand(g, '9月27日 周测 第12题', x0, line(0), s, blue, 1);
      hand(g, '已知 f(x)=ln x − ax 在 (1,+∞)', x0, line(1), s, blue, 2);
      hand(g, '上单调递减，求 a 的范围。', x0, line(2), s, blue, 3);
      hand(g, "解：f'(x)=1/x − a ≤ 0", x0, line(3), s, blue, 4);
      hand(g, '∴ a ≥ 1/x 恒成立', x0, line(4), s, blue, 5);
      const e = hand(g, '∴ a > 1', x0, line(5), s, blue, 6);
      // red correction: a cross, the right bound, the reason
      g.strokeStyle = red;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(e + 12, line(5) - 26);
      g.lineTo(e + 36, line(5) - 2);
      g.moveTo(e + 36, line(5) - 26);
      g.lineTo(e + 12, line(5) - 2);
      g.stroke();
      hand(g, '应为 a ≥ 1（端点可取）', x0, line(6), s, red, 7);
      hand(g, '错因：1/x < 1，等号取不到', x0, line(7), s, red, 8);
      hand(g, '但 a = 1 时仍递减！', x0, line(8), s, red, 9);
      g.strokeStyle = red;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(x0, line(8) + 8);
      g.quadraticCurveTo(x0 + 120, line(8) + 14, x0 + 250, line(8) + 6);
      g.stroke();
      hand(g, '同类：第 15 题', x0, line(10), s * 0.95, blue, 10);
    } else {
      hand(g, '10月8日 月考 第18题', x0, line(0), s, blue, 11);
      hand(g, '抛物线 y² = 4x，焦点 F，', x0, line(1), s, blue, 12);
      hand(g, '过 F 的直线交于 A、B', x0, line(2), s, blue, 13);
      // a small sketch: axes and a parabola, the chord through the focus
      const ox = x0 + 50;
      const oy = line(6) - 6;
      g.strokeStyle = blue;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ox - 30, oy);
      g.lineTo(ox + 150, oy);
      g.moveTo(ox, oy + 70);
      g.lineTo(ox, oy - 75);
      g.stroke();
      g.beginPath();
      for (let t = -1; t <= 1.001; t += 0.05) g.lineTo(ox + 120 * t * t, oy - 62 * t);
      g.stroke();
      g.strokeStyle = red;
      g.beginPath();
      g.moveTo(ox + 16, oy + 52);
      g.lineTo(ox + 70, oy - 60);
      g.stroke();
      hand(g, 'F', ox + 28, oy + 20, s * 0.8, blue, 14);
      hand(g, '|AB| = x₁ + x₂ + 2', x0, line(10), s, blue, 15);
      hand(g, '记住焦点弦公式', x0, line(11), s, red, 16);
      hand(g, '设直线时注意斜率不存在', x0, line(12), s, red, 17);
      // a sticky note in the corner
      g.fillStyle = '#f4e27a';
      g.save();
      g.translate(r.w * 0.62, line(14) - 4);
      g.rotate(-0.05);
      g.fillRect(0, 0, r.w * 0.28, r.w * 0.22);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(0, r.w * 0.2, r.w * 0.28, r.w * 0.02);
      hand(g, '周五前', 12, 36, 22, '#333', 18);
      hand(g, '重做一遍', 12, 66, 22, '#333', 19);
      g.restore();
    }
    g.restore();
  }
}

function drawPaper(g: CanvasRenderingContext2D) {
  // the half of a folded 8-开 test paper that shows: questions 1–6, answers in pen, red marking
  const r = L.paper;
  const ink = '#222';
  g.save();
  g.translate(r.x, r.y);
  g.fillStyle = '#f3f0e8';
  g.fillRect(0, 0, r.w, r.h);
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.font = `700 30px ${HEI}`;
  g.textAlign = 'center';
  g.fillText('高三数学模拟练习', r.w / 2, 52);
  g.textAlign = 'left';
  g.font = `19px ${HEI}`;
  g.fillText('班级 ________  姓名 ________  得分 ________', 36, 88);
  g.font = `600 20px ${HEI}`;
  g.fillText('一、选择题：本题共 8 小题，每小题 5 分。', 36, 126);
  const qs = [
    '1. 已知集合 A={x | x² − 2x − 3 < 0}，B={x | x > 0}，则 A∩B =',
    '2. 复数 z 满足 (1 + i)z = 2i，则 |z| =',
    '3. 已知向量 a = (1, 2)，b = (m, −1)，若 a ⊥ b，则 m =',
    '4. 函数 f(x) = sin(2x + π/6) 的最小正周期为',
    '5. 等差数列 {aₙ} 中，a₂ + a₈ = 10，则 a₅ =',
    '6. 从 5 名同学中选 2 人参加活动，不同的选法共有',
  ];
  const opts = [
    ['(0,3)', '(−1,3)', '(0,+∞)', '(−1,+∞)'],
    ['1', '√2', '2', '2√2'],
    ['−2', '2', '1/2', '−1/2'],
    ['π/2', 'π', '2π', '4π'],
    ['4', '5', '6', '10'],
    ['10 种', '20 种', '25 种', '5 种'],
  ];
  const answers = ['A', 'B', 'B', 'B', 'B', 'A'];
  const R = rng(77);
  let y = 168;
  qs.slice(0, 5).forEach((q, i) => {
    g.fillStyle = ink;
    g.font = `18px ${HEI}`;
    g.fillText(q, 36, y);
    g.font = `17px ${HEI}`;
    opts[i].forEach((o, j) => g.fillText(`${'ABCD'[j]}. ${o}`, 60 + j * ((r.w - 160) / 4), y + 28));
    // the answer bracket, filled in by hand, and a red tick (one wrong: a cross and the right letter)
    const wrong = i === 3;
    hand(g, `( ${wrong ? 'C' : answers[i]} )`, r.w - 112, y, 22, '#1f2f6b', 30 + i);
    g.strokeStyle = '#c8231d';
    g.lineWidth = 3;
    g.beginPath();
    const tx = r.w - 60 + (R() - 0.5) * 6;
    if (wrong) {
      g.moveTo(tx - 10, y - 24);
      g.lineTo(tx + 12, y + 2);
      g.moveTo(tx + 12, y - 24);
      g.lineTo(tx - 10, y + 2);
    } else {
      g.moveTo(tx - 12, y - 10);
      g.lineTo(tx - 2, y);
      g.lineTo(tx + 18, y - 28);
    }
    g.stroke();
    if (wrong) hand(g, 'B', tx + 22, y, 22, '#c8231d', 40);
    y += 76;
  });
  // the score, top right, in red
  hand(g, '20', r.w - 132, 62, 46, '#c8231d', 50);
  g.strokeStyle = '#c8231d';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(r.w - 140, 72);
  g.quadraticCurveTo(r.w - 106, 80, r.w - 70, 70);
  g.stroke();
  // the old quarter fold across the middle (it was folded twice), a faint line
  g.strokeStyle = 'rgba(90,80,60,0.18)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(r.w / 2, 0);
  g.lineTo(r.w / 2, r.h);
  g.stroke();
  g.restore();
}

function drawAtlas(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, ATLAS, ATLAS_H);
  g.fillStyle = '#efe7d8';
  g.fillRect(0, 0, ATLAS, ATLAS_H);
  (['wuSan', 'chinese', 'math', 'diaoyan'] as const).forEach((k) => drawCover(g, k));
  drawSpine(g, 'wuSan', '5年高考3年模拟');
  drawSpine(g, 'chinese', '语文');
  drawSpine(g, 'math', '数学');
  drawSpine(g, 'diaoyan', '');
  drawEdge(g, 'wuSan', COVER.wuSan.band);
  drawEdge(g, 'chinese', COVER.chinese.bg);
  drawEdge(g, 'math', COVER.math.bg);
  drawEdge(g, 'diaoyan', COVER.diaoyan.bg);
  drawEdge(g, 'note', '#b8946a');
  const solid: Record<string, string> = { white: '#f3eee3', kraft: '#b8946a', yellow: '#f2dc6a', pink: '#f0a0b0', backBlue: '#c9d6e2', backGreen: '#c9d8cc', backCream: '#e3dccb', backOrange: '#efe2d0' };
  for (const [k, col] of Object.entries(solid)) {
    const r = L[k];
    g.fillStyle = col;
    g.fillRect(r.x, r.y, r.w, r.h);
  }
  drawNotebook(g);
  drawPaper(g);
}

// --------------------------------------------------------------------------------- geometry
/** Collects quads / grids into one non-indexed geometry (position, normal, uv). */
class Geo {
  p: number[] = [];
  uvs: number[] = [];
  /** quad a-b-c-d counter-clockwise seen from the front; a = (u0,v0), b = (u1,v0), c = (u1,v1), d = (u0,v1) */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: UV) {
    const P = [a, b, c, a, c, d];
    const U = [
      [t.u0, t.v0],
      [t.u1, t.v0],
      [t.u1, t.v1],
      [t.u0, t.v0],
      [t.u1, t.v1],
      [t.u0, t.v1],
    ];
    P.forEach((q, i) => {
      this.p.push(q.x, q.y, q.z);
      this.uvs.push(U[i][0], U[i][1]);
    });
  }
  /** grid over (s, t) in [0,1]² → position f(s, t); uv inside rect t (s → u, t → v) */
  grid(nx: number, ny: number, f: (s: number, t: number) => THREE.Vector3, r: UV) {
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const s0 = i / nx;
        const s1 = (i + 1) / nx;
        const t0 = j / ny;
        const t1 = (j + 1) / ny;
        const u = (s: number) => r.u0 + (r.u1 - r.u0) * s;
        const v = (t: number) => r.v0 + (r.v1 - r.v0) * t;
        this.quad(f(s0, t0), f(s1, t0), f(s1, t1), f(s0, t1), { u0: u(s0), u1: u(s1), v0: v(t0), v1: v(t1) });
      }
  }
  build(m: THREE.Matrix4) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.computeVertexNormals();
    g.applyMatrix4(m);
    return g;
  }
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sub = (r: UV, a: number, b: number): UV => ({ ...r, v0: r.v0 + (r.v1 - r.v0) * a, v1: r.v0 + (r.v1 - r.v0) * b });

/**
 * A paperback lying cover-up. Local: spine at −x, the book's top edge at −z (away from the reader), y up from 0.
 * `curl` lifts the cover's lower fore-edge corner (m).
 */
function bookGeo(k: BookKey, curl = 0) {
  const { w, d, t } = B[k];
  const x0 = -w / 2;
  const x1 = w / 2;
  const z0 = -d / 2;
  const z1 = d / 2;
  const G = new Geo();
  const edge = uv(`${k}Edge`);
  const spine = uv(`${k}Spine`);
  const cover = uv(k);
  // cover (a fine grid so a corner can curl)
  const lift = (s: number, q: number) => {
    if (!curl) return 0;
    const dd = Math.hypot(1 - s, 1 - q) * Math.min(w, d);
    const f = Math.max(0, 1 - dd / 0.055);
    return curl * f * f;
  };
  G.grid(curl ? 8 : 1, curl ? 8 : 1, (s, q) => V(x0 + s * w, t + 0.0002 + lift(s, q), z1 - q * d), cover);
  if (curl) G.quad(V(x0, t, z1), V(x1, t, z1), V(x1, t, z0), V(x0, t, z0), uv('white', 4)); // the first page, under the cover
  // back cover
  G.quad(V(x0, 0, z0), V(x1, 0, z0), V(x1, 0, z1), V(x0, 0, z1), uv(COVER[k].back, 4));
  // spine (−x): image left = the back-cover side, image right = the front-cover side, image top = the book's top
  G.quad(V(x0, 0, z1), V(x0, t, z1), V(x0, t, z0), V(x0, 0, z0), { u0: spine.u0, u1: spine.u1, v0: spine.v0, v1: spine.v1 });
  // page edges: fore-edge (+x), top (−z) and bottom (+z); the strip's lines run along the edge
  G.quad(V(x1, 0, z1), V(x1, 0, z0), V(x1, t, z0), V(x1, t, z1), edge);
  G.quad(V(x1, 0, z0), V(x0, 0, z0), V(x0, t, z0), V(x1, t, z0), sub(edge, 0, 1));
  G.quad(V(x0, 0, z1), V(x1, 0, z1), V(x1, t, z1), V(x0, t, z1), edge);
  return G;
}

/** The open notebook: two page stacks curving down into the gutter, on a kraft cover a little larger. */
function notebookGeo() {
  const { w, d, t } = MY_DESK.notebook;
  const G = new Geo();
  const profile = (u: number) => {
    // u: 0 at the gutter … 1 at the outer edge
    const s = THREE.MathUtils.smoothstep(u, 0, 0.32);
    return 0.0012 + t * (0.25 + 0.75 * Math.sqrt(s)) + 0.0028 * s * Math.pow(1 - u, 1.4);
  };
  const edge = uv('noteEdge');
  for (const side of [-1, 1]) {
    const page = uv(side < 0 ? 'noteL' : 'noteR');
    // top surface: s → u across the page from its outer edge (left page) / gutter (right page)
    G.grid(
      18,
      2,
      (s, q) => {
        const u = side < 0 ? 1 - s : s; // distance from the gutter
        return V(side * u * w, profile(u), d / 2 - q * d);
      },
      page,
    );
    // outer edge
    const xo = side * w;
    const h1 = profile(1);
    if (side > 0) G.quad(V(xo, 0.0012, d / 2), V(xo, 0.0012, -d / 2), V(xo, h1, -d / 2), V(xo, h1, d / 2), edge);
    else G.quad(V(xo, 0.0012, -d / 2), V(xo, 0.0012, d / 2), V(xo, h1, d / 2), V(xo, h1, -d / 2), edge);
    // head and foot edges follow the curve
    for (let i = 0; i < 12; i++) {
      const ua = i / 12;
      const ub = (i + 1) / 12;
      const xa = side * ua * w;
      const xb = side * ub * w;
      const e = { ...edge, u0: edge.u0 + (edge.u1 - edge.u0) * ua, u1: edge.u0 + (edge.u1 - edge.u0) * ub };
      const lo = 0.0012;
      if (side > 0) {
        G.quad(V(xa, lo, d / 2), V(xb, lo, d / 2), V(xb, profile(ub), d / 2), V(xa, profile(ua), d / 2), e);
        G.quad(V(xb, lo, -d / 2), V(xa, lo, -d / 2), V(xa, profile(ua), -d / 2), V(xb, profile(ub), -d / 2), e);
      } else {
        G.quad(V(xb, lo, d / 2), V(xa, lo, d / 2), V(xa, profile(ua), d / 2), V(xb, profile(ub), d / 2), e);
        G.quad(V(xa, lo, -d / 2), V(xb, lo, -d / 2), V(xb, profile(ub), -d / 2), V(xa, profile(ua), -d / 2), e);
      }
    }
  }
  // the cover under it, 2 mm larger all round
  const m = 0.002;
  G.quad(V(-w - m, 0.0008, d / 2 + m), V(w + m, 0.0008, d / 2 + m), V(w + m, 0.0008, -d / 2 - m), V(-w - m, 0.0008, -d / 2 - m), uv('kraft', 4));
  return G;
}

/** The folded test paper (the upper half shows); the fold edge on one long side, an old crease across the middle. */
function paperGeo() {
  const w = MY_DESK.paper.d; // shows 0.26 × 0.185
  const d = MY_DESK.paper.w / 2;
  const G = new Geo();
  // s: 0 → 1 left → right; q: 0 at the student side … 1 at the far side (toward the board)
  const h = (s: number, q: number) => {
    const fold = 0.0016 * Math.exp(-(1 - q) / 0.05); // the folded edge (far side) stands up a little
    const crease = 0.0007 * Math.exp(-Math.abs(s - 0.5) / 0.015); // the old crease across
    const corner = 0.003 * Math.pow(Math.max(0, 1 - Math.hypot(s, 1 - q) / 0.25), 2); // far-left corner lifts (nothing on it)
    return 0.0004 + fold + crease + corner;
  };
  // the image's top (title) toward the board; faces up
  G.grid(20, 10, (s, q) => V(-w / 2 + s * w, h(s, q), d / 2 - q * d), uv('paper'));
  // the fold itself: a rounded lip along the far edge
  G.grid(20, 1, (s, q) => V(-w / 2 + s * w, h(s, 1) * (1 - q), -d / 2 - 0.0009 * Math.sin(q * Math.PI)), uv('white', 4));
  return G;
}

/** A sticky tab sticking out of a book's fore-edge (both faces). */
function tabGeo(color: 'yellow' | 'pink', len: number) {
  const G = new Geo();
  const w = 0.018;
  const r = uv(color, 4);
  G.quad(V(0, 0, w / 2), V(len, 0, w / 2), V(len, 0, -w / 2), V(0, 0, -w / 2), r);
  G.quad(V(0, -0.0002, -w / 2), V(len, -0.0002, -w / 2), V(len, -0.0002, w / 2), V(0, -0.0002, w / 2), r);
  return G;
}

/** Pen and pencil case, each placed by its own matrix (desk-local), merged into one vertex-coloured geometry. */
function stationery(penM: THREE.Matrix4, caseM: THREE.Matrix4): THREE.BufferGeometry {
  const P = MY_DESK.pen;
  const C = MY_DESK.pencilCase;
  const col = (g: THREE.BufferGeometry, c: string) => {
    const k = new THREE.Color(c);
    const ng = g.toNonIndexed();
    const n = ng.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(a, 3));
    ng.deleteAttribute('uv');
    return ng;
  };
  // pen along +x: barrel, grip, cap, clip, tip
  const pen = [
    col(new THREE.CylinderGeometry(P.r, P.r, P.len * 0.62, 14).rotateZ(Math.PI / 2).translate(P.len * 0.05, 0, 0), '#e9ecef'),
    col(new THREE.CylinderGeometry(P.r * 1.06, P.r * 1.06, P.len * 0.22, 14).rotateZ(Math.PI / 2).translate(-P.len * 0.37, 0, 0), '#2b2f36'),
    col(new THREE.CylinderGeometry(P.r * 1.12, P.r * 1.1, P.len * 0.28, 14).rotateZ(Math.PI / 2).translate(P.len * 0.36, 0, 0), '#1d2c55'),
    col(new THREE.BoxGeometry(P.len * 0.2, 0.0012, 0.003).translate(P.len * 0.33, P.r * 1.15, 0), '#9aa3ad'),
    col(new THREE.ConeGeometry(P.r * 0.8, 0.012, 12).rotateZ(Math.PI / 2).translate(-P.len * 0.52, 0, 0), '#c9ccd0'),
  ].map((g) => g.translate(0, P.r, 0).applyMatrix4(penM));
  // pencil case: a soft rounded pouch, flattened, along +x; a darker zip along the top and a pull tab
  const box = [
    col(new THREE.CapsuleGeometry(C.r, C.len - 2 * C.r, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.72, 1).translate(0, C.r * 0.72, 0), '#6f7d8c'),
    col(new THREE.BoxGeometry(C.len * 0.82, 0.002, 0.006).translate(0, C.r * 1.43, 0), '#3a414a'),
    col(new THREE.BoxGeometry(0.012, 0.002, 0.008).translate(C.len * 0.38, C.r * 1.44, 0.006), '#c0c4c8'),
  ].map((g) => g.applyMatrix4(caseM));
  return mergeGeometries([...pen, ...box], false)!;
}

// ------------------------------------------------------------------------------------- build
export function buildMyDesk(scene: THREE.Object3D, seat: Seat) {
  const root = new THREE.Group();
  root.name = 'myDesk';
  // the desk exactly as placed; y on the desk top (+ 0.6 mm over the lacquer)
  root.position.set(seat.desk.x, DESK_SPEC.topY + 0.0006, seat.desk.z);
  root.rotation.y = seat.desk.yaw;
  scene.add(root);

  // ---- the atlas: drawn now with the fallback handwriting, redrawn once the handwriting font has loaded
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = ATLAS_H;
  drawAtlas(canvas);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  void loadHandFont().then(() => {
    drawAtlas(canvas);
    tex.needsUpdate = true;
  });
  // replaceable covers: draw a supplied image into the cover's region
  for (const [k, url] of Object.entries(COVER_IMAGES) as [BookKey, string][]) {
    const img = new Image();
    img.onload = () => {
      const r = L[k];
      canvas.getContext('2d')!.drawImage(img, r.x, r.y, r.w, r.h);
      tex.needsUpdate = true;
    };
    img.src = url;
  }
  // matte paper; laminated covers have a little more sheen than the pages, but one material keeps it to one draw
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0 });

  // ---- placement (desk-local: x right as seated, z toward the student, metres) [估算]
  const M = (x: number, y: number, z: number, ry: number) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(1, 1, 1));
  const geos: THREE.BufferGeometry[] = [];
  // top-left: the thick review book at the bottom, the two textbooks on it, each a little out of line
  let y = 0;
  geos.push(bookGeo('wuSan').build(M(-0.183, y, -0.068, 0.025)));
  // two sticky tabs out of the 5·3 fore-edge
  geos.push(tabGeo('yellow', 0.014).build(M(-0.183 + B.wuSan.w / 2 - 0.004, 0.017, -0.118, 0.025)));
  geos.push(tabGeo('pink', 0.012).build(M(-0.183 + B.wuSan.w / 2 - 0.004, 0.009, -0.03, 0.025)));
  y += B.wuSan.t;
  geos.push(bookGeo('math').build(M(-0.186, y, -0.079, -0.045)));
  y += B.math.t;
  geos.push(bookGeo('chinese', 0.006).build(M(-0.17, y, -0.077, 0.07)));
  // top-right corner: the thin booklet, lying partly on the test paper's edge
  geos.push(bookGeo('diaoyan', 0.003).build(M(0.228, 0.0009, -0.118, -0.11)));
  // the folded test paper, its lower edge under the notebook
  geos.push(paperGeo().build(M(0.06, 0, -0.085, 0.1)));
  // the open notebook in the middle, toward the student: the writing space
  geos.push(notebookGeo().build(M(0.082, 0.0006, 0.1, -0.04)));
  const merged = mergeGeometries(geos, false)!;
  const books = new THREE.Mesh(merged, mat);
  books.name = 'myDeskBooks';
  books.castShadow = true;
  books.receiveShadow = true;
  root.add(books);

  // ---- pen on the right-hand page (lying on the paper surface), pencil case along the right edge
  const penM = M(0.15, 0.0062, 0.115, 0.62);
  const caseM = M(0.262, 0, 0.1, Math.PI / 2 + 0.05);
  const penAndCase = new THREE.Mesh(stationery(penM, caseM), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }));
  penAndCase.name = 'myDeskStationery';
  penAndCase.castShadow = true;
  penAndCase.receiveShadow = true;
  root.add(penAndCase);

  // ---- the desk compartment: where the comic will be kept (empty for now; for the later take-out / put-back)
  const S = MY_DESK.mangaSlot;
  const slot = new THREE.Object3D();
  slot.name = 'mangaSlot';
  slot.position.set(S.x, S.y - (DESK_SPEC.topY + 0.0006), S.z);
  slot.userData = { size: { w: S.w, d: S.d, t: S.t }, note: '漫画存放位置（预留）' };
  root.add(slot);
  return root;
}
