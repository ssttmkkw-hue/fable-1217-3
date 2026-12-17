// Renderer + cinematic post-processing chain:
//   HDR scene -> ambient occlusion -> depth of field -> bloom -> filmic grade -> AA
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, DepthOfFieldEffect, SMAAEffect, SMAAPreset, Effect, BlendFunction } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { G } from '../gfx/materials.js';

const GRADE_FRAG = /* glsl */ `
uniform float uExposure; uniform float uSaturation; uniform float uContrast;
uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform float uVignette; uniform float uSeed; uniform float uBlack;
vec3 acesFit(vec3 x){
  const mat3 m1 = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
  const mat3 m2 = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  vec3 v = m1 * x;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(m2 * (a / b), 0.0, 1.0);
}
float gHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
  vec3 c = acesFit(max(inputColor.rgb, 0.0) * uExposure);
  vec3 g = pow(c, vec3(1.0 / 2.2));
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, uSaturation);
  g = (g - 0.5) * uContrast + 0.5;
  g += uShadowTint * (1.0 - smoothstep(0.0, 0.55, l)) + uHighTint * smoothstep(0.45, 1.0, l);
  vec2 q = uv - 0.5;
  float v = smoothstep(0.95, 0.28, length(q * vec2(1.0, 0.82)));
  g *= mix(1.0, v, uVignette);
  g += (gHash(uv * 1733.0 + uSeed) - 0.5) * (2.0 / 255.0);
  g *= uBlack;
  outputColor = vec4(pow(max(g, 0.0), vec3(2.2)), 1.0);
}`;

class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', GRADE_FRAG, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map([
        ['uExposure', new THREE.Uniform(1.0)],
        ['uSaturation', new THREE.Uniform(1.12)],
        ['uContrast', new THREE.Uniform(1.06)],
        ['uShadowTint', new THREE.Uniform(new THREE.Vector3(0, 0.01, 0.03))],
        ['uHighTint', new THREE.Uniform(new THREE.Vector3(0.03, 0.015, -0.01))],
        ['uVignette', new THREE.Uniform(0.55)],
        ['uSeed', new THREE.Uniform(0)],
        ['uBlack', new THREE.Uniform(1)],
      ]),
    });
  }
}

export const QUALITY = {
  low: { scale: 0.7, shadow: 1024, ao: false, dof: false, smaa: false, bloomLevels: 5, density: 0.5 },
  medium: { scale: 0.85, shadow: 2048, ao: true, aoMode: 'Low', dof: false, smaa: true, bloomLevels: 6, density: 0.75 },
  high: { scale: 1.0, shadow: 4096, ao: true, aoMode: 'Medium', dof: true, smaa: true, bloomLevels: 7, density: 1.0 },
};

export class Gfx {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 900);
    this.qualityName = quality;
    this.q = QUALITY[quality];
    this.maxPixelRatio = 1.5;
    this._build();
    this.resize();
  }

  _build() {
    const { renderer, scene, camera, q } = this;
    if (this.composer) this.composer.dispose();
    const composer = this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
    composer.addPass(new RenderPass(scene, camera));
    this.ao = null;
    if (q.ao) {
      const ao = this.ao = new N8AOPostPass(scene, camera, 1, 1);
      ao.configuration.aoRadius = 1.6;
      ao.configuration.distanceFalloff = 1.0;
      ao.configuration.intensity = 2.6;
      ao.configuration.halfRes = true;
      ao.configuration.transparencyAware = false;
      ao.configuration.color = new THREE.Color(0.02, 0.03, 0.06);
      ao.setQualityMode(q.aoMode);
      ao.configuration.halfRes = true;
      composer.addPass(ao);
    }
    this.dof = null;
    if (q.dof) {
      this.dof = new DepthOfFieldEffect(camera, { focusDistance: 16, focusRange: 26, bokehScale: 1.6, resolutionScale: 0.5 });
      this.dofPass = new EffectPass(camera, this.dof);
      composer.addPass(this.dofPass);
    }
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.35, intensity: 0.9, radius: 0.78, levels: q.bloomLevels });
    this.grade = this.grade || new GradeEffect();
    composer.addPass(new EffectPass(camera, this.bloom, this.grade));
    if (q.smaa) composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })));
  }

  setQuality(name) {
    if (!QUALITY[name] || name === this.qualityName) return;
    this.qualityName = name; this.q = QUALITY[name];
    this._build(); this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio) * this.q.scale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.getDrawingBufferSize(G.uRes.value);
  }

  /** mood: { exposure, saturation, contrast, vignette, shadowTint[3], highTint[3], bloom, bloomThreshold } */
  applyMood(m) {
    const u = this.grade.uniforms;
    u.get('uExposure').value = m.exposure;
    u.get('uSaturation').value = m.saturation;
    u.get('uContrast').value = m.contrast;
    u.get('uVignette').value = m.vignette;
    u.get('uShadowTint').value.fromArray(m.shadowTint);
    u.get('uHighTint').value.fromArray(m.highTint);
    this.bloom.intensity = m.bloom;
    this.bloom.luminanceMaterial.threshold = m.bloomThreshold;
    if (this.ao) this.ao.configuration.intensity = m.ao ?? 2.6;
  }

  setFocus(distance, range, bokeh) {
    if (!this.dof) return;
    this.dof.cocMaterial.focusDistance = distance;
    this.dof.cocMaterial.focusRange = range;
    this.dof.bokehScale = bokeh;
    this.dofPass.enabled = bokeh > 0.05;
  }

  /** v: 0 = clear picture, 1 = fully black */
  setBlack(v) { this.grade.uniforms.get('uBlack').value = 1 - v; }

  render(dt) {
    this.grade.uniforms.get('uSeed').value = (performance.now() % 1000) / 37;
    this.renderer.info.reset();
    this.composer.render(dt);
  }
}
