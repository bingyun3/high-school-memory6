import * as THREE from 'three';

export function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material | THREE.Material[],
  x: number,
  y: number,
  z: number,
  parent?: THREE.Object3D,
  shadows: { cast?: boolean; receive?: boolean } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = shadows.cast ?? true;
  m.receiveShadow = shadows.receive ?? true;
  parent?.add(m);
  return m;
}

/** A textured plane facing +Z by default. */
export function plane(w: number, h: number, mat: THREE.Material, parent?: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.receiveShadow = true;
  parent?.add(m);
  return m;
}

/**
 * Collects many copies of a part (geometry + material) and turns them into one InstancedMesh.
 * This keeps 63 desks + chairs + thousands of books to a few dozen draw calls.
 */
export class InstanceBatch {
  private matrices: THREE.Matrix4[] = [];
  private colors: THREE.Color[] = [];

  constructor(
    private geo: THREE.BufferGeometry,
    private mat: THREE.Material,
    private opts: { cast?: boolean; receive?: boolean } = {},
  ) {}

  add(m: THREE.Matrix4, color?: THREE.Color) {
    this.matrices.push(m.clone());
    if (color) this.colors.push(color.clone());
  }

  get count() {
    return this.matrices.length;
  }

  build(parent: THREE.Object3D): THREE.InstancedMesh | null {
    if (!this.matrices.length) return null;
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    if (this.colors.length === this.matrices.length) this.colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = this.opts.cast ?? true;
    mesh.receiveShadow = this.opts.receive ?? true;
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
    parent.add(mesh);
    return mesh;
  }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export function trs(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return _m.clone().compose(_p, _q, _s);
}

/** A part = unit box scaled to (w,h,d) and placed at (x,y,z) in parent-local space. */
export function part(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  return trs(x, y, z, rx, ry, rz, w, h, d);
}

export const unitBox = new THREE.BoxGeometry(1, 1, 1);

/**
 * Replace a box geometry's UVs with world-space planar UVs so tiled textures keep their
 * real size (tile grout lines line up across separate wall pieces).
 * `origin` is where the geometry sits in world space (the mesh position; no rotation allowed).
 */
export function worldUV(geo: THREE.BufferGeometry, origin: THREE.Vector3, period: [number, number]) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + origin.x;
    const y = pos.getY(i) + origin.y;
    const z = pos.getZ(i) + origin.z;
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      u = z;
      v = y;
    } else if (ay >= az) {
      u = x;
      v = z;
    } else {
      u = x;
      v = y;
    }
    uv.setXY(i, u / period[0], v / period[1]);
  }
  uv.needsUpdate = true;
  return geo;
}

/** Axis-aligned box whose min/max corners are given, with world-space UVs. */
export function boxFromTo(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  mat: THREE.Material,
  parent: THREE.Object3D,
  period: [number, number] | null = null,
  shadows: { cast?: boolean; receive?: boolean } = {},
) {
  const w = Math.abs(x1 - x0);
  const h = Math.abs(y1 - y0);
  const d = Math.abs(z1 - z0);
  const center = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const geo = new THREE.BoxGeometry(w, h, d);
  if (period) worldUV(geo, center, period);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(center);
  m.castShadow = shadows.cast ?? true;
  m.receiveShadow = shadows.receive ?? true;
  parent.add(m);
  return m;
}
