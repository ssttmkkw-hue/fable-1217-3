// Material framework: every surface in the game is a physically based material
// extended with shared "world" behaviour — wind, triplanar projection, moss growth,
// painterly rim light, foliage translucency, height-based atmospheric scattering and
// foreground dither-fading so scenery never hides the hero.
import * as THREE from 'three';

/** Uniforms shared by every material (updated once per frame). */
export const G = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector4(0.85, 0.35, 0.22, 1) }, // dir.x, dir.z, strength, speed
  uPlayerPos: { value: new THREE.Vector3(0, -999, 0) },
  uSunDir: { value: new THREE.Vector3(-0.35, 0.75, -0.55).normalize() },
  uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
  uFogColor: { value: new THREE.Color(0.5, 0.6, 0.7) },
  uFogSunColor: { value: new THREE.Color(1, 0.85, 0.6) },
  uFogParams: { value: new THREE.Vector4(0.012, 0.08, 0, 0.95) }, // density, height falloff, base height, max opacity
  uFade: { value: new THREE.Vector4(0, 0, 10, 0) }, // hero ndc.xy, hero view distance, enabled
  uRes: { value: new THREE.Vector2(1280, 720) },
  uNoiseTex: { value: null },
  uRimColor: { value: new THREE.Color(0.6, 0.8, 1.0) },
  uGlow: { value: 1 }, // global emissive pulse multiplier
};

export const ATMO_GLSL = /* glsl */ `
uniform vec3 uFogColor; uniform vec3 uFogSunColor; uniform vec3 uSunDir; uniform vec4 uFogParams;
float atmoAmount(vec3 wp){
  vec3 v = wp - cameraPosition; float d = length(v); vec3 dir = v / max(d, 1e-4);
  float k = uFogParams.y; float dy = dir.y; if (abs(dy) < 1e-3) dy = 1e-3;
  float amt = uFogParams.x * exp(clamp(-k * (cameraPosition.y - uFogParams.z), -12.0, 5.0)) * (1.0 - exp(-d * dy * k)) / (dy * k);
  return clamp(1.0 - exp(-amt), 0.0, uFogParams.w);
}
vec3 atmoColor(vec3 wp){
  vec3 dir = normalize(wp - cameraPosition);
  float s = pow(max(dot(dir, uSunDir), 0.0), 5.0);
  return mix(uFogColor, uFogSunColor, s);
}
vec3 applyAtmo(vec3 col, vec3 wp){ return mix(col, atmoColor(wp), atmoAmount(wp)); }
`;

export const WIND_GLSL = /* glsl */ `
uniform float uTime; uniform vec4 uWind; uniform vec3 uPlayerPos;
vec3 windOffset(vec3 wp, float w){
  float ph = dot(wp.xz, vec2(0.13, 0.09));
  float t = uTime * uWind.w;
  float gust = sin(t * 0.8 + ph) * 0.55 + sin(t * 1.7 + ph * 2.3 + 1.3) * 0.3 + 0.35;
  float flutter = sin(t * 5.3 + wp.x * 3.1 + wp.y * 2.3 + wp.z * 2.7) * 0.5 + sin(t * 7.9 + wp.x * 5.7 - wp.z * 4.1) * 0.3;
  vec2 d = uWind.xy * (gust + flutter * 0.22) * uWind.z * w;
  return vec3(d.x, -length(d) * 0.22 + flutter * 0.03 * w * uWind.z, d.y);
}
vec3 bendOffset(vec3 wp, float w){
  vec3 dp = wp - uPlayerPos; float dd = length(dp.xz);
  float push = (1.0 - smoothstep(0.15, 1.25, dd)) * w * step(abs(dp.y - 0.2), 1.3);
  return vec3(normalize(dp.xz + 1e-4) * push * 0.55, -push * 0.3).xzy;
}
`;

const DITHER_GLSL = /* glsl */ `
uniform vec4 uFade; uniform vec2 uRes;
float bayer4(vec2 p){
  ivec2 i = ivec2(mod(p, 4.0));
  int idx = i.x + i.y * 4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[idx] + 0.5) / 16.0;
}
`;

let _id = 0;

/**
 * Extends a built-in material in place.
 * opts: wind, bend, triplanar (texture repeats per metre), triObject, moss [lo, hi, amount],
 *       mossColor, rim, translucent, fade, glowPulse
 */
