import * as THREE from 'three';
import { Ambience } from './ambience';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MANGA, OUTER_WINDOWS, PLAYER, ROOM, SEATING, TOUCH, WALL_SWITCHES } from './config';
import { CollisionWorld } from './collision';
import { createMaterials } from './materials';
import { LIGHTING, bakeInteriorProbe, setupLights } from './lighting';
import { IrradianceVolume, type SunState } from './gi';
import { Daylight, SEASON_SUN, type Season, type SkyPreset } from './daylight';
import { SEASONS, buildOutdoor } from './builders/outdoor';
import { GI } from './gi';
import { CURTAIN_BACKLIGHT } from './models/curtainModel';
import type { LecternCabinet } from './builders/lecternCabinet';
import { type BoardContent, type ChalkZone, createChalkZone, inkSnapshot, isEmpty, newInkPoints } from './chalkBoard';
import { ChalkDust } from './chalkDust';
import type { GaokaoBoard } from './models/gaokaoBoard';
import type { SnowMode } from './builders/snowfall';
import type { Box2 } from './collision';
import { Player } from './Player';
import { buildShelves } from './builders/shelves';
import { buildCeilingAndLights } from './builders/ceiling';
import { type Seat, buildDesks } from './builders/desks';
import { type SeatPrompt, Seating, seatEye } from './seating';
import { Manga } from './manga';
import { deskSound, SneakGame, type SneakState } from './sneakGame';
import { buildMyDesk } from './builders/myDesk';
import { buildFront } from './builders/front';
import { buildRoom } from './builders/room';
import { buildWallSwitches } from './builders/switches';
import { type CurtainPanel, type CurtainWindow, buildCurtains } from './builders/curtains';
import { type ClassPhotoSpot, buildClassPhoto } from './builders/classPhoto';
import { FirstPersonArm } from './hands';

/** 第四十二轮：keyboard + mouse (desktop layout) or touch (phone landscape layout) */
export type InputMode = 'desktop' | 'touch';
export type InputPref = 'auto' | InputMode;
const INPUT_KEY = 'hs3d.input';

export interface GameCallbacks {
  /** active = player is in control. mode 'lock' = pointer lock, 'drag' = fallback (hold mouse button to look). */
  onLockChange?: (active: boolean, mode: 'lock' | 'drag') => void;
  /** 第四十二轮：current input method (layout) and the user's choice */
  onInputMode?: (mode: InputMode, pref: InputPref) => void;
  onStats?: (s: { fps: number; drawCalls: number; triangles: number }) => void;
  /** Wall switches: called with the current states while the player stands at the switches, null when away. */
  onSwitches?: (s: SwitchState | null) => void;
  /** Curtains: the state of the window the player is standing at, null when not at a window or busy. */
  onCurtain?: (s: { closed: boolean } | null) => void;
  /** Blackboard free-expression zone the player is facing (null when none). */
  onBoard?: (s: { id: ChalkZone['id']; label: string; hasContent: boolean } | null) => void;
  /** The player asked to write on a board (E): the UI opens the editor card. */
  onOpenBoard?: (id: ChalkZone['id']) => void;
  /** Lectern cabinet door: state while the player is at the door and looking at it, null otherwise. */
  onCabinet?: (s: { open: boolean } | null) => void;
  /** Daylight / quality settings changed (for the light panel). */
  onDaylight?: (s: DaylightState) => void;
  /** 第二十八轮 seat prompt: sit (E), come from the side, stand up (E), no room to stand; null = nothing. */
  onSeat?: (s: SeatPrompt) => void;
  /** 第三十四轮 mini-game state for the HUD */
  onSneak?: (s: SneakState) => void;
  /** 后黑板上的班级合影：站在它前面并看向它时为 true（界面据此显示“放大查看”） */
  onPhoto?: (near: boolean) => void;
  /** 玩家点击了班级合影，界面打开大图 */
  onOpenPhoto?: () => void;
}

/** 第二十六轮 [估算]: exposure at dusk relative to the afternoon (≈ +0.6 stop). */
const DUSK_EXPOSURE = 1.5;

export interface DaylightState {
  sunMoves: boolean;
  clouds: boolean;
  wind: boolean;
  fast: boolean;
  paused: boolean;
  quality: 'high' | 'smooth';
  season: Season;
  /** winter snowfall: 'heavy' (default), 'light' or 'off' */
  snow: SnowMode;
  /** simulated time of day, e.g. "16:05" */
  time: string;
  /** 第二十六轮: afternoon / dusk sky */
  sky: SkyPreset;
}

/** Scripted "pull the curtains" action (see updateCurtainAction). */
interface CurtainAction {
  win: CurtainWindow;
  panel: CurtainPanel;
  from: number;
  to: number;
  time: number;
  walk: number;
  start: { x: number; z: number; yaw: number; pitch: number };
  /** where the body stands when the hand takes hold, and how far the edge travels (world z) */
  stand: { x: number; z: number };
  /** walk-in path (start … stand), a straight line or around desks / stools / the air conditioner */
  path: { x: number; z: number }[];
  edgeZ0: number;
  /** hem spring (trails the held part of the panel) */
  hem: number;
  hemV: number;
  /** how the hand holds the edge (world along / radial), solved once when the reach starts */
  hold?: { along: THREE.Vector3; radial: THREE.Vector3 };
}

const EASE = (t: number) => t * t * (3 - 2 * t);
const EASE5 = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const C01 = (t: number) => Math.min(1, Math.max(0, t));
/**
 * One hand pulls one panel (seconds): reach out → bring the open hand to the edge → thumb and index
 * close on the cloth → the other fingers close → pull → stop → let go → withdraw.
 */
const ACT = { reach: 0.62, approach: 0.3, pinch: 0.16, close: 0.2, pull: 1.4, hold: 0.2, release: 0.34, withdraw: 0.62 };
const GRIP_Y = 1.45; // [估算] 胸口高度、挂钩下方约 1.5 m 处握住帘边
const BODY_FOLLOW = 0.55; // the body steps along with the pull by this share of the edge's travel

export interface SwitchState {
  lightsOn: boolean;
  fanOn: boolean;
}

export class Game {
  private ambience = new Ambience();
  setAmbienceVolume(value: number) { this.ambience.setVolume(value); }
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly world: CollisionWorld;
  readonly player: Player;
  private timer = new THREE.Timer();
  private updaters: ((dt: number) => void)[] = [];
  private locked = false;
  private dragMode = false;
  // ---- 第四十二轮：input method ----
  inputPref: InputPref = 'auto';
  inputMode: InputMode = 'desktop';
  private lockReturnsPromise = false;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private disposed = false;
  private probe: THREE.WebGLRenderTarget | null = null;
  /** Dev/testing: freeze fans and clock so screenshots are repeatable. */
  animationsFrozen = false;
  /** Dev/testing: a fixed time step per frame (for frame-by-frame recordings). */
  fixedDt: number | null = null;
  private composer: EffectComposer;
  private aoPass: GTAOPass;
  /** Ambient occlusion on/off (key O). */
  aoEnabled = true;
  // ---- wall switches (lights / fans) ----
  private state: SwitchState = { lightsOn: LIGHTING.fluorescent.defaultOn, fanOn: true };
  private switches: ReturnType<typeof buildWallSwitches>;
  private applyLights: (on: boolean) => void;
  private applyFan: (on: boolean) => void;
  private nearSwitches = false;
  private rebakeProbe = false;
  /** indirect light (irradiance volume); recomputed when the curtains change */
  readonly gi = new IrradianceVolume();
  /** Dev: time the last GI solve took (ms) */
  giMs = 0;
  // ---- dynamic daylight ----
  readonly daylight = new Daylight();
  quality: 'high' | 'smooth' = 'high';
  private sunLight!: THREE.DirectionalLight;
  private outdoor!: ReturnType<typeof buildOutdoor>;
  /** fixed exposure per season, eased over ~1 s when switching (never auto-exposure) */
  private exposureTarget = LIGHTING.exposure;
  private giSolvedDir = new THREE.Vector3();
  private giCurtainsDirty = false;
  private probeDir = new THREE.Vector3();
  private lastCompose = { sun: -1, sky: -1 };
  private lastDaylightNotify = '';
  // ---- lectern cabinet ----
  private cabinet: LecternCabinet | null = null;
  /** 高考倒计时牌: real Beijing time, checked every minute and when the page comes back (not per frame) */
  gaokao: GaokaoBoard | null = null;
  private gaokaoTimer = 0;
  private readonly refreshGaokao = () => {
    if (document.visibilityState !== 'hidden') this.gaokao?.refresh();
  };
  private nearCabinet = false;
  private cabinetDoorBox: Box2 | null = null;
  // ---- blackboard writing ----
  readonly boards: ChalkZone[] = [];
  private nearBoard: ChalkZone | null = null;
  // ---- the class photo stuck on the back board ----
  private photo: ClassPhotoSpot | null = null;
  private nearPhoto = false;
  /** a full-screen UI (the idea card) owns mouse and keyboard */
  private uiModal = false;
  // ---- curtains ----
  private curtains: CurtainWindow[] = [];
  /** 第二十三轮：每片窗帘按布面实际范围（含最向室内凸出的褶皱）占一块碰撞区，随开合更新 */
  private curtainColliders: Box2[] = [];
  private arm: FirstPersonArm;
  /** chalk dust shaken off a fresh board submission (one reusable pool) */
  private dust!: ChalkDust;
  private nearWindow: CurtainWindow | null = null;
  private action: CurtainAction | null = null;
  /** 第二十八轮: sitting on a stool (also blocks the other interactions while busy) */
  readonly seating!: Seating;
  /** 第三十轮: the comic in the player's own desk (null when no seat is the player's) */
  readonly manga: Manga | null = null;
  /** 第三十四轮: 「上课偷看漫画」 */
  readonly sneak: SneakGame | null = null;
  private sneakKey = '';
  private seatPrompt: string = 'null';
  /** a scripted action or the seat owns the body: no other interaction is offered */
  private get busy() {
    return !!this.action || this.seating.busy;
  }
  private tmpR = new THREE.Vector3();

