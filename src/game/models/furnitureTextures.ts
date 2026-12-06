import * as THREE from 'three';

/**
 * Procedural textures for the desk/stool samples (no image files needed).
 * Colour maps are tagged sRGB; roughness maps stay NoColorSpace (data, not colour).
 */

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

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function finish(c: HTMLCanvasElement, color: boolean, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Rubberwood finger-jointed panel (指接橡胶木): long strips along the desk length, each strip made of
 * blocks of different tone joined end to end, with fine grain and a clear lacquer look.
 * The canvas covers `sizeX` x `sizeY` metres of panel.
 */
export function fingerJointWood(sizeX: number, sizeY: number, seed = 7) {
  const rand = mulberry32(seed);
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const pxPerM = 1700;
  const W = Math.round(sizeX * pxPerM);
  const H = Math.round(sizeY * pxPerM);
  const { c, ctx } = makeCanvas(W, H);
  const rough = makeCanvas(W, H);

  rough.ctx.fillStyle = 'rgb(105,105,105)';
  rough.ctx.fillRect(0, 0, W, H);

  let y = 0;
  while (y < H) {
    const sh = Math.round(rr(0.035, 0.065) * pxPerM); // strip width 3.5–6.5 cm
    let x = -Math.round(rr(0, 0.2) * pxPerM);
    while (x < W) {
      const bw = Math.round(rr(0.1, 0.32) * pxPerM); // block length 10–32 cm
      // light honey to warm amber, like the photos
      const light = rr(0, 1);
      const r = Math.round(226 - light * 26 + rr(-6, 6));
      const g = Math.round(188 - light * 30 + rr(-6, 6));
      const b = Math.round(138 - light * 32 + rr(-6, 6)); // less saturated honey tone
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y, bw, sh);
      // grain: long gently waving lines along the strip
      for (let k = 0; k < 26; k++) {
        const gy = y + rand() * sh;
        const amp = rr(0.5, 3);
        const f = rr(0.004, 0.02);
        const ph = rand() * 6;
        ctx.strokeStyle = rand() < 0.65 ? `rgba(150,92,40,${rr(0.05, 0.16)})` : `rgba(255,236,200,${rr(0.05, 0.12)})`;
        ctx.lineWidth = rr(0.6, 2.2);
        ctx.beginPath();
        for (let xx = 0; xx <= bw; xx += 10) {
          const yy = gy + Math.sin((x + xx) * f + ph) * amp;
          if (xx === 0) ctx.moveTo(x + xx, yy);
          else ctx.lineTo(x + xx, yy);
        }
        ctx.stroke();
      }
      // small pores / flecks
      for (let k = 0; k < bw * sh * 0.0015; k++) {
        ctx.fillStyle = `rgba(120,70,30,${rr(0.08, 0.2)})`;
        ctx.fillRect(x + rand() * bw, y + rand() * sh, rr(2, 6), 1);
      }
      // joint line between blocks (finger joint reads as a fine zig-zag)
      ctx.strokeStyle = 'rgba(110,70,35,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k <= sh; k += 6) ctx.lineTo(x + (k / 6) % 2 * 4, y + k);
      ctx.stroke();
      // roughness: each block slightly different, worn = rougher
      const rv = Math.round(rr(85, 135));
      rough.ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rough.ctx.fillRect(x, y, bw, sh);
      x += bw;
    }
    // glue line between strips
    ctx.fillStyle = 'rgba(120,80,40,0.25)';
    ctx.fillRect(0, y, W, 1.5);
    y += sh;
  }
  // a few scratches / wear marks in the lacquer
  for (let k = 0; k < 40; k++) {
    rough.ctx.strokeStyle = `rgba(200,200,200,${rr(0.2, 0.5)})`;
    rough.ctx.lineWidth = rr(0.5, 1.5);
    rough.ctx.beginPath();
    const sx = rand() * W;
    const sy = rand() * H;
    rough.ctx.moveTo(sx, sy);
    rough.ctx.lineTo(sx + rr(-60, 60), sy + rr(-20, 20));
    rough.ctx.stroke();
  }
  return { map: finish(c, true), roughnessMap: finish(rough.c, false) };
}

