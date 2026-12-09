import { flags, timeSection } from './perf.js';
import { AUDIO_URL, ENTRY_MELODY, MIX, MIX_URL, SOUND, SOUND_SECTIONS, SPEED_TILT } from './story.js';
import {
  AMBIENT, STEMS, ambientTargets, bedTarget, createJumpDetector, createSectionLatch, createSparkle, createVariantPool,
  duckAt, holdLoopGain, menuSweepHz, sectionAt, sfxGain, sfxRate, stemTargets, whooshGains,
} from './audio-core.js';
import { clamp } from './math.js';

// Engine: everything is described by the mix map and loaded after the first click (nothing is created, fetched or
// played before it). Stems start on one clock so they stay phase-locked; section changes land on bar lines. Buses:
// music, bed, ambience, sfx -> shared convolution reverb for the groups the map lists -> one master (the mute switch).
export const audio = {
  unlocked: false,
  muted: localStorage.getItem(MIX.mutedKey) === '1',
  ready: false,
  sfxLoaded: false,          // every one-shot and SFX group is decoded
  log: [],
  ctx: null,
  master: null,
  mix: null,
  introFade: 0,
  section: 'hero',            // section whose mix is currently applied (changes on bar lines)
  stemGains: {},              // target gain of every stem
  whoosh: { low: 0, slow: 0, fast: 0, rate: 1 },
  duckLevel: 1,
  lastOneShot: null,          // { group, file, rate, gain }
  loopStart: 0,
  barSeconds: 2.5,
  melodyAt: Infinity,         // context time when the entry melody joins
};

const nodes = { stems: {}, beds: {}, ambient: {}, whoosh: {}, pools: {}, buffers: {}, sfxBus: null, musicBus: null, reverbIn: null };
let analyser = null, meterBuf = null;
let duckTrigger = null;
let latch = null, sparkle = null, jump = null;
let holdProgress = 0;
let menuOpen = false, menuCursorAt = 0;
const MENU_OPEN_HZ = 18000;      // filter fully open (above hearing range for the music)
let idleAt = 0;
const lastGroupAt = {};
const LOG_LIMIT = 400;           // the log is for diagnostics and tests; it keeps the latest entries only
const stateListeners = new Set();
// Writes an AudioParam target only when it moved: most frames the mix is steady, and every call schedules an automation event.
const lastTarget = new WeakMap();
function ramp(param, value, t, tc) {
  const last = lastTarget.get(param);
  if (last !== undefined && Math.abs(last - value) < 0.002) return;
  lastTarget.set(param, value);
  param.setTargetAtTime(value, t, tc);
}

function record(name, kind, extra = {}) {
  audio.log.push({ name, kind, at: Math.round(performance.now()), ...extra });
  if (audio.log.length > LOG_LIMIT) audio.log.splice(0, audio.log.length - LOG_LIMIT);
}

export function setMuted(muted) {
  audio.muted = muted;
  if (audio.master) audio.master.gain.value = muted ? 0 : MIX.master;   // per-frame bus updates cannot undo it
  localStorage.setItem(MIX.mutedKey, muted ? '1' : '0');
}

async function load(ctx, file) {
  const res = await fetch(AUDIO_URL(file));
  return ctx.decodeAudioData(await res.arrayBuffer());
}

const bus = (ctx, gain, to) => { const g = ctx.createGain(); g.gain.value = gain; g.connect(to); return g; };

