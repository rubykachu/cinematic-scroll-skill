// Hero section: the fox subject, a gradient backdrop and a field of glowing specks. The cursor drives three coupled systems:
// head and eye gaze (character.js), a swirl in the speck field that only moves while the pointer moves, and a
// cursor-following point glow. The stage is shared with the run scene and fades out with scroll (stage weight).
import * as THREE from 'three';
import { createCharacter } from './creatures/fox.js';
import { createSpecks, SPECKS } from './specks-sim.js';
import { createFluid, FLUID } from './fluid.js';
import { TUNING } from './tuning.js';
import { flags, timeSection } from './perf.js';
import { HERO, RUN, stageWeight, runBlend } from './story.js';
import { clamp, damp, smoothstep } from './math.js';

const FIELD_ORIGIN = new THREE.Vector3(0, 0, -5.5);
const S = TUNING.smoke;
const GLOW_LERP = 0.075;                    // per frame, the cursor glow follows its target this fast

const specksVertex = /* glsl */`
  attribute float aSeed; uniform float uPixelRatio; uniform float uAlpha; uniform float uStreak; varying float vAlpha; varying float vTint; varying float vStreak; varying float vSeed;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = 6.0 + 26.0 * pow(aSeed, 3.0);
    gl_PointSize = clamp(size * uPixelRatio * 3.2 / max(0.5, -mv.z) * (1.0 + 2.4 * uStreak), 1.0, 70.0 + 130.0 * uStreak);
    vAlpha = uAlpha * (0.35 + 0.65 * aSeed) * smoothstep(-0.2, -1.2, mv.z);
    vTint = step(0.7, fract(aSeed * 37.0));
    vStreak = uStreak;
    vSeed = aSeed;
  }`;
// While charged, a speck is stretched along one shared direction into a dotted streak (the dots keep an even spacing).
const specksFragment = /* glsl */`
  uniform float uStretch; uniform float uAngle;
  varying float vAlpha; varying float vTint; varying float vStreak; varying float vSeed;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float ca = cos(uAngle), sa = sin(uAngle);
    vec2 q = vec2(c.x * ca + c.y * sa, -c.x * sa + c.y * ca);
    // thin across the flow, long along it, and bent into an arc (more or less per speck, all the same way)
    float bend = vStreak * (0.12 + 0.28 * vSeed);
    float d = length(vec2(q.x * mix(1.0, 0.8, vStreak), q.y * mix(1.0, uStretch * 0.85, vStreak) - bend * q.x * q.x));
    float dots = mix(1.0, 0.35 + 0.65 * smoothstep(-0.25, 0.25, sin(q.x * 30.0)), vStreak);
    float a = smoothstep(1.0, 0.0, d); a = a * a * dots;
    a *= mix(1.0, 0.75, vStreak);
    a *= mix(1.0, smoothstep(1.0, 0.75, abs(c.x)) * smoothstep(1.0, 0.75, abs(c.y)), vStreak);   // fade before the sprite edge cuts the arc
    vec3 col = mix(vec3(0.25, 0.78, 1.0), vec3(0.95, 0.97, 1.0), vTint);
    gl_FragColor = vec4(col * a * vAlpha, 1.0);
  }`;
