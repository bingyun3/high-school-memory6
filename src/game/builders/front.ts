import * as THREE from 'three';
import { buildClassNotices } from './classNotices';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CX, FRONT_BOARD, FRONT_RIGHT_WALL, GAOKAO_BOARD, LECTERN, PLATFORM, ROOM } from '../config';
import { createGaokaoBoard } from '../models/gaokaoBoard';
import { AC_SPEC } from '../models/acModel';
import { buildLecternCabinet } from './lecternCabinet';
import { applyBoxProjection } from '../boxProjection';
import { LIGHTING } from '../lighting';
import type { CollisionWorld } from '../collision';
import { InstanceBatch, box, boxFromTo, plane } from '../helpers';
import type { Materials } from '../materials';
import {
  banwuTexture,
  bannerTexture,
  clipboardTexture,
  clockFaceTexture,
  coreValuesPosterTexture,
  speakerGrilleTexture,
  frontBoardLeft,
  frontBoardRight,
  rr,
  sloganStripTexture,
  woodTexture,
} from '../textures';

/** Very fine, low-contrast roughness variation of an etched anti-glare surface (invisible as a pattern). */
function antiGlareTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  let seed = 5;
  for (let i = 0; i < S * S; i++) {
    seed = (seed * 16807) % 2147483647;
    const v = 238 + ((seed / 2147483647) * 2 - 1) * 10; // ±4 % around 1.0 (× material roughness)
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.filter = 'blur(1px)';
  g.drawImage(c, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 3);
  return t;
}