// The browser may suspend the context (autoplay policy, a backgrounded tab); every later gesture tries to wake it.
export function resumeIfNeeded() {
  if (audio.ctx && audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
}

// Called once the page is idle on the gate screen: creates the context (it stays suspended until a gesture), the buses, and
// fetches and decodes every file, so the click only has to resume the context and start the sources. Nothing is played and
// nothing is logged before the click.
export function prepare() {
  if (audio.ctx || flags.has('audio')) return;
  const ctx = new AudioContext();
  audio.ctx = ctx;
  ctx.addEventListener('statechange', () => stateListeners.forEach((fn) => fn(ctx.state)));
  audio.master = bus(ctx, audio.muted ? 0 : MIX.master, ctx.destination);
  analyser = ctx.createAnalyser(); analyser.fftSize = 1024; meterBuf = new Float32Array(1024);
  audio.master.disconnect(); audio.master.connect(analyser); analyser.connect(ctx.destination);
  nodes.reverbIn = ctx.createGain();
  nodes.convolver = ctx.createConvolver();
  nodes.reverbIn.connect(nodes.convolver); nodes.convolver.connect(audio.master);
  // Music and beds share one low-pass and level stage, which the menu closes down while it is open.
  nodes.menuGain = bus(ctx, 1, audio.master);
  nodes.menuFilter = ctx.createBiquadFilter(); nodes.menuFilter.type = 'lowpass'; nodes.menuFilter.frequency.value = MENU_OPEN_HZ; nodes.menuFilter.connect(nodes.menuGain);
  nodes.musicBus = bus(ctx, MIX.music, nodes.menuFilter);
  nodes.bedBus = bus(ctx, MIX.bed, nodes.menuFilter);
  nodes.ambBus = bus(ctx, MIX.ambience, audio.master);
  nodes.sfxBus = bus(ctx, MIX.sfx, audio.master);
  loaded = load_(ctx).catch((e) => { record('engine', 'error', { message: String(e) }); });
}
let loaded = null;
let entryReady = () => {};
const entryDecoded = new Promise((resolve) => { entryReady = resolve; });   // the opening cue is decoded

// Called from the first user gesture: wakes the context and starts the sources as soon as the files are decoded.
export function unlock() {
  if (audio.unlocked || flags.has('audio')) return;
  prepare();
  audio.unlocked = true;
  const ctx = audio.ctx;
  const notify = () => stateListeners.forEach((fn) => fn(ctx.state));
  notify();
  Promise.resolve(ctx.resume?.()).catch(() => {}).finally(notify);
  ctx.addEventListener('statechange', () => record('context', ctx.state));
  record('engine', 'unlock', { state: ctx.state });
  entryDecoded.then(() => playBuffer('enter', nodes.buffers.enter, { gain: 0.9, duck: { amount: 0.45, holdMs: 700, releaseMs: 900 } }));
  loaded.then(() => start(ctx)).catch((e) => { record('engine', 'error', { message: String(e) }); });
}

// Fetches and decodes everything the engine needs (no sources are created here).
async function load_(ctx) {
  const mix = await (await fetch(MIX_URL)).json();
  audio.mix = mix; audio.barSeconds = mix.barSeconds;
  sparkle = createSparkle(); jump = createJumpDetector();
  for (const [group, def] of Object.entries(mix.sfxGroups)) nodes.pools[group] = createVariantPool(def.files.length);
  // Opening cue first, then the reverb, hero beds, stems and the rest.
  nodes.buffers.enter = await load(ctx, mix.oneShots.find((f) => f.endsWith('enter')));
  entryReady();
  const ir = load(ctx, mix.reverbBus.impulseResponse);
  const stems = Object.fromEntries(await Promise.all(STEMS.map(async (s) => [s, await load(ctx, `music/stem-${s}`)])));
  const ambient = Object.fromEntries(await Promise.all(AMBIENT.map(async (a) => [a, await load(ctx, `ambient/${a}-loop`)])));
  const beds = Object.fromEntries(await Promise.all(Object.entries(mix.sections).map(async ([id, s]) => [id, await load(ctx, s.bed.file)])));
  const whoosh = Object.fromEntries(await Promise.all(['low', 'slow', 'fast'].map(async (k) => [k, await load(ctx, `sfx/whoosh-${k}-loop`)])));
  nodes.convolver.buffer = await ir;
  nodes.decoded = { stems, ambient, beds, whoosh };
  // The one-shots and groups decode in the background as well; a group plays once its files are in.
  const rest = (async () => {
    await Promise.all(Object.entries(mix.sfxGroups).filter(([g]) => g !== 'whoosh').map(async ([group, def]) => {
      nodes.buffers[group] = await Promise.all(def.files.map((f) => load(ctx, f)));
    }));
    await Promise.all(['in', 'loop', 'out'].map(async (k) => { nodes.buffers[`hold-${k}`] = await load(ctx, mix.holdSet[k]); }));
    await Promise.all(mix.oneShots.map(async (f) => { const key = f.split('/').pop(); if (!nodes.buffers[key]) nodes.buffers[key] = await load(ctx, f); }));
  })();
  nodes.restLoaded = rest;
}

// After the gesture: every loop on one clock, then the first-use priming of the one-shot chains.
async function start(ctx) {
  const mix = audio.mix, { stems, ambient, beds, whoosh } = nodes.decoded;
  // One clock for every stem: the first bar line is 100 ms ahead. Beds and ambience are free-running loops.
  audio.loopStart = ctx.currentTime + 0.1;
  for (const s of STEMS) nodes.stems[s] = loop(ctx, stems[s], nodes.musicBus, audio.loopStart);
  for (const a of AMBIENT) nodes.ambient[a] = loop(ctx, ambient[a], nodes.ambBus);
  for (const [id, buf] of Object.entries(beds)) nodes.beds[id] = loop(ctx, buf, nodes.bedBus);
  latch = createSectionLatch('hero');
  audio.melodyAt = audio.loopStart + Math.ceil((ctx.currentTime - audio.loopStart) / audio.barSeconds + ENTRY_MELODY.afterBars) * audio.barSeconds;
  for (const k of ['low', 'slow', 'fast']) nodes.whoosh[k] = loop(ctx, whoosh[k], nodes.sfxBus);
  record('loops', 'loop-start', { stems: STEMS.length, beds: Object.keys(beds).length, ambient: AMBIENT.length });
  audio.ready = true;
  await nodes.restLoaded;
  audio.sfxLoaded = true;
  prime(ctx);
}

// First use of a node type is the slow one (panner, convolver send, a loop source on a long buffer). One silent pass through
// the same chains the one-shots and the hold loop use pays that cost now instead of on the first hover or hold.
function prime(ctx) {
  const t = ctx.currentTime;
  const hover = nodes.buffers.hover?.[0];
  if (hover) voice(hover, { gain: 0, pan: 0.01, send: true }).stop(t + 0.02);
  const hold = nodes.buffers['hold-loop'];
  if (hold) { const l = loop(ctx, hold, nodes.sfxBus); l.src.stop(t + 0.02); }
  for (const name of ['hold-in', 'hold-out']) if (nodes.buffers[name]) voice(nodes.buffers[name], { gain: 0 }).stop(t + 0.02);
}

function loop(ctx, buffer, to, when) {
  const src = ctx.createBufferSource(); src.buffer = buffer; src.loop = true;
  const gain = ctx.createGain(); gain.gain.value = 0;
  src.connect(gain); gain.connect(to);
  if (when === undefined) src.start(); else src.start(when);
  return { src, gain };
}

// The node chain of one one-shot: source -> gain -> (pan) -> sfx bus, with an optional reverb send. Returns the started source.
function voice(buffer, { gain = 0.8, rate = 1, pan = 0, send = false } = {}) {
  const ctx = audio.ctx;
  const src = ctx.createBufferSource(); src.buffer = buffer; src.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(g);
  let out = g;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); out = p; }
  out.connect(nodes.sfxBus);
  if (send) { const wet = ctx.createGain(); wet.gain.value = audio.mix.reverbBus.wet; out.connect(wet); wet.connect(nodes.reverbIn); }
  src.start();
  return src;
}