  constructor(private container: HTMLElement, private cb: GameCallbacks = {}) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = LIGHTING.toneMapping;
    renderer.toneMappingExposure = LIGHTING.exposure;
    renderer.info.autoReset = false; // count draw calls across all post-processing passes
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    this.renderer = renderer;

    this.camera = new THREE.PerspectiveCamera(70, container.clientWidth / container.clientHeight, 0.03, 120);
    this.scene.background = new THREE.Color('#cfdbe6');


    this.world = new CollisionWorld({ minX: ROOM.xMin, maxX: ROOM.xMax, minZ: ROOM.zMin, maxZ: ROOM.zMax });
    const M = createMaterials();
    buildRoom(this.scene, M, this.world);
    // 后黑板上的班级合影（建场景时就创建，间接光烘焙能覆盖到它的材质）
    this.photo = buildClassPhoto(this.scene);
    this.curtains = buildCurtains(this.scene, M);
    this.syncCurtainColliders();
    const seats = buildDesks(this.scene, this.world).userData.seats as Seat[];
    // 第二十九轮：the player's own desk, set up with books (sample: this one desk only)
    const mine = seats.find((q) => q.id === SEATING.mySeat);
    if (mine) buildMyDesk(this.scene, mine);
    // 第三十轮：the comic in that desk's compartment (built now, before the indirect light is applied to the materials)
    this.manga = mine ? new Manga(this.scene, mine, seatEye(mine)) : null;
    // 第三十四轮：the mini-game (the teacher is built now so the indirect light reaches him; hidden until a round)
    this.sneak = this.manga ? new SneakGame(this.scene, (x, z) => this.world.groundAt(x, z), this.manga) : null;
    if (this.manga)
      this.manga.onLand = (where) => {
        // 第四十轮：落到桌面 / 完全藏进桌洞时有轻声；一局中藏好时 HUD 还会闪一下“藏好了”
        deskSound(where);
        if (where === 'stowed' && this.sneak?.active) {
          this.sneak.notice('藏好了 ✓');
          this.notifySneak(true);
        }
      };
    buildShelves(this.scene, M, this.world);
    this.updaters.push(buildFront(this.scene, M, this.world));
    this.cabinet = (this.scene.getObjectByName('lectern')?.userData.cabinet as LecternCabinet | undefined) ?? null;
    this.gaokao = (this.scene.getObjectByName('gaokao-countdown')?.userData.board as GaokaoBoard | undefined) ?? null;
    // [估算] back board: the blank middle part between the two papers and the right-hand table,
    // under the yellow guide line (see textures.backBoardWideTexture / room.buildBackWall)
    this.boards.push(
      createChalkZone({ id: 'back', label: '后黑板', center: new THREE.Vector3(-0.65, 1.87, ROOM.zMax - 0.037), normal: new THREE.Vector3(0, 0, -1), width: 2.0, height: 1.1 }, this.scene),
      // [估算] front board: the left green panel, right of its duty-rota column and clear of the smart
      // screen's frame (the right panel carries the homework notes, which stay untouched)
      createChalkZone({ id: 'front', label: '前黑板', center: new THREE.Vector3(-2.08, 1.7, ROOM.zMin + 0.058), normal: new THREE.Vector3(0, 0, 1), width: 1.5, height: 0.83 }, this.scene),
    );
    this.dust = new ChalkDust(this.scene, this.camera);
    const ceiling = buildCeilingAndLights(this.scene, M);
    this.updaters.push(ceiling.update);
    const lights = setupLights(this.scene, M.tubeLight);
    this.sunLight = lights.sun;
    this.outdoor = buildOutdoor(this.scene, renderer);
    this.applySeason(this.daylight.season, true);
    this.switches = buildWallSwitches(this.scene);
    this.applyLights = lights.setFluorescent;
    this.applyFan = ceiling.setFanOn;
    this.applyLights(this.state.lightsOn); // before the probe bake, so indirect light matches
    this.switches.setLight(this.state.lightsOn);
    this.switches.setFan(this.state.fanOn);
    // indirect light: irradiance volume over the room (gi.ts), then the reflection probe
    this.applySun();
    this.solveGI(true);
    if (!(import.meta.env.DEV && (window as unknown as { NOGI?: boolean }).NOGI)) this.gi.applyTo(this.scene);
    this.probe = bakeInteriorProbe(renderer, this.scene);
    this.probeDir.copy(this.daylight.sunDir);

    // post-processing: render -> ground-truth ambient occlusion -> tone mapping / sRGB
    const size = new THREE.Vector2(container.clientWidth, container.clientHeight);
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(size.x, size.y);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.aoPass = new GTAOPass(this.scene, this.camera, size.x, size.y);
    const AO = LIGHTING.ao;
    this.aoPass.updateGtaoMaterial({ radius: AO.radius, distanceExponent: AO.distanceExponent, thickness: 1, scale: AO.scale, samples: 12 });
    this.aoPass.blendIntensity = AO.blend;
    this.composer.addPass(this.aoPass);
    this.composer.addPass(new OutputPass());

    // the camera is part of the scene so the first-person hands (its children) are rendered
    this.scene.add(this.camera);
    this.arm = new FirstPersonArm(this.scene, () => this.gi.applyTo(this.arm.body));

    this.player = new Player(this.camera, this.world);
    this.seating = new Seating(seats, this.world, this.player, this.camera, this.scene);
    this.player.spawn(PLAYER.spawn.x, PLAYER.spawn.z, PLAYER.spawn.yaw);

