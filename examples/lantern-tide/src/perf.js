// Frame-time accounting, adaptive resolution and switches for bisecting cost.
//
// - `flags`: `?off=fluid,fox,...` in the URL turns a pass off, so a profile can tell which one costs what (names are listed where they are used).
// - `stats`: smoothed CPU time of one tick and the interval between ticks.
// - `createGovernor`: moves the render resolution (device pixel ratio) between `min` and `max` so the frame time stays inside a band.
//   It lowers quickly when frames are slow and raises slowly after a long calm period, so it does not oscillate.
//   Bands follow the measured refresh interval, so it works the same at 60, 90, 120 and 144 Hz.
import { TUNING } from './tuning.js';

export const flags = new Set((typeof location !== 'undefined' ? new URLSearchParams(location.search).get('off') ?? '' : '').split(',').filter(Boolean));

// Cost per named part of the tick: the largest single call since the last reset and the running total. A cold first call
// (shader link, first texture upload, first audio node) shows as a large `max` against a small steady `mean`.
export const sections = {};
const tickParts = {};      // section times of the tick in progress
export const hitches = [];  // the last ticks that took longer than `HITCH_MS`: when, how long, and which parts
const HITCH_MS = 40;
export function timeSection(name, ms) {
  const s = sections[name] ?? (sections[name] = { max: 0, total: 0, calls: 0 });
  if (ms > s.max) s.max = ms;
  s.total += ms; s.calls += 1;
  tickParts[name] = (tickParts[name] ?? 0) + ms;
}
export function resetSections() { for (const k of Object.keys(sections)) delete sections[k]; hitches.length = 0; }

export const stats = { cpuMs: 0, frameMs: 16.7, ratio: 1, lowLoad: false, refreshMs: 0, draws: 0, triangles: 0, programs: 0 };
export function recordFrame(cpuMs, frameMs) {
  if (cpuMs > HITCH_MS) {
    hitches.push({ at: Math.round(performance.now()), cpuMs: Math.round(cpuMs), parts: Object.fromEntries(Object.entries(tickParts).map(([k, v]) => [k, Math.round(v)])) });
    if (hitches.length > 60) hitches.shift();
  }
  for (const k of Object.keys(tickParts)) delete tickParts[k];
  stats.cpuMs += (cpuMs - stats.cpuMs) * 0.05;
  stats.frameMs += (Math.min(frameMs, 100) - stats.frameMs) * 0.05;
}

// Refresh interval of the display from a list of frame intervals: a low percentile, because stalls only lengthen frames and
// never shorten them below the refresh interval. Clamped so a hidden-tab burst or a loading stall cannot set an absurd band.
export function refreshInterval(intervals, { minMs = 6, maxMs = 20 } = {}) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const q = sorted[Math.floor(sorted.length * 0.25)] ?? 16.7;
  return Math.min(maxMs, Math.max(minMs, q));
}

// Moves the render resolution between `minRatio` and `max`. A frame interval on a v-synced screen is a multiple of the
// refresh interval (16.7 ms at 60 Hz, 8.3 ms at 120 Hz), so the band is relative to the measured refresh interval, not fixed
// milliseconds: a frame is slow above `slowFactor` x refresh, calm below `fastFactor` x refresh. The governor does nothing
// until `arm()` (assets loaded, so the load stall is not read as slowness) and calibrates on the first `calibrateFrames` frames.
export function createGovernor({ max, apply, onLowLoad = () => {} }) {
  const Q = TUNING.quality;
  const top = Math.min(max, Q.maxRatio);
  let ratio = top, slowFor = 0, fastFor = 0, floorSlow = 0, longRun = 0, lowLoad = false, armed = false, refresh = 0;
  const samples = [];
  stats.ratio = ratio;
  apply(ratio);
  return {
    get ratio() { return ratio; },
    get lowLoad() { return lowLoad; },
    get refreshMs() { return refresh; },
    get slowMs() { return refresh * Q.slowFactor; },
    get fastMs() { return refresh * Q.fastFactor; },
    arm() { armed = true; },
    // frameMs: the last frame interval. Time is counted in real frame time, not in the clamped simulation step, so a machine
    // that renders two frames per second still reaches the thresholds in seconds.
    step(frameMs) {
      const dt = frameMs / 1000;
      if (!armed) return;
      // A tab switch or a one-off stall says nothing about sustained load; but frames that are all that long are the load.
      if (frameMs > Q.ignoreAboveMs) { if (++longRun < Q.sustainedLongFrames) return; }
      else if (!refresh || frameMs < refresh * Q.slowFactor) longRun = 0;       // only a calm frame ends a run of stalls
      if (!refresh) {
        samples.push(frameMs);
        if (samples.length >= Q.calibrateFrames) { refresh = refreshInterval(samples); stats.refreshMs = refresh; }
        return;
      }
      if (frameMs > refresh * Q.slowFactor) { slowFor += dt; fastFor = 0; }
      else if (frameMs < refresh * Q.fastFactor) { fastFor += dt; slowFor = 0; }
      else { slowFor = 0; fastFor = 0; }
      if (ratio <= Q.minRatio && frameMs > refresh * Q.slowFactor) floorSlow += dt; else if (frameMs < refresh * Q.fastFactor || ratio > Q.minRatio) floorSlow = 0;
      if (!lowLoad && floorSlow > Q.lowLoadAfterSeconds) { lowLoad = true; stats.lowLoad = true; onLowLoad(true); }
      else if (lowLoad && fastFor > Q.raiseAfterSeconds) { lowLoad = false; stats.lowLoad = false; fastFor = 0; floorSlow = 0; onLowLoad(false); }
      let next = ratio;
      if (slowFor > Q.lowerAfterSeconds) { next = Math.max(Q.minRatio, ratio - Q.step); slowFor = 0; }
      else if (fastFor > Q.raiseAfterSeconds) { next = Math.min(top, ratio + Q.step); fastFor = 0; }
      if (next !== ratio) { ratio = next; stats.ratio = ratio; apply(ratio); }
      stats.refreshMs = refresh;
    },
  };
}

for (const f of ['warp', 'mask', 'blend', 'layer']) if (flags.has(f) && typeof document !== 'undefined') document.documentElement.classList.add(`off-${f}`);
