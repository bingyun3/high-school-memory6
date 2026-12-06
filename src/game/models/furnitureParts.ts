import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RUBBERWOOD_CELLS, fingerJointWood, paintedSteel, rubberwoodPanels, woodEdge } from './furnitureTextures';

/** Rounded rectangle centred on the origin. */
export function roundedRect(w: number, h: number, r: number, path: THREE.Path = new THREE.Shape()) {
  const x = -w / 2;
  const y = -h / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r);
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h);
  path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
  return path;
}

/** Stadium-shaped slot (pen groove) as a hole path, centred at (cx, cy). */
export function slotHole(cx: number, cy: number, len: number, width: number) {
  const p = new THREE.Path();
  const r = width / 2;
  const a = cx - len / 2 + r;
  const b = cx + len / 2 - r;
  p.moveTo(a, cy - r);
  p.lineTo(b, cy - r);
  p.absarc(b, cy, r, -Math.PI / 2, Math.PI / 2, false);
  p.lineTo(a, cy + r);
  p.absarc(a, cy, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  return p;
}

export function circleHole(cx: number, cy: number, r: number) {
  const p = new THREE.Path();
  p.absarc(cx, cy, r, 0, Math.PI * 2, true);
  return p;
}

/**
 * Extrude a shape drawn in the (X, Z) plan view into a horizontal slab.
 * The shape's x maps to world X, the shape's y maps to world -Z (so +y in the drawing points
 * away from the viewer / toward the board). `y0` is the bottom of the extrusion.
 */
export function horizontalSlab(shape: THREE.Shape, depth: number, y0: number, bevel?: { size: number; thickness: number; segments: number }) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    curveSegments: 6,
    bevelEnabled: !!bevel,
    bevelSize: bevel?.size ?? 0,
    bevelThickness: bevel?.thickness ?? 0,
    bevelSegments: bevel?.segments ?? 1,
  });
  geo.rotateX(-Math.PI / 2); // shape y -> -z, extrusion z -> +y
  geo.translate(0, y0 + (bevel?.thickness ?? 0), 0);
  return geo;
}

/**
 * Extrude a shape drawn in the side view (shape x = world Z, shape y = world Y) into a thin plate
 * lying in the YZ plane, `t` thick, whose outer face is at world x = `x` and which grows toward
 * the inside (direction `inward`: +1 grows toward +X, -1 toward -X).
 */
export function sidePlate(shape: THREE.Shape, t: number, x: number, inward: 1 | -1) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 6 });
  geo.rotateY(-Math.PI / 2); // shape x -> world z, extrusion -> world -x
  geo.translate(x + (inward > 0 ? t : 0), 0, 0);
  return geo;
}

/** Hex bolt head + washer facing along +X or -X. */
export function hexBolt(mat: THREE.Material, x: number, y: number, z: number, facing: 1 | -1, size = 0.0065) {
  const g = new THREE.Group();
  const washer = new THREE.Mesh(new THREE.CylinderGeometry(size * 1.55, size * 1.55, 0.0012, 10), mat);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(size, size, size * 0.65, 6), mat);
  washer.position.y = 0.0006;
  head.position.y = 0.0012 + size * 0.325;
  g.add(washer, head);
  g.rotation.z = -facing * (Math.PI / 2); // cylinder axis (Y) -> ±X
  g.position.set(x, y, z);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** Rectangular steel tube between two points (axis along the segment), cross-section w x h. */
