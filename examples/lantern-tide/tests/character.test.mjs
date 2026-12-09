// Unit tests for the character rig and the speck field simulation. Run with `node --test tests/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlitchRig, createGazeRig, createMoodState, GAZE, MOODS, moodFor } from '../src/character.js';
import { createSpecks, SPECKS } from '../src/specks-sim.js';

const DT = 1 / 60;
const timeTo = (series, fraction, final) => series.findIndex((v) => Math.abs(v) >= Math.abs(final) * fraction) * DT;

test('head and eyes turn toward the pointer: left is negative yaw, up is positive pitch', () => {
  const rig = createGazeRig();
  for (let i = 0; i < 90; i++) rig.step(DT, { x: -0.8, y: 0.5 }, { moved: true });
  assert.ok(rig.head.yaw < -0.3 && rig.head.pitch > 0.05, JSON.stringify(rig.head));
  const right = createGazeRig();
  for (let i = 0; i < 90; i++) right.step(DT, { x: 0.8, y: -0.5 }, { moved: true });
  assert.ok(right.head.yaw > 0.3 && right.head.pitch < -0.05);
});

test('head and eye angles never exceed their limits, even for a pointer far off screen', () => {
  const rig = createGazeRig();
  for (let i = 0; i < 300; i++) rig.step(DT, { x: 3, y: -3 }, { moved: true });
  assert.ok(Math.abs(rig.head.yaw) <= GAZE.headLimit.yaw + 1e-9 && Math.abs(rig.head.pitch) <= GAZE.headLimit.pitch + 1e-9);
  assert.ok(Math.abs(rig.eye.yaw) <= GAZE.eyeLimit.yaw + 1e-9 && Math.abs(rig.eye.pitch) <= GAZE.eyeLimit.pitch + 1e-9);
});

test('after a 0.5 NDC jump the eyes lead the head by 100 to 250 ms for several noise seeds', () => {
  const leads = [];
  for (const seed of [1, 5, 9, 13]) {
    const rig = createGazeRig({ seed });
    const eyes = [], head = [];
    for (let i = 0; i < 120; i++) { rig.step(DT, { x: 0.5, y: 0 }, { moved: true }); eyes.push(rig.eye.yaw + rig.head.yaw); head.push(rig.head.yaw); }
    const target = rig.target.yaw;
    leads.push((timeTo(head, 0.63, target) - timeTo(eyes, 0.63, target)) * 1000);
  }
  console.log(`eye lead over head (ms) per seed: ${leads.map((l) => l.toFixed(0))}`);
  assert.ok(leads.every((l) => l >= 100 && l <= 250), `leads ${leads}`);
});

test('gaze reacts within 100 ms of a 0.5 NDC pointer jump', () => {
  const rig = createGazeRig({ seed: 3 });
  for (let i = 0; i < 30; i++) rig.step(DT, { x: 0, y: 0 }, { moved: false });
  const before = Math.hypot(rig.eye.yaw, rig.eye.pitch);
  for (let i = 0; i < 6; i++) rig.step(DT, { x: 0.5, y: 0 }, { moved: true });      // 100 ms
  assert.ok(rig.target.yaw > 0.2, 'target jumps at once');
  assert.ok(Math.hypot(rig.eye.yaw, rig.eye.pitch) - before > 0.05, 'eyes have started to move');
});

test('activity falls to the idle level after the pointer rests, then the head relaxes toward the wander', () => {
  const rig = createGazeRig();
  for (let i = 0; i < 60; i++) rig.step(DT, { x: -0.8, y: 0 }, { moved: true });
  const peak = Math.abs(rig.head.yaw);
  for (let i = 0; i < 30; i++) rig.step(DT, { x: -0.8, y: 0 }, { moved: false });   // 500 ms: still tracking
  assert.ok(rig.activity > 0.99);
  for (let i = 0; i < 60 * 4; i++) rig.step(DT, { x: -0.8, y: 0 }, { moved: false });
  assert.ok(rig.activity < 0.2, `activity ${rig.activity}`);
  assert.ok(Math.abs(rig.head.yaw) < peak * 0.4, `head ${rig.head.yaw} vs peak ${peak}`);
});

test('the head is never perfectly still: idle wander moves it a little', () => {
  const rig = createGazeRig({ seed: 4 });
  const ys = [];
  for (let i = 0; i < 600; i++) { rig.step(DT, { x: 0, y: 0 }, { moved: false }); ys.push(rig.head.yaw); }
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.005);
  assert.ok(Math.max(...ys.map(Math.abs)) < 0.2, 'but only a little');
});

test('scroll weight fades head tracking to zero', () => {
  const rig = createGazeRig();
  for (let i = 0; i < 120; i++) rig.step(DT, { x: -0.8, y: 0 }, { moved: true, weight: 0 });
  assert.ok(Math.abs(rig.head.yaw) < 1e-6);
});

