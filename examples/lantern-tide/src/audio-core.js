// Pure mixing rules (no WebAudio, no DOM). They read the mix map (assets/audio-v2/mix-map.json): tempo, per-section
// stem and ambience gains, SFX groups and their rules. The engine in audio.js applies them; tests call them directly.
import { clamp } from './math.js';

// Section that owns scroll progress p; `sections` = [{ id, from, to }] in order.
export function sectionAt(p, sections) {
  const s = sections.find((x) => p < x.to);
  return (s ?? sections.at(-1)).id;
}

// Target gain of every music stem in a section; hold adds `from + slope * progress` (clamped 0..1) scaled as the map says.
export function stemTargets(mix, sectionId, { holdProgress = 0, extra = {} } = {}) {
  const sec = mix.sections[sectionId];
  const out = {};
  for (const stem of STEMS) out[stem] = sec.music[stem] ?? 0;
  for (const [stem, rule] of Object.entries(sec.holdAdds ?? {})) {
    const k = clamp(rule.from + rule.slope * holdProgress);
    out[stem] = clamp(out[stem] + (stem === 'perc' ? 0.5 : 1) * k);
  }
  for (const [stem, g] of Object.entries(extra)) out[stem] = Math.max(out[stem], g);
  return out;
}
export const STEMS = ['pad', 'bass', 'arp', 'perc', 'melody', 'shimmer'];
export const AMBIENT = ['sea', 'wind', 'drone', 'bubbles'];
export const ambientTargets = (mix, sectionId) => Object.fromEntries(AMBIENT.map((a) => [a, mix.sections[sectionId].ambient[a] ?? 0]));
export const bedTarget = (mix, sectionId) => mix.sections[sectionId].bed;

// Scroll-speed crossfade of the three wind loops: low 1-k, slow bell peaking at k=0.35, fast k; overall 0.05 + 0.5k.
export function whooshGains(k) {
  const kk = clamp(k);
  const overall = 0.05 + 0.5 * kk;
  return { low: (1 - kk) * overall, slow: Math.exp(-(((kk - 0.35) / 0.25) ** 2)) * overall, fast: kk * overall, rate: 0.8 + 0.6 * kk };
}

// Playback rate of a one-shot: random in the map's band, tilted up by interaction speed (0..1) in semitones.
export function sfxRate(group, speed01, rand = Math.random, band = [0.95, 1.08], tiltSemitones = { hover: 5 }) {
  const base = band[0] + rand() * (band[1] - band[0]);
  return base * Math.pow(2, ((tiltSemitones[group] ?? 0) * Math.pow(clamp(speed01), 0.8)) / 12);
}
export const sfxGain = (base, velocity01) => base * (0.55 + 0.45 * clamp(velocity01));

// Draws indices so the same one never plays twice in a row and all are used before any repeats.
export function createVariantPool(count, rand = Math.random) {
  let bag = [];
  let last = -1;
  return {
    next() {
      if (count === 1) return 0;
      if (!bag.length) {
        bag = Array.from({ length: count }, (_, i) => i);
        for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
        if (bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      }
      last = bag.pop();
      return last;
    },
  };
}

// Seconds of the next bar line (or beat) of the loop that started at t0; `unit` in seconds.
export function nextGridTime(now, t0, unit) {
  const k = Math.ceil((now - t0) / unit - 1e-9);
  return t0 + Math.max(0, k) * unit;
}

// Sections change the stem mix on the next bar line: holds the old section until the bar, then returns the new one.
export function createSectionLatch(initial) {
  const latch = { current: initial, pending: null, at: 0 };
  latch.request = (wanted, now, t0, barSeconds) => {
    if (wanted === latch.current) { latch.pending = null; return latch.current; }
    if (latch.pending !== wanted) { latch.pending = wanted; latch.at = nextGridTime(now, t0, barSeconds); }
    if (now >= latch.at) { latch.current = wanted; latch.pending = null; }
    return latch.current;
  };
  return latch;
}

// Scroll-driven sparkle notes: one per `stepPx` travelled; index climbs with speed and mirrors when scrolling up.
export function createSparkle({ stepPx = 240, notes = 8 } = {}) {
  let acc = 0;
  return {
    feed(deltaY, vs) {
      acc += Math.abs(deltaY);
      const hits = [];
      while (acc >= stepPx) {
        acc -= stepPx;
        const i = Math.round((notes - 1) * clamp(vs / 60));
        hits.push(deltaY >= 0 ? i : notes - 1 - i);
      }
      return hits;
    },
  };
}

// Fires when the pointer jumps more than `jump` NDC inside `windowMs`, at most once per `minGapMs`.
export function createJumpDetector({ jump = 0.35, windowMs = 200, minGapMs = 1200 } = {}) {
  const trail = [];
  let lastFire = -1e9;
  return {
    feed(x, y, nowMs) {
      trail.push({ x, y, t: nowMs });
      while (trail.length && nowMs - trail[0].t > windowMs) trail.shift();
      const first = trail[0];
      const far = Math.hypot(x - first.x, y - first.y);
      if (far > jump && nowMs - lastFire >= minGapMs) { lastFire = nowMs; return true; }
      return false;
    },
  };
}

// Music-bus (or ambience) level while a one-shot ducks it: instant dip, hold, then a squared release back to 1.
export function duckAt(msSince, { amount, holdMs, releaseMs }) {
  if (msSince < 0) return 1;
  if (msSince <= holdMs) return 1 - amount;
  const k = clamp((msSince - holdMs) / releaseMs);
  return 1 - amount * (1 - k) * (1 - k);
}

// Hold loop level: 0.4 of the sfx level, following the hold progress with an ease-in so the start is gentle.
export const holdLoopGain = (progress, ceiling = 0.4) => ceiling * clamp(progress) ** 1.5;

// Cutoff of the menu low-pass: before the cursor moves it sits at the open cutoff; while it moves, the speed (px/s)
// sweeps the cutoff exponentially between the map's two ends. Returns Hz.
export function menuSweepHz(menu, speedPxPerS) {
  const [s0, s1] = menu.cursorSweep.speedPxPerS, [f0, f1] = menu.cursorSweep.cutoffHz;
  const t = clamp((speedPxPerS - s0) / (s1 - s0));
  return f0 * (f1 / f0) ** t;
}
