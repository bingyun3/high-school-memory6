import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { CEILING_FIXTURES, OUTER_WINDOWS, ROOM } from './config';
import type { SunState } from './gi';

/**
 * Softer, smoother sun shadows (第十六轮). three r187's PCF filter takes 5 hardware-filtered taps on a
 * per-pixel-rotated disk: with a radius big enough for believable leaf-shadow edges that reads as grain
 * and shimmers while the sun or the leaves move. Use 16 taps on the same Vogel disk instead (same
 * cost class, ≈ 4× smoother). Patched once, before any shader is compiled.
 */
{
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const five = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/g;
  const patched = chunk.replace(
    five,
    `shadow = 0.0;
				for ( int i = 0; i < 16; i ++ ) {
					shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 16, phi ) * radius, shadowCoord.z ) );
				}
				shadow *= 0.0625;`,
  );
  if (patched === chunk) console.warn('shadow filter patch did not apply (three.js changed?)');
  THREE.ShaderChunk.shadowmap_pars_fragment = patched;

}

/**
 * 第二十轮：画面响应曲线（CustomToneMapping）。
 * 查出的原因：窗边直射阳光和室内间接光强度比约 14 : 1（真实教室窗边通常 20–40 : 1，并不偏大），
 * 但原来的 Neutral 曲线在亮部收得很硬：要让背光处不发黑就得提高曝光，阳光下的桌面就会剪切成发白发橙；
 * 反过来压住阳光，背光的桌架、地面又太暗。手机照片和人眼看到的是亮部被柔和压缩、暗部仍有层次。
 * 做法：中间调和颜色按 Neutral 的方式保持（线性、色相不变），只在接近剪切处加一段很长的软肩部，
 * 按最大通道等比例压缩（不偏色），只在几乎全白时才轻微去饱和。曝光略提高，让背光处回到照片里的亮度。
 * 不是滤镜：没有调色、晕影或局部对比，只是同一条曝光响应曲线，对整幅画面一致。
 */
