// Unit tests for the mixing rules, driven by the real mix map. Run with `node --test tests/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  STEMS, ambientTargets, createJumpDetector, createSectionLatch, createSparkle, createVariantPool, duckAt,
  holdLoopGain, menuSweepHz, nextGridTime, sectionAt, sfxGain, sfxRate, stemTargets, whooshGains,
} from '../src/audio-core.js';
import { SOUND_SECTIONS } from '../src/story.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', 'public', 'audio-v2');
const mix = JSON.parse(readFileSync(join(root, 'mix-map.json'), 'utf8'));
const seeded = (seed) => { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };

test('every file the mix map names exists on disk', () => {
  const files = [
    ...STEMS.map((s) => `music/stem-${s}`), ...['sea', 'wind', 'drone', 'bubbles'].map((a) => `ambient/${a}-loop`),
    ...Object.values(mix.sections).map((s) => s.bed.file), ...Object.values(mix.sfxGroups).flatMap((g) => g.files),
    ...mix.oneShots, mix.reverbBus.impulseResponse, mix.holdSet.in, mix.holdSet.loop, mix.holdSet.out,
  ];
  for (const f of files) assert.ok(existsSync(join(root, `${f}.opus`)), `${f}.opus missing`);
  assert.ok(files.length >= 45);
});

test('stem layers differ per section and follow the map (hero quiet, run forward, shatter heavy, gate crystalline)', () => {
  const at = (id, o) => stemTargets(mix, id, o);
  assert.deepEqual(at('hero'), { pad: 0.3, bass: 0, arp: 0, perc: 0, melody: 0, shimmer: 0.8 });
  assert.ok(at('run').arp > 0.8 && at('run').pad === 0 && at('run').melody > 0.5);
  assert.ok(at('shatter').melody === 0 && at('shatter').bass > 0.6 && at('shatter').perc > 0.4);
  assert.ok(at('gate').shimmer > 0.85 && at('gate').bass === 0);
  const signatures = SOUND_SECTIONS.map((s) => JSON.stringify(at(s.id)));
  assert.equal(new Set(signatures).size, 5, 'every section mixes differently');
  const audible = (id) => Object.values(at(id)).filter((g) => g > 0.05).length;
  assert.ok(SOUND_SECTIONS.every((s) => audible(s.id) >= 2));
  assert.ok(Object.values(mix.sections).every((s) => Object.values(s.ambient).filter((g) => g > 0.05).length >= 2), 'ambience layers per section');
});

test('hold raises perc and arp in the moon section only, by the map formula, and stays clamped', () => {
  const rest = stemTargets(mix, 'moon'), full = stemTargets(mix, 'moon', { holdProgress: 1 }), half = stemTargets(mix, 'moon', { holdProgress: 0.5 });
  assert.equal(rest.perc, 0);
  assert.ok(Math.abs(full.perc - 0.5) < 1e-9, `perc ${full.perc}`);
  assert.ok(Math.abs(half.perc - 0.5 * (-0.23 + 1.3 * 0.5)) < 1e-9);
  assert.ok(Math.abs(full.arp - 0.6) < 1e-9);
  assert.deepEqual(stemTargets(mix, 'run', { holdProgress: 1 }), stemTargets(mix, 'run'));
  const ramp = [0, 0.25, 0.5, 0.75, 1].map((h) => stemTargets(mix, 'moon', { holdProgress: h }).perc);
  assert.ok(ramp.every((v, i) => i === 0 || v >= ramp[i - 1]));
});

test('sections are looked up by progress and change on the next bar line, not mid-bar', () => {
  assert.deepEqual([0, 0.19, 0.2, 0.55, 0.79, 0.8, 1].map((p) => sectionAt(p, SOUND_SECTIONS)), ['hero', 'hero', 'run', 'shatter', 'moon', 'gate', 'gate']);
  const bar = mix.barSeconds, t0 = 0.1;
  const latch = createSectionLatch('hero');
  assert.equal(latch.request('run', t0 + 0.2, t0, bar), 'hero');
  assert.equal(latch.request('run', t0 + 2.4, t0, bar), 'hero', 'still before the bar line');
  assert.equal(latch.request('run', t0 + 2.5, t0, bar), 'run', 'switches exactly on the bar line');
  assert.equal(latch.request('run', t0 + 3, t0, bar), 'run');
  const changes = [];
  let now = t0, want = 'hero';
  const l2 = createSectionLatch('hero');
  for (let i = 0; i < 400; i++) { now += 0.1; if (i % 40 === 0) want = want === 'hero' ? 'shatter' : 'hero'; const cur = l2.current; l2.request(want, now, t0, bar); if (l2.current !== cur) changes.push(now); }
  assert.ok(changes.length >= 3 && changes.every((c) => Math.abs((c - t0) / bar - Math.round((c - t0) / bar)) < 0.045), `layer changes ${changes}`);
});

test('wind loops crossfade with scroll speed: calm is low, mid is slow, fast is fast, and loudness grows', () => {
  const g = (k) => whooshGains(k);
  assert.ok(g(0).low > g(0).slow && g(0).low > g(0).fast);
  assert.ok(g(0.35).slow > g(0.35).low && g(0.35).slow > g(0.35).fast);
  assert.ok(g(1).fast > g(1).slow && g(1).fast > g(1).low);
  const total = (k) => g(k).low + g(k).slow + g(k).fast;
  assert.ok(total(1) > total(0.35) && total(0.35) > total(0));
  assert.ok(Math.abs(g(0).rate - 0.8) < 1e-9 && Math.abs(g(1).rate - 1.4) < 1e-9);
});