test('moods damp toward their targets: pulse differs by more than 0.5 Hz between calm and swim', () => {
  const m = createMoodState('calm');
  m.setMood('swim');
  for (let i = 0; i < 60 * 3; i++) m.step(DT);
  assert.ok(Math.abs(m.pulseHz - MOODS.swim.pulseHz) < 0.02);
  assert.ok(MOODS.swim.pulseHz - MOODS.calm.pulseHz >= 0.5);
  const half = createMoodState('calm'); half.setMood('ignited'); for (let i = 0; i < 20; i++) half.step(DT);
  assert.ok(half.pulseHz > MOODS.calm.pulseHz && half.pulseHz < MOODS.ignited.pulseHz, 'moves gradually, not in one step');
  assert.equal(moodFor({ activity: 1, pointerNearCharacter: true, holding: false, scrollSpeed01: 0 }), 'curious');
  assert.equal(moodFor({ activity: 0.1, pointerNearCharacter: true, holding: false, scrollSpeed01: 0 }), 'calm');
  assert.equal(moodFor({ activity: 1, pointerNearCharacter: true, holding: true, scrollSpeed01: 0 }), 'ignited');
  assert.equal(moodFor({ activity: 0, pointerNearCharacter: false, holding: false, scrollSpeed01: 0.9 }), 'swim');
});

// Orthographic-style projection: world x,y in [-6, 6] x [-4, 4] map to NDC; z is depth.
const project = (x, y, z) => [x / 6, y / 4, 10 + z];
function stirOver(frames, pointerAt, delta) {
  const sim = createSpecks({ seed: 2 });
  let moved = 0, stirred = 0;
  for (let f = 0; f < frames; f++) {
    const before = Float32Array.from(sim.vel);
    sim.step({ dt: DT, aspect: 16 / 9, project, repel: null, pointer: { ...pointerAt(f), delta: delta(f) } });
    // speed gained by specks inside the circle this frame
    for (let i = 0; i < sim.count; i++) {
      const k = i * 3;
      const px = (sim.pos[k] / 6) * (16 / 9) - pointerAt(f).x * (16 / 9), py = sim.pos[k + 1] / 4 - pointerAt(f).y;
      if (Math.hypot(px, py) < SPECKS.pointerRadius * (16 / 9)) moved += Math.hypot(sim.vel[k] - before[k], sim.vel[k + 1] - before[k + 1]);
    }
    stirred += sim.stirred;
  }
  return { moved, stirred };
}

test('specks are stirred by pointer speed: a resting pointer barely moves them, a fast sweep moves them at least 5x more', () => {
  const still = stirOver(120, () => ({ x: 0, y: 0 }), () => 0);
  const slow = stirOver(120, (f) => ({ x: -0.5 + f * 0.004, y: 0 }), () => 0.004);
  const fast = stirOver(120, (f) => ({ x: -0.9 + f * 0.015, y: 0 }), () => 0.06);
  assert.ok(fast.stirred >= 5 * still.stirred, `fast ${fast.stirred} vs still ${still.stirred}`);
  assert.ok(fast.moved >= 5 * Math.max(still.moved, 1e-9), `moved fast ${fast.moved} vs still ${still.moved}`);
  assert.ok(slow.stirred > still.stirred && slow.stirred < fast.stirred, 'slow sits between');
});

test('specks stay inside their box, keep drifting toward the camera, and clear a circle around the character', () => {
  const sim = createSpecks({ seed: 8 });
  const z0 = Float32Array.from({ length: sim.count }, (_, i) => sim.pos[i * 3 + 2]);
  for (let f = 0; f < 600; f++) sim.step({ dt: DT, aspect: 1.78, project, repel: null, pointer: { x: 3, y: 3, delta: 0 } });
  let inside = true, moved = 0;
  for (let i = 0; i < sim.count; i++) {
    const [x, y, z] = [sim.pos[i * 3], sim.pos[i * 3 + 1], sim.pos[i * 3 + 2]];
    if (Math.abs(x) > SPECKS.box.x * 0.6 + 0.1 || Math.abs(y) > SPECKS.box.y * 0.6 + 0.1 || Math.abs(z) > SPECKS.box.z / 2 + 0.1) inside = false;
    if (Math.abs(z - z0[i]) > 0.01) moved++;
  }
  assert.ok(inside && moved > sim.count * 0.5, 'drift moves most specks without losing any');
  const clear = createSpecks({ seed: 8 });
  const countNear = () => { let n = 0; for (let i = 0; i < clear.count; i++) if (Math.hypot(clear.pos[i * 3] / 6 * 1.78, clear.pos[i * 3 + 1] / 4) < 0.2) n++; return n; };
  const before = countNear();
  for (let f = 0; f < 900; f++) clear.step({ dt: DT, aspect: 1.78, project, repel: { x: 0, y: 0 }, pointer: { x: 3, y: 3, delta: 0 } });
  assert.ok(countNear() < before * 0.75, `specks near the character ${before} -> ${countNear()}`);
});

test('text glitch rises fast with pointer speed, only while near, and relaxes slowly', () => {
  const rig = createGlitchRig();
  for (let i = 0; i < 12; i++) rig.step(DT, { speed01: 0.9, near: true });
  const peak = rig.amount;
  assert.ok(peak > 0.6, `peak ${peak}`);
  for (let i = 0; i < 12; i++) rig.step(DT, { speed01: 0.9, near: false });
  assert.ok(rig.amount < peak && rig.amount > peak * 0.4, 'falls slower than it rose');
  for (let i = 0; i < 300; i++) rig.step(DT, { speed01: 0.9, near: false });
  assert.ok(rig.amount < 0.01);
  const still = createGlitchRig();
  for (let i = 0; i < 120; i++) still.step(DT, { speed01: 0, near: true });
  assert.ok(still.amount < 0.2, 'a resting pointer leaves only a faint trace');
});
