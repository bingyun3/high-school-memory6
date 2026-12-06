/**
 * 第三十轮：桌洞漫画的页面贴图（原创校园短篇《纸飞机》，黑白漫画，封面彩色）。
 * 一张 2048 × 1152 的贴图集：封面、封底、扉页和正文 7 页，每页一个格子（400 × 568 px）。
 * 阅读顺序从左到右（国内原创漫画常见的横排顺序），每页底部印页码，用来核对翻页顺序。
 * 所有画面都用画布绘制：不引用任何外部图片，也不是任何已有作品的内容。
 */
import { HEI } from './textures';

export const PAGE_W = 400;
export const PAGE_H = 568;
export const ATLAS_W = 2048;
export const ATLAS_H = 1152;
/** cell index → top-left pixel */
export function cell(i: number) {
  return { x: 8 + (i % 5) * 408, y: 8 + Math.floor(i / 5) * 572 };
}
/** small solid patches (page edge, cover edge) in the spare column on the right */
export const PATCH = { edge: { x: 2012, y: 12 }, coverEdge: { x: 2012, y: 60 } };
export const CELL = { cover: 0, back: 1, title: 2, p: (n: number) => 2 + n }; // p(1..7)
/** spreads shown while reading: [left page, right page] */
export const SPREADS: [number, number][] = [
  [CELL.title, CELL.p(1)],
  [CELL.p(2), CELL.p(3)],
  [CELL.p(4), CELL.p(5)],
  [CELL.p(6), CELL.p(7)],
];

type G = CanvasRenderingContext2D;
const INK = '#151515';

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ------------------------------------------------------------------------------------ helpers
function panel(g: G, x: number, y: number, w: number, h: number, draw: () => void, tone = false) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = '#ffffff';
  g.fillRect(x, y, w, h);
  if (tone) screentone(g, x, y, w, h, 0.22);
  draw();
  g.restore();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(x, y, w, h);
}

function screentone(g: G, x: number, y: number, w: number, h: number, amount: number) {
  g.fillStyle = `rgba(0,0,0,${amount})`;
  for (let yy = y; yy < y + h; yy += 6)
    for (let xx = x + ((yy / 6) % 2) * 3; xx < x + w; xx += 6) {
      g.beginPath();
      g.arc(xx, yy, 1.3, 0, Math.PI * 2);
      g.fill();
    }
}

