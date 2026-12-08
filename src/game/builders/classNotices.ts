import * as THREE from 'three';
import { classData, CLASS_NAME } from '../classData';
import { HEI } from '../textures';

/**
 * 前黑板右侧两个夹板上的班级公告（第四十四轮）。
 * 全部是校园回忆游戏里的虚构情节（每张纸底部都标注“游戏情节”），不是真实的学校记录或处分；
 * 文字只用用户提供的内容，没有添加别的事迹或细节。
 * - 左：“表扬栏”，一张固定公告（两条表扬写在同一张纸上，不轮换）；
 * - 右：“班级提醒”。
 * 纸张纹理只在建场景时画一次，之后不再重绘。
 */

interface NoticeSheet {
  band: string; // 纸张顶部色带上的栏目名
  bandColor: string;
  title: string;
  lead?: string;
  paragraphs: string[];
  bullets?: string[];
  closing?: string;
}

/** 左侧“表扬栏”：一张固定公告，两条表扬写在同一张纸上（第四十五轮起不再轮换） */
export const PRAISE_SHEET: NoticeSheet = {
  band: '表 扬 栏',
  bandColor: '#c8323a',
  title: '【班级表扬】',
  paragraphs: classData.praise, // 第五十一轮：可在“班级名单”窗口里改
};

export const REMINDER_SHEET: NoticeSheet = {
  band: '班 级 提 醒',
  bandColor: '#2d5a92',
  title: '【班级提醒】',
  lead: '请同学们注意：',
  paragraphs: [],
  bullets: classData.reminders, // 第五十一轮：可在“班级名单”窗口里改
  closing: '请大家自觉遵守班级规定，共同维护良好的学习环境。',
};

/** paper size on the clipboard (m) and the texture size (px, same aspect) */
const PAPER_W = 0.181;
const PAPER_H = 0.233;
const TEX_W = 1100;
const TEX_H = Math.round((TEX_W * PAPER_H) / PAPER_W);

/** wrap Chinese text to a width (by measured characters); `indent` for the lines after the first */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, indent = 0): string[] {
  const lines: string[] = [];
  let line = '';
  const no = '，。！？、；：）」』”'; // never start a line with these
  for (const ch of text) {
    const w = (lines.length ? indent : 0) + ctx.measureText(line + ch).width;
    if (w > width && line && !no.includes(ch)) {
      lines.push(line);
      line = ch;
    } else line += ch;
  }
  if (line) lines.push(line);
  // no orphan: a last line of one or two characters (e.g. “服。”) takes a character from the line above
  const last = lines.length - 1;
  if (last > 0 && [...lines[last]].length <= 2) {
    const prev = [...lines[last - 1]];
    let take = 1;
    while (take < prev.length - 1 && no.includes(prev[prev.length - take])) take++; // keep punctuation with its word
    lines[last] = prev.slice(-take).join('') + lines[last];
    lines[last - 1] = prev.slice(0, -take).join('');
  }
  return lines;
}

