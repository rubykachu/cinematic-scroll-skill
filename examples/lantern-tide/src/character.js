// Character rig rules (pure math, no three.js): gaze that follows the pointer with a slow head and a fast eye,
// idle wander, an activity weight that relaxes when the pointer rests, and mood targets that damp toward a table.
// A character object plugs in through the slot contract at the bottom of this file.
import { clamp, damp } from './math.js';
import { TUNING } from './tuning.js';

const G = TUNING.gaze;
export const GAZE = {
  ...G,
  headLimit: { yaw: G.headLimit.yaw * G.amplitude, pitch: G.headLimit.pitch * G.amplitude },
  eyeLimit: { yaw: G.eyeLimit.yaw * G.amplitude, pitch: G.eyeLimit.pitch * G.amplitude },
};

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// pointer: normalised device coordinates in [-1, 1] (y up). halfExtent: half width/height of the view at the
// character's distance, so a pointer at the screen edge maps to the angle the character would need to face it.
export function createGazeRig({ distance = 4, halfExtent = { x: 4, y: 2 }, seed = 5 } = {}) {
  const rand = rng(seed);
  const rig = {
    distance, halfExtent,                       // updated by the stage every frame (camera moves, window resizes)
    head: { yaw: 0, pitch: 0 }, eye: { yaw: 0, pitch: 0 }, target: { yaw: 0, pitch: 0 },
    activity: 0.1, wander: { x: 0, y: 0 }, idleMs: 0, weight: 1,
    step(dt, pointer, { moved = false, weight = 1 } = {}) {
      rig.weight = weight;
      rig.idleMs = moved ? 0 : rig.idleMs + dt * 1000;
      if (moved) rig.activity = 1;
      else if (rig.idleMs > GAZE.idleAfterMs) rig.activity = damp(rig.activity, GAZE.idleActivity, 1 / GAZE.idleLambda, dt);
      const f = dt * 60, keep = Math.pow(GAZE.wanderKeep, f), step = GAZE.wanderStep * Math.sqrt(f);   // frame-rate independent AR(1)
      rig.wander.x = keep * rig.wander.x + (rand() * 2 - 1) * step;
      rig.wander.y = keep * rig.wander.y + (rand() * 2 - 1) * step;
      const nx = pointer.x * rig.activity + rig.wander.x;
      const ny = pointer.y * rig.activity + rig.wander.y;
      rig.target.yaw = Math.atan((nx * rig.halfExtent.x) / rig.distance);
      rig.target.pitch = Math.atan((ny * rig.halfExtent.y) / rig.distance);
      const lambda = GAZE.headLambda + rand() * GAZE.headJitter;
      const headYawTarget = clamp(rig.target.yaw, -GAZE.headLimit.yaw, GAZE.headLimit.yaw) * weight;
      const headPitchTarget = clamp(rig.target.pitch, -GAZE.headLimit.pitch, GAZE.headLimit.pitch) * weight;
      rig.head.yaw = damp(rig.head.yaw, headYawTarget, 1 / lambda, dt);
      rig.head.pitch = damp(rig.head.pitch, headPitchTarget, 1 / lambda, dt);
      // Eyes aim at the target relative to the head, then clamp, so they lead the head and settle after it.
      const eyeYawTarget = clamp(rig.target.yaw * weight - rig.head.yaw, -GAZE.eyeLimit.yaw, GAZE.eyeLimit.yaw);
      const eyePitchTarget = clamp(rig.target.pitch * weight - rig.head.pitch, -GAZE.eyeLimit.pitch, GAZE.eyeLimit.pitch);
      rig.eye.yaw = damp(rig.eye.yaw, eyeYawTarget, 1 / GAZE.eyeLambda, dt);
      rig.eye.pitch = damp(rig.eye.pitch, eyePitchTarget, 1 / GAZE.eyeLambda, dt);
      return rig;
    },
  };
  return rig;
}

// Glitch amount for text near the pointer: rises quickly with pointer speed, falls slowly once the pointer rests or leaves.
export function createGlitchRig({ attack = 0.05, release = 0.45 } = {}) {
  const rig = {
    amount: 0,
    step(dt, { speed01 = 0, hold = 0, near = false } = {}) {
      const target = clamp((near ? speed01 * 1.4 : 0) + hold * 0.9);   // holding splits the text everywhere, not only near the pointer
      rig.amount = damp(rig.amount, target, target > rig.amount ? attack : release, dt);
      return rig.amount;
    },
  };
  return rig;
}

// Moods: every value is a target that the live state damps toward (lambda 3 per second).
export const MOODS = {
  calm:    { glow: [0.247, 0.816, 0.753], core: [1, 0.851, 0.627], pulseHz: 0.55, stiffness: 0.35, squashX: 1.0, squashY: 1.0 },
  curious: { glow: [0.373, 0.902, 0.831], core: [1, 0.886, 0.69],  pulseHz: 0.8,  stiffness: 0.35, squashX: 1.04, squashY: 1.04 },
  swim:    { glow: [0.247, 0.816, 0.753], core: [1, 0.761, 0.478], pulseHz: 1.1,  stiffness: 0.15, squashX: 0.8,  squashY: 1.25 },
  ignited: { glow: [1, 0.702, 0.278],     core: [1, 0.953, 0.816], pulseHz: 1.4,  stiffness: 0.3,  squashX: 1.12, squashY: 1.12 },
  startled:{ glow: [1, 0.541, 0.29],      core: [1, 1, 1],         pulseHz: 3.0,  stiffness: 0.1,  squashX: 0.7,  squashY: 0.7 },
  dim:     { glow: [0.541, 0.416, 0.478], core: [0.788, 0.549, 0.353], pulseHz: 0.3, stiffness: 0.35, squashX: 0.95, squashY: 0.95 },
};
export const MOOD_LAMBDA = 3;

export function createMoodState(initial = 'calm') {
  const clone = (m) => ({ ...m, glow: [...m.glow], core: [...m.core] });
  const state = clone(MOODS[initial]);
  state.name = initial;
  state.setMood = (name) => { state.name = name; };
  state.step = (dt) => {
    const t = MOODS[state.name];
    const k = 1 - Math.exp(-MOOD_LAMBDA * dt);
    for (const key of ['pulseHz', 'stiffness', 'squashX', 'squashY']) state[key] += (t[key] - state[key]) * k;
    for (const key of ['glow', 'core']) for (let i = 0; i < 3; i++) state[key][i] += (t[key][i] - state[key][i]) * k;
    return state;
  };
  return state;
}

// Mood the hero picks from what the user is doing.
export function moodFor({ activity, pointerNearCharacter, holding, scrollSpeed01 }) {
  if (holding) return 'ignited';
  if (scrollSpeed01 > 0.5) return 'swim';
  if (activity > 0.3 && pointerNearCharacter) return 'curious';
  return 'calm';
}

// Slot contract. A character module exports `createCharacter({ THREE, parent, camera })` and returns
//   { root: Object3D, update(frame): void, state: object, dispose(): void }
// where frame = { dt, time, pointer: { x, y, moved, speed01, ndcDelta }, p, vs, weight, hold, camera }.
// The stage calls update once per frame; everything the character shows must be a function of the frame
// and of its own damped state, never of wall-clock time alone, so scrolling back replays it.
