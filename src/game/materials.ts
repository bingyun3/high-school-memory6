import * as THREE from 'three';
import { FLOOR_TILE, curtainTexture, floorTexture, plasterTexture, slottedAngleTexture, wallTileTexture, woodTexture } from './textures';
import { WALLS } from './config';
import { LIGHTING } from './lighting';

/**
 * Texture periods in metres for materials that use world-space UVs (see helpers.worldUV).
 * A box using one of these materials must have its UVs generated with the same period.
 */
export const UV_PERIOD = {
  floor: [FLOOR_TILE * 2, FLOOR_TILE * 2] as [number, number], // texture holds 2 x 2 floor tiles
  wallTile: [WALLS.wallTile.w * 2, WALLS.wallTile.h * 2] as [number, number], // 2 x 2 wall tiles
  paint: [2, 2] as [number, number],
};

export function createMaterials() {
  return {
    floor: new THREE.MeshStandardMaterial({ map: floorTexture([1, 1]), roughness: 0.38, metalness: 0 }), // polished tile: soft, blurred reflections
    /** 墙面上部浅色涂料 */
    paint: new THREE.MeshStandardMaterial({ map: plasterTexture([1, 1], '#efeee9'), roughness: 0.93 }),
    /** 墙面下部白色瓷砖 */
    wallTile: new THREE.MeshStandardMaterial({ map: wallTileTexture(), roughness: 0.24, metalness: 0 }), // glazed: slight reflection
    ceiling: new THREE.MeshStandardMaterial({ map: plasterTexture([1, 1], '#f3f2ee'), roughness: 0.95 }),
    deskWood: new THREE.MeshStandardMaterial({ map: woodTexture('#d6a865'), roughness: 0.38, metalness: 0 }),
    darkWood: new THREE.MeshStandardMaterial({ map: woodTexture('#8a5a33'), roughness: 0.5 }),
    deskMetal: new THREE.MeshStandardMaterial({ color: '#9aa0a3', roughness: 0.45, metalness: 0.45 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: '#3a3d40', roughness: 0.5, metalness: 0.6 }),
    whiteMetal: new THREE.MeshStandardMaterial({ color: '#f1f1ee', roughness: 0.5, metalness: 0.05 }),
    /** 走廊窗下的灰色开放书架（角钢） */
    shelfGray: new THREE.MeshStandardMaterial({ map: slottedAngleTexture(), color: '#d4d7d9', roughness: 0.55, metalness: 0.1 }),
    shelfBoard: new THREE.MeshStandardMaterial({ color: '#c9ccce', roughness: 0.6, metalness: 0.1 }),
    /** 灰色钢门 */
    doorSteel: new THREE.MeshStandardMaterial({ color: '#7d8a99', roughness: 0.5, metalness: 0.15 }),
    doorFrame: new THREE.MeshStandardMaterial({ color: '#5f6b78', roughness: 0.5, metalness: 0.15 }),
    redPipe: new THREE.MeshStandardMaterial({ color: '#b8221d', roughness: 0.4, metalness: 0.2 }),
    platformTile: new THREE.MeshStandardMaterial({ color: '#c3c6c8', roughness: 0.35 }),
    aluminium: new THREE.MeshStandardMaterial({ color: '#d9dcdf', roughness: 0.3, metalness: 0.8 }),
    windowFrame: new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.4, metalness: 0.1 }),
    sill: new THREE.MeshStandardMaterial({ color: '#f2f2ef', roughness: 0.2 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#e8f2f6',
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    curtain: new THREE.MeshPhysicalMaterial({
      map: curtainTexture(),
      roughness: 0.95, // coarse woven fabric
      sheen: 0.3,
      sheenColor: new THREE.Color('#fff1c0'),
      side: THREE.DoubleSide,
    }),
    book: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }),
    paper: new THREE.MeshStandardMaterial({ color: '#f5f3ec', roughness: 0.9 }),
    plastic: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 }),
    cushion: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }),
    tubeLight: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#f4f8ff', emissiveIntensity: LIGHTING.fluorescent.tubeEmissive }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