export function enhance(mat, opts = {}) {
  const o = opts;
  const key = `e${++_id}`; // each enhanced material owns its program (cheap; few dozen materials)
  mat.userData.eopts = o;
  const depthOnly = mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial;
  const mossColor = new THREE.Color(o.mossColor || 0x3d6b14);
  mat.onBeforeCompile = (shader) => {
    const U = shader.uniforms;
    for (const k of Object.keys(G)) U[k] = G[k];
    U.uTri = { value: o.triplanar || 1 };
    U.uMoss = { value: new THREE.Vector3(...(o.moss || [0, 1, 0])) };
    U.uMossColor = { value: mossColor };
    U.uRim = { value: o.rim || 0 };
    U.uTrans = { value: o.translucent || 0 };
    U.uGlowPower = mat.userData.glowPower || (mat.userData.glowPower = { value: o.glow || 0 });
    mat.userData.shader = shader;

    const D = [];
    if (o.wind) D.push('#define E_WIND');
    if (o.bend) D.push('#define E_BEND');
    if (o.triplanar) D.push('#define E_TRI');
    if (o.triObject) D.push('#define E_TRIOBJ');
    if (o.moss) D.push('#define E_MOSS');
    if (o.fade) D.push('#define E_FADE');
    if (o.translucent) D.push('#define E_TRANS');
    if (o.rim) D.push('#define E_RIM');
    if (o.glowPulse) D.push('#define E_PULSE');
    if (o.glow) D.push('#define E_GLOW');
    if (o.noFlip) D.push('#define E_NOFLIP');
    if (o.noNear) D.push('#define E_NONEAR');
    if (o.splat) { D.push('#define E_SPLAT'); U.uDirtMap = { value: o.splat.dirt.map }; U.uDirtN = { value: o.splat.dirt.normalMap }; U.uRockMap = { value: o.splat.rock.map }; }
    const defs = D.join('\n') + '\n';

    // ---------------- vertex ----------------
    let vs = shader.vertexShader;
    vs = vs.replace('#include <common>', `#include <common>\n${defs}
      varying vec3 vWPos; varying vec3 vWNormal; varying vec3 vOPos;
      #ifdef E_GLOW
      attribute float aGlow; varying float vGlow;
      #endif
      #if defined(E_WIND) || defined(E_BEND)
      attribute float aWind;
      ${WIND_GLSL}
      #endif`);
    vs = vs.replace('#include <project_vertex>', /* glsl */ `
      vec4 ewp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        ewp = instanceMatrix * ewp;
      #endif
      ewp = modelMatrix * ewp;
      #ifdef E_WIND
        ewp.xyz += windOffset(ewp.xyz, aWind);
      #endif
      #ifdef E_BEND
        ewp.xyz += bendOffset(ewp.xyz, aWind);
      #endif
      vWPos = ewp.xyz; vOPos = position;
      #ifdef E_GLOW
        vGlow = aGlow;
      #endif
      vec4 mvPosition = viewMatrix * ewp;
      gl_Position = projectionMatrix * mvPosition;
      ${depthOnly ? '' : `
      vec3 ewn = objectNormal;
      #ifdef USE_INSTANCING
        ewn = mat3(instanceMatrix) * ewn;
      #endif
      vWNormal = normalize(mat3(modelMatrix) * ewn);`}
    `);
    shader.vertexShader = vs;
    if (depthOnly) return;

    // ---------------- fragment ----------------
    let fs = shader.fragmentShader;
    fs = fs.replace('#include <common>', `#include <common>\n${defs}
      varying vec3 vWPos; varying vec3 vWNormal; varying vec3 vOPos;
      uniform float uTri; uniform vec3 uMoss; uniform vec3 uMossColor; uniform float uRim; uniform float uTrans;
      uniform sampler2D uNoiseTex; uniform vec3 uRimColor; uniform vec3 uSunColor; uniform float uTime; uniform float uGlow;
      float eAO = 1.0; float eMoss = 0.0; float sPath = 0.0; float sRock = 0.0;
      #ifdef E_SPLAT
      uniform sampler2D uDirtMap; uniform sampler2D uDirtN; uniform sampler2D uRockMap;
      #endif
      #ifdef E_GLOW
      varying float vGlow; uniform float uGlowPower;
      #endif
      ${ATMO_GLSL}
      ${DITHER_GLSL}
    `);
    fs = fs.replace('vec4 diffuseColor = vec4( diffuse, opacity );', /* glsl */ `
      vec4 diffuseColor = vec4( diffuse, opacity );
      // near-lens dissolve: scenery that drifts into the camera melts away instead of filling the frame
      #ifndef E_NONEAR
      { float nd = length(vViewPosition); if (nd < 4.5 && smoothstep(1.0, 4.5, nd) < bayer4(gl_FragCoord.xy)) discard; }
      #endif
      #ifdef E_FADE
      if (uFade.w > 0.5 && vViewPosition.z < uFade.z - 1.5) {
        vec2 fd = (gl_FragCoord.xy / uRes * 2.0 - 1.0 - uFade.xy) * vec2(uRes.x / uRes.y, 1.0);
        float fa = smoothstep(0.16, 0.5, length(fd * vec2(1.0, 0.75)));
        fa = mix(fa, 1.0, smoothstep(uFade.z - 3.5, uFade.z - 1.5, vViewPosition.z));
        if (fa < bayer4(gl_FragCoord.xy)) discard;
      }
      #endif
      vec3 eWN = normalize(vWNormal);
      #ifdef E_TRI
        #ifdef E_TRIOBJ
          vec3 tpP = vOPos * uTri;
        #else
          vec3 tpP = vWPos * uTri;
        #endif
        vec3 tpW = pow(abs(eWN), vec3(5.0)); tpW /= (tpW.x + tpW.y + tpW.z);
      #endif
    `);
    fs = fs.replace('#include <map_fragment>', /* glsl */ `
      #ifdef E_SPLAT
        vec2 sUv = vWPos.xz * 0.21;
        vec3 sGc = mix(texture2D(map, sUv).rgb, texture2D(map, sUv * 0.27 + 0.31).rgb * 1.15, 0.45);
        vec3 sDc = texture2D(uDirtMap, vWPos.xz * 0.27).rgb;
        vec3 sW = pow(abs(eWN), vec3(5.0)); sW /= (sW.x + sW.y + sW.z);
        vec3 sRc = texture2D(uRockMap, vWPos.zy * 0.2).rgb * sW.x + texture2D(uRockMap, vWPos.xz * 0.2).rgb * sW.y + texture2D(uRockMap, vWPos.xy * 0.2).rgb * sW.z;
        float sN = texture2D(uNoiseTex, vWPos.xz * 0.09).r; float sN2 = texture2D(uNoiseTex, vWPos.xz * 0.37).g;
        sPath = smoothstep(0.3, 0.62, vMapUv.x + (sN - 0.5) * 0.35 + (sN2 - 0.5) * 0.3);
        sRock = smoothstep(0.34, 0.58, 1.0 - eWN.y + (sN2 - 0.5) * 0.16);
        diffuseColor.rgb *= mix(mix(sGc, sDc, sPath), sRc, sRock);
      #elif defined(E_TRI) && defined(USE_MAP)
        diffuseColor *= texture2D(map, tpP.zy) * tpW.x + texture2D(map, tpP.xz) * tpW.y + texture2D(map, tpP.xy) * tpW.z;
      #else
        #include <map_fragment>
      #endif
    `);
    fs = fs.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      #ifdef E_MOSS
        float mN = texture2D(uNoiseTex, vWPos.xz * 0.045 + vWPos.y * 0.02).r;
        vec4 mD = texture2D(uNoiseTex, vWPos.xz * 0.31 + vWPos.yy * 0.23);
        eMoss = smoothstep(uMoss.x, uMoss.y, eWN.y + (mN - 0.5) * 1.1 + (mD.g - 0.5) * 0.5) * uMoss.z;
        diffuseColor.rgb = mix(diffuseColor.rgb, uMossColor * (0.45 + 1.1 * mD.g) * mix(vec3(0.75, 0.95, 0.8), vec3(1.25, 1.1, 0.7), mN), eMoss);
      #endif
    `);
    fs = fs.replace('#include <roughnessmap_fragment>', /* glsl */ `
      float roughnessFactor = roughness;
      #ifdef USE_ROUGHNESSMAP
        #ifdef E_TRI
          vec4 texelRoughness = texture2D(roughnessMap, tpP.zy) * tpW.x + texture2D(roughnessMap, tpP.xz) * tpW.y + texture2D(roughnessMap, tpP.xy) * tpW.z;
        #else
          vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
        #endif
        roughnessFactor *= texelRoughness.g;
        eAO = texelRoughness.r;
      #endif
      #ifdef E_SPLAT
        roughnessFactor = mix(0.94, 0.8, sRock);
      #endif
      roughnessFactor = mix(roughnessFactor, 0.95, eMoss);
      eAO = mix(eAO, 1.0, eMoss * 0.6);
    `);
    fs = fs.replace('#include <normal_fragment_maps>', /* glsl */ `
      #ifdef E_SPLAT
        vec3 sn = texture2D(normalMap, sUv).xyz * 2.0 - 1.0;
        vec3 sd = texture2D(uDirtN, vWPos.xz * 0.27).xyz * 2.0 - 1.0;
        vec2 sxy = mix(sn.xy, sd.xy, sPath) * normalScale.x * (1.0 - sRock * 0.3);
        normal = normalize(mat3(viewMatrix) * normalize(eWN + vec3(sxy.x, 0.0, -sxy.y)));
      #elif defined(E_TRI) && defined(USE_NORMALMAP)
        vec3 tnx = texture2D(normalMap, tpP.zy).xyz * 2.0 - 1.0;
        vec3 tny = texture2D(normalMap, tpP.xz).xyz * 2.0 - 1.0;
        vec3 tnz = texture2D(normalMap, tpP.xy).xyz * 2.0 - 1.0;
        float tns = normalScale.x * (1.0 - eMoss * 0.6);
        tnx.xy *= tns; tny.xy *= tns; tnz.xy *= tns;
        tnx = vec3(tnx.xy + eWN.zy, abs(tnx.z) * eWN.x);
        tny = vec3(tny.xy + eWN.xz, abs(tny.z) * eWN.y);
        tnz = vec3(tnz.xy + eWN.xy, abs(tnz.z) * eWN.z);
        vec3 tWN = normalize(tnx.zyx * tpW.x + tny.xzy * tpW.y + tnz.xyz * tpW.z);
        normal = normalize(mat3(viewMatrix) * tWN);
      #else
        #include <normal_fragment_maps>
      #endif
    `);
    fs = fs.replace('#include <normal_fragment_begin>', /* glsl */ `
      #include <normal_fragment_begin>
      #ifdef E_NOFLIP
        normal = normalize(vNormal);
        #ifdef USE_NORMALMAP_TANGENTSPACE
          tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv);
        #endif
      #endif
    `);
    fs = fs.replace('#include <emissivemap_fragment>', /* glsl */ `
      #include <emissivemap_fragment>
      #ifdef E_GLOW
        totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlowPower;
      #endif
      #ifdef E_PULSE
        totalEmissiveRadiance *= uGlow * (0.82 + 0.18 * sin(uTime * 1.7 + vWPos.x * 0.6 + vWPos.z * 0.4));
      #endif
    `);
    fs = fs.replace('#include <lights_fragment_end>', /* glsl */ `
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= eAO;
      reflectedLight.indirectSpecular *= mix(1.0, eAO, 0.7);
      reflectedLight.directDiffuse *= mix(1.0, eAO, 0.45);
    `);
    fs = fs.replace('#include <opaque_fragment>', /* glsl */ `
      vec3 eV = normalize(cameraPosition - vWPos);
      #ifdef E_TRANS
        float eBack = pow(saturate(dot(-eV, uSunDir)), 2.0) * 0.9 + saturate(dot(-eWN, uSunDir)) * 0.35;
        outgoingLight += diffuseColor.rgb * uSunColor * eBack * uTrans;
      #endif
      #ifdef E_RIM
        float eFres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.5);
        outgoingLight += uRimColor * eFres * uRim * (0.35 + 0.65 * saturate(eWN.y * 0.5 + 0.5)) * eAO;
      #endif
      #include <opaque_fragment>
    `);
    fs = fs.replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyAtmo(gl_FragColor.rgb, vWPos);');
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** The material library — created once textures are baked. */
export const M = {};
export let TEX = null;

function std(tex, props = {}, opts = {}) {
  const { repeat, ...rest } = props;
  const m = new THREE.MeshStandardMaterial({
    map: tex ? tex.map : null,
    normalMap: tex ? tex.normalMap : null,
    roughnessMap: tex ? tex.orm : null,
    metalnessMap: tex && props.metalness ? tex.orm : null,
    roughness: 1, metalness: 0, vertexColors: true,
    ...rest,
  });
  return enhance(m, opts);
}

/** Creates a tinted variant of a textured material (for clothing, metals, banners…). */
export function variant(texName, props = {}, opts = {}) { return std(TEX[texName], props, opts); }

/** Shadow-pass material for alpha-tested, wind-animated cards. */
export function depthFor(mat) {
  const o = mat.userData.eopts || {};
  const d = new THREE.MeshDepthMaterial({ map: mat.map, alphaTest: mat.alphaTest || 0, side: mat.side });
  return enhance(d, { wind: o.wind, bend: o.bend });
}

export function initMaterials(tex) {
  TEX = tex;
  G.uNoiseTex.value = tex.noise.map;
  const S = THREE.FrontSide, DS = THREE.DoubleSide;
  const moss = 0x4a7a16;

  // --- nature
  M.bark = std(tex.bark, { normalScale: new THREE.Vector2(1.5, 1.5) }, { moss: [0.35, 0.95, 0.85], mossColor: moss, rim: 0.25, fade: true });
  M.barkFar = std(tex.bark, { normalScale: new THREE.Vector2(1, 1) }, { moss: [0.4, 1.0, 0.6], mossColor: moss });
  M.rock = std(tex.rock, { normalScale: new THREE.Vector2(1.3, 1.3) }, { triplanar: 0.42, moss: [0.25, 0.8, 1.0], mossColor: moss, rim: 0.18, fade: true });
  M.rockBare = std(tex.rock, { normalScale: new THREE.Vector2(1.3, 1.3) }, { triplanar: 0.42, moss: [0.6, 1.1, 0.7], mossColor: moss, fade: true });
  M.cliff = std(tex.rock, { normalScale: new THREE.Vector2(1.5, 1.5) }, { triplanar: 0.2, moss: [0.3, 0.85, 1.0], mossColor: moss });
  M.caveRock = std(tex.caveRock, { normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 1.3 }, { triplanar: 0.24, rim: 0.3, fade: true });
  M.caveFloor = std(tex.caveRock, { normalScale: new THREE.Vector2(1.2, 1.2), color: 0xb8b4c8 }, { triplanar: 0.33, moss: [0.55, 1.0, 0.65], mossColor: 0x1f6a66 });
  M.dirt = std(tex.dirt, {}, { triplanar: 0.36 });
  M.mossMat = std(tex.moss, {}, { triplanar: 0.6 });
  M.wood = std(tex.wood, { normalScale: new THREE.Vector2(1.2, 1.2) }, { rim: 0.12, fade: true });
  M.woodDark = std(tex.wood, { color: 0x8a7868 }, { moss: [0.55, 1.0, 0.6], mossColor: moss, fade: true });
  M.rope = std(tex.fabric, { color: 0xa98b5c, roughness: 1 }, { fade: true });

  // --- foliage cards (leaf atlas). Colour comes from vertex tints.
  const leafBase = { alphaTest: 0.42, side: DS, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.9, envMapIntensity: 0.4 };
  M.leaf = std(tex.leaves, { ...leafBase }, { wind: true, noFlip: true, translucent: 0.55, fade: true });
  M.leafStill = std(tex.leaves, { ...leafBase }, { wind: true, noFlip: true, translucent: 0.4 });
  M.plant = std(tex.leaves, { ...leafBase }, { wind: true, noFlip: true, bend: true, translucent: 0.45, fade: true });
  M.leaf.userData.depthMat = depthFor(M.leaf);
  M.leafStill.userData.depthMat = depthFor(M.leafStill);
  M.plant.userData.depthMat = depthFor(M.plant);
  M.terrain = std(tex.grass, { normalScale: new THREE.Vector2(1.1, 1.1) }, { splat: { dirt: tex.dirt, rock: tex.rock } });
  // solid inner canopy volume + bushes
  M.canopyCore = std(null, { color: 0xffffff, roughness: 1 }, { wind: true, fade: true });
  M.canopyCore.userData.depthMat = depthFor(M.canopyCore);
  // grass blades & flower geometry (vertex coloured, no texture)
  M.grass = std(null, { side: DS, roughness: 0.85, envMapIntensity: 0.3 }, { noFlip: true, wind: true, bend: true, translucent: 0.35 });
  M.flower = std(null, { side: DS, roughness: 0.7, envMapIntensity: 0.4 }, { noFlip: true, wind: true, bend: true, translucent: 0.5, fade: true });
  M.mushroom = std(null, { roughness: 0.55, envMapIntensity: 0.6 }, { rim: 0.35, fade: true });
  M.glowMushroom = std(null, { roughness: 0.5 }, { rim: 0.4, glow: 3.2, glowPulse: true, fade: true });
  M.glowPlant = std(null, { side: DS, roughness: 0.6 }, { noFlip: true, wind: true, bend: true, glow: 2.6, glowPulse: true, translucent: 0.4, fade: true });
  M.glowLeaf = std(tex.leaves, { ...leafBase }, { wind: true, noFlip: true, glow: 2.4, glowPulse: true, translucent: 0.4, fade: true });

  // --- architecture
  M.bricks = std(tex.bricks, { normalScale: new THREE.Vector2(1.6, 1.6) }, { moss: [0.45, 1.05, 0.9], mossColor: moss, rim: 0.12, fade: true });
  M.bricksIn = std(tex.bricks, { normalScale: new THREE.Vector2(1.6, 1.6), color: 0xd8cfc4 }, { rim: 0.1, fade: true });
  M.flagstone = std(tex.flagstone, { normalScale: new THREE.Vector2(1.4, 1.4) }, { moss: [0.7, 1.2, 0.5], mossColor: moss });
  M.flagstoneIn = std(tex.flagstone, { normalScale: new THREE.Vector2(1.4, 1.4), color: 0xcfc6bb, envMapIntensity: 1.2 }, {});
  M.carved = std(tex.carved, { normalScale: new THREE.Vector2(1, 1) }, { triplanar: 0.55, triObject: true, moss: [0.5, 1.0, 0.75], mossColor: moss, rim: 0.2, fade: true });
  M.carvedClean = std(tex.carved, {}, { triplanar: 0.55, triObject: true, rim: 0.2, fade: true });
  M.stoneBlock = std(tex.rock, { color: 0xc9c2b4 }, { triplanar: 0.5, triObject: true, moss: [0.45, 1.0, 0.8], mossColor: moss, rim: 0.15, fade: true });
  M.shingles = std(tex.shingles, { normalScale: new THREE.Vector2(1.6, 1.6), envMapIntensity: 1.2 }, { moss: [0.75, 1.15, 0.5], mossColor: moss, rim: 0.2 });
  M.iron = std(tex.metal, { color: 0x4a4744, metalness: 1, roughness: 1.1 }, { triplanar: 1.2, triObject: true, fade: true });
  M.gold = std(tex.metal, { color: 0xe6b450, metalness: 1, roughness: 0.75, envMapIntensity: 1.6 }, { triplanar: 1.5, triObject: true, rim: 0.3, fade: true });
  M.bronze = std(tex.metal, { color: 0xa8743c, metalness: 1, roughness: 0.9, envMapIntensity: 1.3 }, { triplanar: 1.5, triObject: true, fade: true });
  M.cloth = std(tex.fabric, { side: DS, roughness: 1 }, { wind: true, translucent: 0.25, fade: true });
  M.cloth.userData.depthMat = depthFor(M.cloth);
  M.carpet = std(tex.fabric, { roughness: 1 }, {});
  // --- light & magic
  M.emissive = std(null, { roughness: 0.5 }, { glow: 4.0, fade: true });
  M.dark = std(null, { color: 0x050506, roughness: 1 }, {});
  M.crystal = std(null, { roughness: 0.12, metalness: 0.0, flatShading: true, envMapIntensity: 3.0 }, { glow: 2.4, glowPulse: true, rim: 1.8, fade: true });
  M.crystalDim = std(null, { roughness: 0.2, metalness: 0.0, flatShading: true, envMapIntensity: 2.0 }, { glow: 0.5, rim: 1.0, fade: true });
  M.runeGlow = std(null, { roughness: 0.6 }, { glow: 3.0, glowPulse: true });
  return M;
}
