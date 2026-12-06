import * as THREE from 'three';
import { BEAMS, CEILING_FIXTURES, FRONT_BOARD, ROOM, WALLS } from '../config';
import { InstanceBatch, boxFromTo, part, unitBox } from '../helpers';
import { UV_PERIOD, type Materials } from '../materials';

/**
 * 顶棚：下挂横梁、吊杆日光灯、吊杆吊扇、黑板灯，以及整个教室的灯光。
 * 返回每帧更新函数（转动吊扇）。
 */
export function buildCeilingAndLights(scene: THREE.Object3D, M: Materials) {
  const g = new THREE.Group();
  g.name = 'ceiling';
  scene.add(g);
  const { xMin, xMax, zMin, zMax, height: H } = ROOM;
  const F = CEILING_FIXTURES;

  // ---------------- dropped beams ----------------
  for (const z of BEAMS.acrossZ) {
    boxFromTo(xMin, H - BEAMS.drop, z - BEAMS.width / 2, xMax, H, z + BEAMS.width / 2, M.ceiling, g, UV_PERIOD.paint);
  }
  // edge beams along the left (window head) and right walls
  boxFromTo(xMin, H - BEAMS.perimeterDrop, zMin, xMin + 0.25, H, zMax, M.ceiling, g, UV_PERIOD.paint);
  boxFromTo(xMax - 0.2, H - BEAMS.perimeterDrop, zMin, xMax, H, zMax, M.ceiling, g, UV_PERIOD.paint);
  // shallow pilasters where the cross beams meet the window wall (in the piers between windows)
  for (const z of BEAMS.acrossZ) {
    boxFromTo(xMin, 0, z - 0.25, xMin + 0.08, WALLS.tileHeight, z + 0.25, M.wallTile, g, UV_PERIOD.wallTile);
    boxFromTo(xMin, WALLS.tileHeight, z - 0.25, xMin + 0.08, H, z + 0.25, M.paint, g, UV_PERIOD.paint);
  }

  // ---------------- fluorescent tubes on drop rods (tubes run front-back) ----------------
  const housings = new InstanceBatch(unitBox, M.whiteMetal);
  const rods = new InstanceBatch(unitBox, M.darkMetal, { cast: false });
  const tubeGeo = new THREE.CylinderGeometry(0.014, 0.014, F.lightLength - 0.04, 10);
  tubeGeo.rotateX(Math.PI / 2);
  const tubes = new InstanceBatch(tubeGeo, M.tubeLight, { cast: false, receive: false });
  const y = F.lightHangY;
  for (const z of F.lightRowsZ)
    for (const x of F.lightColsX) {
      housings.add(part(0.07, 0.035, F.lightLength, x, y + 0.03, z));
      tubes.add(part(1, 1, 1, x, y - 0.002, z));
      for (const dz of [-0.45, 0.45]) rods.add(part(0.008, H - y - 0.04, 0.008, x, (H + y + 0.04) / 2, z + dz));
    }
  // blackboard lights: two angled fittings above the board
  const boardLightZ = zMin + 0.75;
  for (let i = 0; i < F.boardLights; i++) {
    const x = FRONT_BOARD.centerX + (i - (F.boardLights - 1) / 2) * 2.6;
    housings.add(part(1.3, 0.08, 0.16, x, 2.95, boardLightZ, -0.6, 0, 0));
    tubes.add(trsTube(x, 2.93, boardLightZ + 0.02));
    rods.add(part(0.008, H - 2.98, 0.008, x - 0.5, (H + 2.98) / 2, boardLightZ));
    rods.add(part(0.008, H - 2.98, 0.008, x + 0.5, (H + 2.98) / 2, boardLightZ));
  }
  housings.build(g);
  rods.build(g);
  tubes.build(g);

  // ---------------- ceiling fans on drop rods ----------------
  const fans: THREE.Group[] = [];
  const fanMat = new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.5, metalness: 0.2 });
  for (const z of F.fanRowsZ)
    for (const x of F.fanColsX) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, H - F.fanHangY, 10), fanMat);
      rod.position.set(x, (H + F.fanHangY) / 2, z);
      g.add(rod);
      const fan = new THREE.Group();
      fan.name = 'fan';
      fan.position.set(x, F.fanHangY - 0.05, z);
      g.add(fan);
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.12, 24), fanMat);
      motor.castShadow = true;
      fan.add(motor);
      for (let i = 0; i < 3; i++) {
        const arm = new THREE.Group();
        arm.rotation.y = (i * Math.PI * 2) / 3;
        fan.add(arm);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(F.fanRadius - 0.1, 0.008, 0.12), fanMat);
        blade.position.set((F.fanRadius + 0.1) / 2, -0.03, 0);
        blade.rotation.x = 0.12;
        blade.castShadow = true;
        arm.add(blade);
      }
      fan.rotation.y = (x + z) * 1.7;
      fans.push(fan);
    }

  // lights live in ../lighting.ts

  // fans ease up to speed / coast to a stop when switched
  const FAN_SPEED = 5.5;
  let fanTarget = FAN_SPEED;
  let fanSpeed = FAN_SPEED;
  return {
    update(dt: number) {
      const rate = fanTarget > fanSpeed ? 1.2 : 0.45; // spin-up is quicker than coasting down
      fanSpeed += (fanTarget - fanSpeed) * Math.min(1, dt * rate);
      if (fanTarget === 0 && fanSpeed < 0.02) fanSpeed = 0;
      for (const f of fans) f.rotation.y += dt * fanSpeed;
    },
    setFanOn(on: boolean) {
      fanTarget = on ? FAN_SPEED : 0;
    },
  };
}

function trsTube(x: number, y: number, z: number) {
  // tube geometry runs along Z; board lights run along X
  return new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x, y, z);
}
