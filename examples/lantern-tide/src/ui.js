import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SCENES, SOUND_SECTIONS, heroWeight, runBlend, stageWeight } from './story.js';
import { sectionAt } from './audio-core.js';
import * as sound from './audio.js';
import { pointer } from './pointer.js';
import { createGlitchRig } from './character.js';
import { scroll, reducedMotion } from './scroll.js';
import { TUNING } from './tuning.js';
import { flags } from './perf.js';

const $ = (sel) => document.querySelector(sel);
export const els = {
  gate: $('#gate'), gateButton: $('#gate-button'), ripple: $('#gate-ripple'), cursor: $('#cursor'), cursorLabel: $('#cursor-label'),
  progress: $('#cursor .progress'), ringSvg: $('#cursor svg'), chapter: $('#chapter'), whiteout: $('#whiteout'),
  dawnActions: $('#dawn-actions'), menu: $('#menu'), menuOpen: $('#menu-open'), menuClose: $('#menu-close'), replay: $('#replay'),
  sound: $('#sound'), heroCopy: $('#hero-copy'), runCopy: $('#run-copy'), holdCopy: $('#hold-copy'),
};
export const RING_CIRCUMFERENCE = 2 * Math.PI * 63;
els.progress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
els.progress.style.strokeDashoffset = `${RING_CIRCUMFERENCE}`;

// Headline words fade and rise with scene progress. scrub: true adds no smoothing of its own;
// Lenis already provides it, and the timelines are linear so a position always maps to one frame.
export function buildHeadlines() {
  document.querySelectorAll('.headline').forEach((h) => {
    h.innerHTML = h.textContent.split(' ').map((w) => `<span class="word">${w}</span>`).join(' ');
    const words = h.querySelectorAll('.word');
    const section = document.querySelector(`.scene-section[data-scene="${h.dataset.scene}"]`);
    const last = h.dataset.scene === SCENES.at(-1).id;
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { trigger: section, start: 'top top', end: 'bottom top', scrub: true },
    });
    tl.fromTo(h, { opacity: 1, y: 30 }, { y: -30, duration: 1 }, 0);                    // parallax: -(u - 0.5) * 60 px
    tl.fromTo(words, { opacity: 0 }, { opacity: 1, duration: 0.2, stagger: 0.04, immediateRender: true }, Number(h.dataset.start ?? 0));
    if (!last) tl.to(words, { opacity: 0, duration: 0.2, stagger: 0.04 }, 0.74);
  });
}

export const GLITCH = TUNING.glitch;

