import * as THREE from 'three';

/**
 * 体积云天空（第二十六轮）。
 *
 * 原来的天空：球面上一层二维 fbm 噪声，按阈值叠白色。云没有厚度，亮暗与太阳无关，大中小尺度只是同一种噪声的
 * 倍频，所以只能得到“均匀铺开的小噪点”或“平面云片”，加噪声层数、提饱和度都改变不了这一点。
 *
 * 现在：真实尺度的云层（地球曲率下的球壳，云底/云顶以千米计），沿视线做光线步进：
 *  - 云形 = 天气图（几公里的大团块和天空开口）× 3D Perlin-Worley 基础噪声（中尺度起伏）× 高度剖面，
 *    只在云的边缘用高频 Worley 侵蚀出少量碎边；
 *  - 光照 = 朝太阳方向的光学厚度（Beer 衰减 + 多次散射近似）× 双瓣 Henyey-Greenstein 相函数 + 随高度变化的
 *    天空环境光：受光面亮、厚云底部暗、薄边透光；太阳很低时光线穿过云层的路径长，只有朝太阳、够高的云被照亮；
 *  - 远处：同一层云在透视下自然更密、更薄，并按距离融入地平线的空气色。
 *
 * 成本控制：云只依赖方向（几公里外，人在教室里走动几米没有视差），所以把它渲染进一张立方体贴图，球形天空只做
 * 一次贴图采样。云移动时按“快照”更新：三张立方体贴图轮换，显示的是前两张快照之间的平滑插值，第三张在后台
 * 按小块（每帧几行）逐步渲染，每帧成本固定且很低，不会每帧重新步进，也不会跟着相机转动或平移。
 * 噪声纹理在 GPU 上生成（加载时一次，几毫秒），不需要任何外部图片资源。
 */

/** One cloud look (all distances in km, [估算] from the reference photos and typical cloud types). */
export interface CloudLook {
  bottom: number; // cloud base above the ground
  top: number; // cloud top
  coverage: number; // 0..1 share of the sky the cloud field may fill (before the base noise breaks it up)
  density: number; // extinction at full density, per km
  type: number; // 0 flat stratocumulus / altocumulus … 1 rounded cumulus
  weatherScale: number; // size of the big shapes (km per weather-map tile)
  baseScale: number; // medium undulations (km per base-noise tile)
  detail: number; // edge erosion amount
  cirrus: number; // thin high veil / streaks (0..1)
  sunScale: number; // brightness of the sunlit part
  ambient: number; // brightness of the sky light inside / under the clouds
  wind: [number, number]; // km/s at cloud height
}

export interface SkyLook {
  zenith: THREE.Color;
  horizon: THREE.Color;
  /** warm horizon band on the sun's side (dusk) */
  warm: THREE.Color;
  warmAmt: number;
  /** soft brightening around the sun (aureole), restrained */
  glow: number;
  /** sun disc radiance (before cloud transmittance) */
  disc: number;
  /** sunlight colour reaching the clouds (atmosphere extinction for this sun height), × intensity */
  sunCol: THREE.Color;
  /** ground below the clouds (lights their bases) */
  groundCol: THREE.Color;
}

const RE = 6371.0;

