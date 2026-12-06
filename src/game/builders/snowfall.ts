import * as THREE from 'three';

/**
 * 冬季降雪（第二十四轮）：窗外三层飘雪，全部在 GPU 上动画（每层一个 THREE.Points，不为每片雪建对象）。
 *
 *  近层：离外墙 0.35–6 m，片大、数量少、下落和横飘都快一些，偶尔从窗前掠过；屏幕上最大不超过 maxPx，
 *        不会出现挡住半扇窗的大白块。
 *  中层：6–30 m，主要雪量，在近树、低楼前面经过。
 *  远层：30–80 m，细密，雪片跟着远处的空气感一起变淡（与室外雾同一公式），对面教学楼仍可辨认。
 *
 * 每片雪的大小、下落速度、亮度、摆动幅度和频率都不同；整体随同一阵风倾斜，风向和阵风强度由 CPU 积分成
 * 平滑的偏移量（阵风变化不会让雪片跳动）。位置在各层的盒子里循环（取模），盒子边界处透明度渐变到 0，
 * 所以雪片既不会突然出现或消失，也不会集体重置。所有雪片都在外墙面以外（x < wallX），不会进教室；
 * 被建筑、树干遮挡靠深度测试完成（雪片不写深度，也不自发光，颜色取自阴天天光）。
 */
export type SnowMode = 'off' | 'light' | 'heavy';

interface LayerSpec {
  name: string;
  count: number; // at full ("high" quality, heavy snow)
  x: [number, number]; // distance from the outer wall face (m)
  z: [number, number];
  y: [number, number]; // above the ground
  size: [number, number]; // flake diameter (m)
  fall: [number, number]; // m/s
  drift: number; // share of the wind it follows
  alpha: number;
}

const LAYERS: LayerSpec[] = [
  { name: 'near', count: 3000, x: [0.35, 6], z: [-10, 10], y: [0, 14], size: [0.02, 0.036], fall: [1.1, 1.7], drift: 1.15, alpha: 0.95 },
  { name: 'mid', count: 42000, x: [6, 30], z: [-30, 30], y: [0, 18], size: [0.04, 0.07], fall: [0.85, 1.3], drift: 1.0, alpha: 0.9 },
  { name: 'far', count: 48000, x: [30, 80], z: [-65, 65], y: [0, 26], size: [0.09, 0.15], fall: [0.8, 1.15], drift: 0.9, alpha: 0.75 },
];

/** Share of each layer drawn per mode and quality (heavy snow also uses bigger flakes, see `uSizeK`). */
const SHARE: Record<Exclude<SnowMode, 'off'>, Record<'high' | 'smooth', number>> = {
  heavy: { high: 1, smooth: 0.55 },
  light: { high: 0.3, smooth: 0.2 },
};

