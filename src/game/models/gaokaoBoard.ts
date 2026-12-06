import * as THREE from 'three';
import { GAOKAO_BOARD } from '../config';
import { type Countdown, gaokaoCountdown } from '../gaokaoCountdown';
import { drawChalkHand, loadHandFont } from '../handwriting';
import { HEI, KAI } from '../textures';

/**
 * 高考倒计时牌（第十八轮），仿照片里的实体牌：红底印刷面板 + 一块插进透明卡套的年份牌 + 三个透明卡槽，
 * 槽里插黄底黑字的数字卡。面板只画不变的部分；年份和天数是独立的小牌/卡片（有厚度、受光、投影），
 * 只在年份或天数变化时更新，不每帧重绘。天数不足三位时，前面的卡槽空着（不显示 029）。
 */
const PX = 1240; // panel texture size (px); every layout number below is in these units
const PY = Math.round(PX / GAOKAO_BOARD.aspect);
const YEAR = { x: 330, y: 318, w: 190, h: 74 };
const SLOT = { x: 300, y: 425, w: 172, h: 218, gap: 22 };
const slotX = (i: number) => SLOT.x + i * (SLOT.w + SLOT.gap);

function panelTexture() {
  const c = document.createElement('canvas');
  c.width = PX;
  c.height = PY;
  drawPanel(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // the side couplets use the handwriting font: draw once more when it has loaded (deterministic, no flicker)
  void loadHandFont().then((ok) => {
    if (!ok) return;
    drawPanel(c.getContext('2d')!);
    t.needsUpdate = true;
  });
  return t;
}

function drawPanel(g: CanvasRenderingContext2D) {
  g.clearRect(0, 0, PX, PY);
  const bg = g.createLinearGradient(0, 0, PX * 0.3, PY);
  bg.addColorStop(0, '#b8161d');
  bg.addColorStop(1, '#7e0b10');
  g.fillStyle = bg;
  g.fillRect(0, 0, PX, PY);
  // darker red running track in perspective at the bottom, with three small runners
  g.fillStyle = '#6d0a0e';
  g.beginPath();
  g.moveTo(0, PY);
  g.lineTo(PX * 0.1, PY * 0.84);
  g.lineTo(PX * 0.9, PY * 0.84);
  g.lineTo(PX, PY);
  g.fill();
  g.strokeStyle = 'rgba(255,150,120,0.35)';
  g.lineWidth = 3;
  for (const k of [-0.18, -0.06, 0.06, 0.18]) {
    g.beginPath();
    g.moveTo(PX * (0.5 + k * 0.5), PY * 0.84);
    g.lineTo(PX * (0.5 + k * 1.8), PY);
    g.stroke();
  }
  const runner = (x: number, y: number, s: number) => {
    g.fillStyle = '#e8432f';
    g.beginPath();
    g.arc(x, y - 52 * s, 9 * s, 0, Math.PI * 2);
    g.fill();
    g.lineCap = 'round';
    g.strokeStyle = '#e8432f';
    g.lineWidth = 11 * s;
    const seg = (pts: number[]) => {
      g.beginPath();
      g.moveTo(x + pts[0] * s, y + pts[1] * s);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(x + pts[i] * s, y + pts[i + 1] * s);
      g.stroke();
    };
    seg([0, -42, 2, -14]);
    seg([2, -14, -12, 4, -8, 22]);
    seg([2, -14, 14, 2, 22, 18]);
    seg([0, -36, -14, -24, -20, -10]);
    seg([0, -36, 14, -28, 20, -40]);
  };
  runner(PX * 0.5, PY * 0.92, 1.25);
  runner(PX * 0.44, PY * 0.95, 0.95);
  runner(PX * 0.56, PY * 0.95, 0.95);

  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  // top line
  g.fillStyle = '#ffd34d';
  g.font = `bold 40px ${HEI}`;
  g.fillText('★★ 全力以赴', 375, 78);
  g.fillText('为梦而战 ★★', 860, 104);
  // 高考 ✊ 加油 — big gold lettering with a dark outline
  const gold = g.createLinearGradient(0, 120, 0, 250);
  gold.addColorStop(0, '#ffe36b');
  gold.addColorStop(1, '#f0a019');
  g.font = `900 132px ${HEI}`;
  g.lineJoin = 'round';
  g.lineWidth = 10;
  g.strokeStyle = '#5a0608';
  for (const [t, x] of [['高考', 395], ['加油', 845]] as const) {
    g.strokeText(t, x, 240);
    g.fillStyle = gold;
    g.fillText(t, x, 240);
  }
  // raised fist between the words
  g.save();
  g.translate(620, 175);
  g.rotate(-0.12);
  g.fillStyle = gold;
  g.strokeStyle = '#5a0608';
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(-52, -58, 104, 92, 18);
  g.moveTo(-30, 34);
  g.lineTo(-24, 90);
  g.lineTo(26, 90);
  g.lineTo(32, 34);
  g.fill();
  g.stroke();
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo(-52 + i * 26, -58);
    g.lineTo(-52 + i * 26, -18);
    g.stroke();
  }
  g.beginPath();
  g.roundRect(-58, -18, 70, 26, 10); // thumb
  g.fill();
  g.stroke();
  g.restore();
  // three yellow pills
  g.font = `bold 30px ${HEI}`;
  [['·努力奋斗·', 395], ['·永不言败·', 620], ['·高考必胜·', 845]].forEach(([t, x]) => {
    g.fillStyle = '#f6c431';
    g.beginPath();
    g.roundRect(+x - 102, 262, 204, 44, 8);
    g.fill();
    g.fillStyle = '#7a0b0e';
    g.fillText(t as string, +x, 295);
  });
  // year pocket (the plate itself is a separate piece) and the caption
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.fillRect(YEAR.x - 10, YEAR.y - 10, YEAR.w + 20, YEAR.h + 20);
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 3;
  g.strokeRect(YEAR.x - 10, YEAR.y - 10, YEAR.w + 20, YEAR.h + 20);
  g.textAlign = 'left';
  g.fillStyle = '#ffd34d';
  g.font = `bold 52px ${HEI}`;
  g.fillText('年高考倒计时', YEAR.x + YEAR.w + 30, YEAR.y + 60);
  // three clear card pockets with a thumb notch at the top
  for (let i = 0; i < 3; i++) {
    const x = slotX(i);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(x - 8, SLOT.y - 8, SLOT.w + 16, SLOT.h + 16);
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x - 8, SLOT.y - 8);
    g.lineTo(x + SLOT.w * 0.3, SLOT.y - 8);
    g.quadraticCurveTo(x + SLOT.w * 0.5, SLOT.y + 22, x + SLOT.w * 0.7, SLOT.y - 8);
    g.lineTo(x + SLOT.w + 8, SLOT.y - 8);
    g.lineTo(x + SLOT.w + 8, SLOT.y + SLOT.h + 8);
    g.lineTo(x - 8, SLOT.y + SLOT.h + 8);
    g.closePath();
    g.stroke();
  }
  // vertical DAY
  g.save();
  g.translate(slotX(3) + 18, SLOT.y + SLOT.h - 6);
  g.rotate(-Math.PI / 2);
  g.fillStyle = '#ffd34d';
  g.font = `bold 34px ${HEI}`;
  g.fillText('DAY', 0, 26);
  g.restore();
  // hand-written white side couplets (written on the board with a marker)
  const col = (t: string, x: number) => [...t].forEach((ch, i) => drawChalkHand(g, ch, x - 34, 150 + i * 112, 70, { color: 'rgb(246,244,238)', seed: 'gk' }));
  col('十年磨一剑', 105);
  col('今朝露锋芒', PX - 100);
}

