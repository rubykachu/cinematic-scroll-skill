# Pointer layer: move, hover, click, hold

One module owns the pointer so every effect reads the same state.

```js
const ptr = { x: 0, y: 0, nx: 0, ny: 0, vx: 0, vy: 0, down: false, downAt: 0, type: 'mouse' };
addEventListener('pointermove', (e) => {
  ptr.type = e.pointerType;
  ptr.vx = e.clientX - ptr.x; ptr.vy = e.clientY - ptr.y;
  ptr.x = e.clientX; ptr.y = e.clientY;
  ptr.nx = ptr.x / innerWidth * 2 - 1; ptr.ny = ptr.y / innerHeight * 2 - 1;
});
```

Use pointer events, not mouse events, so pen and touch share the code. Disable hover and move effects
when `matchMedia('(hover: none)').matches`.

## Cursor ring

A fixed element (about 28 px) following the pointer with `lerp 0.18` in the render ticker. It carries
state text ("Hold to ignite", "Click"), scales on hover and shows the hold progress as an SVG circle.

## Mouse move: flow and parallax

- **Parallax:** scene layers offset by about +-12 px per 1.0 of normalised offset, with a slow lerp (0.06).
- **Flow texture:** keep a low-resolution (for example 128 x 128) buffer. Each frame decay it
  (`*= 0.985`) and add the normalised pointer velocity near the pointer within about 0.12 of the viewport;
  upload as a `DataTexture` and let a shader displace UVs or push particles with it. The observed fluid
  solver on one reference site uses dissipation values of this order (density .98, velocity .985,
  pressure .85, curl 20) and injects pointer velocity and direction each frame. A cheap decayed
  velocity buffer gives a similar mist look without a full Navier-Stokes solve.

## Hover

Interactive elements: ring scale 1 to 1.6 in about 220 ms, colour to the accent, label text scramble
about 300 ms, and one hover SFX per **enter** (not on leave), debounced about 80 ms. Hover sounds must
be gated by the audio-unlocked flag (see `audio.md`).

## Click

- Scale pulse 1 -> 0.94 -> 1 (about 160 ms, `power2.out`), an expanding ripple ring (0 to 120 px over
  600 ms, opacity 0.6 to 0), SFX.
- The *first* click is special: it creates or resumes the audio context, starts the music at gain 0 and
  fades up, unlocks scroll, then runs the intro move. Everything in the same handler, so the browser
  counts it as one user gesture.
- Menu sheet: full-screen `clip-path: circle(0 at <button>)` to `circle(150% at <button>)` in about
  700 ms (`expo.inOut`), items fade and rise with a 60 ms stagger; close reverses faster.

## Hold (long press)

State machine, tuned from reading the production implementation (hold threshold 150 ms, an
extended window of 4 s, a progress ring animated by `strokeDashoffset`):

| Event | Action |
|---|---|
| `pointerdown` in the zone | record `downAt`; start a threshold timer (150 ms) |
| `pointerup` before threshold | clear timer; nothing happens (a short click is ignored) |
| threshold fires and still down | enter *charging*: start charge sound, ring fills |
| ring reaches 100% | fire `ignite` **once** (particle burst, bloom pulse) |
| release before 100% | ring reverses in about 300 ms, sound fades in about 150 ms, no ignite |
| release after ignite | stay lit for a grace window (4 s), then decay (about 1.2 s) |

Drive visuals from a single value, `uHold = clamp(heldMs / holdDuration, 0, 1)`, read by the particle
shader. The ring is `stroke-dasharray = circumference`, `stroke-dashoffset = circumference * (1 - uHold)`.
Compute `uHold` from timestamps inside the ticker rather than from `setTimeout` chains, so a reversal
is just `uHold` falling instead of a second animation.

Keep the HUD (sound toggle) above the gate in z-order so a visitor can mute before entering.

Restrict hold to the scene or progress range that owns it, and stop it (and its sound) if scroll
leaves the range. Touch: no hold; tap toggles the lit state and a second tap ends it.

An input driver (browser automation) can hold for long: use `pointerdown`, wait, `pointerup`
(see `verification.md`), and read `uHold` from a debug object.

For a hero object that bends light, splits colour and tilts toward the pointer, and for the glitching headline, see
`hero-subject.md`.