function balloon(g: G, x: number, y: number, w: number, h: number, text: string, tail: [number, number], size = 20, thought = false) {
  g.save();
  g.fillStyle = '#fff';
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  if (thought) {
    g.setLineDash([5, 4]);
  } else {
    g.beginPath();
    g.moveTo(x + w * 0.42, y + h * 0.85);
    g.lineTo(tail[0], tail[1]);
    g.lineTo(x + w * 0.6, y + h * 0.85);
    g.fill();
    g.stroke();
  }
  g.beginPath();
  g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.setLineDash([]);
  if (!thought) {
    // cover the tail's root inside the ellipse
    g.beginPath();
    g.ellipse(x + w / 2, y + h / 2, w / 2 - 2, h / 2 - 2, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = INK;
  g.font = `600 ${size}px ${HEI}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = text.split('\n');
  lines.forEach((l, i) => g.fillText(l, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * size * 1.2));
  g.restore();
}

function caption(g: G, x: number, y: number, text: string, size = 17) {
  g.save();
  g.font = `600 ${size}px ${HEI}`;
  const w = g.measureText(text).width + 16;
  g.fillStyle = '#fff';
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.fillRect(x, y, w, size + 12);
  g.strokeRect(x, y, w, size + 12);
  g.fillStyle = INK;
  g.textBaseline = 'middle';
  g.fillText(text, x + 8, y + (size + 12) / 2 + 1);
  g.restore();
}

function sfx(g: G, x: number, y: number, text: string, size: number, rot = -0.15) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.font = `900 ${size}px ${HEI}`;
  g.lineWidth = 6;
  g.strokeStyle = '#fff';
  g.strokeText(text, 0, 0);
  g.fillStyle = INK;
  g.fillText(text, 0, 0);
  g.restore();
}

interface Who {
  hair: 'short' | 'ponytail';
  face: 'sad' | 'smile' | 'neutral' | 'surprised';
  look?: number; // eye direction −1 … 1
}
/** A simple manga bust: school tracksuit collar, head, hair, face. (x, y) = chin, s = head size. */
function person(g: G, x: number, y: number, s: number, who: Who) {
  g.save();
  g.lineWidth = Math.max(2, s * 0.045);
  g.strokeStyle = INK;
  // shoulders and tracksuit (blue-white Chinese school uniform: drawn as a toned jacket with a white collar stripe)
  g.beginPath();
  g.moveTo(x - s * 1.25, y + s * 1.6);
  g.quadraticCurveTo(x - s * 1.1, y + s * 0.45, x - s * 0.25, y + s * 0.35);
  g.lineTo(x + s * 0.25, y + s * 0.35);
  g.quadraticCurveTo(x + s * 1.1, y + s * 0.45, x + s * 1.25, y + s * 1.6);
  g.closePath();
  g.fillStyle = '#fff';
  g.fill();
  g.save();
  g.clip();
  screentone(g, x - s * 1.3, y + s * 0.3, s * 2.6, s * 1.4, 0.35);
  g.restore();
  g.stroke();
  g.beginPath();
  g.moveTo(x - s * 0.28, y + s * 0.36);
  g.lineTo(x, y + s * 0.75);
  g.lineTo(x + s * 0.28, y + s * 0.36);
  g.stroke();
  // neck
  g.fillStyle = '#fff';
  g.fillRect(x - s * 0.16, y - s * 0.05, s * 0.32, s * 0.42);
  g.beginPath();
  g.moveTo(x - s * 0.16, y - s * 0.05);
  g.lineTo(x - s * 0.16, y + s * 0.36);
  g.moveTo(x + s * 0.16, y - s * 0.05);
  g.lineTo(x + s * 0.16, y + s * 0.36);
  g.stroke();
  // head
  g.beginPath();
  g.ellipse(x, y - s * 0.5, s * 0.46, s * 0.56, 0, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
  g.stroke();
  // hair
  g.fillStyle = INK;
  g.beginPath();
  if (who.hair === 'short') {
    g.moveTo(x - s * 0.5, y - s * 0.45);
    g.quadraticCurveTo(x - s * 0.55, y - s * 1.15, x, y - s * 1.12);
    g.quadraticCurveTo(x + s * 0.6, y - s * 1.12, x + s * 0.5, y - s * 0.45);
    // fringe
    for (let i = 0; i <= 5; i++) {
      const fx = x + s * (0.45 - i * 0.18);
      g.lineTo(fx, y - s * (0.72 + (i % 2) * 0.1));
    }
  } else {
    g.moveTo(x - s * 0.5, y - s * 0.3);
    g.quadraticCurveTo(x - s * 0.6, y - s * 1.15, x, y - s * 1.12);
    g.quadraticCurveTo(x + s * 0.6, y - s * 1.12, x + s * 0.5, y - s * 0.3);
    g.lineTo(x + s * 0.4, y - s * 0.75);
    g.quadraticCurveTo(x, y - s * 0.85, x - s * 0.4, y - s * 0.72);
    g.closePath();
    // ponytail
    g.moveTo(x + s * 0.4, y - s * 0.95);
    g.quadraticCurveTo(x + s * 1.0, y - s * 0.9, x + s * 0.85, y - s * 0.1);
    g.quadraticCurveTo(x + s * 0.7, y - s * 0.6, x + s * 0.35, y - s * 0.8);
  }
  g.fill();
  // face
  const ex = (who.look ?? 0) * s * 0.06;
  g.lineWidth = Math.max(2, s * 0.04);
  for (const side of [-1, 1]) {
    const cx = x + side * s * 0.19 + ex;
    const cy = y - s * 0.48;
    if (who.face === 'smile') {
      g.beginPath();
      g.arc(cx, cy + s * 0.03, s * 0.07, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
    } else {
      g.beginPath();
      g.ellipse(cx, cy, s * 0.05, who.face === 'surprised' ? s * 0.08 : s * 0.065, 0, 0, Math.PI * 2);
      g.fill();
      if (who.face === 'sad') {
        g.beginPath();
        g.moveTo(cx - side * s * 0.09, cy - s * 0.14);
        g.lineTo(cx + side * s * 0.05, cy - s * 0.1);
        g.stroke();
      }
    }
  }
  g.beginPath();
  if (who.face === 'smile') g.arc(x + ex, y - s * 0.24, s * 0.1, 0.15 * Math.PI, 0.85 * Math.PI);
  else if (who.face === 'sad') g.arc(x + ex, y - s * 0.12, s * 0.08, 1.2 * Math.PI, 1.8 * Math.PI);
  else if (who.face === 'surprised') g.ellipse(x + ex, y - s * 0.2, s * 0.04, s * 0.06, 0, 0, Math.PI * 2);
  else {
    g.moveTo(x - s * 0.06 + ex, y - s * 0.2);
    g.lineTo(x + s * 0.06 + ex, y - s * 0.2);
  }
  g.stroke();
  g.restore();
}

function plane(g: G, x: number, y: number, s: number, rot = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = '#fff';
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(s, 0);
  g.lineTo(-s, -s * 0.55);
  g.lineTo(-s * 0.55, 0);
  g.lineTo(-s, s * 0.35);
  g.closePath();
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(s, 0);
  g.lineTo(-s * 0.55, 0);
  g.stroke();
  g.restore();
}

function windowScene(g: G, x: number, y: number, w: number, h: number) {
  // sky with a low sun, the window frame, the curtain
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#e8e8e8');
  sky.addColorStop(1, '#ffffff');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  g.fillStyle = '#fff';
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x + w * 0.7, y + h * 0.62, h * 0.12, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.beginPath();
    g.moveTo(x + w * 0.7 + Math.cos(a) * h * 0.16, y + h * 0.62 + Math.sin(a) * h * 0.16);
    g.lineTo(x + w * 0.7 + Math.cos(a) * h * 0.22, y + h * 0.62 + Math.sin(a) * h * 0.22);
    g.stroke();
  }
  screentone(g, x, y + h * 0.78, w, h * 0.22, 0.3); // the building opposite
  g.lineWidth = 6;
  g.strokeRect(x + 4, y + 4, w - 8, h - 8);
  g.beginPath();
  g.moveTo(x + w / 2, y);
  g.lineTo(x + w / 2, y + h);
  g.moveTo(x, y + h * 0.4);
  g.lineTo(x + w, y + h * 0.4);
  g.stroke();
}

function pageNo(g: G, n: number) {
  g.fillStyle = '#444';
  g.font = `14px ${HEI}`;
  g.textAlign = 'center';
  g.fillText(String(n), PAGE_W / 2, PAGE_H - 10);
  g.textAlign = 'left';
}

// -------------------------------------------------------------------------------------- pages
const M = 14; // page margin
const W = PAGE_W - 2 * M;

const pages: Record<number, (g: G) => void> = {
  [CELL.cover]: (g) => {
    const sky = g.createLinearGradient(0, 0, 0, PAGE_H);
    sky.addColorStop(0, '#7fb3e0');
    sky.addColorStop(0.7, '#cfe4f2');
    sky.addColorStop(1, '#f4e6c8');
    g.fillStyle = sky;
    g.fillRect(0, 0, PAGE_W, PAGE_H);
    const R = rng(3);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.ellipse(R() * PAGE_W, 120 + R() * 200, 40 + R() * 50, 14 + R() * 10, 0, 0, Math.PI * 2);
      g.fill();
    }
    plane(g, 250, 210, 60, -0.35);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.setLineDash([8, 8]);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(40, 380);
    g.quadraticCurveTo(140, 250, 195, 235);
    g.stroke();
    g.setLineDash([]);
    person(g, 120, 470, 70, { hair: 'short', face: 'smile', look: 0.5 });
    person(g, 285, 478, 66, { hair: 'ponytail', face: 'smile', look: -0.5 });
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#1d3a5f';
    g.lineWidth = 8;
    g.font = `900 72px ${HEI}`;
    g.textAlign = 'center';
    g.strokeText('纸飞机', PAGE_W / 2, 100);
    g.fillText('纸飞机', PAGE_W / 2, 100);
    g.font = `600 18px ${HEI}`;
    g.fillStyle = '#1d3a5f';
    g.fillText('原创校园短篇', PAGE_W / 2, 136);
    g.textAlign = 'left';
  },
  [CELL.back]: (g) => {
    g.fillStyle = '#cfe4f2';
    g.fillRect(0, 0, PAGE_W, PAGE_H);
    plane(g, PAGE_W / 2, PAGE_H / 2, 34, -0.3);
    g.fillStyle = '#1d3a5f';
    g.font = `600 16px ${HEI}`;
    g.textAlign = 'center';
    g.fillText('错的题，就是下次能拿的分。', PAGE_W / 2, PAGE_H / 2 + 70);
    g.textAlign = 'left';
  },
  [CELL.title]: (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, PAGE_W, PAGE_H);
    plane(g, PAGE_W / 2, 230, 70, -0.25);
    g.fillStyle = INK;
    g.font = `900 54px ${HEI}`;
    g.textAlign = 'center';
    g.fillText('纸飞机', PAGE_W / 2, 360);
    g.font = `500 16px ${HEI}`;
    g.fillText('原创校园短篇 · 全 7 页', PAGE_W / 2, 398);
    g.fillText('高三的一个周五', PAGE_W / 2, 424);
    g.textAlign = 'left';
  },
  [CELL.p(1)]: (g) => {
    panel(g, M, M, W, 190, () => {
      windowScene(g, M, M, W, 190);
      caption(g, M + 8, M + 8, '周五，晚自习前。');
    });
    panel(g, M, M + 200, W * 0.62, 330, () => {
      person(g, M + 120, M + 420, 92, { hair: 'short', face: 'sad', look: 0.3 });
      balloon(g, M + 10, M + 214, 170, 70, '又没及格……', [M + 120, M + 300], 19, true);
    }, true);
    panel(g, M + W * 0.62 + 10, M + 200, W * 0.38 - 10, 330, () => {
      g.fillStyle = '#fff';
      g.save();
      g.translate(M + W * 0.62 + 75, M + 360);
      g.rotate(-0.12);
      g.fillRect(-58, -90, 116, 170);
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.strokeRect(-58, -90, 116, 170);
      for (let i = 0; i < 7; i++) {
        g.beginPath();
        g.moveTo(-48, -40 + i * 16);
        g.lineTo(40, -40 + i * 16);
        g.stroke();
      }
      g.fillStyle = INK;
      g.font = `900 42px ${HEI}`;
      g.fillText('68', -10, -52);
      g.restore();
    });
    pageNo(g, 1);
  },
  [CELL.p(2)]: (g) => {
    panel(g, M, M, W * 0.55, 250, () => {
      person(g, M + 105, M + 200, 78, { hair: 'ponytail', face: 'neutral', look: -0.8 });
      balloon(g, M + 120, M + 16, 90, 60, '数学？', [M + 140, M + 110]);
    });
    panel(g, M + W * 0.55 + 10, M, W * 0.45 - 10, 250, () => {
      person(g, M + W * 0.55 + 85, M + 210, 64, { hair: 'short', face: 'sad', look: 0.6 });
      balloon(g, M + W * 0.55 + 20, M + 14, 110, 56, '……嗯。', [M + W * 0.55 + 70, M + 110]);
    }, true);
    panel(g, M, M + 260, W, 270, () => {
      // her hands tearing a page out of the notebook
      g.fillStyle = '#fff';
      g.strokeStyle = INK;
      g.lineWidth = 2.5;
      g.save();
      g.translate(M + W / 2, M + 410);
      g.rotate(-0.1);
      g.fillRect(-140, -80, 280, 160);
      g.strokeRect(-140, -80, 280, 160);
      for (let i = 0; i < 8; i++) {
        g.beginPath();
        g.moveTo(-130, -60 + i * 18);
        g.lineTo(130, -60 + i * 18);
        g.stroke();
      }
      g.beginPath();
      for (let i = 0; i <= 16; i++) g.lineTo(-10 + (i % 2) * 8, -80 + i * 10);
      g.stroke();
      g.restore();
      for (const [hx, hy] of [
        [M + 90, M + 330],
        [M + 280, M + 322],
      ]) {
        g.beginPath();
        g.ellipse(hx, hy, 34, 22, 0.3, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      sfx(g, M + 230, M + 300, '嘶——', 40);
    });
    pageNo(g, 2);
  },
  [CELL.p(3)]: (g) => {
    panel(g, M, M, W, 300, () => {
      // folding: a paper plane taking shape between two hands, speed lines
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 1.5;
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        g.beginPath();
        g.moveTo(M + W / 2 + Math.cos(a) * 120, M + 150 + Math.sin(a) * 110);
        g.lineTo(M + W / 2 + Math.cos(a) * 220, M + 150 + Math.sin(a) * 200);
        g.stroke();
      }
      plane(g, M + W / 2, M + 150, 70, 0.1);
      caption(g, M + 8, M + 8, '她叠得很认真。');
      sfx(g, M + W - 110, M + 270, '唰', 44, 0.1);
    });
    panel(g, M, M + 310, W, 220, () => {
      person(g, M + 110, M + 500, 84, { hair: 'ponytail', face: 'smile', look: 0.8 });
      plane(g, M + 250, M + 400, 46, -0.2);
      balloon(g, M + 210, M + 322, 120, 60, '给你。', [M + 200, M + 420]);
    }, true);
    pageNo(g, 3);
  },
  [CELL.p(4)]: (g) => {
    panel(g, M, M, W, 330, () => {
      // the unfolded plane: her note, big
      g.fillStyle = '#fff';
      g.strokeStyle = INK;
      g.lineWidth = 2.5;
      g.save();
      g.translate(M + W / 2, M + 170);
      g.rotate(0.04);
      g.fillRect(-160, -120, 320, 240);
      g.strokeRect(-160, -120, 320, 240);
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.beginPath();
      g.moveTo(0, -120);
      g.lineTo(0, 120);
      g.moveTo(-160, -40);
      g.lineTo(0, 120);
      g.lineTo(160, -40);
      g.stroke();
      g.fillStyle = INK;
      g.font = `700 26px ${HEI}`;
      g.textAlign = 'center';
      g.fillText('错的题，', 0, -20);
      g.fillText('就是下次能拿的分。', 0, 22);
      g.font = `600 18px ${HEI}`;
      g.fillText('—— 一起加油', 50, 80);
      g.restore();
      caption(g, M + 8, M + 8, '纸飞机里写着字。');
    });
    panel(g, M, M + 340, W, 190, () => {
      person(g, M + W / 2, M + 520, 80, { hair: 'short', face: 'smile', look: 0 });
    }, true);
    pageNo(g, 4);
  },
  [CELL.p(5)]: (g) => {
    panel(g, M, M, W, 240, () => {
      windowScene(g, M, M, W, 240);
      // the curtain blowing in
      g.fillStyle = '#fff';
      g.strokeStyle = INK;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(M + 10, M);
      g.bezierCurveTo(M + 120, M + 60, M + 60, M + 160, M + 170, M + 240);
      g.lineTo(M + 10, M + 240);
      g.closePath();
      g.fill();
      g.stroke();
      sfx(g, M + W - 150, M + 80, '呼——', 46);
    });
    panel(g, M, M + 250, W, 280, () => {
      person(g, M + 90, M + 500, 76, { hair: 'short', face: 'smile', look: 0.9 });
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.setLineDash([6, 6]);
      g.beginPath();
      g.moveTo(M + 150, M + 380);
      g.quadraticCurveTo(M + 230, M + 300, M + 320, M + 330);
      g.stroke();
      g.setLineDash([]);
      plane(g, M + 330, M + 330, 34, 0.2);
      balloon(g, M + 170, M + 400, 170, 70, '那我也给你\n叠一个。', [M + 140, M + 450], 18);
    }, true);
    pageNo(g, 5);
  },
  [CELL.p(6)]: (g) => {
    panel(g, M, M, W * 0.5 - 5, 230, () => {
      // a desk calendar: June 7
      g.fillStyle = '#fff';
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.fillRect(M + 30, M + 40, 120, 150);
      g.strokeRect(M + 30, M + 40, 120, 150);
      screentone(g, M + 30, M + 40, 120, 36, 0.6);
      g.fillStyle = INK;
      g.font = `700 20px ${HEI}`;
      g.textAlign = 'center';
      g.fillText('六月', M + 90, M + 104);
      g.font = `900 56px ${HEI}`;
      g.fillText('7', M + 90, M + 168);
      g.textAlign = 'left';
      caption(g, M + 6, M + 6, '后来——');
    });
    panel(g, M + W * 0.5 + 5, M, W * 0.5 - 5, 230, () => {
      // the school gate on exam day
      const x0 = M + W * 0.5 + 5;
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.strokeRect(x0 + 20, M + 70, 150, 120);
      g.beginPath();
      g.moveTo(x0 + 10, M + 70);
      g.lineTo(x0 + 95, M + 30);
      g.lineTo(x0 + 180, M + 70);
      g.stroke();
      screentone(g, x0, M + 160, W * 0.5, 70, 0.45);
      g.fillStyle = INK;
      g.font = `700 18px ${HEI}`;
      g.fillText('考 场', x0 + 70, M + 120);
    }, true);
    panel(g, M, M + 240, W, 290, () => {
      person(g, M + 130, M + 520, 90, { hair: 'short', face: 'neutral', look: 0.4 });
      person(g, M + 270, M + 525, 84, { hair: 'ponytail', face: 'smile', look: -0.4 });
      balloon(g, M + 150, M + 256, 140, 60, '走吧。', [M + 240, M + 360]);
    });
    pageNo(g, 6);
  },
  [CELL.p(7)]: (g) => {
    panel(g, M, M, W, 516, () => {
      g.fillStyle = '#fff';
      g.fillRect(M, M, W, 516);
      screentone(g, M, M, W, 140, 0.12);
      plane(g, M + 250, M + 170, 58, -0.4);
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.setLineDash([7, 7]);
      g.beginPath();
      g.moveTo(M + 60, M + 420);
      g.bezierCurveTo(M + 90, M + 260, M + 160, M + 210, M + 200, M + 195);
      g.stroke();
      g.setLineDash([]);
      // two small figures at the bottom, from behind
      for (const [fx, hair] of [
        [M + 140, 'short'],
        [M + 200, 'ponytail'],
      ] as const) {
        g.fillStyle = INK;
        g.beginPath();
        g.arc(fx, M + 430, 14, 0, Math.PI * 2);
        g.fill();
        if (hair === 'ponytail') {
          g.beginPath();
          g.ellipse(fx + 6, M + 448, 5, 12, 0.2, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = '#fff';
        g.strokeStyle = INK;
        g.beginPath();
        g.moveTo(fx - 22, M + 516);
        g.quadraticCurveTo(fx - 20, M + 448, fx, M + 446);
        g.quadraticCurveTo(fx + 20, M + 448, fx + 22, M + 516);
        g.fill();
        g.stroke();
      }
      caption(g, M + 10, M + 470, '那架纸飞机，一直飞到了夏天。', 16);
      g.fillStyle = INK;
      g.font = `900 30px ${HEI}`;
      g.fillText('完', M + W - 52, M + 50);
    });
    pageNo(g, 7);
  },
};

/** Ids of the original test book's pages, in order (cover and back separately). */
export const TEST_BOOK = { cover: CELL.cover, back: CELL.back, pages: [CELL.title, ...[1, 2, 3, 4, 5, 6, 7].map(CELL.p)] };

/** Render one page of the original test book at `height` pixels (the drawings are made in 400 × 568 units). */
export function renderTestPage(id: number, height: number) {
  const k = height / PAGE_H;
  const c = document.createElement('canvas');
  c.width = Math.round(PAGE_W * k);
  c.height = Math.round(height);
  const g = c.getContext('2d')!;
  g.scale(k, k);
  g.fillStyle = '#fbfaf6';
  g.fillRect(0, 0, PAGE_W, PAGE_H);
  pages[id]?.(g);
  return c;
}
