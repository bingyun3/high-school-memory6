import * as THREE from 'three';

export interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** vertical extent (absolute heights); defaults: from the floor up without limit */
  minY?: number;
  maxY?: number;
  /** what the box stands for (e.g. 'deskGroup': a whole row of desks and stools, coarse) */
  tag?: string;
}

export interface StepArea extends Box2 {
  height: number;
}

/** 2D (top-down) collision world: player is a circle, obstacles are axis-aligned rectangles. */
export class CollisionWorld {
  readonly boxes: Box2[] = [];
  readonly steps: StepArea[] = [];

  constructor(public bounds: Box2) {}

  addBox(cx: number, cz: number, w: number, d: number, minY = -Infinity, maxY = Infinity) {
    const b: Box2 = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY, maxY };
    this.boxes.push(b);
    return b;
  }

  removeBox(b: Box2) {
    const i = this.boxes.indexOf(b);
    if (i >= 0) this.boxes.splice(i, 1);
  }

  /**
   * Headroom check: is something *overhead* — an obstacle whose underside is above `y0` (the crouched
   * head) and below `y1` (a standing head) — over a circle at (x, z)? Full-height obstacles the player
   * is merely touching (walls, desks) do not count.
   */
  blocked(x: number, z: number, r: number, y0: number, y1: number) {
    const rr = r - 0.01;
    for (const b of this.boxes) {
      const lo = b.minY ?? -Infinity;
      if (lo < y0 - 0.05 || lo >= y1) continue;
      const qx = Math.min(Math.max(x, b.minX), b.maxX);
      const qz = Math.min(Math.max(z, b.minZ), b.maxZ);
      if ((x - qx) ** 2 + (z - qz) ** 2 < rr * rr) return true;
    }
    return false;
  }

  /** 第二十八轮: would a circle of radius r at (x, z), spanning heights y0..y1, touch an obstacle or a wall? */
  overlaps(x: number, z: number, r: number, y0 = -Infinity, y1 = Infinity) {
    const B = this.bounds;
    if (x < B.minX + r || x > B.maxX - r || z < B.minZ + r || z > B.maxZ - r) return true;
    for (const b of this.boxes) {
      if ((b.maxY ?? Infinity) <= y0 || (b.minY ?? -Infinity) >= y1) continue;
      const qx = Math.min(Math.max(x, b.minX), b.maxX);
      const qz = Math.min(Math.max(z, b.minZ), b.maxZ);
      if ((x - qx) ** 2 + (z - qz) ** 2 < r * r) return true;
    }
    return false;
  }

  /** Is the straight segment a→b clear for a circle of radius r (sampled every 4 cm)? */
  segmentClear(ax: number, az: number, bx: number, bz: number, r: number, y0 = -Infinity, y1 = Infinity) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.04));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (this.overlaps(ax + (bx - ax) * t, az + (bz - az) * t, r, y0, y1)) return false;
    }
    return true;
  }

  addStep(minX: number, maxX: number, minZ: number, maxZ: number, height: number) {
    this.steps.push({ minX, maxX, minZ, maxZ, height });
  }

  groundAt(x: number, z: number): number {
    let h = 0;
    for (const s of this.steps) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) h = Math.max(h, s.height);
    }
    return h;
  }

  /** Push a circle of radius r at pos (x,z) out of every obstacle. Sliding falls out naturally. */
  resolve(pos: THREE.Vector3, r: number, y0 = -Infinity, y1 = Infinity) {
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const b of this.boxes) {
        // only obstacles within the body's height band block (a crouching player fits under overhangs)
        if ((b.maxY ?? Infinity) <= y0 || (b.minY ?? -Infinity) >= y1) continue;
        const qx = Math.min(Math.max(pos.x, b.minX), b.maxX);
        const qz = Math.min(Math.max(pos.z, b.minZ), b.maxZ);
        const dx = pos.x - qx;
        const dz = pos.z - qz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        moved = true;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const push = (r - d) / d;
          pos.x += dx * push;
          pos.z += dz * push;
        } else {
          // centre is inside the box: leave along the shallowest axis
          const left = pos.x - b.minX;
          const right = b.maxX - pos.x;
          const back = pos.z - b.minZ;
          const front = b.maxZ - pos.z;
          const m = Math.min(left, right, back, front);
          if (m === left) pos.x = b.minX - r;
          else if (m === right) pos.x = b.maxX + r;
          else if (m === back) pos.z = b.minZ - r;
          else pos.z = b.maxZ + r;
        }
      }
      // room walls
      const B = this.bounds;
      pos.x = Math.min(Math.max(pos.x, B.minX + r), B.maxX - r);
      pos.z = Math.min(Math.max(pos.z, B.minZ + r), B.maxZ - r);
      if (!moved) break;
    }
  }
}