export function createSnowfall(parent: THREE.Object3D, wallX: number, groundY: number) {
  const group = new THREE.Group();
  group.name = 'snowfall';
  parent.add(group);
  const shared = {
    uTime: { value: 0 },
    uWindOff: { value: new THREE.Vector2() }, // integrated wind drift (x, z), metres
    uWind: { value: new THREE.Vector2() }, // current wind velocity (x, z), for the slant of the fall
    uColor: { value: new THREE.Color('#d9dde2') },
    uFogColor: { value: new THREE.Color('#d3d6da') },
    uFogDensity: { value: 0.006 },
    uPxPerM: { value: 600 }, // projection scale: pixels per metre at 1 m
    uSizeK: { value: 1 },
    uAlphaK: { value: 1 },
  };
  let seed = 4242;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  const layers = LAYERS.map((L) => {
    const pos = new Float32Array(L.count * 3);
    const r = new Float32Array(L.count * 4);
    for (let i = 0; i < L.count; i++) {
      // box-local start position (0..size on each axis; x grows toward the wall)
      pos[i * 3] = rnd() * (L.x[1] - L.x[0]);
      pos[i * 3 + 1] = rnd() * (L.y[1] - L.y[0]);
      pos[i * 3 + 2] = rnd() * (L.z[1] - L.z[0]);
      // size, fall speed, sway phase, brightness/sway amount
      r[i * 4] = rnd();
      r[i * 4 + 1] = rnd();
      r[i * 4 + 2] = rnd() * Math.PI * 2;
      r[i * 4 + 3] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('rnd', new THREE.BufferAttribute(r, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uBox0: { value: new THREE.Vector3(wallX - L.x[1], groundY + L.y[0], L.z[0]) },
        uBoxSize: { value: new THREE.Vector3(L.x[1] - L.x[0], L.y[1] - L.y[0], L.z[1] - L.z[0]) },
        uSize: { value: new THREE.Vector2(L.size[0], L.size[1]) },
        uFall: { value: new THREE.Vector2(L.fall[0], L.fall[1]) },
        uDrift: { value: L.drift },
        uAlpha: { value: L.alpha },
        uMaxPx: { value: L.name === 'near' ? 16 : 10 },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec2 uWindOff; uniform vec2 uWind; uniform float uPxPerM; uniform float uSizeK;
        uniform vec3 uBox0; uniform vec3 uBoxSize; uniform vec2 uSize; uniform vec2 uFall; uniform float uDrift; uniform float uMaxPx;
        uniform float uFogDensity;
        attribute vec4 rnd;
        varying float vA; varying float vFog; varying float vBright;
        void main() {
          // position in the layer's box (local: 0..size), x measured outward from the wall
          vec3 p = position;
          float fall = mix( uFall.x, uFall.y, rnd.y );
          float drift = uDrift * ( 0.8 + 0.4 * rnd.w );
          // slow individual sway on top of the common wind
          float sw = 0.12 + 0.25 * rnd.w;
          float t = uTime;
          vec3 q;
          q.y = p.y - fall * t;
          q.x = p.x + drift * uWindOff.x + sw * sin( t * ( 0.6 + 0.9 * rnd.x ) + rnd.z );
          q.z = p.z + drift * uWindOff.y + sw * cos( t * ( 0.5 + 0.8 * rnd.w ) + rnd.z * 1.7 );
          // wrap inside the box (continuous: no flake is ever reset all at once)
          vec3 b = mod( q, uBoxSize );
          // fade in / out near the box faces where the wrap happens (top, bottom, sides, both x ends)
          float fy = smoothstep( 0.0, 1.2, b.y ) * smoothstep( uBoxSize.y, uBoxSize.y - 1.5, b.y );
          float fx = smoothstep( 0.0, min( 2.0, uBoxSize.x * 0.15 ), b.x ) * smoothstep( uBoxSize.x, uBoxSize.x - min( 2.0, uBoxSize.x * 0.15 ), b.x );
          float fz = smoothstep( 0.0, 3.0, b.z ) * smoothstep( uBoxSize.z, uBoxSize.z - 3.0, b.z );
          // world: the box's x runs from the far side (uBox0.x) toward the wall
          vec3 w = vec3( uBox0.x + b.x, uBox0.y + b.y, uBox0.z + b.z );
          vec4 mv = modelViewMatrix * vec4( w, 1.0 );
          gl_Position = projectionMatrix * mv;
          float d = max( -mv.z, 0.05 );
          float size = mix( uSize.x, uSize.y, rnd.x * rnd.x ) * uSizeK;
          float px = size * uPxPerM / d;
          // sub-pixel flakes keep their coverage as opacity instead of sparkling
          float cover = clamp( px / 1.5, 0.0, 1.0 );
          gl_PointSize = clamp( px, 1.5, uMaxPx );
          // very close to the eye: fade out rather than become a blob
          float nearFade = smoothstep( 0.3, 0.9, d );
          vA = fx * fy * fz * cover * nearFade;
          // same aerial haze as the outdoor fog (FogExp2)
          vFog = 1.0 - exp( -uFogDensity * uFogDensity * d * d );
          vBright = 0.86 + 0.14 * rnd.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform vec3 uFogColor; uniform float uAlpha; uniform float uAlphaK;
        varying float vA; varying float vFog; varying float vBright;
        void main() {
          // a little taller than wide: the flake's own fall during the exposure (not a round dot)
          vec2 c = gl_PointCoord - 0.5;
          float r = length( vec2( c.x * 1.7, c.y ) ) * 2.0;
          // a soft-edged flake, not a hard white dot
          float a = smoothstep( 1.0, 0.35, r ) * vA * uAlpha * uAlphaK;
          if ( a < 0.01 ) discard;
          vec3 col = mix( uColor * vBright, uFogColor, vFog * 0.85 );
          gl_FragColor = vec4( col, a * ( 1.0 - 0.35 * vFog ) );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    mat.userData.gi = true;
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.name = `snow-${L.name}`;
    pts.renderOrder = 2;
    group.add(pts);
    return { L, pts, geo };
  });

  let mode: SnowMode = 'heavy';
  let quality: 'high' | 'smooth' = 'high';
  const windVel = new THREE.Vector2();
  const apply = () => {
    group.visible = mode !== 'off';
    if (mode === 'off') return;
    const share = SHARE[mode][quality];
    for (const l of layers) l.geo.setDrawRange(0, Math.round(l.L.count * share));
    shared.uSizeK.value = mode === 'heavy' ? 1 : 0.8;
    // fewer drawn on "smooth": the flakes that remain are a touch more opaque so the snowfall still reads
    shared.uAlphaK.value = quality === 'smooth' && mode === 'heavy' ? 1.12 : 1;
  };
  apply();

  return {
    group,
    get mode() {
      return mode;
    },
    setMode(m: SnowMode) {
      mode = m;
      apply();
    },
    setQuality(q: 'high' | 'smooth') {
      quality = q;
      apply();
    },
    /** dt (s), gust 0..1 (the day's wind noise), camera for the projection scale, fog colour and density. */
    update(dt: number, gust: number, camera: THREE.PerspectiveCamera, viewportH: number, fog: THREE.FogExp2, sky: THREE.Color) {
      if (mode === 'off') return;
      shared.uTime.value += dt;
      // one wind for all layers: mostly along the wall (+Z) and a little toward the building, with gusts
      const strength = (mode === 'heavy' ? 0.9 : 0.5) * (0.45 + 0.9 * gust);
      windVel.set(0.18 * strength, 0.75 * strength);
      shared.uWind.value.copy(windVel);
      shared.uWindOff.value.addScaledVector(windVel, dt);
      shared.uPxPerM.value = viewportH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      shared.uFogColor.value.copy(fog.color);
      shared.uFogDensity.value = fog.density;
      // lit by the overcast sky: a soft grey-white, never brighter than the sky itself
      shared.uColor.value.copy(sky).multiplyScalar(0.86); // a touch below the sky: flakes read against it and against the buildings
    },
  };
}

export type Snowfall = ReturnType<typeof createSnowfall>;
