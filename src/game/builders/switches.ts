import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ROOM, WALL_SWITCHES } from '../config';

/**
 * 前门右侧墙上的两个开关面板（[照片] 白色方形面板，位于瓷砖墙裙上沿附近）：
 * 左边控制灯光（两个翘板按键），右边控制吊扇（圆形调速旋钮）。
 * 面板朝向教室（-X）。返回位置和用于显示开/关状态的函数。
 */
export function buildWallSwitches(scene: THREE.Object3D) {
  const S = WALL_SWITCHES;
  const g = new THREE.Group();
  g.name = 'wallSwitches';
  scene.add(g);
  const plastic = new THREE.MeshPhysicalMaterial({ color: '#f1efe9', roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.3 });
  const plasticShade = new THREE.MeshStandardMaterial({ color: '#dcd9d2', roughness: 0.45 });
  const mark = new THREE.MeshStandardMaterial({ color: '#8b8880', roughness: 0.6 });
  const x = ROOM.xMax; // wall face; plates stick out toward -X
  const t = 0.01;

  const plate = (z: number) => {
    const p = new THREE.Mesh(new RoundedBoxGeometry(t, S.size, S.size, 2, 0.004), plastic);
    p.position.set(x - t / 2, S.y, z);
    p.castShadow = p.receiveShadow = true;
    g.add(p);
    return p;
  };

  // ---- light switch: two rocker buttons ----
  plate(S.lightZ);
  const rockers: THREE.Mesh[] = [];
  for (const dz of [-0.019, 0.019]) {
    const r = new THREE.Mesh(new RoundedBoxGeometry(0.008, 0.05, 0.032, 2, 0.003), plasticShade);
    r.position.set(x - t - 0.004, S.y, S.lightZ + dz);
    r.castShadow = true;
    g.add(r);
    rockers.push(r);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.006, 0.006), mark);
    dot.position.set(-0.0045, 0.016, 0);
    r.add(dot);
  }

  // ---- fan regulator: round knob with a pointer line ----
  plate(S.fanZ);
  const knob = new THREE.Group();
  knob.position.set(x - t, S.y, S.fanZ);
  g.add(knob);
  const knobBody = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.014, 32), plasticShade);
  knobBody.rotation.z = Math.PI / 2; // cylinder axis along X
  knobBody.position.x = -0.007;
  knobBody.castShadow = true;
  knob.add(knobBody);
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.016, 0.003), mark);
  pointer.position.set(-0.0145, 0.011, 0);
  knob.add(pointer);
  // speed ticks around the knob
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI * 0.75 + (i / 4) * Math.PI * 1.5;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.001, 0.005, 0.002), mark);
    tick.position.set(x - t - 0.0005, S.y + Math.cos(a) * 0.032, S.fanZ + Math.sin(a) * 0.032);
    tick.rotation.x = -a;
    g.add(tick);
  }

  return {
    /** Point the player walks up to (mid-way between the two plates, on the wall). */
    center: new THREE.Vector3(x, S.y, (S.lightZ + S.fanZ) / 2),
    setLight(on: boolean) {
      for (const r of rockers) r.rotation.z = on ? -0.18 : 0.18; // rocker tips up/down
    },
    setFan(on: boolean) {
      knob.rotation.x = on ? -Math.PI * 0.5 : Math.PI * 0.75; // turned to a speed / back to off
    },
  };
}