/**
 * 第二十轮：按实拍照片校正的指接橡胶木桌面（照片 Image_…_84 / _81，俯拍整张桌面）。
 * 照片里量到（桌面 0.62 × 0.46 m 作比例尺）：拼条沿桌子长边，宽约 6–7.5 cm；每块长约 12–40 cm；
 * 颜色是浅蜂蜜色，块与块的明暗差很小（不像拼花地板）；木纹是细而直的深色纹线，偶尔一条灰褐色矿物线。
 * 一张贴图里放 3 × 2 = 6 张不同的桌面（cols × rows），每张课桌按实例取其中一格，避免整间教室同一个图案。
 */
export const RUBBERWOOD_CELLS = { cols: 3, rows: 2 };
export function rubberwoodPanels(sizeX: number, sizeY: number, seed = 31) {
  const rand = mulberry32(seed);
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const pxPerM = 1500;
  const cw = Math.round(sizeX * pxPerM);
  const ch = Math.round(sizeY * pxPerM);
  const { cols, rows } = RUBBERWOOD_CELLS;
  const { c, ctx } = makeCanvas(cw * cols, ch * rows);
  const rough = makeCanvas(cw * cols, ch * rows);
  rough.ctx.fillStyle = 'rgb(120,120,120)';
  rough.ctx.fillRect(0, 0, cw * cols, ch * rows);
  for (let cy = 0; cy < rows; cy++)
    for (let cx = 0; cx < cols; cx++) {
      const ox = cx * cw;
      const oy = (rows - 1 - cy) * ch; // canvas y runs down, texture v runs up
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, cw, ch);
      ctx.clip();
      // the whole panel shares one base tone; blocks deviate only a little
      const baseL = rr(-6, 6);
      let y = oy;
      while (y < oy + ch) {
        const sh = Math.round(rr(0.06, 0.075) * pxPerM);
        let x = ox - Math.round(rr(0, 0.25) * pxPerM);
        while (x < ox + cw) {
          const bw = Math.round(rr(0.12, 0.4) * pxPerM);
          const t = rr(-1, 1);
          const warm = rand() < 0.18 ? rr(4, 12) : 0; // the occasional slightly warmer block
          // 第二十一轮：降低饱和度（照片里是浅蜂蜜色，不是橙黄；之前在阳光和暖色反弹下读成橙色）
          const r = Math.round(214 + baseL + t * 12 + warm * 0.4);
          const g = Math.round(183 + baseL + t * 12 - warm * 0.5);
          const b = Math.round(140 + baseL + t * 10 - warm);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x, y, bw, sh);
          // fine, straight grain running along the strip
          for (let k = 0; k < 34; k++) {
            const gy = y + rand() * sh;
            const amp = rr(0.3, 1.6);
            const f = rr(0.002, 0.008);
            const ph = rand() * 6;
            ctx.strokeStyle = rand() < 0.7 ? `rgba(150,98,50,${rr(0.07, 0.2)})` : `rgba(250,232,196,${rr(0.05, 0.12)})`;
            ctx.lineWidth = rr(0.6, 1.8);
            ctx.beginPath();
            for (let xx = 0; xx <= bw; xx += 12) {
              const yy = gy + Math.sin((x + xx) * f + ph) * amp;
              if (xx === 0) ctx.moveTo(x + xx, yy);
              else ctx.lineTo(x + xx, yy);
            }
            ctx.stroke();
          }
          if (rand() < 0.12) {
            // rubberwood mineral streak: a thin grey-brown line
            ctx.strokeStyle = `rgba(110,85,60,${rr(0.15, 0.3)})`;
            ctx.lineWidth = rr(1.5, 3);
            const gy = y + rr(0.2, 0.8) * sh;
            ctx.beginPath();
            ctx.moveTo(x + bw * rr(0, 0.3), gy);
            ctx.lineTo(x + bw * rr(0.6, 1), gy + rr(-3, 3));
            ctx.stroke();
          }
          for (let k = 0; k < bw * sh * 0.001; k++) {
            ctx.fillStyle = `rgba(120,75,35,${rr(0.06, 0.15)})`;
            ctx.fillRect(x + rand() * bw, y + rand() * sh, rr(2, 5), 1);
          }
          // finger joint: a fine, low-contrast zig-zag
          ctx.strokeStyle = 'rgba(120,80,40,0.22)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let k = 0; k <= sh; k += 5) ctx.lineTo(x + ((k / 5) % 2) * 3, y + k);
          ctx.stroke();
          // lacquer is even; tiny differences only (0 = mirror … 255 = matte, multiplied by the material roughness)
          const rv = Math.round(rr(105, 135));
          rough.ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
          rough.ctx.fillRect(x, y, bw, sh);
          x += bw;
        }
        ctx.fillStyle = 'rgba(130,90,45,0.16)';
        ctx.fillRect(ox, y, cw, 1.2);
        y += sh;
      }
      ctx.restore();
    }
  // fine scratches in the lacquer
  for (let k = 0; k < 120; k++) {
    rough.ctx.strokeStyle = `rgba(190,190,190,${rr(0.2, 0.45)})`;
    rough.ctx.lineWidth = rr(0.5, 1.2);
    rough.ctx.beginPath();
    const sx = rand() * cw * cols;
    const sy = rand() * ch * rows;
    rough.ctx.moveTo(sx, sy);
    rough.ctx.lineTo(sx + rr(-50, 50), sy + rr(-12, 12));
    rough.ctx.stroke();
  }
  return { map: finish(c, true), roughnessMap: finish(rough.c, false) };
}