function cardTexture(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface GaokaoBoard {
  group: THREE.Group;
  width: number;
  height: number;
  /** recompute from the real clock (Beijing time); returns true if the year or the day count changed */
  refresh(now?: Date): boolean;
  readonly state: Countdown | null;
  /** put up a given year and day count (what refresh does after computing them; also for checks/screenshots) */
  show(year: number, days: number): void;
}

/** Build the board, `width` m wide, its back on the wall plane (the group's origin is the board centre on the wall). */
export function createGaokaoBoard(width: number): GaokaoBoard {
  const W = width;
  const H = W / GAOKAO_BOARD.aspect;
  const D = GAOKAO_BOARD.depth;
  const k = W / PX; // metres per texture px
  const group = new THREE.Group();
  group.name = 'gaokao-countdown';
  const edge = new THREE.MeshStandardMaterial({ color: '#7a0c10', roughness: 0.6 });
  const face = new THREE.MeshStandardMaterial({ map: panelTexture(), roughness: 0.5 });
  const panel = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [edge, edge, edge, edge, face, edge]);
  panel.position.z = D / 2;
  panel.castShadow = panel.receiveShadow = true;
  group.add(panel);
  // position helper: texture px → board-local metres on the front face
  const at = (x: number, y: number, z: number) => new THREE.Vector3(-W / 2 + x * k, H / 2 - y * k, D + z);

  // clear acrylic pockets: a thin glossy sheet over the year plate and each card slot
  const acrylic = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false });
  const pocket = (x: number, y: number, w: number, h: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry((w + 16) * k, (h + 16) * k), acrylic);
    m.position.copy(at(x + w / 2, y + h / 2, 0.0045));
    m.renderOrder = 2;
    group.add(m);
  };

  // year plate: yellow, dark serif digits, redrawn only when the year changes
  const yearCanvas = document.createElement('canvas');
  yearCanvas.width = 380;
  yearCanvas.height = 148;
  const yearTex = new THREE.CanvasTexture(yearCanvas);
  yearTex.colorSpace = THREE.SRGBColorSpace;
  yearTex.anisotropy = 8;
  const yearFace = new THREE.MeshStandardMaterial({ map: yearTex, roughness: 0.45 });
  const cardEdge = new THREE.MeshStandardMaterial({ color: '#e9c419', roughness: 0.5 });
  const yearPlate = new THREE.Mesh(new THREE.BoxGeometry(YEAR.w * k, YEAR.h * k, 0.002), [cardEdge, cardEdge, cardEdge, cardEdge, yearFace, cardEdge]);
  yearPlate.position.copy(at(YEAR.x + YEAR.w / 2, YEAR.y + YEAR.h / 2, 0.0015));
  yearPlate.castShadow = yearPlate.receiveShadow = true;
  group.add(yearPlate);
  pocket(YEAR.x, YEAR.y, YEAR.w, YEAR.h);
  const drawYear = (year: number) => {
    const g = yearCanvas.getContext('2d')!;
    const { width: w, height: h } = yearCanvas;
    g.fillStyle = '#f7d532';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a20e';
    g.lineWidth = 6;
    g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#2a1d06';
    g.font = `bold 108px "Songti SC","STSong","SimSun",${KAI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(year), w / 2, h / 2 + 6);
    yearTex.needsUpdate = true;
  };

  // digit cards: one shared texture per digit (0–9), so a change only swaps materials
  const digitMats = Array.from({ length: 10 }, (_, d) =>
    new THREE.MeshStandardMaterial({
      roughness: 0.5,
      map: cardTexture(
        (g, w, h) => {
          g.fillStyle = '#f8d21a';
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#141414';
          g.font = `bold ${Math.round(h * 0.78)}px "Arial Black","Helvetica Neue",Arial,${HEI}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(d), w / 2, h * 0.54);
        },
        256,
        324,
      ),
    }),
  );
  const cardW = SLOT.w * 0.94;
  const cardH = SLOT.h * 0.94;
  const cardGeo = new THREE.BoxGeometry(cardW * k, cardH * k, 0.0015);
  const cards = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(cardGeo, [cardEdge, cardEdge, cardEdge, cardEdge, digitMats[0], cardEdge]);
    m.position.copy(at(slotX(i) + SLOT.w / 2, SLOT.y + SLOT.h / 2 + 4, 0.0012));
    m.rotation.z = [0.012, -0.008, 0.015][i]; // pushed in by hand, not perfectly square
    m.castShadow = m.receiveShadow = true;
    m.visible = false;
    group.add(m);
    pocket(slotX(i), SLOT.y, SLOT.w, SLOT.h);
    return m;
  });

  let state: Countdown | null = null;
  let shownYear = 0;
  const board: GaokaoBoard = {
    group,
    width: W,
    height: H,
    get state() {
      return state;
    },
    refresh(now = new Date()) {
      const c = gaokaoCountdown(now);
      if (state && state.target.year === c.target.year && state.days === c.days) {
        state = c;
        return false;
      }
      board.show(c.target.year, c.days);
      state = c;
      return true;
    },
    show(year, days) {
      if (year !== shownYear) drawYear((shownYear = year));
      // right-aligned in the three slots; leading slots stay empty (never "029")
      const s = String(Math.max(0, Math.min(999, days)));
      cards.forEach((card, i) => {
        const ch = s[i - (3 - s.length)];
        card.visible = ch !== undefined;
        if (ch !== undefined) (card.material as THREE.Material[])[4] = digitMats[+ch];
      });
    },
  };
  board.refresh();
  return board;
}
