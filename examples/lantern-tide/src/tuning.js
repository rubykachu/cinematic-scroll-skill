// Single source for every tuning knob of the pointer, hero and run-scene behaviours. Modules read their numbers from here;
// nothing else in the code base repeats them. A look is a change of values, not of code:
//   - `BASE` is the demo's look (the frontal portrait preset),
//   - `PRESETS` holds partial overrides that are merged over BASE (`?preset=tilted` in the URL picks one),
//   - a different subject only needs its own `subject` block (image URLs, aspect, eye position).
// Ranges in the comments are the safe band: below it the effect is invisible, above it the picture breaks up or jitters.

export const BASE = {
  // The picture the hero subject is drawn from and where its eye is, in image uv. `art` names a silhouette drawn in code
  // (procedural-art.js); to use your own picture, set `colorUrl` (cut-out RGBA) and `depthUrl` (grey depth map, bright = near)
  // instead; `tools/make_fox_layers.py` makes both from one photo.
  subject: {
    art: 'fox',
    aspect: 1376 / 768,
    eye: { x: 0.195, y: 0.622 },
    maskSize: [344, 192],
  },
  // Where the subject sits on screen in the hero.
  frame: {
    viewDistance: 6,
    widthOfView: 0.74,        // 0.4 to 0.9: quad width as a fraction of the visible width
    heightOfView: 0.62,       // 0.4 to 0.8: height cap, a fraction of the visible height
    offsetY: 0.045,           // -0.2 to 0.2: centre above the screen centre, fraction of the visible height
    floatAmp: { x: 0.012, y: 0.018 },   // 0 to 0.04: slow idle drift, fraction of the visible height
    reflect: { plane: 0.1, alpha: 0.2 },   // reflection under the subject: plane height 0 to 0.3, alpha 0 to 0.4
  },
  // Gaze: how far and how fast the subject turns to the pointer.
  gaze: {
    amplitude: 1,             // 0.2 to 1.2: scales the head and eye limits; 1 = frontal portrait, 0.3 = small subject in a scene
    headLambda: 4.2,          // 2 to 8 1/s: head turn rate (slow). Higher = snappier, below 2 feels asleep
    headJitter: 0.9,
    eyeLambda: 20,            // 10 to 30 1/s: eyes lead the head by about 150 ms
    headLimit: { yaw: 0.61, pitch: 0.38 },   // rad at amplitude 1 (35 and 22 degrees)
    eyeLimit: { yaw: 0.7, pitch: 0.8 },
    idleAfterMs: 600,         // 300 to 1500: the pointer rests this long, then activity relaxes
    idleActivity: 0.1,
    idleLambda: 2,
    wanderKeep: 0.95, wanderStep: 0.04,
    tilt: { yaw: 0.2, pitch: 0.12 },         // 0 to 0.4: body tilt per radian of head turn
    parallax: 0.03,           // 0 to 0.06: image shift at full pointer offset for the nearest depth
    parallaxLambda: 0.18,     // 0.1 to 0.4 s
  },
  // Lens on the subject under the pointer.
  lens: {
    radius: 0.095,            // 0.06 to 0.16 quad heights; about the size of the cursor ring
    lag: 9,                   // 6 to 14 1/s
    hoverIn: 0.12, hoverOut: 0.35,   // seconds
    maskEnter: 0.5, maskLeave: 0.15, // hit-test hysteresis; keep leave well below enter
    rim: 0.2,                 // 0 to 0.5: brightness of the iridescent rim (the "halo")
    milky: 0.28,              // 0 to 0.5
  },
  // Light fluid (smoke) from pointer velocity.
  smoke: {
    velocity: { width: 160, height: 90 },
    dye: { width: 320, height: 180 },
    velocityDecayPerSecond: 1.4,   // 0.8 to 3: how long the push lasts
    dyeHalfLifeSeconds: 1.1,       // 0.5 to 2.5: how long the trail lives
    turbulence: 2.2,               // 0 to 4: curl folding; above 4 it looks like noise
    maxSplats: 8,
    radiusBase: 0.0055, radiusPerSpeed: 0.0075,   // splat radius: thickness of the ribbon (0.003 to 0.02)
    dyeBase: 0.06, dyePerSpeed: 0.22,             // density per splat: 0.03 to 0.35 (force against pointer velocity)
    velocityScale: 0.35,           // 0.1 to 0.8: how hard the pointer pushes the smoke
    blur: 1.6,                     // 0.8 to 3 texels: edge softness
    alpha: 0.62, edgePower: 1.35,  // overall opacity 0.3 to 0.9; edge falloff 1 (soft) to 2 (hard)
    tone: [0.62, 0.74, 0.8],
  },
  // Headline glitch and the hold animation of the headline.
  glitch: { radius: 220, offsetPx: 16, warp: 80, holdSpread: 0.05, holdTearPx: 6, holdFadeAt: 0.5 },
  // Hold to interact.
  hold: {
    thresholdMs: 150, durationMs: 1500, reverseMs: 300, soundFadeMs: 150, graceMs: 4000, decayMs: 1200,
  },
  // Adaptive resolution: the render resolution follows the frame time so a slow GPU (or a retina screen) drops pixels, not frames.
  quality: {
    maxRatio: 2, minRatio: 0.75, step: 0.25,   // device pixel ratio band: max 1 to 2, min 0.5 to 1
    // The band is relative to the measured refresh interval (16.7 ms at 60 Hz): lower when a frame takes longer than
    // slowFactor x refresh, raise when it takes less than fastFactor x refresh. fastFactor must stay above 1 or a screen that
    // always hits its refresh interval never counts as calm; keep slowFactor at least 0.3 above it.
    slowFactor: 1.6, fastFactor: 1.15,          // slowFactor 1.4 to 2.2; fastFactor 1.05 to 1.3
    calibrateFrames: 30,                        // 20 to 60: frames used to measure the refresh interval once assets are ready
    ignoreAboveMs: 250,                         // frames longer than this (tab switch, one-off stall) are not counted ...
    sustainedLongFrames: 3,                     // ... unless this many come in a row: 2 to 6, then they are the load
    lowerAfterSeconds: 0.5, raiseAfterSeconds: 4,
    // Reduced-load mode: when the resolution is already at its floor and frames are still slow for this long, the extra passes
    // are dropped (smoke, glitch layers, part of the specks) until frames are calm again for raiseAfterSeconds.
    lowLoadAfterSeconds: 2.5,                   // 1 to 6 s
    lowLoadSpecksShare: 0.4,                    // 0.2 to 0.7: share of the specks still simulated and drawn
  },
  // Slow motion: one world-clock scale (see slowmo.js) damped toward the slowest active target.
  slowmo: {
    lambda: 2,              // 1 to 4 1/s: how fast the clock follows its target; 2 settles in about a second and a half
    held: 0.4,              // 0.2 to 1: world speed while the hold is charged (1 = off)
    band: 0.5,              // 0.2 to 1: world speed inside the video band
    scrollLerp: 0.05,       // 0.03 to 0.1: Lenis lerp inside the video band (0.1 elsewhere); lower = heavier scroll
  },
  // Scroll-scrubbed video over the storm to lantern change: master progress range of the band, the cross-fade at each edge,
  // and the clip (an all-keyframe encode, `ffmpeg -g 1`, so any frame is one decode).
  video: {
    enabled: false,         // true: scrub the clip listed in `sources` through the band; false: no clip is loaded and the storm still cross-fades straight into the field still (the demo ships no clip)
    from: 0.52, to: 0.68,   // band in master progress; 0.1 to 0.25 wide reads as a transition, wider drags
    edge: 0.02,             // 0.01 to 0.04: cross-fade with the neighbouring stills at each edge
    preloadFrom: 0.3,       // start fetching here, well before the band
    frameRate: 25, frames: 180, width: 960, height: 540,   // frame count and size of the clip file
    sources: [['/video/transition-scrub.webm', 'video/webm'], ['/video/transition-scrub.mp4', 'video/mp4']],   // files under public/video/, only read when `enabled` is true
  },
  // Sound guards: events that must not fire for gestures that were not meant.
  sound: {
    holdOutMinMs: 350,      // 200 to 600: the release sound plays only if the press lasted this long (a tap stays silent)
    transitionFadeMs: 250,  // 100 to 600: a transition sound fades out this fast when the scroll reverses over it
    // Transition sounds: each plays once when the scroll crosses `at` going forward; crossing back fades it out instead of replaying it.
    transitions: [{ name: 'whiteout', at: 0.38 }, { name: 'ignite', at: 0.56 }],
  },
  // Run scene (second section): the subject shrinks and moves to its anchor, gallops over a glossy floor, and the
  // hold turns it into a charged state with a rolled camera, streaks and two paragraphs.
  run: {
    anchor: { scale: 0.62, x: -0.06, y: 0.12 },   // scale 0.4 to 1, x and y in fractions of the visible width and height
    transition: { from: 0.1, to: 0.2, pullDeg: 6 }, // master progress range of the move from the hero to the anchor; extra FOV (deg) at its middle for the pull-back
    fadeOut: { from: 0.36, to: 0.4 },
    gallop: { hz: 2.2, amp: 1, drift: 0.04 },     // hz 1.5 to 3; amp 0 to 1.5 body wave; drift 0 to 0.08 side to side, fraction of width
    floor: { height: 0.42, strength: 0.7, reflection: 0.3 },
    hold: {
      buildSeconds: 0.5,      // 0.3 to 1: time to the charged look after the trigger
      releaseSeconds: 0.45,   // 0.2 to 0.8: faster than the build
      rollDeg: 42,            // 20 to 60: camera roll while charged
      scaleUp: 1.18,          // 1 to 1.4
      fire: 1,                // 0 to 1.5: amber emissive tint
      trailLength: 0.07,      // 0 to 0.12 image widths: smear behind moving parts
      streakStretch: 14,      // 4 to 24: how many times a speck is stretched along the flow
      streakAngleDeg: 28,     // 0 to 60: direction of the flow
      textRevealFrom: 0.45,   // hold value at which the paragraphs begin to scramble in
    },
  },
};