const smokeVertex = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9998, 1.0); }`;
// The smoke is light added over the scene: neutral grey-white, soft edged, with faint chromatic streaks where it is dense.
const smokeFragment = /* glsl */`
  uniform sampler2D uDye; uniform sampler2D uVel; uniform vec2 uTexel; uniform float uBlur; uniform float uStrength; uniform float uEdge; uniform float uAlpha; uniform vec3 uTone; varying vec2 vUv;
  void main() {
    // 9-tap blur: the dye texture is low resolution, and a soft edge reads as smoke instead of a cut-out
    vec2 px = uTexel * uBlur;
    float d = texture2D(uDye, vUv).r * 0.28
      + (texture2D(uDye, vUv + vec2(px.x, 0.0)).r + texture2D(uDye, vUv - vec2(px.x, 0.0)).r + texture2D(uDye, vUv + vec2(0.0, px.y)).r + texture2D(uDye, vUv - vec2(0.0, px.y)).r) * 0.14
      + (texture2D(uDye, vUv + px).r + texture2D(uDye, vUv - px).r + texture2D(uDye, vUv + vec2(px.x, -px.y)).r + texture2D(uDye, vUv + vec2(-px.x, px.y)).r) * 0.04;
    vec2 v = texture2D(uVel, vUv).xy;
    float body = smoothstep(0.0, 1.3, d);
    float streak = smoothstep(0.35, 1.0, d) * clamp(length(v) * 2.0, 0.0, 1.0);
    vec3 hue = 0.5 + 0.5 * cos(6.2831853 * (atan(v.y, v.x) / 6.2831853 + vec3(0.0, 0.33, 0.67)));
    vec3 col = uTone * (0.55 + 0.45 * body) + hue * streak * 0.16;
    gl_FragColor = vec4(col, pow(body, uEdge) * uStrength * uAlpha);
  }`;
const bgVertex = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }`;
const bgFragment = /* glsl */`
  uniform float uAlpha; uniform vec2 uGlowPos; uniform float uGlow; uniform vec3 uFox; uniform float uRoll; varying vec2 vUv;
  void main() {
    vec2 rc = vUv - 0.5; rc.x *= 1.78; rc = mat2(cos(uRoll), -sin(uRoll), sin(uRoll), cos(uRoll)) * rc; rc.x /= 1.78;
    vec2 ruv = rc + 0.5;   // the backdrop rolls with the camera while the subject is charged
    vec3 top = vec3(0.012, 0.075, 0.12), bottom = vec3(0.004, 0.012, 0.022);
    vec3 col = mix(bottom, top, smoothstep(0.0, 1.0, ruv.y));
    float g = exp(-length((vUv - uGlowPos) * vec2(1.6, 1.0)) * 5.0) * uGlow;
    col += vec3(0.05, 0.4, 0.55) * g;
    // a cold halo behind the animal, so it sits in a lit mist instead of a flat sky
    float halo = exp(-length((vUv - uFox.xy) * vec2(1.0, 1.9)) * 3.6) * uFox.z;
    col += vec3(0.02, 0.2, 0.28) * halo;
    gl_FragColor = vec4(col, uAlpha);
  }`;

// Glossy floor: a dark band under the subject's paws with slow horizontal ripples and a soft horizon line; the subject's
// mirrored copy (fox.js) supplies the warm reflection. It tints amber while the subject is charged.
const floorFragment = /* glsl */`
  uniform float uAlpha; uniform float uHorizon; uniform float uTime; uniform float uFire; varying vec2 vUv;
  void main() {
    float below = smoothstep(uHorizon + 0.02, uHorizon - 0.12, vUv.y);
    float depth = clamp((uHorizon - vUv.y) / max(uHorizon, 0.001), 0.0, 1.0);
    float ripple = 0.5 + 0.5 * sin(vUv.y * 220.0 / (0.25 + depth) - uTime * 0.6 + sin(vUv.x * 9.0 + uTime * 0.2) * 2.0);
    vec3 col = vec3(0.004, 0.018, 0.03) + vec3(0.02, 0.06, 0.08) * ripple * (1.0 - depth) * 0.5;
    col += vec3(0.5, 0.2, 0.04) * uFire * 0.12 * (1.0 - depth);
    float line = exp(-pow((vUv.y - uHorizon) / 0.012, 2.0)) * 0.25;
    gl_FragColor = vec4(col + vec3(0.1, 0.35, 0.45) * line, clamp(below * 0.85 + line, 0.0, 1.0) * uAlpha);
  }`;

