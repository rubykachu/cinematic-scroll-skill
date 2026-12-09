// Unit tests for the resolution governor, driven by fake v-synced frames: a frame lasts a whole number of refresh intervals,
// as on a real screen (16.7 ms at 60 Hz), so the tests catch a band that sits between the quantised values.
// Run with `node --test tests/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernor, refreshInterval } from '../src/perf.js';
import { TUNING } from '../src/tuning.js';

const Q = TUNING.quality;
const HZ = [60, 90, 120, 144];

// Feeds `seconds` of frames whose rendering work takes `workMs`; the interval is the work rounded up to whole refresh intervals.
function run(gov, hz, workMs, seconds) {
  const refresh = 1000 / hz;
  const interval = Math.max(1, Math.ceil(workMs / refresh - 1e-9)) * refresh;
  for (let t = 0; t < seconds; t += interval / 1000) gov.step(interval, interval / 1000);
}
const armed = (max = 2, apply = () => {}) => { const g = createGovernor({ max, apply }); g.arm(); return g; };
const calibrate = (gov, hz) => run(gov, hz, 1, 1);

for (const hz of HZ) {
  const refresh = 1000 / hz;

  test(`${hz} Hz: a screen that always makes its refresh interval stays at full resolution`, () => {
    const gov = armed(); calibrate(gov, hz);
    run(gov, hz, refresh * 0.8, 60);
    assert.equal(gov.ratio, Math.min(2, Q.maxRatio));
  });

  test(`${hz} Hz: sustained slow frames lower the ratio step by step to the floor, and calm frames raise it back to the maximum`, () => {
    const seen = [];
    const gov = armed(2, (r) => seen.push(r)); calibrate(gov, hz);
    run(gov, hz, refresh * 3, 10);                       // 3 intervals per frame
    assert.equal(gov.ratio, Q.minRatio);
    assert.ok(seen.every((r, i) => i === 0 || r < seen[i - 1]), 'only decreasing while slow');
    run(gov, hz, refresh * 0.8, 120);                    // load gone, the screen hits every refresh
    assert.equal(gov.ratio, Math.min(2, Q.maxRatio), 'recovered at this refresh rate');
  });
}

test('60 Hz regression: after a slow start (asset load, 3 s of 33 ms frames) a long calm period brings the ratio back to 2', () => {
  const gov = armed(); calibrate(gov, 60);
  run(gov, 60, 30, 3);
  assert.ok(gov.ratio < 2);
  run(gov, 60, 16, 60);
  assert.equal(gov.ratio, 2);
});

test('the band follows the measured refresh interval', () => {
  const gov = armed(); calibrate(gov, 60);
  assert.ok(Math.abs(gov.refreshMs - 1000 / 60) < 0.1);
  assert.ok(gov.fastMs > 1000 / 60 && gov.slowMs > gov.fastMs);
  const g120 = armed(); calibrate(g120, 120);
  assert.ok(Math.abs(g120.refreshMs - 1000 / 120) < 0.1);
});

test('nothing happens before arm(): a slow load does not lower the ratio', () => {
  const gov = createGovernor({ max: 2, apply: () => {} });
  run(gov, 60, 60, 10);
  assert.equal(gov.ratio, 2);
});

test('a stalled frame (tab switch) is ignored and does not set the refresh interval', () => {
  const gov = armed();
  gov.step(Q.ignoreAboveMs + 1, 1);
  calibrate(gov, 60);
  assert.ok(Math.abs(gov.refreshMs - 1000 / 60) < 0.1);
  assert.equal(gov.ratio, 2);
});

test('a single slow frame does not change anything', () => {
  const gov = armed(); calibrate(gov, 60);
  run(gov, 60, 16, 1); gov.step(80, 1 / 60); run(gov, 60, 16, 1);
  assert.equal(gov.ratio, 2);
});

test('frames between the bands hold the ratio (no oscillation)', () => {
  const gov = armed(); calibrate(gov, 60);
  run(gov, 60, 40, 2);
  const r = gov.ratio;
  const mid = (gov.fastMs + gov.slowMs) / 2;
  for (let t = 0; t < 30; t += mid / 1000) gov.step(mid, mid / 1000);
  assert.equal(gov.ratio, r);
});

test('a device with pixel ratio 1 never goes above 1', () => {
  const gov = armed(1); calibrate(gov, 120);
  run(gov, 120, 4, 30);
  assert.equal(gov.ratio, 1);
});

test('refreshInterval takes a low percentile and clamps', () => {
  assert.ok(Math.abs(refreshInterval([16.7, 16.7, 16.7, 40, 80, 16.7, 16.7, 16.7]) - 16.7) < 1e-9);
  assert.equal(refreshInterval([1, 1, 1, 1]), 6);
  assert.equal(refreshInterval([100, 100, 100]), 20);
});

for (const hz of HZ) {
  test(`${hz} Hz: reduced-load mode starts only when the floor resolution is still too slow, and ends after calm frames`, () => {
    const events = [];
    const gov = createGovernor({ max: 2, apply: () => {}, onLowLoad: (on) => events.push(on) }); gov.arm(); calibrate(gov, hz);
    run(gov, hz, (1000 / hz) * 3, 3);
    assert.equal(gov.ratio, Q.minRatio);
    assert.deepEqual(events, [], 'not before lowLoadAfterSeconds at the floor');
    run(gov, hz, (1000 / hz) * 3, Q.lowLoadAfterSeconds + 1);
    assert.deepEqual(events, [true]);
    assert.equal(gov.lowLoad, true);
    run(gov, hz, (1000 / hz) * 0.8, Q.raiseAfterSeconds + 1);
    assert.deepEqual(events, [true, false]);
  });
}

test('a machine whose frames are all longer than ignoreAboveMs still lowers the ratio and enters reduced-load mode, a lone long stall does not', () => {
  const events = [];
  const gov = createGovernor({ max: 2, apply: () => {}, onLowLoad: (on) => events.push(on) }); gov.arm(); calibrate(gov, 60);
  gov.step(Q.ignoreAboveMs + 100, 0.35); gov.step(16.7, 0.0167);
  assert.equal(gov.ratio, 2, 'one stall is ignored');
  for (let t = 0; t < 14; t += 0.4) gov.step(Q.ignoreAboveMs + 150, 0.4);   // 2.5 frames per second
  assert.equal(gov.ratio, Q.minRatio);
  assert.deepEqual(events, [true]);
});

test('long frames mixed with a few merely slow ones (a machine at 2 frames per second) are still sustained load', () => {
  const gov = createGovernor({ max: 2, apply: () => {} }); gov.arm(); calibrate(gov, 60);
  for (let i = 0; i < 60; i++) gov.step([400, 300, 50, 600][i % 4]);
  assert.equal(gov.ratio, Q.minRatio);
});