test('one-shot rate stays in the map band at rest, and hover pitch rises with interaction speed', () => {
  const rand = seeded(3);
  const rest = Array.from({ length: 500 }, () => sfxRate('click', 0, rand));
  assert.ok(Math.min(...rest) >= 0.95 && Math.max(...rest) <= 1.08 && new Set(rest.map((r) => r.toFixed(3))).size > 100, 'jitter band 0.95..1.08');
  const mid = () => 0.5;
  const rates = [0, 0.25, 0.5, 0.75, 1].map((s) => sfxRate('hover', s, mid, [1, 1], { hover: 5 }));
  assert.ok(rates.every((r, i) => i === 0 || r > rates[i - 1]));
  assert.ok(Math.abs(12 * Math.log2(rates[4] / rates[0]) - 5) < 1e-9, 'full speed is +5 semitones');
  assert.equal(sfxRate('click', 1, mid, [1, 1], { hover: 5 }), 1, 'untilted groups ignore speed');
  assert.ok(sfxGain(0.7, 1) > sfxGain(0.7, 0) && sfxGain(0.7, 0) > 0.3);
});

test('variants never repeat back-to-back and all are used before any repeats', () => {
  for (const group of ['hover', 'click', 'emberReact', 'emberIdle', 'sparkle']) {
    const n = mix.sfxGroups[group].files.length;
    const pool = createVariantPool(n, seeded(n * 7));
    const draws = Array.from({ length: 500 }, () => pool.next());
    for (let i = 1; i < draws.length; i++) assert.notEqual(draws[i], draws[i - 1], `${group} repeated`);
    for (let i = 0; i + n <= draws.length; i += n) assert.equal(new Set(draws.slice(i, i + n)).size, n);
  }
});

test('scroll plays one sparkle per 240 px, climbing with speed and mirrored when scrolling up', () => {
  const s = createSparkle();
  assert.deepEqual(s.feed(100, 0), []);
  assert.deepEqual(s.feed(150, 0), [0]);
  assert.deepEqual(s.feed(960, 60), [7, 7, 7, 7]);
  const up = createSparkle();
  assert.deepEqual(up.feed(-240, 60), [0]);
  assert.deepEqual(up.feed(-240, 0), [7]);
  const mid = createSparkle().feed(240, 30);
  assert.equal(mid.length, 1); assert.ok(mid[0] > 0 && mid[0] < 7);
});

test('gaze-jump detector fires on a 0.35 NDC jump within 200 ms and rate-limits to once per 1.2 s', () => {
  const d = createJumpDetector();
  assert.equal(d.feed(0, 0, 0), false);
  assert.equal(d.feed(0.1, 0, 100), false);
  assert.equal(d.feed(0.5, 0, 150), true, 'jump of 0.5 within 150 ms');
  assert.equal(d.feed(-0.5, 0, 400), false, 'rate-limited');
  assert.equal(d.feed(0.6, 0.2, 1500), false);
  assert.equal(d.feed(-0.2, 0.2, 1600), true);
  const slow = createJumpDetector();
  for (let t = 0; t < 3000; t += 50) assert.equal(slow.feed(t / 3000, 0, t), false, 'a slow sweep never fires');
});

test('grid and ducking follow the map', () => {
  assert.ok(Math.abs(nextGridTime(1.0, 0.1, mix.barSeconds) - 2.6) < 1e-9);
  assert.equal(nextGridTime(0.1, 0.1, mix.barSeconds), 0.1);
  const d = { amount: 0.6, holdMs: 350, releaseMs: 1100 };
  assert.equal(duckAt(-1, d), 1);
  assert.ok(Math.abs(duckAt(100, d) - 0.4) < 1e-9);
  let prev = duckAt(350, d);
  for (let t = 350; t <= 1450; t += 25) { const v = duckAt(t, d); assert.ok(v >= prev - 1e-12); prev = v; }
  assert.equal(duckAt(1451, d), 1);
  assert.ok(ambientTargets(mix, 'run').wind > ambientTargets(mix, 'hero').wind);
});

test('hold loop level follows the progress and never passes 0.4', () => {
  assert.equal(holdLoopGain(0), 0);
  assert.ok(holdLoopGain(0.5) < holdLoopGain(0.9));
  assert.equal(holdLoopGain(1), 0.4);
  assert.equal(holdLoopGain(3), 0.4);
});

test('menu cursor sweep maps speed to cutoff between the map ends and is monotonic', () => {
  const menu = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio-v2', 'mix-map.json'), 'utf8')).menu;
  assert.equal(Math.round(menuSweepHz(menu, 0)), menu.cursorSweep.cutoffHz[0]);
  assert.equal(Math.round(menuSweepHz(menu, 5000)), menu.cursorSweep.cutoffHz[1]);
  let prev = 0;
  for (let v = 0; v <= 2200; v += 100) { const f = menuSweepHz(menu, v); assert.ok(f >= prev); prev = f; }
});