// One buffer through the sfx bus (and the reverb send when the group is listed); optional ducking of the ambience.
function playBuffer(name, buffer, { gain = 0.8, rate = 1, group = null, pan = 0, duck = null, send = false } = {}) {
  const tStart = performance.now();
  voice(buffer, { gain, rate, pan, send });
  duckTrigger = duck ? { at: performance.now(), ...duck } : { at: performance.now(), amount: 0.5, holdMs: 400, releaseMs: 300, ambienceOnly: true };
  audio.lastOneShot = { group, file: name, rate: +rate.toFixed(3), gain: +gain.toFixed(3) };
  record(group ?? name, 'play', { file: name, rate: +rate.toFixed(3), gain: +gain.toFixed(3) });
  timeSection('audio.play', performance.now() - tStart);
}

// Random file of a group (never the same twice in a row); rate jitter and speed tilt come from the map and SPEED_TILT.
export function playGroup(group, { speed = 0, velocity = 0.7, gain = 0.8, minGapMs = 0, pan = 0, index = null } = {}) {
  if (!audio.unlocked || !audio.mix || !nodes.buffers[group]) return false;
  const now = performance.now();
  if (minGapMs && now - (lastGroupAt[group] ?? -1e9) < minGapMs) return false;
  lastGroupAt[group] = now;
  const def = audio.mix.sfxGroups[group];
  const i = index ?? nodes.pools[group].next();
  const rate = def.rule.includes('playbackRate') ? sfxRate(group, speed, Math.random, [0.95, 1.08], SPEED_TILT) : 1;
  playBuffer(def.files[i], nodes.buffers[group][i], { gain: sfxGain(gain, velocity), rate, group, pan, send: audio.mix.reverbBus.appliesTo.includes(group) });
  return true;
}

// One-shot by file name ('enter', 'ignite', 'whiteout', 'release', 'ember-startle').
export function play(name, opts = {}) {
  if (!audio.unlocked || !audio.mix) return false;
  if (audio.mix.sfxGroups[name]) return playGroup(name, opts);
  const key = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const buffer = nodes.buffers[key];
  if (!buffer) return false;
  const duck = { whiteout: { amount: 0.6, holdMs: 350, releaseMs: 1100 }, ignite: { amount: 0.5, holdMs: 400, releaseMs: 1000 } }[key];
  playBuffer(key, buffer, { gain: opts.gain ?? 0.9, duck });
  return true;
}