export function createHero({ scene, camera, renderer, reduced = false, pixelRatio = 1 }) {
  const group = new THREE.Group();
  scene.add(group);
  const subject = createCharacter({ THREE, parent: scene, camera, reduced });

  const specks = createSpecks({ count: reduced ? SPECKS.count / 2 : SPECKS.count });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(specks.pos, 3));   // the sim's own array: no copy per frame
  geo.setAttribute('aSeed', new THREE.BufferAttribute(specks.seeds, 1));
  const specksMat = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: pixelRatio }, uAlpha: { value: 1 }, uStreak: { value: 0 }, uStretch: { value: RUN.hold.streakStretch }, uAngle: { value: RUN.hold.streakAngleDeg * Math.PI / 180 } },
    vertexShader: specksVertex, fragmentShader: specksFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, specksMat);
  points.frustumCulled = false; points.renderOrder = 20;
  points.position.copy(FIELD_ORIGIN);
  group.add(points);

  const bgMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 1 }, uGlowPos: { value: new THREE.Vector2(0.5, 0.5) }, uGlow: { value: 0 } },
    vertexShader: bgVertex, fragmentShader: bgFragment, transparent: true, depthWrite: false, depthTest: false,
  });
  bgMat.uniforms.uFox = { value: new THREE.Vector3(0.5, 0.55, 0) };
  bgMat.uniforms.uRoll = { value: 0 };
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
  bg.frustumCulled = false; bg.renderOrder = -10;
  scene.add(bg);

  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uHorizon: { value: 0.4 }, uTime: { value: 0 }, uFire: { value: 0 } },
    vertexShader: smokeVertex, fragmentShader: floorFragment, transparent: true, depthWrite: false, depthTest: false,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), floorMat);
  floor.frustumCulled = false; floor.renderOrder = -7;
  scene.add(floor);

  // Smoke: a screen-sized GPU fluid, drawn over the backdrop and under the animal.
  const fluid = reduced || !renderer ? null : createFluid({ THREE, renderer });
  const smokeMat = new THREE.ShaderMaterial({
    uniforms: { uDye: { value: null }, uVel: { value: null }, uTexel: { value: new THREE.Vector2(1 / FLUID.dye.width, 1 / FLUID.dye.height) }, uBlur: { value: S.blur }, uStrength: { value: S.alpha }, uEdge: { value: S.edgePower }, uAlpha: { value: 1 }, uTone: { value: new THREE.Vector3(...S.tone) } },
    vertexShader: smokeVertex, fragmentShader: smokeFragment, transparent: true, depthWrite: false, depthTest: false,
  });
  const smoke = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), smokeMat);
  smoke.frustumCulled = false; smoke.renderOrder = -5; smoke.visible = !!fluid;
  scene.add(smoke);
  const pointerPrev = { x: 0, y: 0, ready: false };
  let mistClock = 0, mistSeed = 7;
  const mistRand = () => { mistSeed = (mistSeed * 1664525 + 1013904223) >>> 0; return mistSeed / 4294967296; };
  const resolution = new THREE.Vector2(1, 1);

  const view = new THREE.Matrix4(), tmp = new THREE.Vector3();
  const glow = { x: 0, y: 0, level: 0 };
  const state = { weight: 1, specks, subject, glow, stir: 0, fluid, charged: 0, layout: null };

  const projected = new Float64Array(3);    // reused by every call: the sim projects 2400 specks per frame
  const project = (x, y, z) => {
    tmp.set(x + FIELD_ORIGIN.x, y + FIELD_ORIGIN.y, z + FIELD_ORIGIN.z).applyMatrix4(view);
    projected[2] = -tmp.z;
    tmp.applyMatrix4(camera.projectionMatrix);
    projected[0] = tmp.x; projected[1] = tmp.y;
    return projected;
  };

  // frame: { dt, time, p, vs, pointer, aspect, entered, holding, scrollSign }
  function update(frame) {
    const weight = reduced ? (frame.p < RUN.fadeOut.from ? 1 : 0) : stageWeight(frame.p);
    state.weight = weight;
    const visible = weight > 0.002;
    group.visible = bg.visible = floor.visible = visible && !flags.has('specks');
    smoke.visible = visible && !!fluid && !lowLoad && !flags.has('smoke');
    if (!visible) { subject.update({ ...frame, alpha: 0, weight: 0 }); return; }
    camera.updateMatrixWorld();
    view.copy(camera.matrixWorldInverse);
    const headWeight = 1 - smoothstep(HERO.headFrom, HERO.headTo, frame.p);
    const pointer = frame.pointer;
    if (fluid && !lowLoad) {
      renderer.getDrawingBufferSize(resolution);
      if (!flags.has('fluid')) { const t = performance.now(); fluid.step(frame.dt, frame.time, frame.aspect, fluidSplats(frame, pointer, subject)); timeSection('fluid.step', performance.now() - t); }
      smokeMat.uniforms.uDye.value = fluid.dye; smokeMat.uniforms.uVel.value = fluid.velocity; smokeMat.uniforms.uAlpha.value = weight;
    }
    // Run scene: the subject moves from its hero pose to the run anchor with the scroll; a hold then charges it
    // (rolled camera, amber fire, streaks). `charged` builds and releases at its own speeds, not at the ring's.
    const blend = reduced ? 0 : runBlend(frame.p), runIn = clamp((blend - 0.6) / 0.4);
    const H = RUN.hold, wantCharged = frame.p > RUN.transition.from && frame.holding ? smoothstep(0.04, 0.2, frame.hold) : 0;   // follows the press itself, so a release returns at once even after the lit grace period
    state.charged = damp(state.charged, reduced ? 0 : wantCharged, (wantCharged > state.charged ? H.buildSeconds : H.releaseSeconds) / 3, frame.dt);
    const chargedRun = state.charged * runIn;
    const layout = {
      scale: (1 + (RUN.anchor.scale - 1) * blend) * (1 + (H.scaleUp - 1) * chargedRun),
      x: RUN.anchor.x * blend, y: RUN.anchor.y * blend,
      roll: -H.rollDeg * Math.PI / 180 * chargedRun,
      gallop: RUN.gallop.amp * blend, gallopHz: RUN.gallop.hz, drift: RUN.gallop.drift * blend,
      fire: H.fire * chargedRun, trail: H.trailLength * chargedRun, reflect: RUN.floor.reflection * (1 - chargedRun), run: blend,
    };
    state.layout = layout;
    const tFox = performance.now();
    subject.update({ ...frame, alpha: flags.has('fox') ? 0 : weight, weight: reduced ? 0 : headWeight, fluid: lowLoad ? null : fluid, resolution, layout });
    timeSection('fox.update', performance.now() - tFox);
    const sc = subject.state.centre;
    bgMat.uniforms.uFox.value.set(sc.x, sc.y, weight * (0.7 + 0.3 * Math.sin(frame.time * 0.5)));
    const stepFrame = {
      dt: frame.dt, aspect: frame.aspect, project, repel: null,
      pointer: { x: pointer.x, y: pointer.y, delta: reduced ? 0 : clamp(pointer.ndcDelta, 0, 0.4) },
      speed: 1 + clamp(frame.vs / 60) * 4 + 3 * Math.sin(Math.PI * blend) + 3 * chargedRun,
    };
    const tSpecks = performance.now();
    specks.step(stepFrame);
    timeSection('specks.step', performance.now() - tSpecks);
    state.stir = specks.stirred;
    geo.attributes.position.needsUpdate = true;
    specksMat.uniforms.uAlpha.value = weight;
    specksMat.uniforms.uStreak.value = chargedRun;
    // Cursor glow: the pointer position with a per-frame lerp of 0.075 plus a slow flicker.
    glow.x += ((pointer.x * 0.5 + 0.5) - glow.x) * (1 - Math.pow(1 - GLOW_LERP, frame.dt * 60));
    glow.y += ((pointer.y * 0.5 + 0.5) - glow.y) * (1 - Math.pow(1 - GLOW_LERP, frame.dt * 60));
    const flicker = Math.sin(frame.time * 0.3) * 0.05 + Math.sin(frame.time * 0.69) * 0.001 + Math.sin(frame.time * 1.11) * 0.025;
    glow.level = damp(glow.level, (frame.entered ? 0.24 : 0.1) + flicker, 0.2, frame.dt);
    bgMat.uniforms.uGlowPos.value.set(glow.x, glow.y);
    bgMat.uniforms.uGlow.value = glow.level * weight;
    bgMat.uniforms.uAlpha.value = weight;
    floor.visible = blend > 0.01;   // a full-screen pass: skip it until the run scene begins
    bgMat.uniforms.uRoll.value = layout.roll * 0.6;
    floorMat.uniforms.uAlpha.value = weight * blend * RUN.floor.strength; floorMat.uniforms.uHorizon.value = subject.state.floorY;
    floorMat.uniforms.uTime.value = frame.time; floorMat.uniforms.uFire.value = layout.fire;
  }

  // Splats for this frame: along the pointer path (dye scaled by speed, velocity from the pointer delta) and now and then
  // a faint wisp of mist near the animal so the scene is never empty.
  function fluidSplats(frame, pointer, subj) {
    const out = [];
    const ux = pointer.x * 0.5 + 0.5, uy = pointer.y * 0.5 + 0.5;
    if (frame.entered && !frame.overUi && pointerPrev.ready && pointer.moved) {
      const dx = ux - pointerPrev.x, dy = uy - pointerPrev.y;
      const dist = Math.hypot(dx * frame.aspect, dy);
      const n = Math.min(6, Math.max(1, Math.ceil(dist / 0.03)));
      const vx = clamp(dx / frame.dt, -2.5, 2.5) / frame.aspect, vy = clamp(dy / frame.dt, -2.5, 2.5);
      const dye = (S.dyeBase + clamp(pointer.speed01) * S.dyePerSpeed) / Math.sqrt(n);
      for (let i = 1; i <= n; i++) out.push({ x: pointerPrev.x + dx * i / n, y: pointerPrev.y + dy * i / n, vx: vx * S.velocityScale, vy: vy * S.velocityScale, radius: S.radiusBase + S.radiusPerSpeed * clamp(pointer.speed01), dye });
    }
    pointerPrev.x = ux; pointerPrev.y = uy; pointerPrev.ready = true;
    mistClock -= frame.dt;
    if (mistClock <= 0 && out.length < 7) {
      mistClock = 0.45 + mistRand() * 0.5;
      const c = subj.state.centre;
      out.push({ x: c.x + (mistRand() - 0.5) * 0.5, y: c.y - 0.12 - mistRand() * 0.1, vx: (mistRand() - 0.5) * 0.07, vy: 0.01 + mistRand() * 0.02, radius: 0.012, dye: 0.1 });
    }
    return out;
  }

  // Pays first-use costs before the user can trigger them: the splat program of the smoke (only compiled on the first pointer
  // splat) and the upload of the subject's textures. An empty splat (radius 0) changes nothing.
  function warm() {
    fluid?.step(1 / 60, 0, 16 / 9, [{ x: 0.5, y: 0.5, vx: 0, vy: 0, radius: 0, dye: 0 }]);
    for (const t of subject.textures) renderer.initTexture(t);
  }

  // Reduced-load mode (the resolution is at its floor and frames are still slow): no smoke, a share of the specks.
  let lowLoad = false;
  function setLowLoad(on) {
    lowLoad = on;
    specks.active = on ? Math.round(specks.count * TUNING.quality.lowLoadSpecksShare) : specks.count;
    geo.setDrawRange(0, specks.active);
  }

  return { update, warm, setLowLoad, state, group, setPixelRatio(r) { specksMat.uniforms.uPixelRatio.value = r; }, subject, fluid, loaded: subject.loaded, dispose() { subject.dispose(); fluid?.dispose(); scene.remove(smoke); scene.remove(floor); scene.remove(group); scene.remove(bg); } };
}

