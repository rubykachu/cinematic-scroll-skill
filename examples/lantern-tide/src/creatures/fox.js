// Hero subject: a fox mid-leap (drawn in code by default, or any cut-out picture), shown as a 2.5D billboard that is alive without any input and reacts to the
// pointer. The cut-out colour image is drawn on a quad locked to the camera. Idle life: a slow float, breathing scale, a
// travelling body wave with a swaying tail, a pulsing teal rim light and a glinting eye, plus a dim reflection below.
// Pointer: a "lens" follows the pointer with lag and, while it is over the animal, refracts the image with a smooth
// bulge-and-swirl, colour-splits it per channel and tints it with a thin-film hue; the smoke field (fluid.js) adds its
// own velocity-driven distortion. Every displacement is low-frequency, so fur never shimmers. Same slot contract as every
// character module (see character.js).
import { createGazeRig, createMoodState, moodFor, MOODS } from '../character.js';
import { clamp, damp } from '../math.js';
import { TUNING } from '../tuning.js';
import { paintSubject } from '../procedural-art.js';

const T = TUNING;
export const FOX = {
  art: T.subject.art, colorUrl: T.subject.colorUrl, depthUrl: T.subject.depthUrl, aspect: T.subject.aspect, eye: T.subject.eye, maskSize: T.subject.maskSize,
  viewDistance: T.frame.viewDistance, widthOfView: T.frame.widthOfView, heightOfView: T.frame.heightOfView, offsetY: T.frame.offsetY,
  floatAmp: T.frame.floatAmp, reflect: T.frame.reflect,
  lensRadius: T.lens.radius, lensLag: T.lens.lag, hoverIn: T.lens.hoverIn, hoverOut: T.lens.hoverOut,
  maskEnter: T.lens.maskEnter, maskLeave: T.lens.maskLeave, rim: T.lens.rim, milky: T.lens.milky,
  parallax: T.gaze.parallax, parallaxLambda: T.gaze.parallaxLambda, tilt: T.gaze.tilt,
};