// ------------------------------------------------------------------------------------------- GLSL
const FULLSCREEN_VS = /* glsl */ `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Tileable noise (gradient + cellular). */
const NOISE_GLSL = /* glsl */ `
vec3 hash33(vec3 p) {
  uvec3 q = uvec3(ivec3(p) + 4096) * uvec3(1597334673u, 3812015801u, 2798796415u);
  q = (q.x ^ q.y ^ q.z) * uvec3(1597334673u, 3812015801u, 2798796415u);
  return -1.0 + 2.0 * vec3(q) * (1.0 / float(0xffffffffu));
}
float remap(float x, float a, float b, float c, float d) { return c + (x - a) / (b - a) * (d - c); }
float gradNoise(vec3 x, float freq) {
  vec3 p = floor(x); vec3 w = fract(x);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  vec3 ga = hash33(mod(p + vec3(0,0,0), freq)); vec3 gb = hash33(mod(p + vec3(1,0,0), freq));
  vec3 gc = hash33(mod(p + vec3(0,1,0), freq)); vec3 gd = hash33(mod(p + vec3(1,1,0), freq));
  vec3 ge = hash33(mod(p + vec3(0,0,1), freq)); vec3 gf = hash33(mod(p + vec3(1,0,1), freq));
  vec3 gg = hash33(mod(p + vec3(0,1,1), freq)); vec3 gh = hash33(mod(p + vec3(1,1,1), freq));
  float va = dot(ga, w - vec3(0,0,0)); float vb = dot(gb, w - vec3(1,0,0));
  float vc = dot(gc, w - vec3(0,1,0)); float vd = dot(gd, w - vec3(1,1,0));
  float ve = dot(ge, w - vec3(0,0,1)); float vf = dot(gf, w - vec3(1,0,1));
  float vg = dot(gg, w - vec3(0,1,1)); float vh = dot(gh, w - vec3(1,1,1));
  return va + u.x * (vb - va) + u.y * (vc - va) + u.z * (ve - va) + u.x * u.y * (va - vb - vc + vd)
    + u.y * u.z * (va - vc - ve + vg) + u.z * u.x * (va - vb - ve + vf) + u.x * u.y * u.z * (-va + vb + vc - vd + ve - vf - vg + vh);
}
float worley(vec3 uv, float freq) {
  vec3 id = floor(uv); vec3 p = fract(uv); float m = 1e4;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 off = vec3(x, y, z);
    vec3 h = hash33(mod(id + off, vec3(freq))) * 0.5 + 0.5 + off;
    vec3 d = p - h; m = min(m, dot(d, d));
  }
  return 1.0 - m;
}
float worleyFbm(vec3 p, float freq) {
  return worley(p * freq, freq) * 0.625 + worley(p * freq * 2.0, freq * 2.0) * 0.25 + worley(p * freq * 4.0, freq * 4.0) * 0.125;
}
float perlinFbm(vec3 p, float freq, int oct) {
  float G = exp2(-0.85); float amp = 1.0; float n = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; n += amp * gradNoise(p * freq, freq); freq *= 2.0; amp *= G; }
  return n;
}
`;

/** The sky behind the clouds: shared by the dome and by the cloud renderer (haze colour). */
const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uWarm; uniform float uWarmAmt; uniform float uGlow;
uniform vec3 uSunDir;
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  // horizon → zenith: most of the change in the lowest ~25° (a clear sky darkens quickly upward)
  vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.2));
  vec3 sh = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-5, 0.0, 0.0));
  float az = dot(normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-5)), sh) * 0.5 + 0.5;
  // dusk: a warm band low on the sun's side only (not the whole sky)
  col = mix(col, uWarm, uWarmAmt * pow(az, 4.0) * exp(-h * 6.0));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uWarm * uGlow * (pow(s, 48.0) * 0.6 + pow(s, 6.0) * 0.12);
  return col;
}
`;

const CLOUD_FS = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler3D tBase; uniform sampler3D tDetail; uniform sampler2D tWeather;
uniform int uFace; uniform float uSize; uniform int uProbe;
uniform vec3 uSunCol; uniform vec3 uAmbTop; uniform vec3 uAmbBot;
uniform vec2 uOffset;
uniform float uBottom; uniform float uTop; uniform float uCoverage; uniform float uDensity; uniform float uType;
uniform float uWeatherScale; uniform float uBaseScale; uniform float uDetail; uniform float uCirrus;
uniform float uSteps;
${SKY_GLSL}
const float RE = ${RE.toFixed(1)};
float remap(float x, float a, float b, float c, float d) { return c + (x - a) / (b - a) * (d - c); }