// Partial overrides. Layout is a preset, not a rule: pick by what the hero has to say.
const TILTED = {
  frame: { widthOfView: 0.52, offsetY: 0.12 },
  gaze: { amplitude: 0.45, tilt: { yaw: 0.1, pitch: 0.06 }, parallax: 0.02 },
  lens: { radius: 0.085 },
  run: { anchor: { scale: 0.7, x: 0.18, y: 0.06 } },
};

export const PRESETS = {
  // 1. Frontal portrait: the subject fills the frame and looks at you. Highest gaze amplitude. (This is BASE.)
  frontal: {},
  // 2. Tilted subject with a headline that takes half the screen: the subject is pushed to one side and turns only a little.
  tilted: TILTED,
  // A different subject with the same layout as `tilted`: only the picture and the eye position change. The layers were made with
  // `tools/make_fox_layers.py fish-leap --mirror --key=18` for a photo, which flips the picture so the head is on the left.
  fish: {
    ...TILTED,
    subject: { art: 'fish', eye: { x: 0.262, y: 0.672 } },
  },
  // Style variant (not a layout): same behaviours, a calmer mood. Longer, thinner smoke; the charged state leans in and glows
  // instead of igniting.
  quiet: {
    lens: { rim: 0.1 },
    smoke: { dyeHalfLifeSeconds: 1.8, dyePerSpeed: 0.12, blur: 2.4 },
    run: {
      gallop: { hz: 1.6, amp: 0.5, drift: 0.02 },
      hold: { rollDeg: 10, fire: 0.35, trailLength: 0.02, streakStretch: 6, streakAngleDeg: 10, buildSeconds: 0.9, releaseSeconds: 0.6, scaleUp: 1.05 },
    },
  },
  // 3. Wide scene: a small subject in an environment. Small gaze, stronger ambient motion and mist, smaller lens.
  wide: {
    frame: { widthOfView: 0.34, heightOfView: 0.36, offsetY: 0.02, floatAmp: { x: 0.02, y: 0.012 } },
    gaze: { amplitude: 0.3, tilt: { yaw: 0.06, pitch: 0.04 }, parallax: 0.015 },
    lens: { radius: 0.12, rim: 0.12 },
    smoke: { dyePerSpeed: 0.3, radiusPerSpeed: 0.011 },
    run: { anchor: { scale: 0.8, x: 0, y: 0.04 } },
  },
};

function merge(base, over) {
  if (over === undefined) return base;
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over;
  const out = { ...base };
  for (const k of Object.keys(over)) out[k] = merge(base[k], over[k]);
  return out;
}

const requested = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('preset') : null;
export const PRESET = requested && PRESETS[requested] ? requested : 'frontal';
export const TUNING = merge(BASE, PRESETS[PRESET]);