// Hero text glitch: red and cyan copies split apart and get warped around the pointer, scaled by pointer speed.
// Cost rules (this was the largest cost of the page): a layer is `display: none` while its amount is zero, so neither the SVG
// filter nor the mask is evaluated; rectangles are measured on resize, not every frame; a style is written only when it changes;
// the hold spreads the letters with a transform (compositor only), never with letter-spacing (layout).
export function initGlitch() {
  const targets = [...els.heroCopy.querySelectorAll('h1, p'), ...els.runCopy.querySelectorAll('h1')].map((el) => {
    const layers = ['r', 'c'].map((k) => {
      const clone = el.cloneNode(true);
      clone.classList.add('glitch', `glitch-${k}`); clone.setAttribute('aria-hidden', 'true'); clone.removeAttribute('id');
      el.after(clone);
      return clone;
    });
    return { el, layers, rig: createGlitchRig(), rect: null, on: false, last: {} };
  });
  const displace = document.getElementById('glitch-displace');
  let warp = -1;
  const place = () => targets.forEach((t) => {
    t.layers.forEach((l) => { l.style.left = `${t.el.offsetLeft}px`; l.style.top = `${t.el.offsetTop}px`; l.style.width = `${t.el.offsetWidth}px`; });
    t.rect = t.el.getBoundingClientRect();
    t.top = t.el.offsetTop;
  });
  place();
  document.fonts?.ready.then(place);
  addEventListener('resize', place);
  const state = { amount: 0, active: 0, clock: 0 };
  // Per frame: pointer in client px, speed01, hold value, visible weight of the hero copy.
  // `paused`: reduced-load mode; every layer is switched off and the copy is left as plain text.
  state.update = (dt, { x, y, speed01 }, hold, weight, paused = false) => {
    if (flags.has('glitch')) return;
    if (paused) {
      for (const t of targets) if (t.on) { t.on = false; t.layers.forEach((l) => l.classList.remove('on')); t.el.style.transform = ''; t.last = {}; }
      state.amount = 0;
      return;
    }
    let strongest = 0;
    state.clock += dt;
    for (const t of targets) {
      const r = t.rect;
      const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
      const near = weight > 0.05 && Math.hypot(dx, dy) < GLITCH.radius * 0.6;
      const a = t.rig.step(dt, { speed01, hold, near });
      strongest = Math.max(strongest, a);
      const active = a > 0.01 || hold > 0.005;
      if (active !== t.on) {
        t.on = active;
        t.layers.forEach((l) => l.classList.toggle('on', active));
        t.el.style.transform = '';
        t.last = {};
      }
      if (!active) continue;
      const jitter = a * GLITCH.offsetPx * (1 + hold * 1.5);
      const tear = hold > 0.02 ? Math.sin(state.clock * 47 + t.top) * hold * GLITCH.holdTearPx : 0;
      const spread = `scaleX(${(1 + hold * GLITCH.holdSpread).toFixed(3)})`;
      if (t.last.spread !== spread) { t.last.spread = spread; t.el.style.transform = spread; }
      // Quantised, and written only when the value changed: every custom-property write restyles the mask and the filter.
      const gx = Math.round((x - r.left) / 8) * 8, gy = Math.round((y - r.top) / 8) * 8, gr = Math.round((GLITCH.radius * (0.6 + 0.8 * a) + hold * 1400) / 32) * 32;
      const opacity = Math.min(1, a * 1.4).toFixed(2);
      t.layers.forEach((l, i) => {
        const sign = i === 0 ? -1 : 1;
        const transform = `translate(${(sign * jitter + tear).toFixed(1)}px, ${(sign * jitter * 0.25 - tear * 0.3).toFixed(1)}px) ${spread}`;
        const last = t.last[i] ??= {};
        if (last.opacity !== opacity) { last.opacity = opacity; l.style.opacity = opacity; }
        if (last.transform !== transform) { last.transform = transform; l.style.transform = transform; }
        if (last.gx !== gx) { last.gx = gx; l.style.setProperty('--gx', `${gx}px`); }
        if (last.gy !== gy) { last.gy = gy; l.style.setProperty('--gy', `${gy}px`); }
        if (last.gr !== gr) { last.gr = gr; l.style.setProperty('--gr', `${gr}px`); }
      });
    }
    state.amount = strongest;
    const w = Math.round(strongest * GLITCH.warp / 2) * 2;       // steps of 2: the filter is re-rendered only when this changes
    if (displace && w !== warp) { warp = w; displace.setAttribute('scale', String(w)); }
  };
  // Pays the first activation of the layers (compositing layer, SVG filter) while the gate is still open: each idle layer is
  // shown for a few frames at near-zero opacity, then hidden again. Layers the pointer already woke are left alone.
  state.warm = async () => {
    if (flags.has('glitch')) return;
    const idle = targets.filter((t) => !t.on);
    document.documentElement.classList.add('warming');
    for (const t of idle) t.layers.forEach((l) => { l.classList.add('on'); l.style.opacity = '0.02'; });
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
    for (const t of idle) if (!t.on) t.layers.forEach((l) => { l.classList.remove('on'); l.style.opacity = ''; });
    document.documentElement.classList.remove('warming');
  };
  return state;
}

