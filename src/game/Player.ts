import * as THREE from 'three';
import { PLAYER } from './config';
import type { CollisionWorld } from './collision';

/** First-person controller: WASD/arrow movement, Shift sprint, Space jump, mouse look, circle-vs-box collision. */
export class Player {
  readonly position = new THREE.Vector3(); // feet position (x,z used for collision)
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  private keys = new Set<string>();
  /** 第四十二轮：触屏摇杆（x 右、y 前，长度 0..1，模拟量）和按住的“蹲下”按钮 */
  private stick = { x: 0, y: 0 };
  private crouchToggle = false;
  private groundY = 0; // smoothed floor height under the player (platform step)
  private feetY = 0; // actual feet height (above groundY while jumping)
  private vy = 0;
  private grounded = true;
  private jumpQueued = false;
  private landDip = 0; // small camera dip when landing
  private bobPhase = 0;
  private bobAmount = 0;
  private baseFov: number;
  /** 0 = standing … 1 = fully crouched (smoothed) */
  crouch = 0;
  /** scripted actions (curtain pull) need the player standing */
  forceStand = false;
  /** 第二十八轮：seated — head turn is limited around `yawCenter` (rad); null = free look */
  lookLimits: { yawCenter: number; yawRange: number; pitchMin: number; pitchMax: number } | null = null;

  constructor(private camera: THREE.PerspectiveCamera, private world: CollisionWorld) {
    this.baseFov = camera.fov;
  }

  spawn(x: number, z: number, yaw = 0) {
    this.position.set(x, 0, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = -0.05;
    this.groundY = this.world.groundAt(x, z);
    this.feetY = this.groundY;
    this.vy = 0;
    this.grounded = true;
    this.jumpQueued = false;
    this.landDip = 0;
    this.applyCamera();
  }

  /** Place the player directly (used by scripted interactions); clears movement. */
  setPose(x: number, z: number, yaw: number, pitch: number) {
    this.position.x = x;
    this.position.z = z;
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0, 0);
    this.bobAmount = 0;
    this.groundY = this.world.groundAt(x, z);
    this.feetY = this.groundY;
    this.vy = 0;
    this.grounded = true;
    this.applyCamera();
  }

  keyDown(code: string) {
    // a fresh Space press (not key auto-repeat) requests a jump
    if (code === 'Space' && !this.keys.has('Space')) this.jumpQueued = true;
    this.keys.add(code);
  }
  keyUp(code: string) {
    this.keys.delete(code);
  }
  /** drop every held input (keys, touch stick, crouch toggle): pausing, switching the input method */
  clearKeys() {
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
    this.crouchToggle = false;
    this.jumpQueued = false;
  }
  /** touch joystick: x = right, y = forward, each −1..1 (length ≤ 1 sets the speed) */
  setStick(x: number, y: number) {
    const l = Math.hypot(x, y);
    const k = l > 1 ? 1 / l : 1;
    this.stick.x = x * k;
    this.stick.y = y * k;
  }
  /** touch jump button (same as a fresh Space press) */
  jump() {
    this.jumpQueued = true;
  }
  /** touch crouch button: held = crouch, released = stand up (like holding C) */
  setCrouchHeld(on: boolean) {
    this.crouchToggle = on;
  }
  get crouchToggled() {
    return this.crouchToggle;
  }

  look(dx: number, dy: number) {
    this.yaw -= dx * PLAYER.mouseSensitivity;
    this.pitch -= dy * PLAYER.mouseSensitivity;
    const lim = Math.PI / 2 - 0.05;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    const L = this.lookLimits;
    if (L) {
      let d = this.yaw - L.yawCenter;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw = L.yawCenter + Math.max(-L.yawRange, Math.min(L.yawRange, d));
      this.pitch = Math.max(L.pitchMin, Math.min(L.pitchMax, this.pitch));
    }
  }