function sheetTexture(s: NoticeSheet) {
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const ctx = c.getContext('2d')!;
  const W = TEX_W;
  const H = TEX_H;
  // paper
  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
  // the top 70 px are under the metal clip; the column band starts below it
  const mx = 74;
  const bandY = 84;
  ctx.fillStyle = s.bandColor;
  ctx.fillRect(mx - 20, bandY, W - 2 * (mx - 20), 78);
  ctx.fillStyle = '#fff';
  ctx.font = `bold 50px ${HEI}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.band, W / 2, bandY + 41);
  // title
  ctx.fillStyle = '#1f2a36';
  ctx.font = `bold 62px ${HEI}`;
  ctx.fillText(s.title, W / 2, bandY + 156);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  // 第五十一轮：导入的文字可能比默认的长 —— 先按原字号排一遍，放不下就整体缩小字号再排，最多缩到 60%
  const bottomLimit = H - 215; // above the class sign-off
  const layout = (k: number, draw: boolean) => {
    let y = bandY + 262 * (0.6 + 0.4 * k);
    const textW = W - 2 * mx;
    const fs = Math.round(50 * k);
    const body = `${fs}px ${HEI}`;
    const lh = Math.round(76 * k);
    const put = (t: string, x: number, yy: number) => draw && ctx.fillText(t, x, yy);
    ctx.font = body;
    ctx.fillStyle = '#26303a';
    if (s.lead) {
      ctx.font = `bold ${fs}px ${HEI}`;
      put(s.lead, mx, y);
      y += lh + 6;
      ctx.font = body;
    }
    for (const p of s.paragraphs) {
      // first-line indent of two characters, as on a printed notice
      for (const l of wrap(ctx, '　　' + p, textW)) {
        put(l, mx, y);
        y += lh;
      }
      y += Math.round(26 * k); // a clear gap between paragraphs (each praise is its own paragraph)
    }
    if (s.bullets) {
      const dot = Math.round(42 * k);
      for (const b of s.bullets) {
        const lines = wrap(ctx, b, textW - dot);
        if (draw) {
          ctx.beginPath();
          ctx.arc(mx + 10 * k, y - 17 * k, 8 * k, 0, Math.PI * 2);
          ctx.fill();
        }
        for (const l of lines) {
          put(l, mx + dot, y);
          y += lh;
        }
        y += Math.round(10 * k);
      }
    }
    if (s.closing) {
      y += 8;
      for (const l of wrap(ctx, '　　' + s.closing, textW)) {
        put(l, mx, y);
        y += lh;
      }
    }
    return y - lh + Math.round(14 * k); // bottom of the last line
  };
  let k = 1;
  while (k > 0.6 && layout(k, false) > bottomLimit) k -= 0.05;
  const y = layout(k, true);
  // sign-off and the "game plot" note
  ctx.textAlign = 'right';
  ctx.font = `bold 48px ${HEI}`;
  ctx.fillText(CLASS_NAME, W - mx, H - 150);
  ctx.textAlign = 'center';
  ctx.font = `36px ${HEI}`;
  ctx.fillStyle = 'rgba(60,66,74,0.8)';
  ctx.fillText('— 游戏情节 —', W / 2, H - 58);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { texture: t, contentBottom: y };
}

export interface ClipboardSpot {
  /** the clipboard board mesh (0.2 × 0.27 m box) */
  board: THREE.Mesh;
  /** how far the board's front face is in front of its centre (half the depth) */
  frontZ: number;
}

/** Lay one paper onto each of the two existing clipboards (kept as they are: board, hook) and clip it. */
export function buildClassNotices(left: ClipboardSpot, right: ClipboardSpot, metal: THREE.Material) {
  const praise = sheetTexture(PRAISE_SHEET);
  const reminder = sheetTexture(REMINDER_SHEET);
  const paperGeo = new THREE.PlaneGeometry(PAPER_W, PAPER_H);
  paperGeo.translate(0, -PAPER_H / 2, 0); // the top edge sits under the clip
  // paper top edge: 0.027 m below the board top (where the old printed paper started)
  const topY = 0.27 / 2 - 0.027;
  for (const [spot, sheet] of [
    [left, praise],
    [right, reminder],
  ] as const) {
    const m = new THREE.Mesh(paperGeo, new THREE.MeshStandardMaterial({ map: sheet.texture, roughness: 0.85 }));
    m.position.set(0, topY, spot.frontZ + 0.0012);
    m.receiveShadow = true;
    spot.board.add(m);
    // the metal clip over the top of the paper
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.026, 0.006), metal);
    clip.position.set(0, 0.27 / 2 - 0.016, spot.frontZ + 0.004);
    clip.castShadow = true;
    spot.board.add(clip);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.004, 0.009), metal);
    lip.position.set(0, 0.27 / 2 - 0.029, spot.frontZ + 0.005);
    spot.board.add(lip);
  }
  return { contents: { praise: PRAISE_SHEET, reminder: REMINDER_SHEET, contentBottom: [praise.contentBottom, reminder.contentBottom], texHeight: TEX_H } };
}
