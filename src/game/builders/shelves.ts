import * as THREE from 'three';
import { ROOM, SHELVES } from '../config';
import type { CollisionWorld } from '../collision';
import { InstanceBatch, part, unitBox } from '../helpers';
import type { Materials } from '../materials';

/**
 * 走廊窗下方的三组灰色开放书架（角钢 + 隔板）。
 * [照片] 3 组并排，顶面在走廊窗下沿下方；本轮只放空书架，不放书（先检查空间）。
 */
export function buildShelves(scene: THREE.Object3D, M: Materials, world: CollisionWorld) {
  const g = new THREE.Group();
  g.name = 'shelves';
  scene.add(g);

  const S = SHELVES;
  const xBack = ROOM.xMax;
  const xFront = ROOM.xMax - S.depth;
  const xc = (xBack + xFront) / 2;
  const total = S.count * S.unitWidth;
  const z0 = S.centerZ - total / 2;

  const posts = new InstanceBatch(unitBox, M.shelfGray);
  const boards = new InstanceBatch(unitBox, M.shelfBoard);
  const p = 0.035; // angle-steel post size

  for (let u = 0; u < S.count; u++) {
    const uz0 = z0 + u * S.unitWidth + 0.01;
    const uz1 = uz0 + S.unitWidth - 0.02;
    for (const z of [uz0 + p / 2, uz1 - p / 2])
      for (const x of [xFront + p / 2, xBack - p / 2 - 0.01]) posts.add(part(p, S.height, p, x, S.height / 2, z));
    for (let l = 0; l < S.levels; l++) {
      const y = 0.08 + (l * (S.height - 0.1)) / (S.levels - 1);
      boards.add(part(S.depth - 0.02, 0.015, uz1 - uz0 - 0.01, xc, y, (uz0 + uz1) / 2));
      // folded front and back beams under each board
      boards.add(part(0.012, 0.035, uz1 - uz0 - 0.01, xFront + 0.01, y - 0.022, (uz0 + uz1) / 2));
      boards.add(part(0.012, 0.035, uz1 - uz0 - 0.01, xBack - 0.02, y - 0.022, (uz0 + uz1) / 2));
    }
    // diagonal braces on the side frames
    for (const z of [uz0 + p / 2, uz1 - p / 2]) {
      const len = Math.hypot(S.depth - 0.06, 0.6);
      posts.add(part(0.012, len, 0.012, xc, 0.4, z, 0, 0, Math.atan2(S.depth - 0.06, 0.6)));
    }
  }
  posts.build(g);
  boards.build(g);
  world.addBox(xc, S.centerZ, S.depth + 0.02, total);
  return g;
}
