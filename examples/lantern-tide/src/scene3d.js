import * as THREE from 'three';
import { createGovernor, flags, stats, timeSection } from './perf.js';
import { BACKDROPS, BURST, SCENES, RUN, VIDEO, runBlend, cameraPose, burstMask, sceneIndexAt } from './story.js';
import { clamp, damp, lerp, smoothstep } from './math.js';
import { flow, FLOW, pointer, warmFlow } from './pointer.js';
import { createHero } from './hero.js';
import { paintBackdrop } from './procedural-art.js';
import { createScrubVideo, bandProgress } from './video.js';

export const BASE_FOV = 55;
export const MAX_FOV_SWELL = 14;
const BG_DISTANCE = 10;
const REDUCED_PARTICLE_SCALE = 0.5;

// Deterministic pseudo-random so every load (and every replay) draws the same particles.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const backdropVertex = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const backdropFragment = /* glsl */`
  uniform sampler2D uTex; uniform sampler2D uFlow;
  uniform float uOpacity; uniform float uExposure; uniform float uChroma; uniform vec2 uResolution;
  varying vec2 vUv;
  void main() {
    vec2 f = texture2D(uFlow, gl_FragCoord.xy / uResolution).rg * 2.0 - 1.0;
    vec2 uv = vUv + f * 0.012;
    vec2 c = vec2(uChroma, 0.0);
    vec3 col = vec3(texture2D(uTex, uv + c).r, texture2D(uTex, uv).g, texture2D(uTex, uv - c).b);
    col += col * uExposure + vec3(1.0, 0.7, 0.3) * uExposure * 0.25;
    gl_FragColor = vec4(col, uOpacity);
  }
`;

const pointsVertex = /* glsl */`
  attribute float aSeed; attribute float aLantern;
  uniform float uPixelRatio; uniform float uStreak; uniform float uHold; uniform float uLantern; uniform float uSize;
  varying float vAlpha; varying vec2 vDir; varying float vStreak; varying float vLantern;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 clip = projectionMatrix * mv;
    vec2 ndc = clip.xy / clip.w;
    vDir = length(ndc) > 0.001 ? normalize(ndc) : vec2(0.0, 1.0);
    float lantern = aLantern;
    float emission = mix(0.35, 1.0, uHold);
    vAlpha = mix(0.35, emission * uLantern, lantern) * (0.55 + 0.45 * aSeed);
    vLantern = lantern;
    vStreak = clamp(uStreak, 1.0, 5.0);
    float size = uSize * (1.0 + lantern * (1.5 + 2.0 * uHold)) * (0.6 + aSeed);
    gl_PointSize = clamp(size * uPixelRatio * 22.0 / max(0.5, -mv.z), 1.0, 90.0) * min(vStreak, 3.0);
    gl_Position = clip;
  }
`;
const pointsFragment = /* glsl */`
  varying float vAlpha; varying vec2 vDir; varying float vStreak; varying float vLantern;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0; c.y = -c.y;
    float along = dot(c, vDir);
    float perp = dot(c, vec2(-vDir.y, vDir.x));
    // the sprite grows by S along the motion; keep it full length there and 1/S wide across
    float d = length(vec2(along, perp * min(vStreak, 3.0)));
    float a = smoothstep(1.0, 0.0, d) * vAlpha;
    if (a < 0.01) discard;
    vec3 col = mix(vec3(1.0, 0.82, 0.55), vec3(1.0, 0.70, 0.28), vLantern);
    gl_FragColor = vec4(col, a);
  }
`;
const burstVertex = /* glsl */`
  attribute vec3 aDir; attribute float aSeed;
  uniform float uRadius; uniform float uAlpha; uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vec3 pos = aDir * uRadius * (0.35 + 0.65 * aSeed);
    vAlpha = uAlpha * (0.5 + 0.5 * aSeed);
    gl_PointSize = (2.0 + 5.0 * aSeed) * uPixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;
const burstFragment = /* glsl */`
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord * 2.0 - 1.0);
    float a = smoothstep(1.0, 0.0, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(1.0, 0.72, 0.28, a);
  }
`;