export const TONE = { knee: 0.7, shoulder: 3.0, exposure: 2.8 };
// 第二十一轮：上一轮的曲线缺了 Neutral 的“暗部压底”（toe：暗部减去最多 0.04 的偏移），黑位被整体抬起，
// 画面发灰、饱和度从 0.30 掉到 0.20（同曝光实测）。现在暗部完全按 Neutral，只把亮部换成更长的软肩部。
const toneCurve = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  // 第二十一轮唯一的调色：轻微白平衡。背光处的白墙只靠间接光，而间接光里太阳经木头、地面反弹的暖色占主导，
  // 实测墙面 (90,83,74) 读成米棕。往中性拉一点（亮度不变）；阳光直射处仍然是暖的。
  color *= vec3( 0.955, 0.99, 1.06 );
  // Khronos PBR Neutral toe: keeps blacks black and shadow colours rich
  float x = min( color.r, min( color.g, color.b ) );
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float m = max( color.r, max( color.g, color.b ) );
  const float knee = ${TONE.knee.toFixed(3)};
  const float W = ${TONE.shoulder.toFixed(3)};
  if ( m > knee ) {
    // long soft shoulder, scaled on the max channel so hue is kept (sunlit wood stays wood-coloured)
    float t = m - knee;
    float mm = knee + ( 1.0 - knee ) * t / ( t + ( 1.0 - knee ) * W );
    color *= mm / m;
    // and only what is pushed far past white loses colour, gradually
    float g = 1.0 - 1.0 / ( 0.05 * ( m - mm ) + 1.0 );
    color = mix( color, vec3( mm ), g );
  }
  return color;
}`;
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  toneCurve,
);

/**
 * 光照参数集中在这里（第六轮：按参考图调整自然光）。
 *
 * 思路：左侧室外窗的阳光是主光源（唯一投影光）；三扇窗口各一个冷色面光源模拟天空光；
 * 室内的间接光不用堆补光灯，而是在加载时从教室中央把“已被照亮的教室”拍成立方体环境探针，
 * 拍两次（第二次已包含第一次的反射），作为全局漫反射与反射环境 —— 相当于一次轻量的静态光照烘焙。
 */
export const LIGHTING = {
  // Khronos PBR Neutral: keeps base colours (white walls stay white, grey metal stays grey) and
  // rolls off highlights without the yellow/desaturated look of ACES or AgX
  toneMapping: ((window as any).TONE === 'neutral' ? THREE.NeutralToneMapping : THREE.CustomToneMapping) as THREE.ToneMapping,
  exposure: (window as any).EXPO ?? ((window as any).TONE === 'neutral' ? 2.2 : TONE.exposure), // fixed (no auto exposure): the image never pumps while the light changes
  sun: {
    color: '#fff5ec', // 略暖但接近中性的阳光：白墙、灰色金属保持原色
    intensity: 9,
    // 指向光源的方向：从左（室外窗）、略偏前方、仰角约 21°，光斑能铺到教室中部
    dirToSun: new THREE.Vector3(-0.9, 0.37, -0.24),
    // 太阳角直径约 0.5°：几米外的窗框、树叶投影有 1–5 cm 的半影。4.5 个阴影贴图像素 ≈ 1.8 cm，
    // 树影边缘柔和、窗框投影仍清楚（16 点采样，见文件开头）
    shadowRadius: 4.5,
    shadowMapSize: 4096,
  },
  skyWindows: {
    color: '#d3e2ff', // 冷色天空光，与暖色阳光形成自然冷暖对比
    intensity: 1.6,
  },
  fluorescent: {
    // 日光灯由前门右侧的墙上开关控制。白天默认关灯（与光影参考图一致），开灯后明显变亮
    defaultOn: false,
    areaIntensity: 1.1,
    tubeEmissive: 2.5,
  },
  probe: {
    position: new THREE.Vector3(0, 1.35, 0.6),
    size: 256,
    bounces: 1, // reflections only now: diffuse indirect light comes from the irradiance volume (gi.ts)
    intensity: 0.9,
  },
  // 大尺度遮蔽（桌下、墙角）由间接光体积负责；屏幕空间 AO 只补贴近接触处的细小遮蔽，避免黑描边
  ao: { radius: 0.14, blend: 0.32, distanceExponent: 1.4, scale: 1.0 },
};

/** The sun as the indirect-light solver sees it: same direction and colour × intensity as the light. */
export function sunState(): SunState {
  const c = new THREE.Color(LIGHTING.sun.color).multiplyScalar(LIGHTING.sun.intensity);
  return { dir: LIGHTING.sun.dirToSun.clone().normalize(), color: c };
}

export function setupLights(scene: THREE.Scene, tubeMaterial: THREE.MeshStandardMaterial) {
  const L = LIGHTING;
  const g = new THREE.Group();
  g.name = 'lights';
  scene.add(g);

  // ---- sun through the left windows: the only shadow-casting light ----
  const sun = new THREE.DirectionalLight(L.sun.color, L.sun.intensity);
  const target = new THREE.Vector3(0, 0, 0.5);
  sun.position.copy(target).addScaledVector(L.sun.dirToSun.clone().normalize(), 16);
  sun.target.position.copy(target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(L.sun.shadowMapSize, L.sun.shadowMapSize);
  const sc = sun.shadow.camera;
  // tight ortho frustum around the room keeps shadow texels small
  Object.assign(sc, { left: -8, right: 8, top: 8, bottom: -8, near: 4, far: 30 });
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = L.sun.shadowRadius;
  sun.shadow.blurSamples = 16;
  g.add(sun, sun.target);

  // (sky light through the windows and all bounced light now come from the irradiance volume, gi.ts:
  // unlike the old unshadowed window area lights it is blocked by walls, desks and curtains)
  if (import.meta.env.DEV && (window as unknown as { OLDLIGHT?: boolean }).OLDLIGHT) {
    RectAreaLightUniformsLib.init();
    for (const zc of OUTER_WINDOWS.centersZ) {
      const ral = new THREE.RectAreaLight('#d3e2ff', 1.6, OUTER_WINDOWS.width - 0.1, OUTER_WINDOWS.head - OUTER_WINDOWS.sill - 0.1);
      ral.position.set(ROOM.xMin - 0.15, (OUTER_WINDOWS.sill + OUTER_WINDOWS.head) / 2, zc);
      ral.lookAt(ROOM.xMax, (OUTER_WINDOWS.sill + OUTER_WINDOWS.head) / 2 - 0.6, zc);
      g.add(ral);
    }
  }

  // ---- fluorescent fixtures, dimmed for daytime ----
  RectAreaLightUniformsLib.init();
  const F = CEILING_FIXTURES;
  const fluorescent: THREE.RectAreaLight[] = [];
  for (const z of F.lightRowsZ) {
    const ral = new THREE.RectAreaLight('#eef3ff', L.fluorescent.areaIntensity, ROOM.xMax - ROOM.xMin - 1.6, 1.2);
    ral.position.set((ROOM.xMin + ROOM.xMax) / 2, F.lightHangY - 0.03, z);
    ral.lookAt((ROOM.xMin + ROOM.xMax) / 2, 0, z);
    g.add(ral);
    fluorescent.push(ral);
  }
  return {
    group: g,
    sun,
    /** Wall switch: fluorescent tubes on/off (area lights + glowing tubes). */
    setFluorescent(on: boolean) {
      for (const l of fluorescent) l.intensity = on ? L.fluorescent.areaIntensity : 0;
      tubeMaterial.emissiveIntensity = on ? L.fluorescent.tubeEmissive : 0;
      tubeMaterial.color.set(on ? '#ffffff' : '#d8dadc');
    },
  };
}

/**
 * Bake the interior indirect light: capture the lit classroom into a prefiltered cube map from the
 * middle of the room, twice, and use it as scene.environment (diffuse fill + reflections).
 */
export function bakeInteriorProbe(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const P = LIGHTING.probe;
  const pmrem = new THREE.PMREMGenerator(renderer);
  let target: THREE.WebGLRenderTarget | null = null;
  scene.environment = null;
  scene.environmentIntensity = P.intensity;
  for (let i = 0; i < P.bounces; i++) {
    const next = pmrem.fromScene(scene, 0, 0.05, 40, { size: P.size, position: P.position });
    scene.environment = next.texture;
    target?.dispose();
    target = next;
  }
  pmrem.dispose();
  return target;
}