/** Front of the room: platform, blackboard with smart screen, banner, lectern, clock & signs. Returns a per-frame updater. */
export function buildFront(scene: THREE.Object3D, M: Materials, world: CollisionWorld) {
  const g = new THREE.Group();
  g.name = 'front';
  scene.add(g);
  const zw = ROOM.zMin; // wall plane

  // ---------------- raised teacher platform (讲台台阶) ----------------
  // [照片] 一级抬高的平台沿前墙；左端停在前角空调前，右端给前门留出地面通道（具体长度为估算）
  const P = PLATFORM;
  const ph = P.height;
  const pz1 = zw + P.depth;
  boxFromTo(P.xFrom, 0, zw, P.xTo, ph - 0.012, pz1, M.platformTile, g);
  boxFromTo(P.xFrom, ph - 0.012, zw, P.xTo, ph, pz1 - P.nosing, M.platformTile, g); // top surface
  boxFromTo(P.xFrom, ph - 0.03, pz1 - P.nosing, P.xTo, ph, pz1 + 0.005, M.darkMetal, g); // dark step nosing
  world.addStep(P.xFrom, P.xTo, zw, pz1, ph);

  // ---------------- blackboard + smart screen ----------------
  const BX = FRONT_BOARD.centerX;
  const boardH = FRONT_BOARD.height;
  const boardY = ph + FRONT_BOARD.bottomAbovePlatform + boardH / 2;
  const sideW = FRONT_BOARD.sidePanelWidth;
  const screenW = FRONT_BOARD.screenWidth;
  const boardW = sideW * 2 + screenW + 0.16;
  const L = BX - boardW / 2;
  box(boardW + 0.1, boardH + 0.1, 0.05, M.aluminium, BX, boardY, zw + 0.025, g);
  const boardMatL = new THREE.MeshStandardMaterial({ map: frontBoardLeft(), roughness: 0.82 });
  const boardMatR = new THREE.MeshStandardMaterial({ map: frontBoardRight(), roughness: 0.82 });
  const left = plane(sideW, boardH, boardMatL, g);
  left.position.set(L + 0.04 + sideW / 2, boardY, zw + 0.058);
  const right = plane(sideW, boardH, boardMatR, g);
  right.position.set(L + boardW - 0.04 - sideW / 2, boardY, zw + 0.058);

  // smart screen (第十六轮): a touch display that is switched off — deep charcoal with a slight cool cast,
  // an anti-glare (etched) surface: opaque, no emission, soft blurred reflections that strengthen at
  // grazing angles (Fresnel), box-projected so windows and lamps reflect where they really are.
  box(screenW + 0.04, boardH + 0.02, 0.06, M.darkMetal, BX, boardY, zw + 0.06, g); // housing
  const screenMat = new THREE.MeshPhysicalMaterial({
    color: '#14181c',
    roughness: 0.2, // etched anti-glare: blurred, low-contrast reflections of windows and lamps (0.05 = mirror, 0.3 = gone)
    roughnessMap: antiGlareTexture(),
    metalness: 0,
    specularIntensity: 1.0, // glass with an AR coating reflects a little less than plain glass (F0 ≈ 0.036)
    ior: 1.5,
  });
  // a large, open surface: its reflections must not be dimmed by the local-indirect-light occlusion
  screenMat.userData.noSpecOcc = true;
  applyBoxProjection(screenMat, new THREE.Vector3(ROOM.xMin, 0, ROOM.zMin), new THREE.Vector3(ROOM.xMax, ROOM.height, ROOM.zMax), LIGHTING.probe.position);
  const screen = plane(screenW - 0.06, boardH - 0.06, screenMat, g);
  screen.position.set(BX, boardY, zw + 0.0915); // the glass sits just in front of the housing…
  screen.name = 'smartScreen';
  // …and a satin plastic bezel stands ≈ 7 mm proud of it all round (visible thickness and a different finish)
  const bezelMat = new THREE.MeshStandardMaterial({ color: '#1c1d1f', roughness: 0.55, metalness: 0 });
  const bw = 0.03;
  const bz = zw + 0.0955;
  const sw2 = screenW - 0.06;
  const sh2 = boardH - 0.06;
  box(sw2 + bw * 2, bw, 0.008, bezelMat, BX, boardY + sh2 / 2 + bw / 2 - 0.004, bz, g);
  box(sw2 + bw * 2, bw, 0.008, bezelMat, BX, boardY - sh2 / 2 - bw / 2 + 0.004, bz, g);
  box(bw, sh2, 0.008, bezelMat, BX - sw2 / 2 - bw / 2 + 0.004, boardY, bz, g);
  box(bw, sh2, 0.008, bezelMat, BX + sw2 / 2 + bw / 2 - 0.004, boardY, bz, g);

  // chalk tray + chalk pieces
  box(boardW, 0.03, 0.09, M.aluminium, BX, boardY - boardH / 2 - 0.04, zw + 0.09, g);
  const chalkGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8);
  const chalk = new InstanceBatch(chalkGeo, M.paper, { cast: false });
  for (let i = 0; i < 9; i++)
    chalk.add(new THREE.Matrix4().compose(new THREE.Vector3(L + 0.8 + rr(0, 5), boardY - boardH / 2 - 0.018, zw + 0.1), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rr(0, 3), Math.PI / 2)), new THREE.Vector3(1, rr(0.4, 1), 1)));
  chalk.build(g);

  // green slogan strip + banner above the board
  const strip = plane(4.4, 0.1, new THREE.MeshStandardMaterial({ map: sloganStripTexture(), roughness: 0.6 }), g);
  strip.position.set(BX, boardY + boardH / 2 + 0.1, zw + 0.03);
  const bannerY = boardY + boardH / 2 + 0.52;
  box(6.5, 0.66, 0.04, M.aluminium, BX, bannerY, zw + 0.02, g);
  const banner = plane(6.4, 0.6, new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.6 }), g);
  banner.position.set(BX, bannerY, zw + 0.046);

  // ---------------- 高考倒计时牌：黑板左侧墙面（第十八轮） ----------------
  // top edge level with the top of the board's aluminium frame, right edge `gapToBoard` left of the frame;
  // as large as the wall allows (proportional), kept clear of the window-side wall / curtains and above the
  // corner air conditioner's top
  {
    const GB = GAOKAO_BOARD;
    const frameLeft = L - 0.05;
    const frameTop = boardY + boardH / 2 + 0.05;
    const right = frameLeft - GB.gapToBoard;
    const width = Math.min(GB.maxWidth, right - (ROOM.xMin + GB.wallMargin), (frameTop - (AC_SPEC.h + GB.acClearance)) * GB.aspect);
    const gk = createGaokaoBoard(width);
    gk.group.position.set(right - gk.width / 2, frameTop - gk.height / 2, zw + 0.001);
    gk.group.userData.board = gk;
    g.add(gk.group);
  }

  // ---------------- wall right of the board ([照片] 前黑板右侧) ----------------
  const R = FRONT_RIGHT_WALL;
  const rx = (dx: number) => L + boardW + R.startGap + dx; // x measured from the board's right end
  const flat = (w: number, h: number, map: THREE.Texture, dx: number, y: number, depth = 0.006, rough = 0.55) => {
    const mat = new THREE.MeshStandardMaterial({ map, roughness: rough });
    const back = new THREE.MeshStandardMaterial({ color: '#d8d6d2', roughness: 0.8 });
    // a thin board: textured front face, plain edges
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), [back, back, back, back, mat, back]);
    m.position.set(rx(dx), y, zw + depth / 2 + 0.002);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  flat(R.values.w, R.values.h, coreValuesPosterTexture(), R.values.dx, R.values.y);
  flat(R.banwu.w, R.banwu.h, banwuTexture(), R.banwu.dx, R.banwu.y, 0.015, 0.4);
  // clipboards hanging from small hooks (第四十四轮: the papers on them are the class notices — left 表扬栏, right 班级提醒; both fixed)
  const boards = R.clipboards.map((c) => {
    const cb = flat(0.2, 0.27, clipboardTexture('blank'), c.dx, c.y, 0.008, 0.5);
    cb.rotation.x = -0.03;
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.002, 6, 12, Math.PI), M.aluminium);
    hook.position.set(rx(c.dx), c.y + 0.16, zw + 0.012);
    g.add(hook);
    return cb;
  });
  const notices = buildClassNotices({ board: boards[0], frontZ: 0.004 }, { board: boards[1], frontZ: 0.004 }, M.aluminium);
  g.userData.notices = notices;
  // double power socket, two light switches
  const plastic = new THREE.MeshStandardMaterial({ color: '#f3f3f0', roughness: 0.35 });
  const socket = (w: number, dx: number, y: number) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, 0.086, 0.012, 2, 0.004), plastic);
    m.position.set(rx(dx), y, zw + 0.006);
    m.castShadow = true;
    g.add(m);
  };
  socket(0.17, R.socket.dx, R.socket.y);
  for (const sw of R.switches) socket(0.086, sw.dx, sw.y);
  // two wall speakers: a small one with a round grille and a larger box speaker, fed by a conduit
  const spkMat = new THREE.MeshStandardMaterial({ color: '#efefec', roughness: 0.45 });
  const grille = new THREE.MeshStandardMaterial({ map: speakerGrilleTexture(), roughness: 0.6 });
  const small = new THREE.Mesh(new RoundedBoxGeometry(0.19, 0.21, 0.08, 2, 0.01), [spkMat, spkMat, spkMat, spkMat, grille, spkMat]);
  small.position.set(rx(R.speakers.smallDx), R.speakers.y, zw + 0.04);
  const big = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.3, 0.14, 2, 0.012), spkMat);
  big.position.set(rx(R.speakers.bigDx), R.speakers.y, zw + 0.07);
  big.rotation.y = -0.25; // angled toward the room
  for (const m of [small, big]) {
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, ROOM.xMax - rx(R.speakers.bigDx), 8), plastic);
  conduit.rotation.z = Math.PI / 2;
  conduit.position.set((ROOM.xMax + rx(R.speakers.bigDx)) / 2, R.speakers.y + 0.2, zw + 0.02);
  g.add(conduit);

  const clock = new THREE.Group();
  clock.position.set(rx(R.clock.dx), R.clock.y, zw + 0.03);
  g.add(clock);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 12, 48), new THREE.MeshStandardMaterial({ color: '#5c2220', roughness: 0.4 })); // [照片] dark maroon rim
  clock.add(rim);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.175, 48), new THREE.MeshStandardMaterial({ map: clockFaceTexture(), roughness: 0.3 }));
  clock.add(face);
  const handMat = new THREE.MeshStandardMaterial({ color: '#111111' });
  const mkHand = (len: number, w: number, z: number, mat: THREE.Material = handMat) => {
    const geo = new THREE.BoxGeometry(w, len, 0.004);
    geo.translate(0, len / 2 - 0.015, 0);
    const m = new THREE.Mesh(geo, mat);
    m.position.z = z;
    clock.add(m);
    return m;
  };
  const hourHand = mkHand(0.09, 0.012, 0.006);
  const minuteHand = mkHand(0.135, 0.008, 0.01);
  const secondHand = mkHand(0.15, 0.003, 0.014, new THREE.MeshStandardMaterial({ color: '#c41e24' }));


  // ---------------- lectern (讲桌) ----------------
  // [用户/照片] centred on the middle desk column, its student-side face flush with the platform edge,
  // leaving a walkway between it and the board
  const LT = LECTERN;
  const lx = CX;
  const lz = zw + P.depth - LT.d / 2 - 0.01;
  const lectern = new THREE.Group();
  lectern.position.set(lx, ph, lz);
  g.add(lectern);
  const lw = LT.w;
  const ld = LT.d;
  const lh = LT.h;
  const steelGrey = new THREE.MeshStandardMaterial({ color: '#c8c9c4', roughness: 0.5, metalness: 0.25 });
  const steelDark = new THREE.MeshStandardMaterial({ color: '#8c8e8a', roughness: 0.55, metalness: 0.3 });
  const seamMat = new THREE.MeshStandardMaterial({ color: '#55575a', roughness: 0.7 });
  const brass = new THREE.MeshStandardMaterial({ color: '#b08d57', roughness: 0.35, metalness: 0.9 });
  const lecternWood = new THREE.MeshStandardMaterial({ map: woodTexture('#b8783a'), roughness: 0.45 });
  const rb = (w: number, h: number, d: number, r: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    lectern.add(m);
    return m;
  };
  const topT = 0.035;
  // steel body with a real cabinet (hollow, with a hinged door and contents) on the teacher side
  lectern.name = 'lectern';
  lectern.updateMatrixWorld(true);
  lectern.userData.cabinet = buildLecternCabinet(lectern, { lw, ld, lh, cabinet: LT.cabinet }, { steel: steelGrey, steelDark, brass, seam: seamMat });
  // steel top with a slightly raised rim, a seam across it and a round lock in the middle [照片]
  rb(lw - LT.woodStrip * 2 + 0.01, topT, ld + 0.02, 0.012, steelGrey, 0, lh - topT / 2, 0);
  rb(lw - LT.woodStrip * 2 - 0.02, 0.004, 0.004, 0.0015, seamMat, 0, lh + 0.0005, -ld * 0.1);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.005, 20), brass);
  knob.position.set(0, lh + 0.002, ld * 0.08);
  lectern.add(knob);
  // rounded wooden strips along both short ends [照片]
  for (const sx of [-1, 1]) rb(LT.woodStrip, topT + 0.012, ld + 0.04, 0.016, lecternWood, sx * (lw / 2 - LT.woodStrip / 2 + 0.005), lh - topT / 2 + 0.006, 0);
  const fz = -ld / 2 + 0.008;
  // a lockable flap just under the top on the teacher side, like the photo's upper lock
  const lock2 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 16), brass);
  lock2.rotation.x = Math.PI / 2;
  lock2.position.set(-lw / 2 + 0.16, lh - topT - 0.05, fz - 0.014);
  lectern.add(lock2);
  // student side: plain panel with a pressed border
  rb(lw - 0.16, lh - 0.22, 0.006, 0.002, steelDark, 0, lh / 2 - 0.02, ld / 2 - 0.006);
  rb(lw - 0.2, lh - 0.26, 0.006, 0.002, steelGrey, 0, lh / 2 - 0.02, ld / 2 - 0.004);
  // 第二十二轮：讲桌台面清空（原来的胶带、杯子、蓝色收纳筐、一摞书都移除），讲桌本体、锁扣、木条、柜子不变。
  // 那摞书的厚度/角度/颜色原本取自全局随机序列，后面的课桌、方凳摆放也用它：照原样消耗同样次数，其他东西位置不变。
  for (let i = 0; i < 6; i++) {
    rr(0.01, 0.03);
    rr(-0.02, 0.02);
    rr(-0.15, 0.15);
    rand01();
  }
  world.addBox(lx, lz, lw + 0.1, ld + 0.1);

  // returns per-frame update for the clock (uses the real local time)
  return () => {
    const now = new Date();
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const m = now.getMinutes() + s / 60;
    const h = (now.getHours() % 12) + m / 60;
    secondHand.rotation.z = -(s / 60) * Math.PI * 2;
    minuteHand.rotation.z = -(m / 60) * Math.PI * 2;
    hourHand.rotation.z = -(h / 12) * Math.PI * 2;
  };
}

function rand01() {
  return rr(0, 1);
}
