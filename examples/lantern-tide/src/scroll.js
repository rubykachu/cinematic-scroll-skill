import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { PAGE_VH, SCENES, SPEED } from './story.js';
import { clamp } from './math.js';

gsap.registerPlugin(ScrollTrigger);

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The scroll spine: one Lenis instance, one number p, one smoothed speed vs.
export const scroll = { p: 0, vs: 0, y: 0, max: 1, speedClass: 'slow', lenis: null };

const spacer = document.getElementById('scroll-spacer');

export function layout() {
  spacer.style.height = `${PAGE_VH}vh`;
  scroll.max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
}

export function initScroll() {
  layout();
  let resizeTimer = 0;                       // wait for the drag to settle: the refresh re-measures every trigger
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { layout(); ScrollTrigger.refresh(); }, 120); });
  if (!reducedMotion) {
    const lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 1, syncTouch: false, autoRaf: false });
    lenis.on('scroll', ScrollTrigger.update);
    scroll.lenis = lenis;
    lenis.stop();                              // locked until the gate click
  } else {
    document.documentElement.style.overflow = 'hidden';
  }
  gsap.ticker.lagSmoothing(0);                 // lag smoothing would re-time frames and break scrubbing
}

// Called once per frame from the render ticker (time in ms).
export function tickScroll(timeMs) {
  const { lenis } = scroll;
  if (lenis) lenis.raf(timeMs);
  scroll.y = lenis ? lenis.scroll : window.scrollY;
  scroll.p = clamp(scroll.y / scroll.max);
  const v = lenis ? Math.abs(lenis.velocity) : 0;
  scroll.vs += (v - scroll.vs) * SPEED.smoothing;
  scroll.speedClass = scroll.vs < SPEED.slowBelow ? 'slow' : scroll.vs <= SPEED.fastAbove ? 'medium' : 'fast';
}

export function unlockScroll() {
  if (scroll.lenis) scroll.lenis.start();
  else document.documentElement.style.overflow = '';
}

// Page sections that mirror the scene ranges; ScrollTrigger scrubs headline text against them.
export function buildSceneTriggers() {
  const total = () => scroll.max;
  SCENES.forEach((scene, i) => {
    const sec = document.createElement('div');
    sec.className = 'scene-section';
    sec.dataset.scene = scene.id;
    const last = i === SCENES.length - 1;
    sec.style.cssText = `position:absolute;left:0;width:1px;top:${scene.from * total()}px;height:${(scene.to - scene.from) * total() + (last ? innerHeight : 0)}px;`;
    spacer.appendChild(sec);
  });
  spacer.style.position = 'relative';
}