    window.addEventListener('resize', this.onResize);
    // 高考倒计时: computed at build; then once a minute (catches Beijing midnight within a minute) and
    // immediately when the tab becomes visible again or the window regains focus
    this.gaokaoTimer = window.setInterval(this.refreshGaokao, 60_000);
    document.addEventListener('visibilitychange', this.refreshGaokao);
    window.addEventListener('focus', this.refreshGaokao);
    window.addEventListener('pageshow', this.refreshGaokao);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('mousemove', this.onMouseMove);
    // input method follows what the player actually uses (a touch laptop with a mouse stays on the desktop layout)
    window.addEventListener('pointerdown', this.onAnyPointer, true);
    window.addEventListener('pointermove', this.onAnyPointer, true);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);

    this.timer.connect(document);
    renderer.setAnimationLoop(this.frame);

    try {
      const saved = localStorage.getItem(INPUT_KEY);
      if (saved === 'desktop' || saved === 'touch') this.inputPref = saved;
    } catch {
      /* no storage */
    }
    // a phone (only a coarse pointer, no mouse) starts in touch mode; everything else on the desktop layout
    const phone = window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(any-pointer: fine)').matches;
    this.inputMode = this.inputPref === 'auto' ? (phone ? 'touch' : 'desktop') : this.inputPref;

    // test hook: always in development; on a published build only with ?debug in the address
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) (window as unknown as { __hs3d: Game }).__hs3d = this;
  }

  /** Must be called from a user gesture (click). */
  requestLock() {
    this.ambience.start();
    if (this.inputMode === 'touch') {
      // touch: no pointer lock; the game is simply active (look by swiping on the right)
      this.setActive(true);
      return;
    }
    const el = this.renderer.domElement;
    // Some embedded / sandboxed browsers refuse pointer lock; fall back to drag-to-look.
    const fallback = (err?: unknown) => {
      if (document.pointerLockElement === el) return;
      // Chrome refuses re-locking ~1s after Esc with a SecurityError: just let the user click again.
      if (err instanceof DOMException && err.name === 'SecurityError') return;
      this.dragMode = true;
      this.setActive(true);
    };
    try {
      const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
      this.lockReturnsPromise = !!p && typeof p.catch === 'function';
      p?.catch?.(fallback);
    } catch (err) {
      fallback(err);
    }
  }

  private setActive(active: boolean) {
    this.ambience.setActive(active);
    if (!active) this.qHold = null; // a press that was going on when the game paused is dropped
    this.locked = active;
    if (!active) this.player.clearKeys();
    this.cb.onLockChange?.(active, this.dragMode ? 'drag' : 'lock');
  }

  /** Dev-only orthographic top-down camera used for layout screenshots (see debugTopView). */
  private topCamera: THREE.OrthographicCamera | null = null;

  /**
   * Dev helper for layout checks: show a top-down plan of the room (ceiling hidden), or pass
   * false to return to the normal first-person view. Not reachable from the game UI.
   */
  debugTopView(on: boolean) {
    for (const name of ['ceiling', 'ceilingSlab']) {
      const o = this.scene.getObjectByName(name);
      if (o) o.visible = !on;
    }
    if (!on) {
      this.topCamera = null;
      return;
    }
    const pad = 0.6;
    const w = ROOM.xMax - ROOM.xMin + pad * 2;
    const h = ROOM.zMax - ROOM.zMin + pad * 2;
    const aspect = this.container.clientWidth / this.container.clientHeight;
    const halfH = Math.max(h / 2, w / 2 / aspect);
    const cam = new THREE.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 50);
    cam.position.set((ROOM.xMin + ROOM.xMax) / 2, 20, (ROOM.zMin + ROOM.zMax) / 2);
    cam.up.set(0, 0, -1); // front (board) at the top of the image
    cam.lookAt(cam.position.x, 0, cam.position.z);
    this.topCamera = cam;
  }

  private frame = () => {
    if (this.disposed) return;
    this.ambience.update({
      x: this.camera.position.x,
      z: this.camera.position.z,
      yaw: this.player.yaw,
      wind: this.daylight.settings.wind,
      season: this.daylight.season,
      curtain: this.curtainCover(this.camera.position.z),
      snow: this.daylight.season === 'winter' && this.outdoor.snowMode !== 'off',
    });
    this.timer.update();
    const dt = this.fixedDt ?? Math.min(this.timer.getDelta(), 0.05);
    // the scripted pull waits while the game is paused (Esc, window lost focus) and resumes where it stopped
    if (this.action) {
      if (this.locked) this.updateCurtainAction(dt);
    }
    else if (this.seating.busy) {
      // sitting down / seated / getting up: the walk controller is off (the animation waits while paused)
      if (this.locked) {
        // reading mode turns the head itself (mouse look is off there), then the seat places the camera
        this.manga?.driveLook(dt, this.player);
        this.seating.update(dt);
        this.manga?.update(dt, this.camera);
      }
    }
    else if (this.locked) this.player.update(dt);
    if (this.locked) this.updateQHold(dt);
    // the mini-game runs only during a round (and waits while paused)
    if (this.locked && this.sneak && this.sneak.state.phase !== 'idle' && this.sneak.state.phase !== 'ended') {
      this.sneak.update(dt, this.atMySeat);
      this.notifySneak();
    }
    if (!this.animationsFrozen) for (const u of this.updaters) u(dt);
    if (!this.animationsFrozen) this.updateDaylight(dt);
    this.updateSwitchProximity();
    this.updateWindowProximity();
    this.cabinet?.update(dt);
    this.dust.update(dt);
    this.updateCabinetProximity();
    this.updateBoardProximity();
    this.updatePhotoProximity();
    this.updateSeatPrompt();
    if (this.rebakeProbe) {
      // the room's indirect light changes when the lights are switched: re-capture the probe
      this.rebakeProbe = false;
      const old = this.probe;
      this.probe = bakeInteriorProbe(this.renderer, this.scene);
      this.scene.environmentIntensity = LIGHTING.probe.intensity * (0.72 + 0.28 * this.daylight.sunFactor);
      this.probeDir.copy(this.daylight.sunDir);
      old?.dispose();
    }
    if (this.topCamera) {
      this.renderer.render(this.scene, this.topCamera);
      return;
    }
    this.renderer.info.reset();
    this.aoPass.enabled = this.aoEnabled;
    this.composer.render(dt);

    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      const info = this.renderer.info.render;
      this.cb.onStats?.({ fps: Math.round(this.fpsFrames / this.fpsAccum), drawCalls: info.calls, triangles: info.triangles });
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  };

  /** Toggle the fluorescent lights (wall switch). */
  toggleLights() {
    this.state.lightsOn = !this.state.lightsOn;
    this.applyLights(this.state.lightsOn);
    this.switches.setLight(this.state.lightsOn);
    this.rebakeProbe = true;
    this.cb.onSwitches?.(this.nearSwitches ? { ...this.state } : null);
  }

  /** Toggle the ceiling fans (wall switch). */
  toggleFan() {
    this.state.fanOn = !this.state.fanOn;
    this.applyFan(this.state.fanOn);
    this.switches.setFan(this.state.fanOn);
    this.cb.onSwitches?.(this.nearSwitches ? { ...this.state } : null);
  }

  get switchState(): SwitchState {
    return { ...this.state };
  }

  /** The sun as the light and the indirect-light solver use it (unclouded). */
  private sunNow(): SunState {
    return { dir: this.daylight.sunDir.clone(), color: this.daylight.sunColor.clone() };
  }

  /** Compute the indirect light right now (at load). */
  private solveGI(geometry: boolean) {
    const t0 = performance.now();
    if (geometry) this.gi.setCurtains(this.curtains.flatMap((w) => w.panels.map((p) => p.span())));
    this.gi.request(this.sunNow(), geometry, true);
    this.gi.step(Infinity);
    this.gi.fade = 1;
    this.giSolvedDir.copy(this.daylight.sunDir);
    this.composeGI(true);
    this.gi.uniforms.giRefLum.value = Math.max(1e-3, this.gi.meanLuminanceAt(LIGHTING.probe.position));
    this.giMs = performance.now() - t0;
  }

  private composeGI(force = false) {
    const sun = this.daylight.sunFactor;
    const sky = 1 + 0.08 * this.daylight.cover; // a cloud in front of the sun brightens the diffuse sky a little
    if (!force && this.gi.fade >= 1 && Math.abs(sun - this.lastCompose.sun) < 0.004 && Math.abs(sky - this.lastCompose.sky) < 0.002) return;
    this.lastCompose = { sun, sky };
    // the trees outside are not in the indirect-light proxies: their canopy's share of the window view
    // is applied here per season [估算]
    const leafy = SEASONS[this.daylight.season].leaves;
    this.gi.compose(sun * (1 - 0.4 * leafy), sky * (1 - 0.2 * leafy));
  }

  /** Point the sun light along the daylight's sun, with its colour, cloud dimming and shadow softness. */
  private applySun() {
    const d = this.daylight;
    const L = this.sunLight;
    L.position.copy(L.target.position).addScaledVector(d.sunDir, 16);
    L.color.copy(d.sunColor).multiplyScalar(1 / LIGHTING.sun.intensity);
    L.intensity = LIGHTING.sun.intensity * d.sunFactor;
    // under a thin cloud the sun's disc spreads out: softer shadow edges
    L.shadow.radius = LIGHTING.sun.shadowRadius + 6 * d.cover;
  }

  /** Daylight step: sun, clouds, wind → light, shadows, indirect light (sliced), reflections, outside. */
  private updateDaylight(dt: number) {
    const d = this.daylight;
    // the sun is dimmed by the clouds really in front of it in the sky picture (cloud sky), else by the 1-D noise
    d.cloudBlock = this.outdoor.cloudSky.classic ? null : this.outdoor.sunBlock;
    d.update(dt);
    this.applySun();
    const sf = d.sunFactor;
    // indirect light: recompute (spread over frames) when the sun has moved or the curtains changed
    if (!this.gi.busy) {
      const moved = d.sunDir.angleTo(this.giSolvedDir) > THREE.MathUtils.degToRad(0.3);
      if (this.giCurtainsDirty || moved) {
        if (this.giCurtainsDirty) this.gi.setCurtains(this.curtains.flatMap((w) => w.panels.map((p) => p.span())));
        this.gi.request(this.sunNow(), this.giCurtainsDirty);
        this.giSolvedDir.copy(d.sunDir);
        this.giCurtainsDirty = false;
      }
    }
    if (this.gi.step(this.quality === 'high' ? 3 : 1.5)) {
      // a new solution is ready (it fades in below); refresh the reflection probe now and then
      // (the reflection probe costs one ~50 ms frame to recapture: only after a large sun move)
      if (d.sunDir.angleTo(this.probeDir) > THREE.MathUtils.degToRad(8)) this.rebakeProbe = true;
    }
    if (this.gi.fade < 1) this.gi.fade = Math.min(1, this.gi.fade + dt / 1.5);
    this.composeGI();
    this.scene.environmentIntensity = LIGHTING.probe.intensity * (0.72 + 0.28 * sf);
    CURTAIN_BACKLIGHT.value = 0.24 * (0.3 + 0.7 * sf);
    this.outdoor.update(d.settings.paused ? 0 : dt, d.wind, d.settings.wind && !d.settings.paused, d.sunDir, sf, d.settings.clouds && !d.settings.paused);
    this.outdoor.updateSnow(d.settings.paused ? 0 : dt, d.wind, this.camera, this.renderer.domElement.height || 800); // gl_PointSize is in device pixels
    const r = this.renderer;
    if (Math.abs(r.toneMappingExposure - this.exposureTarget) > 1e-3) r.toneMappingExposure += (this.exposureTarget - r.toneMappingExposure) * Math.min(1, dt * 3);
    this.notifyDaylight();
  }

  get daylightState(): DaylightState {
    const s = this.daylight.settings;
    const h = Math.floor(this.daylight.hour);
    const m = Math.floor((this.daylight.hour - h) * 60);
    return { ...s, quality: this.quality, season: this.daylight.season, snow: this.outdoor.snowMode, sky: this.daylight.preset, time: `${h}:${String(m).padStart(2, '0')}` };
  }

  private notifyDaylight(force = false) {
    const st = this.daylightState;
    const key = JSON.stringify(st);
    if (force || key !== this.lastDaylightNotify) {
      this.lastDaylightNotify = key;
      this.cb.onDaylight?.(st);
    }
  }

  /** 春 / 夏 / 秋 / 冬: same campus; leaves, weather, ground, sun path, sky light and exposure change. */
  setSeason(s: Season) {
    if (s === this.daylight.season) return;
    this.applySeason(s, false);
    this.notifyDaylight(true);
  }

  private applySeason(s: Season, initial: boolean) {
    // winter keeps its overcast afternoon (no dusk preset there)
    const preset: SkyPreset = s === 'winter' ? 'afternoon' : this.skyWanted;
    if (this.daylight.preset !== preset) this.daylight.setPreset(preset);
    this.daylight.setSeason(s);
    this.daylight.cloudBlock = null;
    this.outdoor.setSky(preset);
    this.outdoor.setSeason(s, this.daylight.sunDir);
    // sky light seen through the windows by the indirect-light solver (afternoon: the calibrated season colours;
    // dusk: darker and a little warmer, see DUSK_SKY_LIGHT)
    const { zen, hor } = this.outdoor.giSky();
    const k = s === 'winter' ? 0.75 : 1; // an overcast deck is darker overhead than a clear sky's horizon glow
    GI.skyZenith.copy(zen).multiplyScalar(1.05 * k);
    GI.skyHorizon.copy(hor).multiplyScalar(1.15 * k);
    // season exposures were tuned for the Neutral curve at 2.2; the response curve (lighting.ts) sets the base.
    // Dusk: the camera opens up about half a stop, the room still reads darker than in the afternoon [估算]
    this.exposureTarget = SEASON_SUN[s].exposure * (LIGHTING.exposure / 2.2) * (preset === 'dusk' ? DUSK_EXPOSURE : 1);
    if (initial) {
      this.renderer.toneMappingExposure = this.exposureTarget;
      return;
    }
    this.applySun();
    this.gi.request(this.sunNow(), false, true); // sky + sun parts, spread over the next frames
    this.giSolvedDir.copy(this.daylight.sunDir);
    this.rebakeProbe = true;
  }

  setDaylight(patch: Partial<Omit<DaylightState, 'quality' | 'time' | 'season'>>) {
    Object.assign(this.daylight.settings, patch);
    this.notifyDaylight(true);
  }

  /** Winter snowfall: heavy (default), light or off. */
  setSnow(m: SnowMode) {
    this.outdoor.setSnow(m, this.daylight.sunDir);
    this.notifyDaylight(true);
  }

  resetDaylightTime() {
    this.daylight.resetTime();
    this.notifyDaylight(true);
  }

  /** 第二十六轮: the sky the player chose (kept across season switches; winter always shows its afternoon). */
  private skyWanted: SkyPreset = 'afternoon';
  setSkyPreset(p: SkyPreset) {
    this.skyWanted = p;
    if (this.daylight.season === 'winter') return this.notifyDaylight(true);
    this.applySeason(this.daylight.season, false);
    this.notifyDaylight(true);
  }

  /** 高画质 / 流畅: render resolution, screen-space AO, shadow map size, indirect-light update budget. */
  setQuality(q: 'high' | 'smooth') {
    this.quality = q;
    const pr = q === 'high' ? Math.min(window.devicePixelRatio, 1.5) : 1;
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.onResize();
    this.aoEnabled = q === 'high';
    this.outdoor.setSnowQuality(q); // fewer snowflakes on "smooth"
    this.outdoor.setCloudQuality(q); // cloud picture 1024² → 512² per cube face, fewer ray steps
    const size = q === 'high' ? LIGHTING.sun.shadowMapSize : 2048;
    if (this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.notifyDaylight(true);
  }

  /** 第四十一轮：how much the curtains cover the windows, as heard from z (0 open … 1 closed; nearer windows count more) */
  private curtainCover(z: number) {
    let w = 0;
    let c = 0;
    for (const win of this.curtains) {
      const k = 0.35 + Math.exp(-Math.abs(z - win.centerZ) / 2.5);
      w += k;
      c += k * (win.panels[0].t + win.panels[1].t) / 2;
    }
    return w ? c / w : 0;
  }

  /** Pull the front curtain of the window the player is at with the right hand (G key or the button). */
  toggleCurtain() {
    const win = this.nearWindow;
    if (!win || this.busy || !this.arm.ready) return;
    const panel = win.panels[0];
    const closing = panel.t < 0.5;
    const from = panel.t;
    const to = closing ? 1 : 0;
    const e0 = panel.restEdge(GRIP_Y, from);
    // stand ~0.45 m in front of the cloth (elbow comfortably bent) with the edge a little to the right of the eye when pulling
    // it to the left (closing), slightly left when pulling it to the right (opening).
    // 第二十三轮：and never closer than the deepest fold of either panel of this window, in both the start and the end
    // state, plus the body radius and a margin, so neither the camera nor the body enters the cloth while it moves
    let clothX = -Infinity;
    for (const pp of win.panels) for (const tt of [pp.t, pp === panel ? to : pp.t]) clothX = Math.max(clothX, pp.footprint(tt).x1);
    const stand = { x: Math.max(e0.x + 0.44, clothX + PLAYER.radius + 0.1), z: e0.z + (closing ? 0.12 : -0.02) };
    const p = this.player.position;
    // the walk in must not cross desks, stools or the air conditioner: straight if free, else a short grid path round them
    const path = this.walkPath(p.x, p.z, stand.x, stand.z);
    let dist = 0;
    for (let i = 1; i < path.length; i++) dist += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    this.action = {
      win,
      panel,
      from,
      to,
      time: 0,
      walk: THREE.MathUtils.clamp(0.35 + dist * 0.6, 0.35, 1.8),
      start: { x: p.x, z: p.z, yaw: this.player.yaw, pitch: this.player.pitch },
      stand,
      path,
      edgeZ0: e0.z,
      hem: from,
      hemV: 0,
    };
    this.player.clearKeys();
    this.player.forceStand = true; // the arm pulls from a standing pose
    this.nearWindow = null;
    this.cb.onCurtain?.(null);
    this.cb.onSwitches?.(null);
    this.nearSwitches = false;
  }

  /** Does a body circle fit everywhere along a straight walk (desks, stools, other obstacles)? */
  private pathFree(ax: number, az: number, bx: number, bz: number) {
    const r = PLAYER.radius - 0.02;
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.08));
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n;
      const z = az + ((bz - az) * i) / n;
      for (const b of this.world.boxes) {
        if (this.curtainColliders.includes(b) || (b.maxY ?? Infinity) <= 0.3) continue;
        const qx = Math.min(Math.max(x, b.minX), b.maxX);
        const qz = Math.min(Math.max(z, b.minZ), b.maxZ);
        if ((x - qx) ** 2 + (z - qz) ** 2 < r * r) return false;
      }
    }
    return true;
  }

  /**
   * Walk-in route from (ax, az) to (bx, bz): the straight line when the body fits all along it, otherwise the
   * shortest route on a 10 cm grid around the obstacles (A*), with its corners cut wherever a straight stretch fits.
   */
  private walkPath(ax: number, az: number, bx: number, bz: number) {
    const direct = [{ x: ax, z: az }, { x: bx, z: bz }];
    if (this.pathFree(ax, az, bx, bz)) return direct;
    const h = 0.1;
    const x0 = Math.min(ax, bx) - 1.2, z0 = Math.min(az, bz) - 1.2;
    const nx = Math.ceil((Math.max(ax, bx) + 1.2 - x0) / h) + 1;
    const nz = Math.ceil((Math.max(az, bz) + 1.2 - z0) / h) + 1;
    const free = (x: number, z: number) => this.pathFree(x, z, x, z) && x > ROOM.xMin + PLAYER.radius && x < ROOM.xMax - PLAYER.radius;
    const idx = (i: number, j: number) => j * nx + i;
    const si = Math.round((ax - x0) / h), sj = Math.round((az - z0) / h);
    const gi = Math.round((bx - x0) / h), gj = Math.round((bz - z0) / h);
    const g = new Float32Array(nx * nz).fill(Infinity);
    const from = new Int32Array(nx * nz).fill(-1);
    const open: number[] = [idx(si, sj)];
    g[idx(si, sj)] = 0;
    const hEst = (k: number) => Math.hypot((k % nx) - gi, Math.floor(k / nx) - gj);
    let found = -1;
    for (let guard = 0; open.length && guard < 20000; guard++) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (g[open[k]] + hEst(open[k]) < g[open[bi]] + hEst(open[bi])) bi = k;
      const cur = open.splice(bi, 1)[0];
      if (cur === idx(gi, gj)) {
        found = cur;
        break;
      }
      const ci = cur % nx, cj = Math.floor(cur / nx);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
        const k = idx(ni, nj);
        const isGoal = ni === gi && nj === gj;
        if (!isGoal && !free(x0 + ni * h, z0 + nj * h)) continue;
        const cost = g[cur] + Math.hypot(di, dj);
        if (cost < g[k]) {
          g[k] = cost;
          from[k] = cur;
          if (!open.includes(k)) open.push(k);
        }
      }
    }
    if (found < 0) return direct; // nowhere to go round: keep the straight walk (rare; the body is moved, not stuck)
    const pts: { x: number; z: number }[] = [];
    for (let k = found; k >= 0; k = from[k]) pts.unshift({ x: x0 + (k % nx) * h, z: z0 + Math.floor(k / nx) * h });
    pts[0] = { x: ax, z: az };
    pts[pts.length - 1] = { x: bx, z: bz };
    // cut corners: keep only the points a straight stretch cannot skip
    const out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.pathFree(pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }

  /** Rebuild the curtains' collision areas from their current state (open panels gather to the side). */
  private syncCurtainColliders() {
    for (const b of this.curtainColliders) this.world.removeBox(b);
    this.curtainColliders = [];
    for (const w of this.curtains)
      for (const pp of w.panels) {
        const f = pp.footprint();
        const x0 = ROOM.xMin;
        const x1 = f.x1 + 0.02; // the deepest fold, plus a little slack for the cloth's sway
        this.curtainColliders.push(this.world.addBox((x0 + x1) / 2, (f.z0 + f.z1) / 2, x1 - x0, f.z1 - f.z0 + 0.04));
      }
  }

  get isCurtainBusy() {
    return !!this.action;
  }

  /** The curtain button appears when the player stands at a window on the outdoor wall, facing it. */
  private updateWindowProximity() {
    let found: CurtainWindow | null = null;
    if (this.locked && !this.busy) {
      const p = this.player.position;
      const facingWall = -Math.sin(this.player.yaw) < -0.3; // looking toward -X (the windows)
      if (facingWall && p.x < ROOM.xMin + 1.85) {
        for (const w of this.curtains) if (Math.abs(p.z - w.centerZ) < OUTER_WINDOWS.width / 2 + 0.2) found = w;
      }
    }
    if (found !== this.nearWindow) {
      this.nearWindow = found;
      this.cb.onCurtain?.(found ? { closed: found.t > 0.5 } : null);
    }
  }

  /**
   * Scripted first-person pull of one curtain panel with the right hand. The view stays steady: the body
   * steps up and turns toward the window once, then only follows the pull partly (a step along) and
   * turns a few degrees with the hand; the arm does the rest.
   */
  private updateCurtainAction(dt: number) {
    const a = this.action!;
    a.time += dt;
    this.player.updateCrouch(dt);
    const T = a.time;
    const panel = a.panel;
    const A = ACT;
    // phase boundaries (the reach starts while the last steps of the walk are still settling)
    const t0 = Math.max(0, a.walk - 0.25);
    const tApp = t0 + A.reach;
    const tPinch = tApp + A.approach;
    const tClose = tPinch + A.pinch;
    const tPull = tClose + A.close;
    const tHold = tPull + A.pull;
    const tRel = tHold + A.hold;
    const tWd = tRel + A.release;
    const tEnd = tWd + A.withdraw;

    // panel position along the pull
    const pull = EASE5(C01((T - tPull) / A.pull));
    const tPanel = THREE.MathUtils.lerp(a.from, a.to, pull);
    panel.setT(tPanel);
    // the hem trails behind on a slightly under-damped spring
    const k = 42;
    a.hemV += (k * (tPanel - a.hem) - 2 * Math.sqrt(k) * 0.55 * a.hemV) * dt;
    a.hem += a.hemV * dt;
    panel.setLag(tPanel - a.hem);

    // body: walk in, then follow the edge partly
    const edge = panel.restEdge(GRIP_Y, tPanel, this.tmpR);
    const grip = edge.clone();
    const free = panel.side === 0 ? 1 : -1; // +Z side of the front panel's edge has no cloth
    grip.z -= free * 0.012; // a finger's width inside the edge
    // the hand holds the cloth a little out from where it hangs (it tents toward the hand). 第二十三轮：0.045 → 0.07 m —
    // the forearm came in almost parallel to the cloth and the cuff grazed 4–10 mm into it while reaching / pinching
    grip.x += 0.07;
    const bodyX = a.stand.x;
    const bodyZ = a.stand.z + BODY_FOLLOW * (edge.z - a.edgeZ0);
    const look = Math.atan2(grip.z - bodyZ, bodyX - grip.x); // + = hand to the left
    const yawT = Math.PI / 2 + 0.3 * look;
    const lean = 0.035 * Math.sin(pull * Math.PI);
    const pitchT = -0.2 - lean;
    const w = EASE(C01(T / a.walk));
    let dyaw = yawT - a.start.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw)); // shortest turn
    // along the walk-in path (its last point is the stand; afterwards the body follows the edge partly)
    const route = a.path.slice(0, -1).concat([{ x: bodyX, z: bodyZ }]);
    let total = 0;
    for (let i = 1; i < route.length; i++) total += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
    let s = w * total;
    let px = route[route.length - 1].x;
    let pz = route[route.length - 1].z;
    for (let i = 1; i < route.length; i++) {
      const l = Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
      if (s <= l || i === route.length - 1) {
        const k = l > 1e-6 ? Math.min(1, s / l) : 1;
        px = THREE.MathUtils.lerp(route[i - 1].x, route[i].x, k);
        pz = THREE.MathUtils.lerp(route[i - 1].z, route[i].z, k);
        break;
      }
      s -= l;
    }
    this.player.setPose(px, pz, a.start.yaw + dyaw * w, THREE.MathUtils.lerp(a.start.pitch, pitchT, w));

    if (T >= tEnd) {
      // done: arm away, cloth at rest, indirect light re-captured, control returned
      panel.setT(a.to);
      panel.setLag(0);
      panel.setGrip(null, 0);
      panel.setPushers([]);
      panel.update();
      this.arm.hide();
      this.player.forceStand = false;
      this.action = null;
      // the cloth now covers a different stretch of wall: update its collision and make sure the body is clear of it
      this.syncCurtainColliders();
      this.world.resolve(this.player.position, PLAYER.radius);
      this.giCurtainsDirty = true; // indirect light follows the curtain (recomputed over the next frames)
      this.rebakeProbe = true;
      return;
    }

    // ---- hand path (world), orientation and fingers; the arm comes up only once the steps settle
    if (T < t0) {
      panel.setPushers([]);
      panel.update();
      this.arm.hide();
      return;
    }
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const yaw = this.player.yaw;
    const bodyQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const B = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(bodyQ);
    const restP = eye.clone().add(B(0.24, -0.66, -0.1));
    const restAlong = B(0.05, -0.85, -0.5);
    let restRadial = B(0, 0.2, -1);
    // holding: fingers go round the edge behind the cloth, the thumb stays on the near face (pointing up
    // and toward the viewer), so the edge sits in the web between thumb and index
    const pullDir = panel.side === 0 ? 1 : -1;
    const tilt = 0.18 * Math.sin(pull * Math.PI) * (a.to > a.from ? pullDir : -pullDir); // the wrist leads the pull a little
    // how the hand takes the edge: solved once as the reach begins (fingers behind the cloth, wrist
    // straight), then kept, with the wrist leading the pull slightly
    if (!a.hold) a.hold = this.arm.holdFrameAuto(new THREE.Vector3(0, 0, free), new THREE.Vector3(1, 0, 0), this.arm.shoulderWorld(eye, yaw), grip, bodyQ);
    const tiltQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
    const hf = { along: a.hold.along.clone().applyQuaternion(tiltQ), radial: a.hold.radial.clone().applyQuaternion(tiltQ) };
    // hanging hand keeps the roll it will grip with, so the reach doesn't flip the palm over
    restRadial = a.hold.radial.clone().projectOnPlane(restAlong).normalize();
    const gripAlong = hf.along;
    const gripRadial = hf.radial;
    const pre = grip.clone().add(new THREE.Vector3(0.075, -0.02, free * 0.055)); // open hand just off the edge

    let target: THREE.Vector3;
    let along: THREE.Vector3;
    let radial: THREE.Vector3;
    const fingers = { open: 0, pinch: 0, close: 0 };
    let hold = 0;
    if (T < tApp) {
      // reach: an arc from the side, up and forward
      const r = EASE(C01((T - t0) / A.reach));
      target = restP.clone().lerp(pre, r).add(B(0.06, 0, 0).multiplyScalar(Math.sin(r * Math.PI)));
      along = restAlong.clone().lerp(gripAlong, r);
      radial = restRadial.clone().lerp(gripRadial, r);
      fingers.open = 0.6 * r;
    } else if (T < tPinch) {
      const r = EASE((T - tApp) / A.approach);
      target = pre.clone().lerp(grip, r);
      along = gripAlong;
      radial = gripRadial;
      fingers.open = 0.6 + 0.4 * r;
    } else if (T < tClose) {
      const r = EASE((T - tPinch) / A.pinch);
      target = grip;
      along = gripAlong;
      radial = gripRadial;
      fingers.open = 1;
      fingers.pinch = r;
      hold = 0.55 * r;
    } else if (T < tRel) {
      const r = EASE(C01((T - tClose) / A.close));
      target = grip;
      along = gripAlong;
      radial = gripRadial;
      fingers.open = 1;
      fingers.pinch = 1;
      fingers.close = r;
      hold = 0.55 + 0.45 * r;
    } else if (T < tWd) {
      // let go: fingers open first, the cloth falls back
      const r = EASE((T - tRel) / A.release);
      target = grip.clone().add(new THREE.Vector3(0.02 * r, -0.01 * r, free * 0.015 * r));
      along = gripAlong;
      radial = gripRadial;
      fingers.open = 1 - 0.3 * r;
      fingers.pinch = 1 - r;
      fingers.close = 1 - r;
      hold = 1 - EASE(C01(r * 1.6));
    } else {
      const r = EASE((T - tWd) / A.withdraw);
      const from = grip.clone().add(new THREE.Vector3(0.02, -0.01, free * 0.015));
      target = from.lerp(restP, r).add(B(0.04, 0, 0).multiplyScalar(Math.sin(r * Math.PI)));
      along = gripAlong.clone().lerp(restAlong, r);
      radial = gripRadial.clone().lerp(restRadial, r);
      fingers.open = 0.7 * (1 - r);
    }
    this.arm.pose(eye, yaw, target, along, radial, fingers);
    panel.setGrip(grip, hold);
    // 第二十三轮：the cloth makes room for the forearm and cuff (the hand itself still pinches the edge)
    const fa = this.arm.forearmWorld();
    const wristBack = fa.wrist.clone(); // from the wrist joint back: the cuff and forearm, not the palm (which lies ahead of it)
    panel.setPushers([{ a: wristBack, b: fa.elbow, r: 0.065 }]);
    panel.update();
  }

  /** The idea card is open: release the player's controls (the UI re-locks the mouse on close). */
  setUiModal(on: boolean) {
    this.uiModal = on;
    this.player.clearKeys();
    if (on) {
      this.nearBoard = null;
      this.cb.onBoard?.(null);
      if (this.nearPhoto) {
        this.nearPhoto = false;
        this.cb.onPhoto?.(false);
      }
    }
  }

  board(id: ChalkZone['id']) {
    return this.boards.find((b) => b.id === id) ?? null;
  }

  /**
   * Save the player's content to a board. A successful new submission (not erasing, cancelling or the
   * restore after a reload, which do not come through here with content) shakes a little chalk dust off
   * the strokes it added.
   */
  async submitBoard(id: ChalkZone['id'], c: BoardContent | null) {
    const z = this.board(id);
    if (!z) return;
    const before = c && !isEmpty(c) ? inkSnapshot(z) : null;
    await z.set(c);
    if (before && z.content) this.dust.emit(newInkPoints(z, before, 140), z.normal);
  }

  /** "写下你的想法" appears when the player is in front of a board zone, within reach, facing it. */
  private updateBoardProximity() {
    let found: ChalkZone | null = null;
    if (this.locked && !this.busy && !this.uiModal && !this.nearCabinet && !this.nearSwitches) {
      const eye = this.camera.position;
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      for (const z of this.boards) {
        const to = z.center.clone().sub(eye);
        const front = -to.dot(z.normal); // distance in front of the board
        const flat = Math.hypot(to.x, to.z);
        if (front > 0.15 && flat < 3.2 && fwd.dot(to.normalize()) > 0.82) found = z;
      }
    }
    if (found !== this.nearBoard) {
      this.nearBoard = found;
      this.cb.onBoard?.(found ? { id: found.id, label: found.label, hasContent: !!found.content } : null);
    }
  }

  /** Open the editor for the board in front of the player (E or the on-screen button). */
  openBoard() {
    if (this.nearBoard) this.cb.onOpenBoard?.(this.nearBoard.id);
  }

  /**
   * 后黑板上的班级合影：走近（3 m 内）并看向它时，界面给出“放大查看”。
   * 判定方式与黑板书写区一致，只是距离更短——它只是张照片，不需要贴着才能看。
   */
  private updatePhotoProximity() {
    let near = false;
    const p = this.photo;
    if (p && this.locked && !this.busy && !this.uiModal) {
      const eye = this.camera.position;
      const to = new THREE.Vector3(p.center.x - eye.x, p.center.y - eye.y, p.center.z - eye.z);
      const front = -to.dot(p.normal); // 照片前面多远
      const flat = Math.hypot(to.x, to.z);
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      near = front > 0.15 && flat < 3.0 && fwd.dot(to.normalize()) > 0.86;
    }
    if (near !== this.nearPhoto) {
      this.nearPhoto = near;
      this.cb.onPhoto?.(near);
    }
  }

  /** 点击 / 触摸照片时调用（鼠标点击和手机轻点都会走到这里）。 */
  openPhoto() {
    if (this.nearPhoto) this.cb.onOpenPhoto?.();
  }

  /** Open / close the lectern cabinet door (E or the on-screen button). */
  toggleCabinet() {
    const c = this.cabinet;
    if (!c || !this.nearCabinet || !c.toggle()) return;
    // the open door is an obstacle in the walkway behind the lectern
    if (c.isOpen) {
      const a = THREE.MathUtils.degToRad(105);
      const dir = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      const mid = c.hingeWorld.clone().addScaledVector(dir, c.doorWidth / 2);
      const w = Math.abs(dir.x) * c.doorWidth + 0.04;
      const d = Math.abs(dir.z) * c.doorWidth + 0.04;
      this.cabinetDoorBox = this.world.addBox(mid.x, mid.z, w, d, 0, 0.9);
    } else if (this.cabinetDoorBox) {
      this.world.removeBox(this.cabinetDoorBox);
      this.cabinetDoorBox = null;
    }
    this.cb.onCabinet?.({ open: c.isOpen });
  }

  get cabinetState() {
    return this.cabinet ? { open: this.cabinet.isOpen, moving: this.cabinet.isMoving, near: this.nearCabinet } : null;
  }

  /**
   * The cabinet prompt appears when the player stands on the teacher side of the lectern (never through
   * the lectern itself), within reach, outside the door's swing, and is looking at the door.
   */
  private updateCabinetProximity() {
    const c = this.cabinet;
    let near = false;
    if (c && this.locked && !this.busy) {
      const eye = this.camera.position;
      const toDoor = c.doorCenter.clone().sub(eye);
      const flat = Math.hypot(toDoor.x, toDoor.z);
      const p = this.player.position;
      const side = (p.x - c.doorCenter.x) * c.outward.x + (p.z - c.doorCenter.z) * c.outward.z; // in front of the door
      const fromHinge = Math.hypot(p.x - c.hingeWorld.x, p.z - c.hingeWorld.z);
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      const facing = fwd.dot(toDoor.normalize());
      near = flat < 1.9 && side > 0.12 && fromHinge > c.doorWidth + PLAYER.radius + 0.04 && facing > 0.8;
    }
    if (near !== this.nearCabinet) {
      this.nearCabinet = near;
      this.cb.onCabinet?.(near && c ? { open: c.isOpen } : null);
    }
  }

  /** The switch buttons appear when the player is close to the switches and roughly facing them. */
  private updateSwitchProximity() {
    const c = this.switches.center;
    const dx = c.x - this.player.position.x;
    const dz = c.z - this.player.position.z;
    const dist = Math.hypot(dx, dz);
    const fx = -Math.sin(this.player.yaw);
    const fz = -Math.cos(this.player.yaw);
    const facing = dist > 1e-3 ? (dx * fx + dz * fz) / dist : 1;
    const near = this.locked && !this.busy && dist < WALL_SWITCHES.interactDistance && facing > 0.2;
    if (near !== this.nearSwitches) {
      this.nearSwitches = near;
      this.cb.onSwitches?.(near ? { ...this.state } : null);
    }
  }

  get isNearSwitches() {
    return this.nearSwitches;
  }

  private onResize = () => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  };

  // ------------------------------------------------------------------ 第四十二轮：input method + touch
  private onAnyPointer = (e: PointerEvent) => {
    // 后黑板上的班级合影：正对着它的时候点一下 / 轻点一下，就把大图打开
    if (e.type === 'pointerdown' && this.locked && this.nearPhoto) {
      this.openPhoto();
      return;
    }
    if (this.inputPref !== 'auto') return;
    if (e.pointerType === 'touch') {
      if (this.inputMode !== 'touch') this.setInputMode('touch');
    } else if (e.pointerType === 'mouse' && this.inputMode === 'touch') {
      // a real mouse moved (touch never produces pointerType "mouse")
      if (e.type === 'pointerdown' || Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.setInputMode('desktop');
    }
  };

  /** Switch the layout / input method; every held input is dropped so nothing keeps moving. */
  setInputMode(mode: InputMode) {
    if (mode === this.inputMode) return;
    this.inputMode = mode;
    this.player.clearKeys();
    this.qHold = null;
    if (this.locked) {
      // leave cleanly: the player resumes with the new method (a click locks the mouse again on a desktop)
      if (document.pointerLockElement) document.exitPointerLock();
      this.dragMode = false;
      this.setActive(false);
    }
    this.cb.onInputMode?.(this.inputMode, this.inputPref);
  }

  /** The manual choice in the pause menu: 'auto' follows the input, or fixed to one method. */
  setInputPref(pref: InputPref) {
    this.inputPref = pref;
    try {
      if (pref === 'auto') localStorage.removeItem(INPUT_KEY);
      else localStorage.setItem(INPUT_KEY, pref);
    } catch {
      /* no storage */
    }
    if (pref !== 'auto') this.setInputMode(pref);
    this.player.clearKeys();
    this.cb.onInputMode?.(this.inputMode, this.inputPref);
  }

  /** Going to the background (or the phone locks): pause, like losing the mouse lock on a desktop. */
  private onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      this.player.clearKeys();
      if (this.locked && !document.pointerLockElement) {
        this.dragMode = false;
        this.setActive(false);
      }
    }
  };

  /** touch: the left joystick (x right, y forward, length ≤ 1) */
  touchMove(x: number, y: number) {
    if (!this.locked || this.inputMode !== 'touch') return this.player.setStick(0, 0);
    this.player.setStick(x, y);
  }
  /** touch: swipe on the right half to look (CSS pixels moved) */
  touchLook(dx: number, dy: number) {
    if (!this.locked || this.inputMode !== 'touch' || this.seating.animating) return;
    if (this.manga?.closeUp) {
      this.manga.panBy(dx, dy, this.camera, this.container.clientHeight);
      return;
    }
    const k = TOUCH.lookSensitivity / PLAYER.mouseSensitivity;
    this.player.look(dx * k, dy * k);
  }
  touchJump() {
    if (this.locked && !this.busy) this.player.jump();
  }
  /** touch crouch button: pressed (true) / released (false) — crouch while held, like the C key */
  touchCrouch(held: boolean) {
    this.player.setCrouchHeld(held && this.locked && !this.busy);
  }
  get crouchOn() {
    return this.player.crouchToggled;
  }
  /** the pause button (touch) — same as Esc on a desktop */
  pause() {
    if (document.pointerLockElement) document.exitPointerLock();
    this.dragMode = false;
    if (this.locked) this.setActive(false);
  }

  private onLockChange = () => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) this.dragMode = false;
    else if (this.dragMode) return;
    this.setActive(locked);
  };

  // Errors are handled through the requestPointerLock() promise; this only covers old browsers without it.
  private onPointerLockError = () => {
    if (this.locked || this.lockReturnsPromise) return;
    this.dragMode = true;
    this.setActive(true);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.locked || this.inputMode === 'touch') return; // (touch also fires compatibility mouse events)
    if (this.dragMode && !(e.buttons & 1)) return;
    if (this.seating.animating) return; // the body turns by itself while sitting down / getting up
    // reading mode: the mouse moves the page, not the head
    if (this.manga?.closeUp) {
      this.manga.panBy(e.movementX, e.movementY, this.camera, this.container.clientHeight);
      return;
    }
    // ignore the occasional huge spike some browsers emit right after locking
    if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
    this.player.look(e.movementX, e.movementY);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.inputPref === 'auto' && this.inputMode === 'touch' && !e.repeat && !(e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable]')) this.setInputMode('desktop');
    if (!this.locked || this.uiModal) return;
    // typing in a text field (or a menu that owns the keyboard) must not move or crouch the player
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (this.dragMode && e.code === 'Escape') {
      this.dragMode = false;
      this.setActive(false);
      return;
    }
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyO' && !e.repeat) this.aoEnabled = !this.aoEnabled;
    if (e.code === 'KeyG' && !e.repeat) this.toggleCurtain();
    if (!e.repeat) {
      const st = this.daylight.settings;
      if (e.code === 'KeyP') this.setDaylight({ paused: !st.paused });
      if (e.code === 'Digit1') this.setDaylight({ sunMoves: !st.sunMoves });
      if (e.code === 'Digit2') this.setDaylight({ clouds: !st.clouds });
      if (e.code === 'Digit3') this.setDaylight({ wind: !st.wind });
      if (e.code === 'Digit4') this.setDaylight({ fast: !st.fast });
      if (e.code === 'Digit5') this.setQuality(this.quality === 'high' ? 'smooth' : 'high');
      if (e.code === 'Digit0') this.resetDaylightTime();
      if (e.code === 'Digit9' && this.daylight.season !== 'winter') this.setSkyPreset(this.skyWanted === 'dusk' ? 'afternoon' : 'dusk');
      // winter snowfall: 7 = on / off, 8 = light ↔ heavy
      if (e.code === 'Digit7' && this.daylight.season === 'winter') this.setSnow(this.outdoor.snowMode === 'off' ? 'heavy' : 'off');
      if (e.code === 'Digit8' && this.daylight.season === 'winter') this.setSnow(this.outdoor.snowMode === 'heavy' ? 'light' : 'heavy');
      if (e.code === 'Digit6') {
        const order: Season[] = ['spring', 'summer', 'autumn', 'winter'];
        this.setSeason(order[(order.indexOf(this.daylight.season) + 1) % 4]);
      }
    }
    // one action per E press: getting up while seated, else cabinet > board > switches > sitting down
    if (this.seating.busy) {
      if (e.code === 'KeyE' && !e.repeat) this.seatKey();
      // the comic (own seat only): Q take out / put away, A D or ← → turn the pages
      else if (e.code === 'KeyQ' && !e.repeat) this.mangaKeyDown();
      else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) this.sneakStart();
      else if (e.code === 'KeyX' && !e.repeat) this.sneakExit();
      else if (!e.repeat && (e.code === 'KeyA' || e.code === 'ArrowLeft')) this.mangaTurn(-1);
      else if (!e.repeat && (e.code === 'KeyD' || e.code === 'ArrowRight')) this.mangaTurn(1);
      else if (!e.repeat && e.code === 'KeyR') this.mangaCloseUp();
      else if (!e.repeat && e.code === 'KeyV') this.manga?.cycleView();
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.mangaZoom(1.15);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.mangaZoom(1 / 1.15);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.player.keyDown(e.code); // remembered (a held key works after getting up), not acted on while seated
      return;
    }
    if (this.nearCabinet && !e.repeat && e.code === 'KeyE') this.toggleCabinet();
    else if (this.nearBoard && !e.repeat && e.code === 'KeyE') {
      e.preventDefault(); // the E must not also be typed into the card's text box
      this.openBoard();
    }
    else if (this.nearSwitches && !e.repeat) {
      if (e.code === 'KeyE') this.toggleLights();
      if (e.code === 'KeyF') this.toggleFan();
    }
    else if (e.code === 'KeyE' && !e.repeat) this.seatKey();
    this.player.keyDown(e.code);
  };

  /** Seated on the player's own seat (the comic is available). */
  private get atMySeat() {
    return !!this.manga && this.seating.state === 'seated' && this.seating.seat?.id === SEATING.mySeat;
  }

  /** Looking down at the desk compartment (seated). */
  private get lookingAtCompartment() {
    return this.player.pitch < MANGA.lookPitch && Math.abs(Math.atan2(Math.sin(this.player.yaw), Math.cos(this.player.yaw))) < 0.6;
  }

  /** Enter: start a round of the mini-game (seated on the own seat), or play again after the result. */
  sneakStart() {
    if (!this.locked || !this.sneak || !this.atMySeat) return;
    if (this.sneak.start()) this.notifySneak(true);
  }

  /** X / “退出” on the result card: back to the normal seat (the start prompt) */
  sneakExit() {
    if (this.sneak?.dismiss()) this.notifySneak(true);
  }

  private notifySneak(force = false) {
    const s = this.sneak?.state;
    if (!s) return;
    const view = { ...s, timeLeft: Math.ceil(s.timeLeft), readSeconds: Math.floor(s.readSeconds) };
    const key = JSON.stringify(view);
    if (!force && key === this.sneakKey) return;
    this.sneakKey = key;
    this.cb.onSneak?.(view);
  }

  /** Q: take the comic out of the compartment (looking at it), or put it away quickly. */
  /**
   * 第三十七轮：Q —— 短按（松开时）：拿出 / 放下到桌面 / 从桌面拿起；长按 MANGA.holdToHide 秒（按住时触发）：藏进桌洞。
   * 一次按键只做一件事：长按触发后，松开不再做短按的动作；短按要等松开才执行，所以长按不会先触发短按。
   */
  private qHold: { t: number; fired: boolean } | null = null;
  mangaKeyDown() {
    if (!this.locked || !this.manga || !this.atMySeat) return;
    this.qHold = { t: 0, fired: false };
  }
  mangaKeyUp() {
    const h = this.qHold;
    this.qHold = null;
    if (!h || h.fired || !this.locked || !this.manga || !this.atMySeat) return;
    this.mangaTap();
  }
  /** the short-press action (also the on-screen button) */
  mangaKey() {
    this.mangaTap();
  }
  private mangaTap() {
    const m = this.manga;
    if (!this.locked || !m || !this.atMySeat) return;
    if (m.state === 'stowed') {
      if (this.lookingAtCompartment) {
        if (this.sneak?.dismiss()) this.notifySneak(true); // reading again closes the result card
        m.takeOut();
      }
    } else if (m.state === 'reading' || m.state === 'turning') m.putDown();
    else if (m.state === 'down') {
      if (this.sneak?.dismiss()) this.notifySneak(true);
      m.pickUp();
    }
    this.updateSeatPrompt();
  }
  /** long press (or its on-screen button): hide it in the desk */
  mangaHide() {
    const m = this.manga;
    if (!this.locked || !m || !this.atMySeat || m.state === 'stowed') return;
    m.hide();
    this.updateSeatPrompt();
  }
  private updateQHold(dt: number) {
    const h = this.qHold;
    if (!h) return;
    h.t += dt;
    if (!h.fired && h.t >= MANGA.holdToHide) {
      h.fired = true;
      if (this.manga?.out) this.mangaHide();
    }
  }
  /** 0..1 progress of a long press to show (null: nothing to show) */
  private get qHoldProgress() {
    const h = this.qHold;
    if (!h || h.fired || h.t < MANGA.holdShowAfter || !this.manga?.out) return null;
    return Math.min(1, h.t / MANGA.holdToHide);
  }

  /** A / ← and D / →: turn toward that side of the book (the reading direction decides which is "next"). */
  mangaTurn(side: 1 | -1) {
    if (!this.locked || !this.atMySeat || !this.manga) return;
    this.manga.side(side);
    this.updateSeatPrompt();
  }

  /** R: reading mode (the book comes up in front of the eyes) on / off. */
  mangaCloseUp() {
    if (!this.locked || !this.atMySeat || !this.manga) return;
    this.manga.toggleCloseUp(this.player);
    this.updateSeatPrompt();
  }

  mangaZoom(f: number) {
    if (!this.locked || !this.manga) return;
    this.manga.zoomBy(f);
    this.updateSeatPrompt();
  }

  private onWheel = (e: WheelEvent) => {
    if (!this.locked || !this.manga?.closeUp) return;
    e.preventDefault();
    this.mangaZoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
  };

  /** E for the seat: sit down on the stool looked at, or get up. Ignored during the motion itself. */
  seatKey() {
    if (!this.locked) return;
    const st = this.seating;
    // getting up ends a round of the mini-game
    if (st.state === 'seated' && this.sneak?.active) this.sneak.stop();
    // getting up also closes the result card
    if (st.state === 'seated' && this.sneak) {
      this.sneak.dismiss();
      this.notifySneak(true);
    }
    // getting up with the comic out: put it away first, then stand
    if (st.state === 'seated' && this.manga?.out) {
      this.manga.putAway(() => {
        st.tryStand();
        this.updateSeatPrompt();
      });
    } else if (st.state === 'seated') st.tryStand();
    else if (st.state === 'free' && !this.action) st.trySit();
    this.updateSeatPrompt();
  }

  private updateSeatPrompt() {
    let pr: SeatPrompt = null;
    this.seating.hideMarkUnless(this.locked && !this.uiModal && !this.seating.busy && !this.action && !this.nearCabinet && !this.nearSwitches && !this.nearBoard && !this.nearWindow);
    if (this.locked && !this.uiModal) {
      if (this.seating.busy) {
        pr = this.seating.busyPrompt;
        const m = this.manga;
        if (pr?.mode === 'stand' && m && this.atMySeat) {
          if (m.state === 'stowed') pr = this.lookingAtCompartment ? { mode: 'stand', manga: 'take', book: m.info } : pr;
          else
            pr = {
              mode: 'stand',
              manga: m.state === 'down' ? 'down' : m.busy && m.state !== 'turning' ? 'moving' : m.closeTarget === 1 ? 'close' : 'read',
              book: m.info,
              hold: this.qHoldProgress,
            };
          pr = { ...pr, mySeat: true };
        }
      }
      else if (!this.action && !this.nearCabinet && !this.nearSwitches && !this.nearBoard && !this.nearWindow) pr = this.seating.updateFree(1 / 60);
    }
    const key = JSON.stringify(pr);
    if (key !== this.seatPrompt) {
      this.seatPrompt = key;
      this.cb.onSeat?.(pr);
    }
  }

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'KeyQ') this.mangaKeyUp();
    this.player.keyUp(e.code);
  };

  private onBlur = () => this.player.clearKeys();

  dispose() {
    this.disposed = true;
    this.ambience.dispose();
    window.clearInterval(this.gaokaoTimer);
    document.removeEventListener('visibilitychange', this.refreshGaokao);
    window.removeEventListener('focus', this.refreshGaokao);
    window.removeEventListener('pageshow', this.refreshGaokao);
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    document.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('pointerdown', this.onAnyPointer, true);
    window.removeEventListener('pointermove', this.onAnyPointer, true);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.timer.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.composer.dispose();
    this.aoPass.dispose();
    this.probe?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
