# Scroll spine: Lenis, progress, velocity

## Setup

One Lenis instance, advanced from one ticker, publishing one number.

```js
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
gsap.registerPlugin(ScrollTrigger);

const lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 1, syncTouch: false, autoRaf: false });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));   // gsap time is seconds, Lenis wants ms
gsap.ticker.lagSmoothing(0);                   // lag smoothing re-times frames and breaks scrubbing
```

- Page height = scenes x viewport multiple (for example 5 x 400vh) on a plain spacer element.
- `maxScroll = document.documentElement.scrollHeight - innerHeight` (or `lenis.limit`).
- `p = clamp(lenis.scroll / maxScroll, 0, 1)`. Read it inside the render ticker, not inside event
  callbacks, so camera, uniforms, DOM and audio all see the same value in the same frame.
- Observed on both reference sites: Lenis with `lerp` about 0.1. After a wheel burst about 98% of the
  distance is covered within 400 ms and the speed decays exponentially. That decay is the "floating"
  feel; do not add a second easing on top.

## Scene ranges in one config

```js
export const SCENES = [
  { id: 'gate',  from: 0.00, to: 0.05 },
  { id: 'drift', from: 0.05, to: 0.40 },
  // ...
];
export const sceneAt = (p) => SCENES.find((s) => p < s.to) ?? SCENES.at(-1);
export const localU = (s, p) => (p - s.from) / (s.to - s.from);   // local progress 0..1
```

Ranges need not be equal. Everything else (camera, audio, thresholds) reads this table.

## Velocity classes

Lenis exposes `lenis.velocity` (pixels per frame, signed). Use the magnitude and smooth it so a single
tick does not flicker the classes:

```js
vs += (Math.abs(lenis.velocity) - vs) * 0.12;      // per frame
const speedClass = vs < 8 ? 'slow' : vs <= 30 ? 'medium' : 'fast';
```

Typical mappings (all continuous functions of `vs`, so they are direction-agnostic and reversible):

| Effect | Mapping |
|---|---|
| FOV swell | `base + 14 * clamp((vs - 8) / 60, 0, 1)`, release about 250 ms |
| Whoosh loop gain | `0.05 + 0.5 * clamp(vs / 60, 0, 1)`, release about 300 ms |
| Whoosh loop rate | `0.8 + 0.6 * clamp(vs / 60, 0, 1)` |
| Streak length of particles | `1 + vs / 15` |
| Chromatic offset | up to 3 px |

Measured with real wheel input (Lenis `lerp: 0.1`, smoothing 0.12): a single 100 px tick peaks at a
smoothed speed of about 3 to 5; ten 100 px ticks in a burst about 20; ten 250 px ticks about 60. So the
"fast" class (above 30) needs a hard fling, and gain mappings divided by 60 only separate slow from
fast by a factor of 3 or more when the fast stimulus really is fast. Choose test stimuli from such
measurements.

Gate swell effects on the *fast* class when the design says "fast scroll only"; a slow burst that
peaks just above the lower bound would otherwise swell too. Tune thresholds against real measured
`vs` for a few ticks versus a long burst before fixing numbers (see `verification.md`).

## Locking and unlocking

- Before the entry click: `lenis.stop()` and `html.lenis-stopped { overflow: hidden }` (Lenis adds the
  class itself). The reference sites keep the page locked during their intro.
- After the click: `lenis.start()` then an intro move with `lenis.scrollTo(y, { duration, easing, lock: true, force: true })`
  (`force` lets the move run even though the instance was stopped a moment ago).
  Because the intro is a scroll move, `p` still drives the picture; there is no separate intro timeline.
- Programmatic jumps (a "replay" link): `lenis.scrollTo(0, { duration: 3 })` — the story rewinds
  through every scene because state follows `p`.

## Scrub with GSAP

`scrub: true` links a tween to the scroll with zero extra lag; Lenis already smooths. Do not use
numeric `scrub: 1` on top of Lenis, which double-smooths and makes reverse feel laggy.

```js
gsap.fromTo('.headline', { yPercent: 40, opacity: 0 }, {
  yPercent: -40, opacity: 1, ease: 'none',
  scrollTrigger: { trigger: '.scene-2', start: 'top bottom', end: 'bottom top', scrub: true },
});
```

Prefer `ease: 'none'`: the easing comes from Lenis, and a non-linear tween ease makes a position map
to different frames going up and down only if the tween is also time-driven; with `scrub` it stays
position-driven, but linear is easier to reason about and to test.

## Pitfalls

- Reading `performance.now()` or `clock.getElapsedTime()` anywhere a visible value depends on it breaks
  exact reverse. Allowed: gate breathing before scroll starts, and one-shots.
- A camera `lerp(current, target, 0.15)` per frame is fine: it converges to a function of `p` when the
  scroll rests. Test equality after a settle condition, not after a fixed sleep.
- Resize: recompute `maxScroll` and call `ScrollTrigger.refresh()`.
- Touch: leave `syncTouch: false` so native momentum stays; Lenis smooths only wheel input.