export function tubeBetween(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, mat: THREE.Material, radius = 0.003) {
  const len = a.distanceTo(b);
  const geo = new RoundedBoxGeometry(w, len, h, radius > 0.004 ? 3 : 1, radius); // a few more segments only for round-cornered tubes
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Plastic foot cap (塑料脚套) on the end of a foot tube that runs along Z. */
export function footCap(mat: THREE.Material, x: number, z: number, dirZ: 1 | -1, w: number, h: number) {
  const len = 0.05;
  const geo = new RoundedBoxGeometry(w + 0.008, h + 0.008, len, 2, 0.007);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, (h + 0.008) / 2, z + dirZ * (len / 2 - 0.012));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Shared materials for the furniture samples. */
export function createFurnitureMaterials() {
  const topWood = fingerJointWood(0.62, 0.46, 7);
  const seatWood = fingerJointWood(0.36, 0.28, 21);
  const edge = woodEdge();
  const steel = paintedSteel(0, 11);
  const rusty = paintedSteel(1.2, 29);
  for (const tex of [rusty.map, rusty.roughnessMap]) tex.repeat.set(3, 3);

  const lacquer = (t: { map: THREE.Texture; roughnessMap: THREE.Texture }) =>
    new THREE.MeshPhysicalMaterial({
      map: t.map,
      roughnessMap: t.roughnessMap,
      roughness: 0.62, // multiplied by the roughness map: the wood itself stays fairly matte
      metalness: 0,
      color: new THREE.Color('#e9dfd6'), // desaturate the honey wood: under warm sun + bounce it otherwise reads orange
      clearcoat: 0.28, // thin clear lacquer: soft highlights in the sun, grain still visible
      clearcoatRoughness: 0.3,
      specularIntensity: 0.2, // 第二十一轮：gloss comes from the clearcoat only (see createLacquerTop)
    });

  return {
    deskTop: lacquer(topWood),
    seatTop: lacquer(seatWood),
    woodEdge: new THREE.MeshPhysicalMaterial({ map: edge, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.18 }), // rounded edges catch a crisp highlight
    steel: new THREE.MeshStandardMaterial({ map: steel.map, roughnessMap: steel.roughnessMap, roughness: 1.0, metalness: 0.12 }), // powder-coated paint: restrained sheen
    rustySteel: new THREE.MeshStandardMaterial({ map: rusty.map, roughnessMap: rusty.roughnessMap, roughness: 1.0, metalness: 0.1 }),
    // (the rust texture is scaled up below so the patches read as large blotches, like the photos)
    darkSteel: new THREE.MeshStandardMaterial({ color: '#3c4044', roughness: 0.6, metalness: 0.15 }),
    boltSteel: new THREE.MeshStandardMaterial({ color: '#c4c8cc', roughness: 0.35, metalness: 0.9 }),
    blueCap: new THREE.MeshStandardMaterial({ color: '#1d4fd6', roughness: 0.38, metalness: 0 }),
    lilacCap: new THREE.MeshStandardMaterial({ color: '#c8b6dc', roughness: 0.42, metalness: 0 }),
    textures: { topWood, seatWood },
  };
}

export type FurnitureMaterials = ReturnType<typeof createFurnitureMaterials>;

/**
 * 第二十轮桌面木纹（先做样品）：照片校正过的橡胶木 + 透明清漆。
 * 一张贴图里有 6 张不同的桌面，每个实例通过 `aWoodCell`（InstancedBufferAttribute，vec2）偏移 UV 取其中一格。
 * 清漆：照片里桌面能清楚映出灯管 → clearcoat 较强、很光滑；木头本身略哑。
 */
export function createLacquerTop(sizeX: number, sizeY: number) {
  const t = rubberwoodPanels(sizeX, sizeY);
  const { cols, rows } = RUBBERWOOD_CELLS;
  for (const tex of [t.map, t.roughnessMap]) {
    // shape UVs are metres centred on the panel: map the panel onto one cell (cell 0,0)
    tex.repeat.set(1 / (sizeX * cols), 1 / (sizeY * rows));
    tex.offset.set(0.5 / cols, 0.5 / rows);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  const top = new THREE.MeshPhysicalMaterial({
    map: t.map,
    roughnessMap: t.roughnessMap,
    roughness: 0.6,
    metalness: 0,
    // 第二十一轮：0.75 / 0.09 → 0.5 / 0.16。原来像一层镜面：斜看时把整片明亮的窗户映进来，阳光下的桌面
    // 读成近白色、看不到木纹（实测 240,219,198）。照片里清漆能映出灯管但高光是柔的。
    clearcoat: 0.5,
    clearcoatRoughness: 0.16,
    // the wood under the lacquer reflects only at the wood–lacquer interface (very small index step):
    // the visible gloss is the clearcoat's alone. Full base specular made the sunlit top glare white when
    // looking toward the window (measured 239,219,200 → 235,205,174 with this, grain visible again)
    specularIntensity: 0.2,
  });
  top.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWoodCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_INSTANCING
          #ifdef USE_MAP
            vMapUv += aWoodCell;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv += aWoodCell;
          #endif
        #endif`,
      );
  };
  top.customProgramCacheKey = () => 'woodcell';
  // rounded edges: a slightly deeper amber band that catches a crisp highlight
  const edge = new THREE.MeshPhysicalMaterial({ map: woodEdge(5), color: '#f2e2cc', roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.08 });
  return { top, edge, cells: cols * rows, cellOffset: (i: number) => [(i % cols) / cols, Math.floor(i / cols) / rows] as [number, number] };
}

/** Map ExtrudeGeometry cap UVs (which are shape coordinates in metres) onto a texture covering sizeX x sizeY metres. */
export function fitWoodTexture(tex: THREE.Texture, sizeX: number, sizeY: number) {
  tex.repeat.set(1 / sizeX, 1 / sizeY);
  tex.offset.set(0.5, 0.5);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
}
