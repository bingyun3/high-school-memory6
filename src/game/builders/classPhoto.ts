import * as THREE from 'three';
import photoUrl from '../../assets/photo/class-photo.jpg?url';
import { ROOM } from '../config';
import { plane } from '../helpers';

/**
 * 后黑板上贴着的班级合影（用户提供的照片）。
 * 位置挑在后黑板“空白区”里那一小块没被占用的地方：左边是“写下你的想法”的粉笔书写区，
 * 右边是原项目贴着的两张小纸片，照片和它们都不重叠，黑板本身的贴图、位置一点没动。
 * 照片面片同时是点击放大用的射线目标（见 Game.updatePhotoProximity / GameCallbacks.onOpenPhoto）。
 */
export const CLASS_PHOTO_URL = photoUrl;

/** 原图 1181×472 */
const PHOTO_ASPECT = 1181 / 472;
const PHOTO_W = 0.96; // m
const PHOTO_H = PHOTO_W / PHOTO_ASPECT;
const CENTER_X = 0.845;
const CENTER_Y = 2.0;

export interface ClassPhotoSpot {
  /** 照片面片（点击检测用） */
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  /** 照片朝向（朝教室里面 = −Z） */
  normal: THREE.Vector3;
}

export function buildClassPhoto(scene: THREE.Object3D): ClassPhotoSpot {
  const z = ROOM.zMax - 0.044; // 比黑板面再往前 7 mm，避免和板面、纸片打架
  const g = new THREE.Group();
  g.name = 'class-photo';
  scene.add(g);

  // 相纸白边：照片像贴在一张白纸上（白纸在照片后面 2.5 mm，朝黑板那侧，别挡住照片）
  const paper = plane(PHOTO_W + 0.05, PHOTO_H + 0.05, new THREE.MeshStandardMaterial({ color: '#f7f6f1', roughness: 0.94 }), g);
  paper.rotation.y = Math.PI;
  paper.position.set(CENTER_X, CENTER_Y, z + 0.0025);

  const tex = new THREE.TextureLoader().load(photoUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = plane(PHOTO_W, PHOTO_H, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86 }), g);
  mesh.name = 'class-photo-face';
  mesh.rotation.y = Math.PI;
  mesh.position.set(CENTER_X, CENTER_Y, z);

  return { mesh, center: new THREE.Vector3(CENTER_X, CENTER_Y, z), normal: new THREE.Vector3(0, 0, -1) };
}
