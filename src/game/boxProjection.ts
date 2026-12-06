import * as THREE from 'three';

/**
 * Box-projected (parallax-corrected) environment reflections for one material (第十六轮).
 *
 * The room's reflection probe is a cube map captured at one point in the middle of the room. Used as-is
 * it behaves as if the room were infinitely large: on the front screen a window's reflection lands in
 * the wrong place, stays put while you walk and is far too sharp. Here the reflected ray is intersected
 * with the room's box first and the probe is looked up toward that hit point, so reflections of the
 * windows, lamps and walls sit where those things really are and shift correctly with the camera.
 * Limit: the probe sees the room from its centre — objects near the screen (the lectern) are not
 * reflected in perfect parallax, and the probe updates only now and then (see Game.rebakeProbe).
 */
export function applyBoxProjection(material: THREE.MeshStandardMaterial, boxMin: THREE.Vector3, boxMax: THREE.Vector3, probePos: THREE.Vector3) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    sh.uniforms.bpBoxMin = { value: boxMin };
    sh.uniforms.bpBoxMax = { value: boxMax };
    sh.uniforms.bpProbePos = { value: probePos };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBpWorldPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBpWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBpWorldPos;
        uniform vec3 bpBoxMin;
        uniform vec3 bpBoxMax;
        uniform vec3 bpProbePos;
        vec3 boxProject( vec3 dir ) {
          vec3 d = normalize( dir );
          vec3 tMax = ( bpBoxMax - vBpWorldPos ) / d;
          vec3 tMin = ( bpBoxMin - vBpWorldPos ) / d;
          vec3 t = vec3( d.x > 0.0 ? tMax.x : tMin.x, d.y > 0.0 ? tMax.y : tMin.y, d.z > 0.0 ? tMax.z : tMin.z );
          float hit = min( min( t.x, t.y ), t.z );
          return vBpWorldPos + d * hit - bpProbePos;
        }`,
      )
      .replace(
        '#include <envmap_physical_pars_fragment>',
        THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
          'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
          'reflectVec = boxProject( transformDirectionByInverseViewMatrix( reflectVec, viewMatrix ) );',
        ),
      );
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : '') + '|boxproj';
  material.needsUpdate = true;
}
