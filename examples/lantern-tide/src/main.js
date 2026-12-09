import gsap from 'gsap';
import { INTRO_P, INTRO_SECONDS, SCENES, SLOWMO, SOUND, inVideoBand, sceneIndexAt, whiteoutOpacity, runBlend } from './story.js';
import { TUNING } from './tuning.js';
import { createWorldClock, targetSpeed } from './slowmo.js';
import { scroll, initScroll, tickScroll, unlockScroll, buildSceneTriggers, reducedMotion } from './scroll.js';
import { pointer, initPointer, updateFlow, followRing } from './pointer.js';
import * as sound from './audio.js';
import * as holdMod from './hold.js';
import { createStage } from './scene3d.js';
import * as ui from './ui.js';
import { recordFrame, stats as perfStats, sections as perfSections, hitches as perfHitches, resetSections, timeSection } from './perf.js';

const hold = holdMod.hold;
initScroll();
initPointer();
buildSceneTriggers();
ui.buildHeadlines();
ui.initHover();
ui.initSoundToggle();
const menu = ui.initMenu();
const glitch = ui.initGlitch();
const runText = ui.initRunText();

const stage = createStage(document.getElementById('stage'), { reduced: reducedMotion });
// Everything with a first-use cost is paid before the gate is reported ready; `data-assets` is what tests and measurements wait for.
stage.allLoaded.then(() => sound.prepare());
Promise.all([stage.warmed, stage.allLoaded.then(() => glitch.warm())]).then(() => { document.documentElement.dataset.assets = 'ready'; });

// Transition sounds (config: sound.transitions): each plays when the scroll crosses its point going forward and fades out when
// the scroll crosses back. `whiteout.crossings` counts crossings of the whiteout point in either direction.
let prevP = null;
let lastCrossingAt = -1e9;
const whiteout = { opacity: 0, crossings: 0 };
function checkCrossing(p, now) {
  if (prevP !== null && now - lastCrossingAt > 250) {
    for (const t of SOUND.transitions) {
      if ((prevP < t.at) === (p < t.at)) continue;
      if (t.name === 'whiteout') { lastCrossingAt = now; whiteout.crossings += 1; }
      if (p >= t.at) sound.transitionIn(t.name); else sound.transitionOut(t.name);
    }
  }
  prevP = p;
}

// World clock: hold charged and the video band slow everything that moves on its own; input smoothing stays on real time.
const world = createWorldClock({ lambda: SLOWMO.lambda });
const LENIS_LERP = scroll.lenis ? scroll.lenis.options.lerp : 0.1;
let lastScrollY = 0;
let settledFrames = 0;
let lastY = 0;
let igniteAge = 1e9;
let wasOverFox = false;

gsap.ticker.add((time, deltaMs) => {
  const now = performance.now();
  const tickStart = now;
  const dt = Math.min(deltaMs / 1000, 0.1) || 1 / 60;
  tickScroll(time * 1000);
  const { p, vs } = scroll;

  updateFlowAndPointer();
  checkCrossing(p, now);
  let t = performance.now();
  holdMod.update(now, p);
  timeSection('hold', performance.now() - t); t = performance.now();
  igniteAge = now - hold.igniteAt;

  whiteout.opacity = reducedMotion ? 0 : whiteoutOpacity(p);
  ui.els.whiteout.style.opacity = whiteout.opacity.toFixed(3);

  sound.update({ p, vs, dt, scrollDelta: scroll.y - lastScrollY, cursorSpeed: pointer.speed * 60 });
  timeSection('audio.update', performance.now() - t);
  lastScrollY = scroll.y;
  sound.pointerSeen(pointer.nx, -pointer.ny, now, stage.hero.subject.state.rig.activity < 0.5);
  const foxOver = stage.hero.subject.state.over && stage.hero.state.weight > 0.5 && entered;
  if (foxOver && !wasOverFox) sound.playGroup('foxTouch', { speed: pointer.speed01, velocity: 0.6 + 0.4 * pointer.speed01, gain: 0.5, minGapMs: 700 });
  wasOverFox = foxOver;
  ui.updateHud(p);
  const verb = holdMod.inHeroRange(p) ? 'interact' : 'ignite';
  const label = holdMod.inHoldRange(p) && hold.phase === 'idle' ? (pointer.type === 'touch' ? `Tap to ${verb}` : `Hold to ${verb}`) : '';
  const charged = stage.hero.state.charged;
  ui.updateCursor(hold.value, label, hold.phase, runBlend(p) > 0.8 && hold.value > 0.04);
  runText.update(p, charged, now);
  t = performance.now();
  glitch.update(dt, { x: pointer.x, y: pointer.y, speed01: pointer.speed01 }, hold.value, stage.hero.state.weight, perfStats.lowLoad);
  timeSection('glitch', performance.now() - t);

  const charging = hold.phase === 'charging' || hold.phase === 'lit';
  const speed = targetSpeed([[charging && holdMod.inHeroRange(p), SLOWMO.held], [inVideoBand(p), SLOWMO.band]]);
  const worldDt = world.step(dt, reducedMotion ? 1 : speed);
  if (scroll.lenis) scroll.lenis.options.lerp = inVideoBand(p) && !reducedMotion ? SLOWMO.scrollLerp : LENIS_LERP;

  stage.update({
    p, vs, dt, worldDt, worldTime: world.time, now, time: time, frameMs: deltaMs, hold: hold.value, igniteAge, signedVelocity: scroll.lenis ? scroll.lenis.velocity : 0,
    pointer: { x: pointer.nx, y: -pointer.ny, moved: pointer.moved, speed01: pointer.speed01, ndcDelta: pointer.ndcDelta },
    entered, overUi: ui.els.cursor.classList.contains('hovering'), holding: hold.phase === 'charging' || hold.phase === 'lit',
  });

  recordFrame(performance.now() - tickStart, deltaMs);
  settledFrames = Math.abs(scroll.y - lastY) < 0.01 && vs < 0.01 ? settledFrames + 1 : 0;
  lastY = scroll.y;
});

