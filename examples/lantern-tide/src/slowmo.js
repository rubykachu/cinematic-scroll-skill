// World clock: one number that scales the time of everything that moves on its own (smoke, specks, gallop, particles) while
// input smoothing stays on real time. Slow motion is that number damped toward a target, never a per-effect hack, so every
// effect slows together and the way back is as smooth as the way in.
import { damp } from './math.js';

// `lambda` is the approach rate in 1/s (about 2: a second and a half to settle). Returns { scale, time, step }.
export function createWorldClock({ lambda = 2 } = {}) {
  const clock = {
    scale: 1,
    time: 0,
    // realDt in seconds, target in 0..1. Returns the world dt for this frame.
    step(realDt, target) {
      clock.scale = damp(clock.scale, target, 1 / lambda, realDt);
      const dt = realDt * clock.scale;
      clock.time += dt;
      return dt;
    },
  };
  return clock;
}

// The target speed: the slowest of the active reasons. `reasons` is a list of [active, speed].
export const targetSpeed = (reasons) => reasons.reduce((s, [on, speed]) => (on ? Math.min(s, speed) : s), 1);