/** End-grain / edge banding colour for the rounded panel edges. */
export function woodEdge(seed = 3) {
  const rand = mulberry32(seed);
  const { c, ctx } = makeCanvas(256, 64);
  ctx.fillStyle = '#c99252';
  ctx.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '120,70,30' : '240,200,150'},${0.06 + rand() * 0.1})`;
    ctx.fillRect(0, rand() * 64, 256, 1 + rand() * 2);
  }
  return finish(c, true, true);
}

/**
 * Grey powder-coated steel. `rust` adds the chipped paint and rust patches seen on the stool frames.
 */
export function paintedSteel(rust: number, seed = 11) {
  const rand = mulberry32(seed);
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const S = 512;
  const { c, ctx } = makeCanvas(S, S);
  const rough = makeCanvas(S, S);
  ctx.fillStyle = '#8d9497';
  ctx.fillRect(0, 0, S, S);
  rough.ctx.fillStyle = 'rgb(115,115,115)';
  rough.ctx.fillRect(0, 0, S, S);
  // orange-peel speckle of powder coat
  for (let i = 0; i < 9000; i++) {
    const v = rand() < 0.5 ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.025)';
    ctx.fillStyle = v;
    ctx.fillRect(rand() * S, rand() * S, 1, 1);
  }
  // soft grime
  for (let i = 0; i < 12; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = rr(30, 120);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(60,62,60,0.08)');
    g.addColorStop(1, 'rgba(60,62,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // rust / chipped paint
  for (let i = 0; i < rust * 70; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = rr(2, 14);
    ctx.fillStyle = `rgba(${Math.round(rr(110, 150))},${Math.round(rr(45, 70))},${Math.round(rr(20, 35))},${rr(0.5, 0.9)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * rr(0.4, 1), rand() * 3, 0, Math.PI * 2);
    ctx.fill();
    rough.ctx.fillStyle = 'rgb(235,235,235)';
    rough.ctx.beginPath();
    rough.ctx.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2);
    rough.ctx.fill();
  }
  const map = finish(c, true, true);
  const roughnessMap = finish(rough.c, false, true);
  return { map, roughnessMap };
}