function updateFlowAndPointer() {
  updateFlow();
  followRing(ui.els.cursor);
}

// Gate click: one gesture unlocks audio, starts music, releases the scroll lock and pushes the camera in.
let entered = false;
ui.els.gateButton.addEventListener('click', (e) => {
  if (entered) return;
  entered = true;
  ui.gateClickFx(e);
  sound.unlock();
  unlockScroll();
  const target = INTRO_P * scroll.max;
  if (scroll.lenis) {
    scroll.lenis.scrollTo(target, { duration: INTRO_SECONDS, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), lock: true, force: true });
  } else {
    window.scrollTo(0, target);
  }
  ui.dismissGate();
});

// Hold: pointer anywhere on the page except interactive controls.
addEventListener('pointerdown', (e) => {
  if (!entered || menu.isOpen() || e.target.closest('button, a')) return;
  holdMod.pointerDown(performance.now(), scroll.p, e.pointerType);
});
addEventListener('pointerdown', () => sound.resumeIfNeeded(), true);
addEventListener('keydown', () => sound.resumeIfNeeded(), true);
addEventListener('pointerup', () => holdMod.pointerUp(performance.now()));
addEventListener('pointercancel', () => holdMod.pointerUp(performance.now()));

const ringOffset = () => parseFloat(ui.els.progress.style.strokeDashoffset);
// Read-only state for tests and debugging.
window.__story = {
  get world() { return { scale: world.scale, time: world.time }; },
  get video() { return stage.video; },
  get perf() { return { ...perfStats }; },
  get hitches() { return perfHitches.slice(); },
  get sections() { return JSON.parse(JSON.stringify(perfSections)); },
  resetSections,
  get p() { return scroll.p; },
  get vs() { return scroll.vs; },
  get y() { return scroll.y; },
  get max() { return scroll.max; },
  get speedClass() { return scroll.speedClass; },
  get fov() { return stage.fov; },
  get settledFrames() { return settledFrames; },
  get scene() { return SCENES[sceneIndexAt(scroll.p)].id; },
  get webgl() { return stage.webgl; },
  get reducedMotion() { return reducedMotion; },
  whiteout,
  hero: {
    get glitch() { return glitch.amount; },
    get run() { const h = stage.hero.state; return { charged: h.charged, layout: { ...h.layout }, reveal: runText.reveal }; },
    get art() { return TUNING.subject.art; },
    get fox() { const s = stage.hero.subject.state; return { over: s.over, hover: s.hover, lens: { ...s.lens }, charge: s.charge, uv: { ...s.uv }, parallax: { ...s.parallax } }; },
    get fluid() { return { dyeSum: stage.hero.fluid.readDyeSum() }; },
    get weight() { return stage.hero.state.weight; },
    get gaze() { const r = stage.hero.subject.state.rig; return { head: { ...r.head }, eye: { ...r.eye }, activity: r.activity }; },
    get mood() { return stage.hero.subject.state.mood.name; },
    get pulseHz() { return stage.hero.subject.state.mood.pulseHz; },
    get stir() { return stage.hero.state.stir; },
    get specks() { return stage.hero.state.specks; },
  },
  hold: {
    get phase() { return hold.phase; },
    get value() { return hold.value; },
    get igniteCount() { return hold.igniteCount; },
    get ringOffset() { return ringOffset(); },
    circumference: ui.RING_CIRCUMFERENCE,
  },
  audio: {
    get unlocked() { return sound.audio.unlocked; },
    get muted() { return sound.audio.muted; },
    get log() { return sound.audio.log; },
    get whooshVolume() { const w = sound.audio.whoosh; return w.low + w.slow + w.fast; },
    get whooshRate() { return sound.audio.whoosh.rate; },
    get whoosh() { return sound.audio.whoosh; },
    get stemGains() { return sound.audio.stemGains; },
    get section() { return sound.audio.section; },
    get duckLevel() { return sound.audio.duckLevel; },
    get menuCutoff() { return sound.menuCutoff(); },
    get menuGain() { return sound.menuGainNow(); },
    get lastOneShot() { return sound.audio.lastOneShot; },
    get ready() { return sound.audio.ready; },
    get sfxLoaded() { return sound.audio.sfxLoaded === true; },
    get contextState() { return sound.contextState(); },
    get masterGain() { return sound.masterGain(); },
    playing: () => sound.playingNames(),
    rms: () => sound.meterRms(),
  },
};