// Hover tick: one per enter, debounced 80 ms, silent before unlock; faster pointer travel plays higher.
let hoverAt = 0;
export function hover(speed01 = 0) {
  if (!audio.unlocked) return;
  const now = performance.now();
  if (now - hoverAt < 80) return;
  hoverAt = now;
  playGroup('hover', { speed: speed01, velocity: 0.6 + 0.4 * speed01, gain: 0.7 });
}

// Hold set: the 'in' one-shot on press (after the threshold), a loop whose level follows the hold progress, and an
// 'out' one-shot on release while the loop fades over the map's fade time.
let chargeNode = null;
let chargeAt = 0;
export function chargeStart() {
  if (!audio.unlocked || !nodes.buffers['hold-loop']) return;
  const ctx = audio.ctx;
  chargeAt = performance.now();
  const tc = performance.now();
  playBuffer('hold-in', nodes.buffers['hold-in'], { gain: 0.8 });
  chargeNode = loop(ctx, nodes.buffers['hold-loop'], nodes.sfxBus);
  record('holdCharge', 'play');
  timeSection('audio.chargeStart', performance.now() - tc);
}
export function chargeUpdate(progress) {
  if (!chargeNode) return;
  chargeNode.gain.gain.setTargetAtTime(holdLoopGain(progress), audio.ctx.currentTime, 0.03);
  holdProgress = progress;
}
// `pressMs` is how long the press has lasted; a shorter press than `sound.holdOutMinMs` fades the loop but plays no release sound.
export function chargeStop(fadeMs = 150, pressMs = Infinity) {
  if (!chargeNode) return;
  const { src, gain } = chargeNode;
  chargeNode = null; holdProgress = 0;
  const t = audio.ctx.currentTime;
  gain.gain.setTargetAtTime(0, t, fadeMs / 3000);
  src.stop(t + fadeMs / 1000 + 0.1);
  if (pressMs >= SOUND.holdOutMinMs) playBuffer('hold-out', nodes.buffers['hold-out'], { gain: 0.8 });
  else record('holdCharge', 'out-skipped', { pressMs: Math.round(pressMs) });
  record('holdCharge', 'fade-out');
}

// Transition sounds are tied to a direction: they play once going forward and fade out when the scroll reverses over them.
const cues = {};
export function transitionIn(name) {
  if (!audio.unlocked || !audio.mix) return false;
  const buffer = nodes.buffers[name];
  if (!buffer) return false;
  transitionOut(name, 40);
  const ctx = audio.ctx;
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const g = ctx.createGain(); g.gain.value = 0.9;
  src.connect(g); g.connect(nodes.sfxBus);
  src.start();
  src.onended = () => { if (cues[name]?.src === src) delete cues[name]; };
  cues[name] = { src, gain: g };
  duckTrigger = { at: performance.now(), amount: 0.55, holdMs: 400, releaseMs: 1000 };
  record(name, 'transition-in');
  return true;
}
export function transitionOut(name, fadeMs = SOUND.transitionFadeMs) {
  const cue = cues[name];
  if (!cue) return false;
  delete cues[name];
  const t = audio.ctx.currentTime;
  cue.gain.gain.cancelScheduledValues(t);
  cue.gain.gain.setTargetAtTime(0, t, fadeMs / 3000);
  cue.src.stop(t + fadeMs / 1000 + 0.05);
  record(name, 'transition-out');
  return true;
}

// Menu: the music stage closes to a low-pass at half level over the map's time; while it is open the cursor speed
// sweeps the cutoff and it returns to the open cutoff after the cursor rests. Closing restores the full range.
export function setMenuOpen(open) {
  menuOpen = open;
  if (!audio.unlocked || !audio.mix) return;
  const m = audio.mix.menu, t = audio.ctx.currentTime, tc = m.ms / 3000;
  nodes.menuFilter.frequency.setTargetAtTime(open ? m.lowpassHz : m.closeLowpassHz, t, tc);
  nodes.menuGain.gain.setTargetAtTime(open ? m.gain : 1, t, tc);
  record('menu', open ? 'open' : 'close');
}

// The character calls this with the pointer in NDC so the react sound follows a sudden gaze jump.
export function pointerSeen(x, y, nowMs, calm) {
  if (!audio.unlocked || !jump) return;
  if (jump.feed(x, y, nowMs)) { playGroup('emberReact', { velocity: 0.8, gain: 0.8 }); idleAt = nowMs + 6000 + Math.random() * 5000; return; }
  if (calm && nowMs >= idleAt) { idleAt = nowMs + 6000 + Math.random() * 5000; playGroup('emberIdle', { gain: 0.25 }); }
}