// Run-scene headline: in with the subject's move from the hero, out with the stage.
const runCopyWeight = (p) => Math.max(0, runBlend(p) - 0.7) / 0.3 * stageWeight(p);

// Scrambled text for the two paragraphs: `reveal` 0..1 fills in letters left to right, the rest are random glyphs.
const SCRAMBLE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
function scrambleTo(el, original, reveal) {   // called at most every 50 ms by the caller
  const n = Math.floor(reveal * original.length);
  let out = original.slice(0, n);
  for (let i = n; i < original.length; i++) out += original[i] === ' ' || reveal <= 0 ? original[i] : SCRAMBLE_CHARS[(Math.random() * SCRAMBLE_CHARS.length) | 0];
  if (el.textContent !== out) el.textContent = out;
}

// Per frame: the run-scene headline and the two paragraphs. `charged` 0..1 is the subject's charged amount (hero.state.charged),
// `p` the master progress. While charged the headline spreads its letters, flickers and fades; the paragraphs scramble in.
export function initRunText() {
  const paras = [...els.holdCopy.querySelectorAll('p')].map((el) => ({ el, text: el.textContent }));
  const state = { reveal: 0, visible: 0 };
  let lastScramble = 0;
  state.update = (p, charged, now) => {
    if (flags.has('text')) return;
    const base = runCopyWeight(p);
    const flicker = charged > 0.05 ? 0.75 + 0.25 * Math.sin(now * 0.05) : 1;
    els.runCopy.style.opacity = (base * (1 - Math.min(1, charged / TUNING.glitch.holdFadeAt) * 0.95) * flicker).toFixed(3);
    const inScene = base > 0.5 ? 1 : 0;
    state.reveal = Math.max(0, (charged - TUNING.run.hold.textRevealFrom) / (1 - TUNING.run.hold.textRevealFrom)) * inScene;
    els.holdCopy.style.opacity = state.reveal > 0.001 ? '1' : '0';
    if (now - lastScramble > 50 || state.reveal > 0.98) {
      lastScramble = now;
      for (const { el, text } of paras) if (state.reveal > 0.001 || el.textContent !== text) scrambleTo(el, text, state.reveal > 0.98 ? 1 : state.reveal);
    }
  };
  return state;
}

export function updateHud(p) {
  els.heroCopy.style.opacity = heroWeight(p).toFixed(3);
  const index = SOUND_SECTIONS.findIndex((s) => s.id === sectionAt(p, SOUND_SECTIONS));
  const label = `${String(index + 1).padStart(2, '0')} / ${String(SOUND_SECTIONS.length).padStart(2, '0')}`;
  if (els.chapter.textContent !== label) els.chapter.textContent = label;
  els.dawnActions.style.display = p >= 0.9 ? 'flex' : 'none';
}

// Text scramble used on hover.
function scramble(el, ms = 300) {
  if (el.children.length || !el.textContent.trim()) return;
  const original = el.dataset.label ?? (el.dataset.label = el.textContent);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  const state = { t: 0 };
  gsap.to(state, {
    t: 1, duration: ms / 1000, ease: 'none',
    onUpdate: () => {
      const n = Math.floor(state.t * original.length);
      el.textContent = original.slice(0, n) + [...original.slice(n)].map((c) => (c === ' ' ? c : chars[(Math.random() * chars.length) | 0])).join('');
    },
    onComplete: () => { el.textContent = original; },
  });
}

export function initHover() {
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-hover]');
    if (!el || (e.relatedTarget && el.contains(e.relatedTarget)) || e.pointerType === 'touch') return;
    els.cursor.classList.add('hovering');
    gsap.to(els.ringSvg, { scale: 1.6, duration: 0.22, ease: 'power2.out', overwrite: true });
    sound.hover(pointer.speed01);                                  // once per enter; silent until the gate click
    scramble(el);
  });
  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest('[data-hover]');
    if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
    els.cursor.classList.remove('hovering');
    gsap.to(els.ringSvg, { scale: 1, duration: 0.18, ease: 'power2.out', overwrite: true });
  });
}