vec3 faceDir(vec2 fc) {
  float sc = 2.0 * fc.x / uSize - 1.0;
  float tc = 2.0 * fc.y / uSize - 1.0;
  if (uFace == 0) return normalize(vec3(1.0, -tc, -sc));
  if (uFace == 1) return normalize(vec3(-1.0, -tc, sc));
  if (uFace == 2) return normalize(vec3(sc, 1.0, tc));
  if (uFace == 3) return normalize(vec3(sc, -1.0, -tc));
  if (uFace == 4) return normalize(vec3(sc, -tc, 1.0));
  return normalize(vec3(-sc, -tc, -1.0));
}
// distance along rd (from inside) to the sphere of radius r around the earth centre
float shell(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd); float c = dot(ro, ro) - r * r;
  return -b + sqrt(max(b * b - c, 0.0));
}
float gDetailK = 1.0;
float heightProfile(float h) {
  float cu = smoothstep(0.0, 0.1, h) * smoothstep(1.0, 0.55, h);   // flat base, rounded top
  float st = smoothstep(0.0, 0.18, h) * smoothstep(0.75, 0.3, h);  // thin layer
  return mix(st, cu, uType);
}
float cloudDensity(vec3 p, float h, bool detail) {
  vec2 q = p.xz + uOffset;
  // big shapes (blue openings between them) from two scales of the weather map, so the tile never repeats visibly;
  // the smaller scale only shapes the big masses (it no longer seeds a field of small fragments)
  vec4 w = texture(tWeather, q / uWeatherScale);
  vec4 w2 = texture(tWeather, q / (uWeatherScale * 0.43) + vec2(0.37, 0.71));
  float cov = clamp(w.r * 0.82 + w2.g * 0.24 - 0.04, 0.0, 1.0);
  cov = clamp(remap(cov, 1.0 - uCoverage, 1.0, 0.0, 1.0), 0.0, 1.0);
  if (cov <= 0.0) return 0.0;
  // each cloud reaches its own height: big masses build up, small ones stay low and flat (no row of equal balls)
  float topK = mix(0.42, 1.0, clamp(cov * 1.5 + (w2.r - 0.5) * 0.7, 0.0, 1.0));
  float hl = h / topK;
  if (hl >= 1.0) return 0.0;
  float km = uTop - uBottom;
  // domain warp: the medium billows are pushed around irregularly (breaks the round cotton-ball outline)
  vec3 warp = texture(tDetail, vec3(q.x, h * km, q.y) / (uBaseScale * 0.6)).rgb - 0.62;
  vec3 np = (vec3(q.x + h * 0.6, h * km * 1.3, q.y) + warp * uBaseScale * 0.16) / uBaseScale;
  vec4 n = texture(tBase, np);
  float low = n.g * 0.625 + n.b * 0.25 + n.a * 0.125;
  float base = remap(n.r, -(1.0 - low), 1.0, 0.0, 1.0);
  base *= heightProfile(clamp(hl, 0.0, 1.0));
  float c = remap(base, 1.0 - cov, 1.0, 0.0, 1.0) * cov;
  if (c <= 0.0) return 0.0;
  if (detail) {
    vec3 dn = texture(tDetail, vec3(q.x, h * km, q.y) / (uBaseScale * 0.16) + warp * 0.3).rgb;
    float hf = dn.r * 0.625 + dn.g * 0.25 + dn.b * 0.125;
    float m = mix(hf, 1.0 - hf, clamp(hl * 5.0, 0.0, 1.0)); // wispy bases, billowy tops
    c = remap(c, m * uDetail * gDetailK, 1.0, 0.0, 1.0);
    if (c <= 0.0) return 0.0;
  }
  c = clamp(c, 0.0, 1.0);
  // thick bodies get a defined (not hard) surface; thin clouds keep a slow, dissolving edge
  float thickK = smoothstep(0.35, 0.85, cov);
  return mix(c, smoothstep(0.0, 0.22, c) * 0.6 + c * 0.4, thickK);
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main() {
  vec3 rd = uProbe == 1 ? normalize(uSunDir) : faceDir(gl_FragCoord.xy);
  // below the horizon: the campus and the ground cover it; nothing to draw
  if (rd.y < -0.03) { gl_FragColor = vec4(0.0); return; }
  vec3 ro = vec3(0.0, RE + 0.012, 0.0);
  float t0 = shell(ro, rd, RE + uBottom);
  float t1 = shell(ro, rd, RE + uTop);
  float tMax = 80.0;
  vec3 sun = normalize(uSunDir);
  float cosT = dot(rd, sun);
  float ph = mix(hg(cosT, 0.75), hg(cosT, -0.25), 0.35);
  float L1 = 0.0;
  vec3 L = vec3(0.0);
  float T = 1.0;
  float tFirst = -1.0;
  if (t0 < tMax) {
    float t1c = min(t1, tMax);
    float len = t1c - t0;
    float n = uProbe == 1 ? 48.0 : uSteps;
    float dt = len / n;
    float t = t0 + dt * (uProbe == 1 ? 0.5 : hash12(gl_FragCoord.xy + float(uFace) * 97.0));
    float thick = uTop - uBottom;
    // phase of the three scattering octaves (constant along the ray)
    float ph0 = mix(hg(cosT, 0.75), hg(cosT, -0.25), 0.35);
    float ph1 = mix(hg(cosT, 0.375), hg(cosT, -0.125), 0.35);
    float ph2 = mix(hg(cosT, 0.1875), hg(cosT, -0.0625), 0.35);
    // empty sky is crossed in double steps with the cheap density; on a hit, step back and march finely
    bool fine = false; int empty = 0;
    for (int i = 0; i < 260; i++) {
      if (t > t1c || T < 0.01) break;
      vec3 p = ro + rd * t;
      float h = (length(p) - RE - uBottom) / thick;
      // far away the small erosion would only alias into noise: fade it out with distance
      gDetailK = smoothstep(45.0, 12.0, t);
      if (!fine) {
        if (cloudDensity(p, h, false) > 0.0) { fine = true; empty = 0; t = max(t - dt * 2.0, t0); continue; }
        t += dt * 2.0;
        continue;
      }
      float ds = dt * 0.5; // inside a cloud: half steps (its surface is now well defined)
      float d = cloudDensity(p, h, true);
      if (d <= 0.002) { if (++empty >= 6) fine = false; }
      else empty = 0;
      if (d > 0.002) {
        if (tFirst < 0.0) tFirst = t;
        float ext = d * uDensity;
        if (uProbe == 0) {
          // optical depth toward the sun (6 samples, growing steps; the far ones without the detail noise)
          float od = 0.0; float s = 0.0;
          for (int k = 0; k < 6; k++) {
            float stp = thick * (0.04 + 0.07 * float(k));
            s += stp;
            vec3 pp = p + sun * (s - 0.5 * stp);
            float hh = (length(pp) - RE - uBottom) / thick;
            if (hh > 1.0) break;
            od += cloudDensity(pp, hh, k < 2) * stp;
          }
          od *= uDensity;
          // multiple scattering (3 octaves: each scatters less, is less attenuated and less forward)
          float sunT;
          // (dense clouds: light that has scattered many times still reaches well inside, so no dirty dark cores)
          sunT = ph0 * exp(-od) + 0.4 * ph1 * exp(-od * 0.3) + 0.16 * ph2 * exp(-od * 0.1);
          // inside / under a thick cloud the sky light is shaded too
          // sky light: shaded by the cloud above this point (bases grey-blue, tops open to the sky)
          vec3 pu = p + normalize(p) * thick * 0.18;
          float above = cloudDensity(pu, h + 0.18, false) + 0.5 * cloudDensity(p + normalize(p) * thick * 0.4, h + 0.4, false);
          vec3 amb = mix(uAmbBot, uAmbTop, clamp(h, 0.0, 1.0)) * mix(0.5, 1.0, exp(-above * 3.0));
          vec3 S = uSunCol * sunT * 12.566 + amb;
          float Ts = exp(-ext * ds);
          L += T * S * (1.0 - Ts);
          T *= Ts;
        } else {
          T *= exp(-ext * ds);
        }
      }
      t += ds;
    }
  }
  // thin high veil (cirrus / altostratus) at ~8 km: one sample, lit by the sun's colour
  if (uCirrus > 0.0 && rd.y > 0.0) {
    float tc = shell(ro, rd, RE + 8.0);
    vec2 q = (ro + rd * tc).xz + uOffset * 1.6;
    vec4 w = texture(tWeather, q / 26.0 * vec2(1.0, 0.6) + vec2(0.13, 0.52));
    vec4 w2 = texture(tWeather, q / 9.0 * vec2(1.0, 0.5) + vec2(0.61, 0.07));
    float ci = smoothstep(0.52, 0.85, w.b * 0.7 + w2.a * 0.45) * uCirrus * exp(-tc / 60.0);
    if (uProbe == 1) { T *= 1.0 - ci * 0.5; }
    else {
      vec3 cl = uSunCol * mix(hg(cosT, 0.6), 0.08, 0.5) * 12.566 * 0.55 + uAmbTop * 0.8;
      // behind the low clouds: only what they let through
      L += T * cl * ci;
      T *= 1.0 - ci * 0.6;
      if (tFirst < 0.0 && ci > 0.01) tFirst = tc;
    }
  }
  if (uProbe == 1) {
    // the same distance fade as the picture, so the sun is hidden exactly when it looks hidden
    float f = tFirst > 0.0 ? exp(-tFirst / 20.0) : 1.0;
    float Tp = 1.0 - (1.0 - T) * mix(0.4, 1.0, f);
    gl_FragColor = vec4(Tp, Tp, Tp, 1.0); return;
  }
  float alpha = 1.0 - T;
  // aerial perspective: far clouds fade into the horizon air (denser, thinner, lower contrast)
  if (tFirst > 0.0) {
    float f = exp(-tFirst / 20.0);
    vec3 haze = skyColor(rd);
    L = L * f + haze * alpha * (1.0 - f) * 0.97;
    alpha *= mix(0.4, 1.0, f);
  }
  // fade in just above the horizon (no hard line where the ground meets the sky)
  float hz = smoothstep(-0.03, 0.02, rd.y);
  L *= hz; alpha *= hz;
  // store: premultiplied radiance (sqrt-encoded /4) and opacity; tiny dither against 8-bit steps
  float dith = (hash12(gl_FragCoord.xy * 1.37 + float(uFace)) - 0.5) / 255.0;
  gl_FragColor = vec4(sqrt(max(L, 0.0) / 4.0) + dith, alpha + dith);
}
`;

// ---------------------------------------------------------------------------------- generation
function fullscreen(mat: THREE.ShaderMaterial) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  m.frustumCulled = false;
  const s = new THREE.Scene();
  s.add(m);
  return s;
}

/** 3D noise volume rendered layer by layer on the GPU (tileable). */
function noiseVolume(renderer: THREE.WebGLRenderer, size: number, body: string) {
  const rt = new THREE.WebGL3DRenderTarget(size, size, size, { depthBuffer: false });
  const tex = rt.texture;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uLayer: { value: 0 }, uSize: { value: size } },
    vertexShader: FULLSCREEN_VS,
    fragmentShader: `precision highp float; uniform float uLayer; uniform float uSize; ${NOISE_GLSL}
      void main(){ vec3 uv = vec3(gl_FragCoord.xy, uLayer + 0.5) / uSize; ${body} }`,
    depthTest: false,
    depthWrite: false,
  });
  const scene = fullscreen(mat);
  const cam = new THREE.Camera();
  const prev = renderer.getRenderTarget();
  for (let z = 0; z < size; z++) {
    mat.uniforms.uLayer.value = z;
    renderer.setRenderTarget(rt, z);
    renderer.render(scene, cam);
  }
  renderer.setRenderTarget(prev);
  mat.dispose();
  return rt;
}

function weatherMap(renderer: THREE.WebGLRenderer, size: number) {
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
  const tex = rt.texture;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: size } },
    vertexShader: FULLSCREEN_VS,
    fragmentShader: `precision highp float; uniform float uSize; ${NOISE_GLSL}
      void main(){
        vec3 uv = vec3(gl_FragCoord.xy / uSize, 0.21);
        // r: big cloud masses (smooth, some large clear gaps); g: medium groups; b, a: streaks for the high veil
        float a = perlinFbm(uv, 3.0, 5) * 0.5 + 0.5;
        float cell = worleyFbm(uv, 3.0);
        float r = clamp(remap(a, 0.0, 1.0, cell * 0.55, 1.0), 0.0, 1.0);
        float g = clamp(perlinFbm(uv + 0.37, 6.0, 4) * 0.6 + 0.5, 0.0, 1.0) * mix(0.6, 1.0, worleyFbm(uv + 0.11, 6.0));
        float b = clamp(perlinFbm(uv + 0.71, 4.0, 6) * 0.55 + 0.5, 0.0, 1.0);
        float c = clamp(perlinFbm(uv + 0.53, 8.0, 5) * 0.55 + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(r, g, b, c);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(fullscreen(mat), new THREE.Camera());
  renderer.setRenderTarget(prev);
  mat.dispose();
  return rt;
}

// ------------------------------------------------------------------------------------- the sky
/** Atmospheric extinction of the sunlight for a sun height (simple Rayleigh + aerosol over an air mass). */
export function sunThroughAir(elevRad: number, out: THREE.Color) {
  const el = Math.max(elevRad, THREE.MathUtils.degToRad(-0.5));
  const deg = THREE.MathUtils.radToDeg(el);
  // Kasten–Young air mass
  const m = 1 / (Math.sin(el) + 0.50572 * Math.pow(Math.max(deg + 6.07995, 0.1), -1.6364));
  // optical depths (R, G, B) [估算]: Rayleigh ∝ λ⁻⁴ plus a light aerosol term
  const tau = [0.045 + 0.06, 0.095 + 0.065, 0.22 + 0.07];
  return out.setRGB(Math.exp(-tau[0] * m), Math.exp(-tau[1] * m), Math.exp(-tau[2] * m));
}

export function createCloudSky(renderer: THREE.WebGLRenderer, quality: 'high' | 'smooth' = 'high') {
  const t0 = performance.now();
  const base = noiseVolume(
    renderer,
    64,
    `float pfbm = mix(1.0, perlinFbm(uv, 4.0, 7), 0.5); pfbm = abs(pfbm * 2.0 - 1.0);
     float w1 = worleyFbm(uv, 4.0);
     gl_FragColor = vec4(clamp(remap(pfbm, 0.0, 1.0, w1, 1.0), 0.0, 1.0), w1, worleyFbm(uv, 8.0), worleyFbm(uv, 16.0));`,
  );
  const detail = noiseVolume(renderer, 32, `gl_FragColor = vec4(worleyFbm(uv, 2.0), worleyFbm(uv, 4.0), worleyFbm(uv, 8.0), 1.0);`);
  const weather = weatherMap(renderer, 512);
  const genMs = performance.now() - t0;

  // ---- cloud renderer (into the cube faces, or a 1×1 sun probe)
  const cu = {
    tBase: { value: base.texture },
    tDetail: { value: detail.texture },
    tWeather: { value: weather.texture },
    uFace: { value: 0 },
    uSize: { value: 1024 },
    uProbe: { value: 0 },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uAmbTop: { value: new THREE.Color(0.5, 0.6, 0.8) },
    uAmbBot: { value: new THREE.Color(0.3, 0.3, 0.32) },
    uOffset: { value: new THREE.Vector2() },
    uBottom: { value: 1.3 },
    uTop: { value: 3.2 },
    uCoverage: { value: 0.45 },
    uDensity: { value: 28 },
    uType: { value: 1 },
    uWeatherScale: { value: 40 },
    uBaseScale: { value: 7 },
    uDetail: { value: 0.35 },
    uCirrus: { value: 0 },
    uSteps: { value: 64 },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uWarm: { value: new THREE.Color() },
    uWarmAmt: { value: 0 },
    uGlow: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  const cloudMat = new THREE.ShaderMaterial({ uniforms: cu, vertexShader: FULLSCREEN_VS, fragmentShader: CLOUD_FS, depthTest: false, depthWrite: false });
  const cloudScene = fullscreen(cloudMat);
  const cam = new THREE.Camera();

  let size = quality === 'high' ? 1024 : 512;
  const makeCube = () => {
    const rt = new THREE.WebGLCubeRenderTarget(size, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    return rt;
  };
  // three snapshots: shown = mix(cubes[a], cubes[b], blend); cubes[c] is being built for the next time step
  let cubes = [makeCube(), makeCube(), makeCube()];
  const probeRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const probeBuf = new Uint8Array(4);

  // ---- the dome material (what the camera sees)
  const du = {
    tA: { value: cubes[0].texture },
    tB: { value: cubes[1].texture },
    uBlend: { value: 0 },
    uZenith: cu.uZenith,
    uHorizon: cu.uHorizon,
    uWarm: cu.uWarm,
    uWarmAmt: cu.uWarmAmt,
    uGlow: cu.uGlow,
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uDisc: { value: 0 },
    uBright: { value: 1 },
    // winter keeps the previous overcast sky exactly (classic = 1)
    uClassic: { value: 0 },
    uOvercast: { value: 0 },
    uCloudAmt: { value: 0.55 },
  };
  const domeMat = new THREE.ShaderMaterial({
    uniforms: du,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube tA; uniform samplerCube tB; uniform float uBlend; uniform float uDisc; uniform float uBright;
      uniform float uClassic; uniform float uOvercast; uniform float uCloudAmt;
      ${SKY_GLSL}
      varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
      float fbm(vec2 p){ float s = 0.0; float a = 0.5; for(int i=0;i<5;i++){ s += a*noise(p); p *= 2.03; a *= 0.5; } return s; }
      vec4 dec(vec4 c) { return vec4(c.rgb * c.rgb * 4.0, c.a); }
      void main(){
        vec3 d = normalize(vDir);
        vec3 col;
        if (uClassic > 0.5) {
          // the previous sky (第二十四轮 winter): gradient, soft cloud layer, overcast deck
          float h = clamp(d.y, -0.2, 1.0);
          col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.55));
          vec2 uv = d.xz / max(d.y + 0.15, 0.05) * 0.9;
          float c = smoothstep(0.45, 0.8, fbm(uv * 1.3 + 3.0));
          vec3 cloud = mix(vec3(0.93), vec3(0.98, 0.97, 0.95), c);
          col = mix(col, cloud, c * uCloudAmt * (1.0 - uOvercast));
          col = mix(col, mix(uHorizon, uZenith, 0.35) * (0.96 + 0.06 * fbm(uv * 0.6)), uOvercast);
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.93, 0.8) * pow(s, 12.0) * 0.35 * (1.0 - uOvercast);
          if (d.y < 0.0) col = mix(col, uHorizon * 0.9, smoothstep(0.0, -0.2, d.y));
        } else {
          vec3 dd = vec3(d.x, max(d.y, -0.02), d.z);
          vec4 c = mix(dec(textureCube(tA, dd)), dec(textureCube(tB, dd)), uBlend);
          float T = 1.0 - c.a;
          col = skyColor(d) * T + c.rgb;
          // the sun's disc (0.53°), only where the clouds let it through; one sun, no flare
          float sd = dot(d, normalize(uSunDir));
          float clear = T * T;
          col += vec3(1.0, 0.96, 0.9) * uDisc * smoothstep(0.999955, 0.999968, sd) * clear;
          // a narrow glare around the disc (≈1–3°), as the eye / a phone sees the sun in a clear gap; no flare
          float ss = max(sd, 0.0);
          col += uWarm * (uDisc / 40.0) * (pow(ss, 4000.0) * 2.5 + pow(ss, 400.0) * 0.35) * clear;
          if (d.y < 0.0) col = mix(col, uHorizon * 0.9, smoothstep(0.0, -0.2, d.y));
        }
        gl_FragColor = vec4(col * uBright, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  // ---- snapshot scheduling
  const FACES = [0, 1, 2, 4, 5]; // −Y (straight down) is never visible
  const PERIOD = 4; // s between snapshots (clouds move slowly: the cross-fade between two is invisible)
  const ROWS = 32; // rows per tile
  type Tile = { face: number; y: number; h: number };
  let tiles: Tile[] = [];
  const makeTiles = () => {
    tiles = [];
    for (const f of FACES) {
      // side faces: rows wholly below the horizon (t > 0.53) are left empty
      const rows = f === 2 ? size : Math.ceil(size * 0.53);
      for (let y = 0; y < rows; y += ROWS) tiles.push({ face: f, y, h: Math.min(ROWS, rows - y) });
    }
  };
  makeTiles();
  let building = 0; // next tile index for cubes[2]
  let blendT = 0; // seconds into the current cross-fade
  let animating = false;
  const offsetNow = new THREE.Vector2();
  const snapOffset = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()];
  const sunT = [1, 1, 1]; // transmittance toward the sun per snapshot
  let wind = new THREE.Vector2(0.004, -0.003);
  let disc = 0;
  let sunScale = 1;
  const sunDir = new THREE.Vector3(0, 1, 0);

  const renderTile = (rt: THREE.WebGLCubeRenderTarget, t: Tile) => {
    cu.uFace.value = t.face;
    rt.scissor.set(0, t.y, size, t.h);
    rt.scissorTest = true;
    rt.viewport.set(0, 0, size, size);
    renderer.setRenderTarget(rt, t.face);
    renderer.render(cloudScene, cam);
  };
  const clearCube = (rt: THREE.WebGLCubeRenderTarget) => {
    const prevC = renderer.getClearColor(new THREE.Color());
    const prevA = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    rt.scissorTest = false;
    for (let f = 0; f < 6; f++) {
      renderer.setRenderTarget(rt, f);
      renderer.clear(true, false, false);
    }
    renderer.setClearColor(prevC, prevA);
  };
  const buildAll = (rt: THREE.WebGLCubeRenderTarget, off: THREE.Vector2) => {
    const prev = renderer.getRenderTarget();
    cu.uOffset.value.copy(off);
    clearCube(rt);
    for (const t of tiles) renderTile(rt, t);
    rt.scissorTest = false;
    renderer.setRenderTarget(prev);
  };
  /** Transmittance toward the sun for an offset (sync read: only at load / preset change). */
  const probeSync = (off: THREE.Vector2) => {
    const prev = renderer.getRenderTarget();
    cu.uOffset.value.copy(off);
    cu.uProbe.value = 1;
    renderer.setRenderTarget(probeRT);
    renderer.render(cloudScene, cam);
    renderer.readRenderTargetPixels(probeRT, 0, 0, 1, 1, probeBuf);
    cu.uProbe.value = 0;
    renderer.setRenderTarget(prev);
    return probeBuf[0] / 255;
  };
  const probeAsync = (off: THREE.Vector2, slot: number) => {
    const prev = renderer.getRenderTarget();
    cu.uOffset.value.copy(off);
    cu.uProbe.value = 1;
    renderer.setRenderTarget(probeRT);
    renderer.render(cloudScene, cam);
    cu.uProbe.value = 0;
    renderer.setRenderTarget(prev);
    const buf = new Uint8Array(4);
    renderer
      .readRenderTargetPixelsAsync(probeRT, 0, 0, 1, 1, buf)
      .then(() => {
        sunT[slot] = buf[0] / 255;
      })
      .catch(() => {});
  };

  const warmScene = new THREE.Scene();
  const warmMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 4), domeMat);
  warmMesh.frustumCulled = false;
  warmScene.add(warmMesh);
  const warmCam = new THREE.PerspectiveCamera(90, 1, 0.1, 10);
  const warm = (rt: THREE.WebGLCubeRenderTarget) => {
    const prev = renderer.getRenderTarget();
    const keep = du.tB.value;
    du.tB.value = rt.texture;
    renderer.setRenderTarget(probeRT);
    renderer.render(warmScene, warmCam);
    renderer.readRenderTargetPixels(probeRT, 0, 0, 1, 1, probeBuf);
    du.tB.value = keep;
    renderer.setRenderTarget(prev);
  };

  const api = {
    material: domeMat,
    genMs,
    /** Apply a look and rebuild everything now (switching season / time of day; ~0.1–0.3 s). */
    setLook(cl: CloudLook, sky: SkyLook, sun: THREE.Vector3, opts: { clearSun?: boolean } = {}) {
      cu.uBottom.value = cl.bottom;
      cu.uTop.value = cl.top;
      cu.uCoverage.value = cl.coverage;
      cu.uDensity.value = cl.density;
      cu.uType.value = cl.type;
      cu.uWeatherScale.value = cl.weatherScale;
      cu.uBaseScale.value = cl.baseScale;
      cu.uDetail.value = cl.detail;
      cu.uCirrus.value = cl.cirrus;
      wind = new THREE.Vector2(cl.wind[0], cl.wind[1]);
      cu.uZenith.value.copy(sky.zenith);
      cu.uHorizon.value.copy(sky.horizon);
      cu.uWarm.value.copy(sky.warm);
      cu.uWarmAmt.value = sky.warmAmt;
      cu.uGlow.value = sky.glow;
      sunScale = cl.sunScale;
      cu.uSunCol.value.copy(sky.sunCol).multiplyScalar(sunScale);
      // sky light on the clouds: the zenith colour from above, the ground (and the horizon) from below
      // (the whole sky hemisphere seen from a cloud is much less blue than the zenith: mostly the bright horizon)
      const grey = (c: THREE.Color, k: number) => {
        const l = (c.r + c.g + c.b) / 3;
        return c.lerp(new THREE.Color(l, l, l), k);
      };
      cu.uAmbTop.value.copy(sky.zenith).lerp(sky.horizon, 0.7);
      grey(cu.uAmbTop.value, 0.6).multiplyScalar(cl.ambient);
      cu.uAmbBot.value.copy(sky.groundCol).lerp(sky.horizon, 0.3);
      grey(cu.uAmbBot.value, 0.5).multiplyScalar(cl.ambient);
      disc = sky.disc;
      api.setSun(sun);
      // start where the sun is not behind a cloud, so the fixed shots and the first minute read clearly
      if (opts.clearSun) {
        for (let k = 0; k < 24; k++) {
          if (probeSync(offsetNow) > 0.97) break;
          offsetNow.x += 1.7;
          offsetNow.y -= 0.9;
        }
      }
      api.rebuild();
    },
    /** Full rebuild of the shown snapshots at the current offset (no cross-fade). */
    rebuild() {
      for (let i = 0; i < 2; i++) snapOffset[i].copy(offsetNow);
      buildAll(cubes[0], offsetNow);
      buildAll(cubes[1], offsetNow);
      sunT[0] = sunT[1] = probeSync(offsetNow);
      // the third cube: cleared and sampled once now, so its first use later costs nothing (a texture that is
      // first sampled after being rendered to can make the driver stall for a whole frame)
      buildAll(cubes[2], offsetNow);
      warm(cubes[2]);
      du.tA.value = cubes[0].texture;
      du.tB.value = cubes[1].texture;
      du.uBlend.value = 0;
      blendT = 0;
      building = 0;
      animating = false;
    },
    setSun(dir: THREE.Vector3) {
      sunDir.copy(dir).normalize();
      cu.uSunDir.value.copy(sunDir);
      du.uSunDir.value.copy(sunDir);
      du.uDisc.value = disc;
    },
    /** Sunlight reaching the clouds (follows the sun height; used by the next snapshots). */
    setSunColor(c: THREE.Color) {
      cu.uSunCol.value.copy(c).multiplyScalar(sunScale);
    },
    setClassic(on: boolean, overcast: number, cloudAmt: number, zen?: THREE.Color, hor?: THREE.Color) {
      du.uClassic.value = on ? 1 : 0;
      du.uOvercast.value = overcast;
      du.uCloudAmt.value = cloudAmt;
      if (on && zen && hor) {
        cu.uZenith.value.copy(zen);
        cu.uHorizon.value.copy(hor);
      }
    },
    get classic() {
      return du.uClassic.value > 0.5;
    },
    setQuality(q: 'high' | 'smooth', faceSize?: number) {
      const s = faceSize ?? (q === 'high' ? 1024 : 512);
      cu.uSteps.value = q === 'high' ? 64 : 44;
      if (s === size) return;
      size = s;
      cu.uSize.value = size;
      for (const c of cubes) c.dispose();
      cubes = [makeCube(), makeCube(), makeCube()];
      makeTiles();
      if (!api.classic) api.rebuild();
    },
    /** Per frame. `move`: clouds drift (off when the daylight is paused or clouds are switched off). */
    update(dt: number, move: boolean) {
      if (api.classic) return;
      if (!move) return;
      offsetNow.addScaledVector(wind, dt);
      if (!animating) {
        // start the pipeline: the next snapshot is one period ahead
        animating = true;
        building = 0;
        blendT = 0;
        snapOffset[2].copy(snapOffset[1]).addScaledVector(wind, PERIOD);
      }
      // build part of the next snapshot (the whole cube within ~70% of a period)
      if (building < tiles.length) {
        const perFrame = Math.max(1, Math.ceil(tiles.length / Math.max(1, (PERIOD * 0.7) / Math.max(dt, 1 / 240))));
        const prev = renderer.getRenderTarget();
        cu.uOffset.value.copy(snapOffset[2]);
        for (let k = 0; k < perFrame && building < tiles.length; k++) renderTile(cubes[2], tiles[building++]);
        cubes[2].scissorTest = false;
        renderer.setRenderTarget(prev);
        if (building >= tiles.length) probeAsync(snapOffset[2], 2);
      }
      blendT += dt;
      du.uBlend.value = Math.min(1, blendT / PERIOD);
      if (blendT >= PERIOD && building >= tiles.length) {
        // rotate: B becomes A, the finished one becomes B, the old A is rebuilt next
        cubes = [cubes[1], cubes[2], cubes[0]];
        snapOffset.push(snapOffset.shift()!);
        sunT.push(sunT.shift()!);
        du.tA.value = cubes[0].texture;
        du.tB.value = cubes[1].texture;
        blendT -= PERIOD;
        du.uBlend.value = Math.min(1, blendT / PERIOD);
        building = 0;
        snapOffset[2].copy(snapOffset[1]).addScaledVector(wind, PERIOD);
        // (no clear needed: every cube was cleared once when first built; the tiles rewrite all sky rows)
      }
    },
    /** 0..1 how much of the sun the visible clouds block right now (same blend as the picture). */
    get sunBlock() {
      if (api.classic) return 0;
      const T = sunT[0] + (sunT[1] - sunT[0]) * du.uBlend.value;
      return 1 - T;
    },
    setBright(b: number) {
      du.uBright.value = b;
    },
    dispose() {
      for (const c of cubes) c.dispose();
      base.dispose();
      detail.dispose();
      weather.dispose();
      probeRT.dispose();
    },
  };
  return api;
}

export type CloudSky = ReturnType<typeof createCloudSky>;
