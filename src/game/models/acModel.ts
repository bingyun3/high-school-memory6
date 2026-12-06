import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * 立式柜式空调。[照片] 米白色高柜，四边圆角；正面上部是内凹的出风口（细密横向导风叶片），
 * 中部偏上一小块铭牌（不使用真实品牌），中部一条黑色显示带，下部是一整块面板；
 * 侧面下部有竖条进风栅格；底部有一圈稍深的底座。尺寸为 [估算]。
 * 局部坐标：正面朝 +Z，底面在 y = 0，中心在原点。
 */
export const AC_SPEC = {
  w: 0.5,
  h: 1.8,
  d: 0.32,
  outlet: { top: 0.97, bottom: 0.66, inset: 0.04 }, // 出风口区域（占高度的比例）
  display: { center: 0.565, height: 0.035 }, // 黑色显示带
  base: 0.04,
};

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, color = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let shared: ReturnType<typeof makeMaterials> | null = null;
function makeMaterials() {
  const shell = new THREE.MeshPhysicalMaterial({ color: '#ebe8e1', roughness: 0.38, clearcoat: 0.25, clearcoatRoughness: 0.35 });
  const shellShade = new THREE.MeshStandardMaterial({ color: '#d9d5cc', roughness: 0.5 });
  // horizontal louvers: alternating light blades and dark gaps
  const louverMap = canvasTex(256, 512, (ctx) => {
    ctx.fillStyle = '#6f6d69';
    ctx.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 512; y += 16) {
      const g = ctx.createLinearGradient(0, y, 0, y + 12);
      g.addColorStop(0, '#f2efe8');
      g.addColorStop(1, '#c9c5bc');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, 256, 12);
    }
  });
  const louvers = new THREE.MeshStandardMaterial({ map: louverMap, roughness: 0.55 });
  // vertical intake slots on the sides
  const slotMap = canvasTex(256, 512, (ctx) => {
    ctx.fillStyle = '#e6e2da';
    ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = '#4e4c48';
    for (let x = 18; x < 238; x += 14) ctx.fillRect(x, 16, 6, 480);
  });
  const slots = new THREE.MeshStandardMaterial({ map: slotMap, roughness: 0.55 });
  const display = new THREE.MeshPhysicalMaterial({ color: '#0c0d0f', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.08 });
  // small generic nameplate (no real brand)
  const plateMap = canvasTex(256, 64, (ctx) => {
    ctx.fillStyle = '#ebe8e1';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#8a8780';
    ctx.font = 'bold 30px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AIR · 空调', 128, 42);
  });
  const plate = new THREE.MeshStandardMaterial({ map: plateMap, roughness: 0.4 });
  const seam = new THREE.MeshStandardMaterial({ color: '#a9a59d', roughness: 0.6 });
  const base = new THREE.MeshStandardMaterial({ color: '#cfcbc2', roughness: 0.6 });
  return { shell, shellShade, louvers, slots, display, plate, seam, base };
}

export function createAirConditioner() {
  const S = AC_SPEC;
  const M = (shared ??= makeMaterials());
  const g = new THREE.Group();
  g.name = 'airConditioner';
  const add = (m: THREE.Mesh) => {
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const rb = (w: number, h: number, d: number, r: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat));
    m.position.set(x, y, z);
    return m;
  };
  const plane = (w: number, h: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = false;
    return m;
  };

  const front = S.d / 2;
  // base plinth and main shell
  rb(S.w - 0.01, S.base, S.d - 0.01, 0.01, M.base, 0, S.base / 2, 0);
  rb(S.w, S.h - S.base, S.d, 0.03, M.shell, 0, S.base + (S.h - S.base) / 2, 0);
  // slightly raised top cap
  rb(S.w + 0.004, 0.025, S.d + 0.004, 0.012, M.shell, 0, S.h - 0.0125, 0);

  // recessed outlet with horizontal louvers
  const oTop = S.h * S.outlet.top;
  const oBot = S.h * S.outlet.bottom;
  const oW = S.w - S.outlet.inset * 2;
  rb(oW + 0.012, oTop - oBot + 0.012, 0.01, 0.004, M.shellShade, 0, (oTop + oBot) / 2, front - 0.004); // recess frame
  plane(oW, oTop - oBot, M.louvers, 0, (oTop + oBot) / 2, front + 0.002);
  // nameplate just below the outlet
  plane(0.12, 0.03, M.plate, 0, oBot - 0.06, front + 0.002);

  // black display band across the front
  const dY = S.h * S.display.center;
  rb(S.w - 0.03, S.display.height, 0.008, 0.003, M.display, 0, dY, front);

  // lower front panel: seams around it
  const pTop = dY - S.display.height / 2 - 0.012;
  const pBot = S.base + 0.04;
  for (const [w, h, x, y] of [
    [S.w - 0.05, 0.003, 0, pTop],
    [S.w - 0.05, 0.003, 0, pBot],
    [0.003, pTop - pBot, -(S.w / 2 - 0.025), (pTop + pBot) / 2],
    [0.003, pTop - pBot, S.w / 2 - 0.025, (pTop + pBot) / 2],
  ])
    rb(w, h, 0.003, 0.001, M.seam, x, y, front + 0.0005);
  // a small energy-label sticker on the lower panel
  plane(0.05, 0.035, M.plate, -0.13, pTop - 0.33, front + 0.002);

  // side intake grilles on the lower part of both sides
  const gH = 0.55;
  for (const sx of [-1, 1]) plane(S.d - 0.12, gH, M.slots, sx * (S.w / 2 + 0.002), S.base + 0.08 + gH / 2, 0.02, sx * (Math.PI / 2));

  return g;
}