  /** Scripted pose (sitting down / getting up): the camera only, the feet stay where they are. */
  setCameraPose(x: number, y: number, z: number, yaw: number, pitch: number) {
    this.yaw = yaw;
    this.pitch = pitch;
    this.camera.position.set(x, y, z);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  /** Stop all motion (sitting down): no velocity, no queued jump, no bob, standing body. */
  halt() {
    this.velocity.set(0, 0, 0);
    this.jumpQueued = false;
    this.bobAmount = 0;
    this.landDip = 0;
    this.crouch = 0;
    this.crouchToggle = false; // sitting down ends a touch "crouch" too
  }

  /** Ease the field of view back to normal (a sprint kick must not stay while seated). */
  settleFov(dt: number) {
    if (Math.abs(this.camera.fov - this.baseFov) < 1e-3) return;
    this.camera.fov += (this.baseFov - this.camera.fov) * Math.min(1, dt * 6);
    this.camera.updateProjectionMatrix();
  }

  /** Eye height the player would have standing at (x, z). */
  standingEyeAt(x: number, z: number) {
    return this.world.groundAt(x, z) + PLAYER.eyeHeight;
  }

  get isSprinting() {
    return (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.crouch < 0.05 && !this.keys.has('KeyC');
  }

  get crouchHeld() {
    return (this.keys.has('KeyC') || this.crouchToggle) && !this.forceStand;
  }

  /** Is there room above the head to stand up here? */
  canStand() {
    return !this.world.blocked(this.position.x, this.position.z, PLAYER.radius, this.feetY + PLAYER.crouchHeight - 0.02, this.feetY + PLAYER.standHeight);
  }

  /** Body height for collision right now. */
  get bodyHeight() {
    return PLAYER.standHeight + (PLAYER.crouchHeight - PLAYER.standHeight) * this.crouch;
  }
  get eyeHeight() {
    return PLAYER.eyeHeight + (PLAYER.crouchEyeHeight - PLAYER.eyeHeight) * this.crouch;
  }
  /** Crouching or held down because there is no headroom. */
  get isCrouching() {
    return this.crouch > 0.5;
  }

  /** Advance crouch / stand-up (also used while a scripted action drives the pose). */
  updateCrouch(dt: number) {
    // hold C to crouch; on release stand only when nothing is above the head
    const want = this.crouchHeld || (this.crouch > 0.01 && !this.canStand()) ? 1 : 0;
    this.crouch += (want - this.crouch) * (1 - Math.exp(-PLAYER.crouchRate * dt));
    if (Math.abs(want - this.crouch) < 1e-4) this.crouch = want;
  }

  update(dt: number) {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // forward = (-sin, -cos), right = (cos, -sin)
    let wx = -sin * f + cos * s;
    let wz = -cos * f - sin * s;
    let len = Math.hypot(wx, wz);
    if (len > 0) {
      wx /= len;
      wz /= len;
    }
    // touch stick (analogue): its length sets the speed; keys win when both are used
    let scale = 1;
    const st = Math.hypot(this.stick.x, this.stick.y);
    if (len === 0 && st > 0.08) {
      wx = (-sin * this.stick.y + cos * this.stick.x) / st;
      wz = (-cos * this.stick.y - sin * this.stick.x) / st;
      len = 1;
      scale = Math.min(1, (st - 0.08) / 0.82);
    }
    this.updateCrouch(dt);
    const sprint = this.isSprinting && f > 0;
    const speed = (sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed) * (1 + (PLAYER.crouchSpeedFactor - 1) * this.crouch) * scale;
    const accel = (len > 0 ? 10 : 12) * (this.grounded ? 1 : PLAYER.airControl);
    const a = 1 - Math.exp(-accel * dt);
    this.velocity.x += (wx * speed - this.velocity.x) * a;
    this.velocity.z += (wz * speed - this.velocity.z) * a;

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    const bx = this.position.x;
    const bz = this.position.z;
    this.world.resolve(this.position, PLAYER.radius, this.feetY + PLAYER.stepAllowance, this.feetY + this.bodyHeight);
    // kill velocity that went into a wall so we slide instead of sticking
    if (dt > 0) {
      if (Math.abs(this.position.x - bx) > 1e-6) this.velocity.x *= 0.5;
      if (Math.abs(this.position.z - bz) > 1e-6) this.velocity.z *= 0.5;
    }

    // floor height under the player (the teacher platform is a 0.2 m step)
    const target = this.world.groundAt(this.position.x, this.position.z);
    if (this.grounded) {
      this.groundY += (target - this.groundY) * Math.min(1, dt * 14); // step up/down smoothly
      this.feetY = this.groundY;
      if (this.jumpQueued && this.crouch < 0.2) {
        this.vy = PLAYER.jumpSpeed;
        this.grounded = false;
      }
    }
    this.jumpQueued = false;
    if (!this.grounded) {
      this.vy -= PLAYER.gravity * dt;
      this.feetY += this.vy * dt;
      if (this.feetY <= target && this.vy <= 0) {
        // landing: a small dip proportional to the fall speed
        this.landDip = Math.min(0.06, -this.vy * 0.012);
        this.feetY = target;
        this.groundY = target;
        this.vy = 0;
        this.grounded = true;
      }
    }
    this.landDip += (0 - this.landDip) * Math.min(1, dt * 10);

    // head bob (only while walking on the ground)
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    this.bobPhase += dt * hs * 4.2;
    const bobTarget = this.grounded ? Math.min(hs / PLAYER.walkSpeed, 1.6) * (1 - 0.45 * this.crouch) : 0;
    this.bobAmount += (bobTarget - this.bobAmount) * Math.min(1, dt * 8);

    // sprint FOV kick
    const fovTarget = this.baseFov + (sprint && hs > 3 ? 6 : 0);
    this.camera.fov += (fovTarget - this.camera.fov) * Math.min(1, dt * 6);
    this.camera.updateProjectionMatrix();

    this.applyCamera();
  }

  private applyCamera() {
    const bobY = Math.sin(this.bobPhase * 2) * 0.022 * this.bobAmount;
    const bobX = Math.cos(this.bobPhase) * 0.012 * this.bobAmount;
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    this.camera.position.set(
      this.position.x + rx * bobX,
      this.feetY + this.eyeHeight + bobY - this.landDip,
      this.position.z + rz * bobX,
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  /** Height of the feet above the floor below (0 when standing). */
  get airHeight() {
    return this.feetY - this.world.groundAt(this.position.x, this.position.z);
  }
  get isGrounded() {
    return this.grounded;
  }
}
