import * as THREE from 'three';
import { CURTAINS, OUTER_WINDOWS, ROOM } from '../config';
import { boxFromTo } from '../helpers';
import type { Materials } from '../materials';
import { createCurtainMaterial, createCurtainMorphGeometry } from '../models/curtainModel';

/**
 * One drawable curtain panel (t: 0 = gathered open, 1 = spread closed).
 * The shape is the open geometry blended toward the closed one per row, so the hem can lag behind the
 * top while the panel moves, plus a local deformation where a hand holds it (the cloth gathers toward
 * the grip point and is drawn out toward the hand). Updated on the CPU (≈10 k vertices) only while it
 * changes, with normals recomputed so the gathered folds are lit correctly.
 */
export interface CurtainPanel {
  side: 0 | 1;
  t: number;
  setT(t: number): void;
  /** World position of the moving (inner) edge on the cloth surface at height y. */
  edge(y: number, out?: THREE.Vector3): THREE.Vector3;
  /** Same, but for a given t and without any hand deformation (what a hand should aim at). */
  restEdge(y: number, t: number, out?: THREE.Vector3): THREE.Vector3;
  /** Hand hold: world point (or null) and how firmly it is held (0..1). */
  setGrip(point: THREE.Vector3 | null, amount: number): void;
  /** Capsules (world segment + radius) the cloth must stay out of, e.g. the forearm and cuff; [] = none. */
  setPushers(caps: { a: THREE.Vector3; b: THREE.Vector3; r: number }[]): void;
  /** World z range the panel currently covers along the wall (for the indirect-light proxies). */
  span(): { z0: number; z1: number };
  /** How far the hem trails the top, in t units (signed). */
  setLag(lag: number): void;
  /**
   * World footprint of the hanging cloth at closedness t (no hand deformation): x0/x1 across the room
   * (x1 = how far the deepest fold reaches into the room), z0/z1 along the wall.
   */
  footprint(t?: number): { x0: number; x1: number; z0: number; z1: number };
  update(): void;
}

/** One window's pair of curtains. side 0 = front panel (−Z half), 1 = back panel (+Z half). */
export interface CurtainWindow {
  index: number;
  centerZ: number;
  panels: [CurtainPanel, CurtainPanel];
  /** Closedness used for the UI: the front panel (the one pulled by the right hand). */
  readonly t: number;
  setT(t: number): void;
}

