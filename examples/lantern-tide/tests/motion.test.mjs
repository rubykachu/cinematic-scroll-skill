// Unit tests for the world clock (slow motion) and the video scrub maths. Run with `node --test tests/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorldClock, targetSpeed } from '../src/slowmo.js';
import { frameIndexAt, bandProgress } from '../src/video.js';
import { inVideoBand, VIDEO, backdropOpacitySum } from '../src/story.js';

test('the world clock approaches its target smoothly and returns the same way', () => {
  const clock = createWorldClock({ lambda: 2 });
  let prev = 1;
  for (let i = 0; i < 180; i++) { clock.step(1 / 60, 0.4); assert.ok(clock.scale <= prev + 1e-9); prev = clock.scale; }
  assert.ok(Math.abs(clock.scale - 0.4) < 0.02, `settled at ${clock.scale}`);
  for (let i = 0; i < 180; i++) clock.step(1 / 60, 1);
  assert.ok(clock.scale > 0.98);
});

test('world time advances slower than real time while slowed, and equally at speed 1', () => {
  const fast = createWorldClock({ lambda: 2 }), slow = createWorldClock({ lambda: 2 });
  for (let i = 0; i < 300; i++) { fast.step(1 / 60, 1); slow.step(1 / 60, 0.4); }
  assert.ok(Math.abs(fast.time - 5) < 1e-6);
  assert.ok(slow.time < 3 && slow.time > 2);
});

test('the slowest active reason wins and inactive reasons are ignored', () => {
  assert.equal(targetSpeed([[false, 0.2], [false, 0.5]]), 1);
  assert.equal(targetSpeed([[true, 0.4], [true, 0.5]]), 0.4);
  assert.equal(targetSpeed([[true, 0.4], [false, 0.1]]), 0.4);
});

test('frame index is a monotone function of progress covering the whole clip', () => {
  assert.equal(frameIndexAt(0, 180), 0);
  assert.equal(frameIndexAt(1, 180), 179);
  assert.equal(frameIndexAt(-1, 180), 0);
  assert.equal(frameIndexAt(2, 180), 179);
  let prev = -1;
  for (let u = 0; u <= 1; u += 0.001) { const i = frameIndexAt(u, 180); assert.ok(i >= prev); prev = i; }
});

test('band progress is 0 before, 1 after, and linear inside', () => {
  assert.equal(bandProgress(VIDEO.from - 0.1, VIDEO.from, VIDEO.to), 0);
  assert.equal(bandProgress(VIDEO.to + 0.1, VIDEO.from, VIDEO.to), 1);
  assert.ok(Math.abs(bandProgress((VIDEO.from + VIDEO.to) / 2, VIDEO.from, VIDEO.to) - 0.5) < 1e-9);
  assert.ok(inVideoBand((VIDEO.from + VIDEO.to) / 2) && !inVideoBand(VIDEO.from - 0.01));
});

test('the stills and the clip cross-fade so the backdrops always add up to full opacity from the whiteout to the dawn fade', () => {
  for (let p = 0.41; p <= 0.75; p += 0.002) {
    const sum = backdropOpacitySum(p);
    assert.ok(sum > 0.999 && sum < 1.001, `p=${p.toFixed(3)} sum=${sum}`);
  }
});
