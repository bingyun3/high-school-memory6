import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Turns a detailed model (a Group of many meshes, possibly multi-material) into one merged geometry
 * per material, so N copies of the model cost one InstancedMesh (= one draw call) per material
 * instead of N x (number of parts).
 */
export function bakeByMaterial(root: THREE.Object3D): Map<THREE.Material, THREE.BufferGeometry> {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const push = (mat: THREE.Material, geo: THREE.BufferGeometry) => {
    const list = buckets.get(mat) ?? [];
    list.push(geo);
    buckets.set(mat, list);
  };

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    // geometry in the root's local space, non-indexed so every part can be merged together
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geo.applyMatrix4(m);
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));

    if (Array.isArray(mesh.material)) {
      // split by geometry groups (e.g. ExtrudeGeometry: caps / sides)
      const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.attributes.position.count, materialIndex: 0 }];
      for (const grp of groups) {
        const mat = mesh.material[grp.materialIndex ?? 0];
        if (!mat) continue;
        push(mat, sliceVertices(geo, grp.start, grp.count));
      }
    } else {
      geo.clearGroups();
      push(mesh.material, geo);
    }
  });

  const out = new Map<THREE.Material, THREE.BufferGeometry>();
  for (const [mat, list] of buckets) {
    const merged = mergeGeometries(list, false);
    if (merged) out.set(mat, merged);
    for (const g of list) g.dispose();
  }
  return out;
}

function sliceVertices(geo: THREE.BufferGeometry, start: number, count: number) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const attr = geo.attributes[name] as THREE.BufferAttribute;
    const size = attr.itemSize;
    out.setAttribute(name, new THREE.Float32BufferAttribute((attr.array as Float32Array).slice(start * size, (start + count) * size), size));
  }
  return out;
}

/** One InstancedMesh per material for the given placements. */
export function instanceModel(baked: Map<THREE.Material, THREE.BufferGeometry>, matrices: THREE.Matrix4[], parent: THREE.Object3D, name: string) {
  const meshes: THREE.InstancedMesh[] = [];
  for (const [mat, geo] of baked) {
    const im = new THREE.InstancedMesh(geo, mat, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    im.computeBoundingBox();
    im.name = name;
    parent.add(im);
    meshes.push(im);
  }
  return meshes;
}