const vertex = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragment = /* glsl */`
  uniform sampler2D uMap; uniform sampler2D uDepth; uniform sampler2D uDye; uniform sampler2D uVel;
  uniform vec2 uRes; uniform vec2 uParallax; uniform float uAspect; uniform float uTime; uniform float uAlpha;
  uniform vec3 uLens;               // xy lens centre in quad uv, z strength 0..1.4
  uniform float uLensRadius; uniform float uCharge; uniform vec3 uTint; uniform float uAmp; uniform float uBreath;
  uniform float uReflect; uniform float uPlane; uniform float uEyeGlint; uniform float uSmoke;
  uniform float uFire; uniform float uTrail; uniform float uGallop; uniform float uGallopHz; uniform float uReflectAlpha;
  varying vec2 vUv;

  void main() {
    vec2 vuv = vUv;
    float depth = texture2D(uDepth, vuv).r;
    vec2 uv = vuv - uParallax * (depth - 0.35);

    // idle life: a body wave, a swaying tail and a nodding head; amplitude grows with pointer activity
    float tail = smoothstep(0.58, 1.0, uv.x), head = 1.0 - smoothstep(0.1, 0.4, uv.x);
    uv.y += (0.0035 * sin(uv.x * 7.0 - uTime * 1.5) + tail * 0.014 * sin(uTime * 1.15 + uv.x * 5.0) + head * 0.004 * sin(uTime * 0.9)) * uAmp;
    uv.x += tail * 0.006 * sin(uTime * 0.8 + 1.3) * uAmp;

    // gallop: a faster body wave that runs from nose to tail, in step with the stretch and gather of the whole quad
    float gw = sin(uTime * 6.2831853 * uGallopHz - uv.x * 5.0);
    uv.y += uGallop * (0.006 * gw + tail * 0.008 * sin(uTime * 6.2831853 * uGallopHz * 0.5 + 1.0));

    // lens: smooth magnifying bulge with a gentle swirl, centred on the lagged pointer
    vec2 d = (uv - uLens.xy) * vec2(uAspect, 1.0);
    float R = uLensRadius * (1.0 + 0.55 * uCharge);
    float r = length(d) / R;
    float fall = exp(-r * r * 1.6) * uLens.z;
    vec2 disp = -d * 0.5 * fall / vec2(uAspect, 1.0);
    float swirl = fall * 0.9 * sin(r * 3.2 - uTime * 1.4);
    disp += vec2(-d.y, d.x) * swirl * 0.25 / vec2(uAspect, 1.0);

    // smoke: screen-space velocity of the dye field pushes the image a little
    vec2 su = gl_FragCoord.xy / uRes;
    vec2 v = texture2D(uVel, su).xy;
    float smoke = texture2D(uDye, su).r * uSmoke;
    disp += v * 0.03 * uSmoke / vec2(uAspect, 1.0) * vec2(1.0, 1.0);

    float e = clamp(fall + smoke * 0.6 + length(v) * 0.4 * uSmoke, 0.0, 1.5);
    // Cost: the three colour taps differ only where the lens, smoke or motion displaces the picture (e above 0.004), so
    // elsewhere one tap serves all three channels (the result is identical when e is 0). The mirror pass always takes one.
    float chroma = 1.6 * e;
    vec4 sg = texture2D(uMap, uv + disp);
    vec4 sr = sg, sb = sg;
    if (e > 0.004 && uReflect < 0.5) {
      sr = texture2D(uMap, uv + disp * (1.0 + chroma * 0.5));
      sb = texture2D(uMap, uv + disp * (1.0 - chroma * 0.5));
    }
    float a = max(max(sr.a, sg.a), sb.a);
    vec3 col = vec3(sr.r * sr.a, sg.g * sg.a, sb.b * sb.a) / max(a, 1e-3);

    // charged: amber emissive tint and afterimages. The picture is smeared behind the body (to the right, the animal runs left),
    // each older copy fainter and more orange, so the legs leave long trails.
    float trailAlpha = 0.0; vec3 trailCol = vec3(0.0);
    if (uFire > 0.01) for (int i = 1; i <= 6; i++) {
      float k = float(i) / 6.0;
      vec4 ts = texture2D(uMap, uv + vec2(uTrail * k, 0.004 * sin(uTime * 9.0 + k * 6.0) * uFire));
      float w = ts.a * (1.0 - k) * (1.0 - k) * uFire * 0.9;
      trailAlpha = max(trailAlpha, w);
      trailCol += ts.rgb * vec3(1.5, 0.8, 0.25) * w;
    }
    col = mix(col, col * vec3(1.55, 1.0, 0.45) + vec3(0.32, 0.12, 0.0), clamp(uFire, 0.0, 1.0) * 0.75);

    // thin film: bands of hue that walk with the displacement and the lens rings
    float film = clamp(fall * 0.95 + smoke * 0.5, 0.0, 1.0);
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    vec3 hue = 0.5 + 0.5 * cos(6.2831853 * (lum * 1.6 + r * 1.3 + length(disp) * 30.0 + vec3(0.0, 0.33, 0.67) - uTime * 0.06));
    col = mix(col, col * 0.55 + hue * (0.35 + 0.65 * lum), film * 0.55);
    col += vec3(0.55, 0.5, 0.58) * pow(fall, 3.0) * ${FOX.milky};                             // milky centre
    col += hue * exp(-pow((r - 1.0) / 0.12, 2.0)) * uLens.z * ${FOX.rim};                // bright iridescent rim of the lens

    // rim light: backlit edge, pulses with the breath and brightens near the lens
    // (rim is clamped to 0 wherever the pixel itself is transparent, so the four neighbour taps are skipped there)
    float rim = 0.0;
    if (a > 0.003 && uReflect < 0.5) {
      float avg = 0.25 * (texture2D(uMap, uv + vec2(0.006, 0.0)).a + texture2D(uMap, uv - vec2(0.006, 0.0)).a
                        + texture2D(uMap, uv + vec2(0.0, 0.01)).a + texture2D(uMap, uv - vec2(0.0, 0.01)).a);
      rim = clamp((a - avg) * 3.0, 0.0, 1.0);
    }
    vec3 rimColor = mix(vec3(0.25, 0.8, 0.85), vec3(1.0, 0.55, 0.2), clamp(uCharge, 0.0, 1.0));
    col += rimColor * rim * (0.22 + 0.18 * uBreath + 0.5 * uLens.z * fall + 0.6 * uCharge);

    // eye glint
    vec2 ed = (uv - vec2(${FOX.eye.x}, ${FOX.eye.y})) * vec2(uAspect, 1.0);
    col += vec3(1.0, 0.8, 0.45) * exp(-dot(ed, ed) / 0.00018) * uEyeGlint * a;

    col *= 1.0 + 0.3 * uCharge;
    // bubble: where the lens extends past the silhouette it shows as a faint milky film
    float bubble = fall * 0.22 * smoothstep(0.1, 0.6, uLens.z);
    float alpha = max(max(a, bubble), trailAlpha);
    col = mix(col, trailCol / max(trailAlpha * 3.0, 1e-3), clamp(trailAlpha - a, 0.0, 1.0));
    col = mix(hue * 0.6 + 0.25, col, step(0.0001, a) * clamp(a * 3.0, 0.0, 1.0));
    if (uReflect > 0.5) { alpha *= uReflectAlpha * step(uPlane, vUv.y) * smoothstep(0.6, 0.0, vUv.y - uPlane); col *= 0.7; }   // dim, fading reflection
    gl_FragColor = vec4(col, alpha * uAlpha);
  }`;