export function createStage(canvas, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x05070d, 1);
  renderer.info.autoReset = false;
  const maxRatio = Math.min(devicePixelRatio, 2);
  let pixelRatio = maxRatio;               // moved by the governor below; every pixel-sized value reads it
  renderer.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 80);
  scene.add(camera);

  // Backdrops ride on the camera: depth comes from the scale (dolly) and the particles in world space.
  const bg = new THREE.Group();
  bg.position.z = -BG_DISTANCE;
  camera.add(bg);
  const flowTex = new THREE.DataTexture(flow.data, FLOW.size, FLOW.size, THREE.RGBAFormat);
  flowTex.magFilter = THREE.LinearFilter; flowTex.minFilter = THREE.LinearFilter; flowTex.needsUpdate = true;
  const loader = new THREE.TextureLoader();
  const planes = BACKDROPS.map((def, order) => {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: null }, uFlow: { value: flowTex }, uOpacity: { value: 0 }, uExposure: { value: 0 },
        uChroma: { value: 0 }, uResolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: backdropVertex, fragmentShader: backdropFragment, transparent: true, depthTest: false, depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.renderOrder = order;
    mesh.visible = false;
    bg.add(mesh);
    const entry = { def, mesh, material, aspect: 16 / 9, shown: 0, ready: false };
    if (def.video) {
      // Scrubbed clip: its frames upload on seek (video.js); it never blocks the first paint.
      entry.scrub = createScrubVideo(VIDEO, { onFrame: (tex) => renderer.initTexture(tex), timer: timeSection });
      material.uniforms.uTex.value = entry.scrub.texture;
      entry.aspect = entry.scrub.aspect;
      entry.loaded = Promise.resolve();
      return entry;
    }
    const setTexture = (tex) => {
      tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.anisotropy = 4;
      material.uniforms.uTex.value = tex; entry.aspect = tex.image.width / tex.image.height; entry.ready = true;
    };
    if (def.art) {
      const tex = new THREE.CanvasTexture(paintBackdrop(def.art));
      setTexture(tex);
      entry.loaded = Promise.resolve();
      return entry;
    }
    entry.loaded = new Promise((resolve, reject) => { loader.load(def.url, (tex) => { setTexture(tex); resolve(); }, undefined, reject); });
    return entry;
  });

  // Particles: dust across the whole path plus a lantern cluster around the orbit centre.
  const dustCount = Math.round(1400 * (reduced ? REDUCED_PARTICLE_SCALE : 1));
  const lanternCount = Math.round(500 * (reduced ? REDUCED_PARTICLE_SCALE : 1));
  const total = dustCount + lanternCount;
  const rand = rng(7);
  const positions = new Float32Array(total * 3), seeds = new Float32Array(total), lantern = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const isLantern = i >= dustCount;
    if (isLantern) {
      positions[i * 3] = (rand() - 0.5) * 16; positions[i * 3 + 1] = (rand() - 0.2) * 5 - 0.5; positions[i * 3 + 2] = -18 + (rand() - 0.5) * 8;
    } else {
      positions[i * 3] = (rand() - 0.5) * 30; positions[i * 3 + 1] = (rand() - 0.5) * 12; positions[i * 3 + 2] = 2 - rand() * 30;
    }
    seeds[i] = rand(); lantern[i] = isLantern ? 1 : 0;
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  pg.setAttribute('aLantern', new THREE.BufferAttribute(lantern, 1));
  const pointsMaterial = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: pixelRatio }, uStreak: { value: 1 }, uHold: { value: 0 }, uLantern: { value: 0 }, uSize: { value: 1 } },
    vertexShader: pointsVertex, fragmentShader: pointsFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(pg, pointsMaterial);
  points.frustumCulled = false;
  points.renderOrder = 10;
  scene.add(points);

  // Burst: amber points leaving the screen centre. Driven by p for the scene change and by a one-shot for ignite.
  const burstCount = Math.round(500 * (reduced ? REDUCED_PARTICLE_SCALE : 1));
  const dirs = new Float32Array(burstCount * 3), bseeds = new Float32Array(burstCount), bpos = new Float32Array(burstCount * 3);
  for (let i = 0; i < burstCount; i++) {
    const a = rand() * Math.PI * 2, z = rand() * 2 - 1, r = Math.sqrt(1 - z * z);
    dirs[i * 3] = Math.cos(a) * r; dirs[i * 3 + 1] = Math.sin(a) * r * 0.7; dirs[i * 3 + 2] = z * 0.3; bseeds[i] = rand();
  }
  const bg2 = new THREE.BufferGeometry();
  bg2.setAttribute('position', new THREE.BufferAttribute(bpos, 3));
  bg2.setAttribute('aDir', new THREE.BufferAttribute(dirs, 3));
  bg2.setAttribute('aSeed', new THREE.BufferAttribute(bseeds, 1));
  const burstMaterial = new THREE.ShaderMaterial({
    uniforms: { uRadius: { value: 0 }, uAlpha: { value: 0 }, uPixelRatio: { value: pixelRatio } },
    vertexShader: burstVertex, fragmentShader: burstFragment, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
  const burst = new THREE.Points(bg2, burstMaterial);
  burst.frustumCulled = false; burst.position.z = -BG_DISTANCE * 0.9; burst.renderOrder = 11;
  camera.add(burst);

  const hero = createHero({ scene, camera, renderer, reduced, pixelRatio });
  let resizeReady = false;
  // Resolution governor: lowers the device pixel ratio when frames run long and raises it again when there is room.
  const governor = createGovernor({ max: maxRatio, onLowLoad: (on) => hero.setLowLoad(on), apply: (r) => {
    pixelRatio = r;
    renderer.setPixelRatio(r);
    pointsMaterial.uniforms.uPixelRatio.value = r; burstMaterial.uniforms.uPixelRatio.value = r; hero.setPixelRatio(r);
    if (typeof resize === 'function' && resizeReady) resize();
  } });

  const allLoaded = Promise.all([...planes.map((pl) => pl.loaded), hero.loaded]);

  // First-use costs paid while the gate is still open: every material is compiled (objects that are hidden until a later
  // section are made visible for the compile only), every backdrop and the subject's textures are uploaded to the GPU, the
  // smoke's splat program is compiled, and the first video frame is decoded and uploaded.
  async function warm() {
    const hidden = [];
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try { await renderer.compileAsync(scene, camera); } finally { for (const o of hidden) o.visible = false; }
    for (const pl of planes) {
      if (pl.scrub) await Promise.race([pl.scrub.warm(), new Promise((r) => setTimeout(r, 15000))]);
      const tex = pl.material.uniforms.uTex.value;
      if (tex) renderer.initTexture(tex);
    }
    warmFlow();
    hero.warm();
  }
  // Resolves when every first-use cost is paid (or the attempt failed); the governor starts counting only then, so its refresh
  // calibration does not read the warm-up itself as slowness.
  const warmed = allLoaded.then(warm).catch((e) => console.warn('warm-up skipped', e)).then(() => governor.arm());

  const pose = cameraPose(0);
  const state = { fov: BASE_FOV, roll: 0, px: 0, py: 0, shown: BACKDROPS.map(() => 0) };

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const viewH = 2 * BG_DISTANCE * Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) * 1.25;
    const viewW = viewH * camera.aspect;
    for (const pl of planes) {
      const planeH = Math.max(viewH, viewW / pl.aspect);
      pl.mesh.scale.set(planeH * pl.aspect, planeH, 1);
      pl.material.uniforms.uResolution.value.set(w * pixelRatio, h * pixelRatio);
    }
  }
  resize();
  resizeReady = true;
  let resizeFrame = 0;                       // a drag of the window fires many events; one resize per frame is enough
  addEventListener('resize', () => { if (!resizeFrame) resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; resize(); }); });

  const pxToWorld = (dist) => (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / innerHeight;

  // frame: { p, vs, dt, direction, hold, igniteAge, now }
  function update(f) {
    const { p, vs, dt } = f;
    if (!reduced && f.frameMs && !flags.has('adapt')) governor.step(f.frameMs);
    renderer.info.reset();   // autoReset is off so the counters cover every pass of the frame, including the fluid passes
    if (flow.dirty) flowTex.needsUpdate = true;
    cameraPose(reduced ? sceneStart(p) : p, pose);
    const fast = clamp((vs - 8) / 60);
    const targetFov = reduced ? BASE_FOV : BASE_FOV + MAX_FOV_SWELL * fast + RUN.transition.pullDeg * Math.sin(Math.PI * runBlend(p));   // the pull-back between hero and run scene
    state.fov = damp(state.fov, targetFov, targetFov > state.fov ? 0.06 : 0.25, dt);
    camera.fov = state.fov;
    camera.updateProjectionMatrix();

    // Mouse parallax (hover-capable devices only): +-12 px per 1.0 of normalised offset, slow lerp.
    const live = pointer.hoverCapable && !reduced;
    state.px = lerp(state.px, live ? pointer.nx : 0, 0.06);
    state.py = lerp(state.py, live ? pointer.ny : 0, 0.06);
    const w = pxToWorld(20) * 12;
    camera.position.copy(pose.pos);
    camera.position.x += state.px * w;
    camera.position.y -= state.py * w;
    const breathe = f.p < 0.05 ? Math.sin(f.now / 6000 * Math.PI * 2) * THREE.MathUtils.degToRad(0.3) * (1 - smoothstep(0, 0.05, f.p)) : 0;
    const rollTarget = reduced ? 0 : THREE.MathUtils.degToRad(3) * clamp(f.signedVelocity / 60, -1, 1);
    state.roll = damp(state.roll, rollTarget, 0.25, dt);
    camera.rotation.set(pose.pitch + breathe, pose.yaw, state.roll, 'YXZ');

    // Backdrops: opacity from p (damped to a 300 ms cross-fade in reduced-motion mode).
    const dolly = clamp(-pose.pos.z / 12);
    const zoom = 1 + 0.55 * dolly;
    const fovComp = Math.pow(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)), 0.75);
    bg.scale.setScalar(zoom * fovComp);
    const k = BG_DISTANCE * 0.25;
    bg.position.set(pose.yaw * k - state.px * pxToWorld(BG_DISTANCE) * 6, -pose.pitch * k + state.py * pxToWorld(BG_DISTANCE) * 6, -BG_DISTANCE);
    const bloom = bloomAt(f.igniteAge) + 0.12 * f.hold;
    planes.forEach((pl, i) => {
      let o = pl.def.opacity(p);
      if (reduced) { state.shown[i] = damp(state.shown[i], o, 0.1, dt); o = state.shown[i]; }
      if (pl.scrub) {
        pl.scrub.update(bandProgress(p, VIDEO.from, VIDEO.to), p);
        pl.ready = pl.scrub.state.uploads > 0;   // keeps showing the last landed frame while the next seek runs
      }
      pl.mesh.visible = pl.ready && o > 0.002 && !flags.has('backdrop');
      pl.material.uniforms.uOpacity.value = o;
      pl.material.uniforms.uExposure.value = bloom;
      pl.material.uniforms.uChroma.value = reduced ? 0 : (3 * fast) / innerWidth;
    });

    // Particles
    const lanternPresence = smoothstep(BURST.from, BURST.to, p);
    points.visible = !flags.has('points');
    pointsMaterial.uniforms.uStreak.value = 1 + vs / 15;
    pointsMaterial.uniforms.uHold.value = f.hold;
    pointsMaterial.uniforms.uLantern.value = lanternPresence;
    const igniteT = clamp(f.igniteAge / 900);
    burstMaterial.uniforms.uRadius.value = 6 * (smoothstep(BURST.from, BURST.to, p) * 0.8 + (f.igniteAge < 900 ? igniteT * 1.3 : 0));
    burstMaterial.uniforms.uAlpha.value = (reduced ? 0 : burstMask(p)) + (f.igniteAge < 900 ? 1 - igniteT : 0);

    const t0 = performance.now();
    hero.update({ dt: f.worldDt ?? dt, time: f.worldTime ?? f.time, p, vs, hold: f.hold, pointer: f.pointer, aspect: camera.aspect, entered: f.entered, overUi: f.overUi, holding: f.holding, scrollSign: Math.sign(f.signedVelocity) });
    const t1 = performance.now();
    renderer.render(scene, camera);
    timeSection('hero.update', t1 - t0); timeSection('render', performance.now() - t1);
    stats.draws = renderer.info.render.calls; stats.triangles = renderer.info.render.triangles; stats.programs = renderer.info.programs.length;
  }

  return {
    update, resize, renderer, camera, hero, warmed,
    get video() { const s = planes.find((pl) => pl.scrub)?.scrub.state; return s ? { ...s } : null; },
    ready: Promise.all([planes[0].loaded]),
    allLoaded,
    get fov() { return camera.fov; },
    get webgl() { return renderer.getContext() !== null; },
  };
}

// One-shot bloom after ignite: fast rise, slow fall, peaking at +0.6.
function bloomAt(ageMs) {
  if (ageMs < 0 || ageMs > 1200) return 0;
  return 0.6 * smoothstep(0, 100, ageMs) * (1 - smoothstep(100, 1200, ageMs));
}

// Reduced motion keeps the camera still at the start of the current scene.
function sceneStart(p) { return SCENES[sceneIndexAt(p)].from; }