/** Long grey-beige curtains: two drawable panels and a rod with end brackets per window. */
export function buildCurtains(scene: THREE.Object3D, M: Materials): CurtainWindow[] {
  const g = new THREE.Group();
  g.name = 'curtains';
  scene.add(g);
  const C = CURTAINS;
  const W = OUTER_WINDOWS;
  const mat = createCurtainMaterial();
  const hookMat = new THREE.MeshStandardMaterial({ color: '#8f9296', roughness: 0.4, metalness: 0.6 });
  const hookGeo = new THREE.SphereGeometry(0.008, 8, 6);
  const height = C.rodY - 0.03 - C.hemGap;
  const hangX = ROOM.xMin + C.hangX;
  const rodX = ROOM.xMin + C.rodOffset;
  const windows: CurtainWindow[] = [];
  const SEG_U = 160; // must match createCurtainGeometry
  const SEG_V = 60;

  for (const wi of C.windows) {
    const c = W.centersZ[wi];
    const z0 = c - W.width / 2;
    const z1 = c + W.width / 2;
    const [pf, pb] = C.panels[wi];
    const rodZ0 = z0 - pf.overhang - 0.06;
    const rodZ1 = z1 + pb.overhang + 0.06;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rodZ1 - rodZ0, 12), M.aluminium);
    rod.rotation.x = Math.PI / 2;
    rod.position.set(rodX, C.rodY, (rodZ0 + rodZ1) / 2);
    rod.castShadow = true;
    g.add(rod);
    for (const ez of [rodZ0 + 0.04, rodZ1 - 0.04]) boxFromTo(ROOM.xMin, C.rodY - 0.015, ez - 0.012, rodX + 0.012, C.rodY + 0.012, ez + 0.012, M.aluminium, g);

    const panels = C.panels[wi].map((p, sideIdx): CurtainPanel => {
      const side = sideIdx as 0 | 1;
      const openW = p.overhang + p.cover;
      const closedW = p.overhang + W.width / 2 + C.closedOverlap; // meets the other panel in the middle
      // side 0 hangs at the front edge (−Z) of the opening and spreads toward +Z; side 1 the reverse
      const outer = side === 0 ? z0 - p.overhang : z1 + p.overhang;
      const dir = side === 0 ? 1 : -1;
      const geo = createCurtainMorphGeometry(
        {
          width: openW,
          height,
          fullness: C.fullness * (0.55 / Math.max(0.4, openW)) ** 0.35,
          seed: wi * 17 + side * 5 + 3,
          gatherSide: side === 0 ? -1 : 1, // bunched toward the wall-side edge
        },
        closedW,
        side === 0 ? 'min' : 'max',
      );
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const open = Float32Array.from(posAttr.array as Float32Array);
      const closed = Float32Array.from(geo.morphAttributes.position![0].array as Float32Array);
      geo.morphAttributes = {}; // blended on the CPU instead
      const mesh = new THREE.Mesh(geo, mat);
      // panel local X -> world +Z (rotation + mirror), local +Z -> toward the room (+X)
      mesh.rotation.y = Math.PI / 2;
      mesh.scale.x = -1;
      mesh.position.set(hangX, C.hemGap, outer);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
      mesh.updateMatrixWorld(true);
      const hookCount = Math.round(openW / 0.09) + 2;
      const hooks = new THREE.InstancedMesh(hookGeo, hookMat, hookCount);
      hooks.frustumCulled = false;
      g.add(hooks);
      const edgeCol = side === 0 ? SEG_U : 0;
      const m4 = new THREE.Matrix4();
      const grip = new THREE.Vector3();
      let gripAmt = 0;
      let lag = 0;
      let pushers: { a: THREE.Vector3; b: THREE.Vector3; r: number }[] = [];
      const seg = new THREE.Vector3();
      const q = new THREE.Vector3();
      let dirty = true;

      const panel: CurtainPanel = {
        side,
        t: 0,
        setT(t) {
          const v = THREE.MathUtils.clamp(t, 0, 1);
          if (v !== panel.t) dirty = true;
          panel.t = v;
        },
        setGrip(point, amount) {
          if (point) mesh.worldToLocal(grip.copy(point));
          if (amount !== gripAmt || point) dirty = true;
          gripAmt = amount;
        },
        setPushers(caps) {
          if (caps.length || pushers.length) dirty = true;
          // in the panel's local space (local +Z = toward the room)
          pushers = caps.map((c) => ({ a: mesh.worldToLocal(c.a.clone()), b: mesh.worldToLocal(c.b.clone()), r: c.r }));
        },
        setLag(l) {
          if (l !== lag) dirty = true;
          lag = l;
        },
        edge(y, out = new THREE.Vector3()) {
          // the edge column's vertex nearest to that height (rows run top → bottom)
          const row = THREE.MathUtils.clamp(Math.round((1 - (y - C.hemGap) / height) * SEG_V), 0, SEG_V);
          const i = row * (SEG_U + 1) + edgeCol;
          return mesh.localToWorld(out.fromBufferAttribute(posAttr, i));
        },
        span() {
          const width = THREE.MathUtils.lerp(openW, closedW, panel.t);
          const e = outer + dir * width;
          return { z0: Math.min(outer, e), z1: Math.max(outer, e) };
        },
        restEdge(y, t, out = new THREE.Vector3()) {
          const row = THREE.MathUtils.clamp(Math.round((1 - (y - C.hemGap) / height) * SEG_V), 0, SEG_V);
          const i = (row * (SEG_U + 1) + edgeCol) * 3;
          const k = THREE.MathUtils.clamp(t, 0, 1);
          out.set(open[i] + (closed[i] - open[i]) * k, open[i + 1] + (closed[i + 1] - open[i + 1]) * k, open[i + 2] + (closed[i + 2] - open[i + 2]) * k);
          return mesh.localToWorld(out);
        },
        footprint(t = panel.t) {
          const k = THREE.MathUtils.clamp(t, 0, 1);
          const lo = [Infinity, Infinity, Infinity];
          const hi = [-Infinity, -Infinity, -Infinity];
          for (let i = 0; i < open.length; i += 3)
            for (let c = 0; c < 3; c++) {
              const v = open[i + c] + (closed[i + c] - open[i + c]) * k;
              if (v < lo[c]) lo[c] = v;
              if (v > hi[c]) hi[c] = v;
            }
          // the panel's transform is axis-aligned (a quarter turn + mirror): map the local box's corners
          const pts = [mesh.localToWorld(new THREE.Vector3(lo[0], lo[1], lo[2])), mesh.localToWorld(new THREE.Vector3(hi[0], hi[1], hi[2]))];
          return {
            x0: Math.min(pts[0].x, pts[1].x),
            x1: Math.max(pts[0].x, pts[1].x),
            z0: Math.min(pts[0].z, pts[1].z),
            z1: Math.max(pts[0].z, pts[1].z),
          };
        },
        update() {
          if (!dirty) return;
          dirty = false;
          const a = posAttr.array as Float32Array;
          const gy = grip.y;
          for (let row = 0; row <= SEG_V; row++) {
            const y0 = open[(row * (SEG_U + 1)) * 3 + 1];
            // the hem trails the part that is held / hung from the rod
            const below = gripAmt > 0 || lag !== 0 ? THREE.MathUtils.smoothstep(Math.max(0.3, gy) - y0, 0, Math.max(0.3, gy)) : 0;
            const tr = THREE.MathUtils.clamp(panel.t - lag * below, 0, 1);
            for (let col = 0; col <= SEG_U; col++) {
              const i = (row * (SEG_U + 1) + col) * 3;
              let x = open[i] + (closed[i] - open[i]) * tr;
              let y = open[i + 1] + (closed[i + 1] - open[i + 1]) * tr;
              let z = open[i + 2] + (closed[i + 2] - open[i + 2]) * tr;
              if (gripAmt > 0) {
                const dx = x - grip.x;
                const dy = y - gy;
                // broad tension: cloth gathers toward the held column, more above the hand (it hangs
                // from the rod through the grip) than below
                const fx = dx / 0.22;
                const fy = dy > 0 ? dy / 0.65 : dy / 0.34;
                const w = Math.exp(-(fx * fx + fy * fy)) * gripAmt;
                x -= dx * 0.5 * w;
                z += (grip.z - z) * 0.6 * w;
                // tight pinch: the cloth within a hand's width is bunched into the fist
                const wc = Math.exp(-(dx * dx + dy * dy * 0.6) / (0.06 * 0.06)) * gripAmt;
                x += (grip.x - x) * 0.85 * wc;
                y += (gy - y) * 0.6 * wc;
                z += (grip.z - z) * 0.85 * wc;
              }
              // the forearm / cuff push the cloth back toward the wall (−local Z) instead of passing through it
              for (const c of pushers) {
                seg.subVectors(c.b, c.a);
                const L2 = seg.lengthSq();
                const k = L2 > 0 ? THREE.MathUtils.clamp(((x - c.a.x) * seg.x + (y - c.a.y) * seg.y + (z - c.a.z) * seg.z) / L2, 0, 1) : 0;
                q.copy(c.a).addScaledVector(seg, k);
                const ex = x - q.x;
                const ey = y - q.y;
                const rr2 = c.r * c.r - ex * ex - ey * ey;
                if (rr2 > 0) {
                  const zMax = q.z - Math.sqrt(rr2); // the capsule's wall-side surface at this (x, y)
                  if (z > zMax) z = zMax;
                }
              }
              a[i] = x;
              a[i + 1] = y;
              a[i + 2] = z;
            }
          }
          posAttr.needsUpdate = true;
          geo.computeVertexNormals();
          // hooks slide along the rod and spread out with the fabric
          const width = THREE.MathUtils.lerp(openW, closedW, panel.t);
          for (let i = 0; i < hookCount; i++) {
            m4.makeTranslation(rodX, C.rodY - 0.012, outer + dir * (i / (hookCount - 1)) * width);
            hooks.setMatrixAt(i, m4);
          }
          hooks.instanceMatrix.needsUpdate = true;
        },
      };
      panel.update();
      return panel;
    }) as [CurtainPanel, CurtainPanel];

    const win: CurtainWindow = {
      index: wi,
      centerZ: c,
      panels,
      get t() {
        return panels[0].t;
      },
      setT(t: number) {
        for (const p of panels) {
          p.setT(t);
          p.update();
        }
      },
    };
    windows.push(win);
  }
  return windows;
}