// Per-frame. frame: { p, vs, dt, scrollDelta, scrollSign }. Stem gains are functions of the latched section and the
// hold; ambience, beds and the three wind loops follow the section and scroll speed.
export function update({ p, vs, dt, scrollDelta = 0, cursorSpeed = 0 }) {
  if (!audio.unlocked || !audio.ctx || !audio.ready) return;
  const ctx = audio.ctx, t = ctx.currentTime, now = t;
  const mix = audio.mix, fadeTc = mix.crossfadeMs / 3000;
  audio.introFade = clamp(audio.introFade + (dt * 1000) / MIX.musicFadeInMs);
  const before = audio.section;
  audio.section = latch.request(sectionAt(p, SOUND_SECTIONS), now, audio.loopStart, audio.barSeconds);
  if (audio.section !== before) record('section', 'change', { section: audio.section, bar: +((now - audio.loopStart) / audio.barSeconds).toFixed(3) });
  const extra = audio.section === 'hero' && now >= audio.melodyAt ? { melody: ENTRY_MELODY.gain } : {};
  audio.stemGains = stemTargets(mix, audio.section, { holdProgress, extra });
  for (const s of STEMS) ramp(nodes.stems[s].gain.gain, audio.stemGains[s] * audio.introFade, t, fadeTc);
  const amb = ambientTargets(mix, audio.section);
  audio.duckLevel = duckTrigger ? duckAt(performance.now() - duckTrigger.at, duckTrigger) : 1;
  for (const a of AMBIENT) ramp(nodes.ambient[a].gain.gain, amb[a] * (a === 'sea' ? audio.duckLevel : 1) * audio.introFade, t, fadeTc);
  for (const [id, bed] of Object.entries(nodes.beds)) ramp(bed.gain.gain, (id === audio.section ? bedTarget(mix, id).gain : 0) * audio.introFade, t, fadeTc);
  if (menuOpen) {
    const m = audio.mix.menu, nowMs = performance.now();
    if (cursorSpeed > m.cursorSweep.speedPxPerS[0]) menuCursorAt = nowMs;
    const target = nowMs - menuCursorAt < m.cursorSweep.resetMs ? menuSweepHz(m, cursorSpeed) : m.lowpassHz;
    nodes.menuFilter.frequency.setTargetAtTime(Math.max(target, 100), t, 0.08);
  }
  const w = whooshGains(clamp(vs / 60));
  audio.whoosh = w;
  for (const k of ['low', 'slow', 'fast']) {
    ramp(nodes.whoosh[k].gain.gain, w[k], t, 0.04);
    ramp(nodes.whoosh[k].src.playbackRate, w.rate, t, 0.05);
  }
  for (const i of sparkle.feed(scrollDelta, vs)) playGroup('sparkle', { velocity: clamp(vs / 60), gain: 0.5, minGapMs: 40, index: i });
}

// RMS of the master bus (after the master mute), for measuring that sound really leaves the mix.
export function meterRms() {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(meterBuf);
  let sum = 0;
  for (const v of meterBuf) sum += v * v;
  return Math.sqrt(sum / meterBuf.length);
}

// Names of loops that are running with an audible gain.
export function playingNames() {
  if (!audio.ready) return [];
  const names = STEMS.filter((s) => audio.stemGains[s] * audio.introFade > 0.01);
  if (audio.whoosh.low + audio.whoosh.slow + audio.whoosh.fast > 0.01) names.push('whoosh');
  if (chargeNode) names.push('holdCharge');
  return names;
}
export const menuCutoff = () => nodes.menuFilter?.frequency.value ?? null;
export const menuGainNow = () => nodes.menuGain?.gain.value ?? null;
export const masterGain = () => audio.master?.gain.value ?? null;
// Called with the context state whenever it changes (the sound button's label follows it).
export const onContextState = (fn) => { stateListeners.add(fn); };
// A hidden tab makes no sound: the context is suspended while hidden and resumed on return if the page had woken it.
if (typeof document !== 'undefined') {
  let suspendedByHide = false;
  document.addEventListener('visibilitychange', () => {
    const ctx = audio.ctx;
    if (!ctx) return;
    if (document.hidden && ctx.state === 'running') { suspendedByHide = true; ctx.suspend().catch(() => {}); }
    else if (!document.hidden && suspendedByHide) { suspendedByHide = false; ctx.resume().catch(() => {}); }
  });
}
export const contextState = () => audio.ctx?.state ?? 'none';