// Alpha of the cut-out at a low resolution, for "is the pointer over the animal".
function readMask(img, [w, h]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
  return { w, h, alpha };
}

export function createCharacter({ THREE, parent, camera, reduced = false }) {
  const uniforms = {
    uMap: { value: null }, uDepth: { value: null }, uDye: { value: null }, uVel: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uParallax: { value: new THREE.Vector2() }, uAspect: { value: FOX.aspect },
    uTime: { value: 0 }, uAlpha: { value: 1 }, uLens: { value: new THREE.Vector3(0.5, 0.5, 0) }, uLensRadius: { value: FOX.lensRadius },
    uCharge: { value: 0 }, uTint: { value: new THREE.Color(1, 0.7, 0.3) }, uAmp: { value: 1 }, uBreath: { value: 0 },
    uReflect: { value: 0 }, uFire: { value: 0 }, uTrail: { value: 0 }, uGallop: { value: 0 }, uGallopHz: { value: 2.2 }, uReflectAlpha: { value: FOX.reflect.alpha }, uPlane: { value: FOX.reflect.plane }, uEyeGlint: { value: 0 }, uSmoke: { value: 1 },
  };
  const makeMaterial = (reflect) => new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uReflect: { value: reflect } }, vertexShader: vertex, fragmentShader: fragment,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  const material = makeMaterial(0), reflectMaterial = makeMaterial(1);
  const geometry = new THREE.PlaneGeometry(1, 1 / FOX.aspect);
  const mesh = new THREE.Mesh(geometry, material);
  const mirror = new THREE.Mesh(geometry, reflectMaterial);
  mesh.renderOrder = 15; mirror.renderOrder = 14; mesh.frustumCulled = mirror.frustumCulled = false;
  const root = new THREE.Group();
  root.add(mirror, mesh);
  camera.add(root);
  root.position.set(0, 0, -FOX.viewDistance);

  let mask = null;
  const loadImage = (url) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = url; });
  const sources = FOX.colorUrl ? Promise.all([loadImage(FOX.colorUrl), loadImage(FOX.depthUrl)]) : Promise.resolve(Object.values(paintSubject(FOX.art)));
  const loaded = sources.then(([color, depth]) => {
    const tex = (img) => { const t = new THREE.Texture(img); t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
    uniforms.uMap.value = tex(color); uniforms.uDepth.value = tex(depth);
    mask = readMask(color, FOX.maskSize);
  });

  const rig = createGazeRig();
  const mood = createMoodState('dim');
  const state = {
    rig, mood, loaded, ndc: { x: 0, y: 0 },
    uv: { x: 0.5, y: 0.5 },          // raw pointer in quad uv (hit-test input)
    lens: { x: 0.5, y: 0.5, strength: 0 },   // lagged lens centre and strength actually sent to the shader
    hover: 0,                        // 0..1, damped hover weight
    over: false,                     // pointer over the silhouette (with hysteresis)
    charge: 0,                       // hold progress mirrored for the shader
    activity: 0,                     // 0..1, how much pointer movement is shaping the idle motion
    quad: { width: 1, height: 1, centreY: 0 },
    parallax: { x: 0, y: 0 },
    centre: { x: 0.5, y: 0.55 },     // where the animal sits on screen, in uv
    floorY: 0.4,                     // screen uv height of the reflection plane (the paws)
  };

  const maskAt = (u, v) => {
    if (!mask || u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const x = Math.min(mask.w - 1, Math.floor(u * mask.w)), y = Math.min(mask.h - 1, Math.floor((1 - v) * mask.h));
    return mask.alpha[y * mask.w + x] / 255;
  };

  // frame: { dt, time, pointer: { x, y, moved, speed01, ndcDelta }, vs, weight, alpha, aspect, entered, holding, hold, fluid, resolution }
  function update(frame) {
    const { dt, pointer } = frame;
    const visible = frame.alpha > 0.002 && !!uniforms.uMap.value;
    root.visible = visible;
    if (!visible) return;
    const viewH = 2 * FOX.viewDistance * Math.tan((camera.fov * Math.PI) / 360), viewW = viewH * frame.aspect;
    const L = frame.layout ?? { scale: 1, x: 0, y: 0, roll: 0, gallop: 0, gallopHz: 2.2, drift: 0, fire: 0, trail: 0, reflect: FOX.reflect.alpha, run: 0 };
    const width = Math.min(viewW * FOX.widthOfView, viewH * FOX.heightOfView * FOX.aspect) * L.scale, height = width / FOX.aspect;
    const oy = viewH * (FOX.offsetY + L.y);
    const t = frame.time;
    const gallopPhase = Math.sin(t * Math.PI * 2 * L.gallopHz);

    // Idle life, independent of the pointer; the pointer only scales it.
    state.activity = damp(state.activity, clamp(pointer.speed01 * 1.5 + (frame.entered ? 0.25 : 0)), 0.4, dt);
    const breath = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * 0.28);
    const stretch = 0.014 * (breath - 0.5) * 2 + 0.018 * L.gallop * gallopPhase;   // stretched, then gathered, once per stride
    root.scale.set(width * (1 + stretch), width * (1 - stretch * 0.8), width);
    root.rotation.z = L.roll;
    root.position.x = viewW * L.x + Math.sin(t * 0.31) * viewH * FOX.floatAmp.x * (1 + state.activity) + Math.sin(t * 0.37) * viewW * L.drift;
    root.position.y = oy + (Math.sin(t * 0.47) * 0.6 + Math.sin(t * 0.83 + 1) * 0.4) * viewH * FOX.floatAmp.y * (1 + 0.6 * state.activity);
    state.floorY = 0.5 + (root.position.y - height * 0.5 + height * FOX.reflect.plane) / viewH;
    state.quad.width = width; state.quad.height = height; state.quad.centreY = root.position.y;
    state.centre.x = 0.5 + root.position.x / viewW; state.centre.y = 0.5 + root.position.y / viewH;
    // The mirror plane sits just under the paws; the mirrored quad is placed symmetrically about it.
    const plane = root.position.y - height * 0.5 + height * FOX.reflect.plane;
    mirror.position.y = (2 * plane - root.position.y - root.position.y) / width;   // local units: the root is scaled by `width`
    mirror.scale.y = -1;
    mesh.position.y = 0;

    // Pointer in quad uv. This only feeds the hit-test and the lens, never the displaced picture, so there is no loop.
    const dx = pointer.x * viewW * 0.5 - root.position.x, dy = pointer.y * viewH * 0.5 - root.position.y;
    const cr = Math.cos(L.roll), sr = Math.sin(L.roll);
    const u = (dx * cr + dy * sr) / width + 0.5;            // pointer offset rotated back by the roll
    const v = (-dx * sr + dy * cr) / height + 0.5;
    state.uv.x = u; state.uv.y = v;
    const m = maskAt(u, v);
    state.over = frame.entered && (state.over ? m > FOX.maskLeave : m > FOX.maskEnter);
    state.hover = damp(state.hover, state.over ? 1 : 0, state.over ? FOX.hoverIn : FOX.hoverOut, dt);

    // Lens: follows the pointer with lag; strength is the hover weight plus a boost from pointer speed. It does not depend
    // on whether the pointer moved this frame, so holding still over the animal keeps a steady lens.
    const lag = 1 - Math.exp(-FOX.lensLag * dt);
    state.lens.x += (u - state.lens.x) * lag; state.lens.y += (v - state.lens.y) * lag;
    const charge = clamp(frame.hold ?? 0);
    state.charge = damp(state.charge, charge, 0.15, dt);
    const target = reduced ? 0 : state.hover * (0.7 + 0.5 * clamp(pointer.speed01 * 2)) + 0.25 * state.charge;
    state.lens.strength = damp(state.lens.strength, target, 0.1, dt);

    // Parallax and tilt, both damped.
    const act = rig.activity;
    state.parallax.x = damp(state.parallax.x, pointer.x * FOX.parallax * act, FOX.parallaxLambda, dt);
    state.parallax.y = damp(state.parallax.y, pointer.y * FOX.parallax * act, FOX.parallaxLambda, dt);
    rig.distance = FOX.viewDistance; rig.halfExtent = { x: viewW / 2, y: viewH / 2 };
    rig.step(dt, { x: pointer.x, y: pointer.y }, { moved: pointer.moved, weight: frame.weight });
    mood.setMood(frame.entered ? moodFor({ activity: rig.activity, pointerNearCharacter: state.hover > 0.3, holding: frame.holding, scrollSpeed01: clamp(frame.vs / 60) }) : 'dim');
    mood.step(dt);
    root.rotation.y = -rig.head.yaw * FOX.tilt.yaw;   // rotation.z (roll) was set above
    root.rotation.x = rig.head.pitch * FOX.tilt.pitch;

    uniforms.uParallax.value.set(state.parallax.x, state.parallax.y);
    uniforms.uTime.value = t;
    uniforms.uAlpha.value = frame.alpha;
    uniforms.uLens.value.set(state.lens.x, state.lens.y, state.lens.strength);
    uniforms.uCharge.value = state.charge;
    uniforms.uFire.value = L.fire; uniforms.uTrail.value = L.trail; uniforms.uGallop.value = L.gallop; uniforms.uGallopHz.value = L.gallopHz;
    uniforms.uReflectAlpha.value = FOX.reflect.alpha + (L.reflect - FOX.reflect.alpha) * L.run;
    uniforms.uTint.value.setRGB(...mood.glow);
    uniforms.uAmp.value = reduced ? 0 : 0.8 + 0.7 * state.activity;
    uniforms.uBreath.value = breath;
    uniforms.uEyeGlint.value = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 0.7), 8) + 0.4 * state.hover;
    uniforms.uSmoke.value = reduced || !frame.fluid ? 0 : 1;
    if (frame.fluid) { uniforms.uDye.value = frame.fluid.dye; uniforms.uVel.value = frame.fluid.velocity; }
    if (frame.resolution) uniforms.uRes.value.set(frame.resolution.x, frame.resolution.y);
  }

  return { root, update, state, loaded, get textures() { return [uniforms.uMap.value, uniforms.uDepth.value].filter(Boolean); }, dispose() { camera.remove(root); geometry.dispose(); material.dispose(); reflectMaterial.dispose(); } };
}

export { MOODS };