export function initSoundToggle() {
  const render = () => {
    els.sound.setAttribute('aria-pressed', String(sound.audio.muted));
    // A context that the browser keeps suspended would be silent while the label says SOUND; say so and let a click fix it.
    const stuck = sound.audio.unlocked && sound.contextState() !== 'running';
    els.sound.querySelector('.sound-label').textContent = sound.audio.muted ? 'MUTED' : stuck ? 'CLICK FOR SOUND' : 'SOUND';
  };
  render();
  els.sound.addEventListener('click', () => { sound.resumeIfNeeded(); sound.setMuted(!sound.audio.muted); render(); });
  sound.onContextState(render);
}

export function initMenu() {
  let open = false;
  const origin = () => { const r = els.menuOpen.getBoundingClientRect(); return `${r.left + r.width / 2}px ${r.top + r.height / 2}px`; };
  const items = els.menu.querySelectorAll('li');
  els.menuOpen.addEventListener('click', () => {
    if (open) return;
    open = true;
    sound.play('click');
    sound.setMenuOpen(true);
    scroll.lenis?.stop();
    els.menu.style.visibility = 'visible';
    els.menu.setAttribute('aria-hidden', 'false');
    const at = origin();
    gsap.fromTo(els.menu, { clipPath: `circle(0% at ${at})` }, { clipPath: `circle(150% at ${at})`, duration: 0.7, ease: 'expo.inOut' });
    gsap.fromTo(items, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.06, delay: 0.35, ease: 'power2.out' });
  });
  const close = () => {
    if (!open) return;
    open = false;
    sound.play('click');
    sound.setMenuOpen(false);
    const at = origin();
    gsap.to(els.menu, {
      clipPath: `circle(0% at ${at})`, duration: 0.5, ease: 'expo.inOut',
      onComplete: () => { els.menu.style.visibility = 'hidden'; els.menu.setAttribute('aria-hidden', 'true'); scroll.lenis?.start(); },
    });
  };
  els.menuClose.addEventListener('click', close);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  els.replay.addEventListener('click', () => {
    if (scroll.lenis) scroll.lenis.scrollTo(0, { duration: 3 });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  return { isOpen: () => open };
}

// Gate button: pulse, ripple, then the caller unlocks audio and scroll in the same handler.
export function gateClickFx(e) {
  gsap.fromTo(els.gateButton, { scale: 1 }, { scale: 0.94, duration: 0.08, ease: 'power2.out', yoyo: true, repeat: 1 });
  const rect = els.gate.getBoundingClientRect();
  const x = e.clientX || rect.width / 2, y = e.clientY || rect.height / 2;
  gsap.set(els.ripple, { left: x, top: y, width: 0, height: 0, opacity: 0.6 });
  gsap.to(els.ripple, { width: 240, height: 240, opacity: 0, duration: 0.6, ease: 'power2.out' });
}

export function dismissGate() {
  gsap.to(els.gate, { opacity: 0, duration: 0.8, delay: 0.2, onComplete: () => { els.gate.style.display = 'none'; } });
}

export function updateCursor(holdValue, label, phase = 'idle', compact = false) {
  if (!pointer.hoverCapable) return;
  if (pointer.hasMoved) els.cursor.style.opacity = '1';
  els.progress.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - holdValue)}`;
  els.cursor.style.setProperty('--hold', holdValue.toFixed(3));        // the CSS grows the disc with the hold
  els.cursor.classList.toggle('lit', phase === 'lit');
  els.cursor.classList.toggle('compact', compact);   // run scene: the ring collapses to a small empty circle while held
  if (els.cursorLabel.textContent !== label) els.cursorLabel.textContent = label;
  els.cursorLabel.classList.toggle('on', label !== '');
}

export { ScrollTrigger, reducedMotion };
