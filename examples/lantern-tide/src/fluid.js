import { TUNING } from './tuning.js';
// Pointer-driven smoke: a small GPU fluid made of two ping-pong textures. `velocity` holds a 2D velocity field in uv
// units per second; `dye` holds a density. Each frame the velocity is advected through itself, stirred with a little
// turbulence that scales with its own speed (so only moving smoke folds), and decays; the dye is advected through the
// velocity and fades at a fixed half-life. Splats add velocity and dye along the pointer path. There is no pressure
// solve: the folds come from the turbulence term, which is all a soft smoke ribbon needs.
export const FLUID = TUNING.smoke;

const vertex = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const noise = /* glsl */`
  vec2 hash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return -1.0 + 2.0 * fract(sin(p) * 43758.5453); }
  float gnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(dot(hash2(i), f), dot(hash2(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
               mix(dot(hash2(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash2(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
  }
  vec2 curl(vec2 p) { float e = 0.05; return vec2(gnoise(p + vec2(0, e)) - gnoise(p - vec2(0, e)), -(gnoise(p + vec2(e, 0)) - gnoise(p - vec2(e, 0)))) / (2.0 * e); }
`;

const advectFragment = /* glsl */`
  precision highp float;
  uniform sampler2D uVelocity; uniform sampler2D uSource; uniform float uDt; uniform float uFade; uniform float uTurbulence; uniform float uTime;
  varying vec2 vUv;
  ${noise}
  void main() {
    vec2 v = texture2D(uVelocity, vUv).xy;
    // Folding comes from warping the look-up point with curl noise in proportion to the local speed: it is bounded
    // (it moves the sample by at most a few texels), so it cannot feed back into the velocity and blow up.
    float speed = length(v);
    vec2 warp = curl(vUv * 3.0 + vec2(uTime * 0.07, -uTime * 0.05)) * uTurbulence * 0.012 * min(speed, 1.5);
    vec2 back = vUv - v * uDt * vec2(0.5625, 1.0) + warp;   // velocity is in height units per second; x is scaled by 9/16
    gl_FragColor = texture2D(uSource, back) * uFade;
  }`;


const splatFragment = /* glsl */`
  precision highp float;
  #define N ${FLUID.maxSplats}
  uniform sampler2D uSource; uniform vec4 uSplat[N]; uniform vec4 uExtra[N];   // xy position, zw velocity; x radius, y dye
  uniform float uAspect; uniform float uIsVelocity;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(uSource, vUv);
    for (int i = 0; i < N; i++) {
      float radius = uExtra[i].x;
      if (radius <= 0.0) continue;
      vec2 d = (vUv - uSplat[i].xy) * vec2(uAspect, 1.0);
      float w = exp(-dot(d, d) / radius);
      if (uIsVelocity > 0.5) base.xy += uSplat[i].zw * w;
      else base.x = min(base.x + uExtra[i].y * w, 1.6);
    }
    gl_FragColor = base;
  }`;

export function createFluid({ THREE, renderer }) {
  const makeTarget = ({ width, height }) => new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false, stencilBuffer: false,
  });
  const pair = (size) => { const a = makeTarget(size), b = makeTarget(size); return { read: a, write: b, swap() { [this.read, this.write] = [this.write, this.read]; } }; };
  const vel = pair(FLUID.velocity), dye = pair(FLUID.dye);

  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; scene.add(quad);
  const vec4s = () => Array.from({ length: FLUID.maxSplats }, () => new THREE.Vector4());
  const advect = new THREE.ShaderMaterial({
    uniforms: { uVelocity: { value: null }, uSource: { value: null }, uDt: { value: 0 }, uFade: { value: 1 }, uTurbulence: { value: FLUID.turbulence }, uTime: { value: 0 } },
    vertexShader: vertex, fragmentShader: advectFragment, depthTest: false, depthWrite: false,
  });
  const splat = new THREE.ShaderMaterial({
    uniforms: { uSource: { value: null }, uSplat: { value: vec4s() }, uExtra: { value: vec4s() }, uAspect: { value: 16 / 9 }, uIsVelocity: { value: 0 } },
    vertexShader: vertex, fragmentShader: splatFragment, depthTest: false, depthWrite: false,
  });

  function run(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  }
  const clearPair = (p) => { for (const t of [p.read, p.write]) { renderer.setRenderTarget(t); renderer.setClearColor(0x000000, 0); renderer.clear(); } };

  const api = {
    get dye() { return dye.read.texture; },
    get velocity() { return vel.read.texture; },
    // splats: [{ x, y, vx, vy, radius, dye }] with x, y in uv (0..1) and velocity in height units per second
    step(dt, time, aspect, splats) {
      const prevTarget = renderer.getRenderTarget();
      const prevClear = renderer.getClearAlpha();
      dt = Math.min(dt, 1 / 20);
      splat.uniforms.uAspect.value = aspect;
      advect.uniforms.uDt.value = dt; advect.uniforms.uTime.value = time;
      // velocity: advect, then add splats
      advect.uniforms.uVelocity.value = vel.read.texture; advect.uniforms.uSource.value = vel.read.texture;
      advect.uniforms.uFade.value = Math.exp(-FLUID.velocityDecayPerSecond * dt);
      run(advect, vel.write); vel.swap();
      const list = splats.slice(0, FLUID.maxSplats);
      for (let i = 0; i < FLUID.maxSplats; i++) {
        const s = list[i];
        if (s) { splat.uniforms.uSplat.value[i].set(s.x, s.y, s.vx, s.vy); splat.uniforms.uExtra.value[i].set(s.radius, s.dye, 0, 0); }
        else splat.uniforms.uExtra.value[i].set(0, 0, 0, 0);
      }
      if (list.length) { splat.uniforms.uSource.value = vel.read.texture; splat.uniforms.uIsVelocity.value = 1; run(splat, vel.write); vel.swap(); }
      // dye: advect through the new velocity, fade, then add splats
      advect.uniforms.uVelocity.value = vel.read.texture; advect.uniforms.uSource.value = dye.read.texture;
      advect.uniforms.uFade.value = Math.pow(0.5, dt / FLUID.dyeHalfLifeSeconds);
      run(advect, dye.write); dye.swap();
      if (list.length) { splat.uniforms.uSource.value = dye.read.texture; splat.uniforms.uIsVelocity.value = 0; run(splat, dye.write); dye.swap(); }
      renderer.setRenderTarget(prevTarget);
      renderer.setClearAlpha(prevClear);
    },
    clear() { const t = renderer.getRenderTarget(); clearPair(vel); clearPair(dye); renderer.setRenderTarget(t); },
    // Sum of the dye density on the CPU (a slow read-back, for tests and debugging only).
    readDyeSum() {
      const { width, height } = FLUID.dye, buf = new Uint16Array(width * height * 4);
      renderer.readRenderTargetPixels(dye.read, 0, 0, width, height, buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 4) sum += THREE.DataUtils.fromHalfFloat(buf[i]);
      return sum;
    },
    dispose() { [vel.read, vel.write, dye.read, dye.write].forEach((t) => t.dispose()); advect.dispose(); splat.dispose(); quad.geometry.dispose(); },
  };
  api.clear();
  return api;
}
