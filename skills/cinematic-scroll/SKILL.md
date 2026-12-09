---
name: cinematic-scroll
description: Build scroll- and camera-driven creative websites in the style of award-winning immersive sites — smooth fast/slow scroll that plays exactly in reverse, scrubbed 3D camera moves and scene cuts, click, long-press, mouse-move and hover reactions, plus imagery, video, sound effects and music. Use when asked to build, port or review an immersive story site, a three.js/GSAP/Lenis scroll experience, a "scrollytelling" landing page, a click-to-enter audio gate, or a hold-to-interact effect, even if the request names no library.
---

# cinematic-scroll

How to build a site where scrolling is a film strip, the pointer is a hand, and every interaction has a
sound. The techniques come from hands-on observation of production sites and are rebuilt here
from scratch: never copy a site's images, video, audio or code.

## The one rule

**Every visual and audio state is a pure function of master scroll progress `p`** (`scrollY / maxScroll`,
0..1), never of elapsed time. That single rule is what makes scroll fast or slow, up or down, and
scrubbing by the scrollbar all behave: the same `p` always draws the same frame. Time is allowed only
for one-shots (a click ripple, a sound, a flash) and each one is started by a threshold crossing of
`p` or by a pointer event, in either direction.
Ambient idle motion (float, breath, a gallop cycle) may run on time, because it is layered over a pose that is
itself a function of `p` and never encodes progress; tests that compare frames at the same `p` therefore run where no idle stage is visible.

## Default stack

| Job | Choice |
|---|---|
| Scroll source | Lenis, `lerp` about 0.1, one instance, driven from one ticker |
| 3D | three.js (WebGL; WebGPU only behind a feature check) |
| Scroll-linked tweens / DOM | GSAP + ScrollTrigger with `scrub: true` (no extra smoothing) |
| Audio | Plain WebAudio graph driven by a JSON mix map, created only after the first user gesture |
| Build | Vite (any bundler works; keep every dependency local, no CDN at runtime) |

## Workflow

1. **Pick the story.** List scenes with the `p` range each owns, the camera move, one accent colour and
   the sounds per scene. Keep all boundaries in one config object; never repeat a number.
2. **Wire the scroll spine** (`references/scroll-and-progress.md`): Lenis plus one ticker, a `p` store,
   a smoothed velocity `vs`, and `slow / medium / fast` classes.
3. **Build the camera and scenes** (`references/camera-and-scenes.md`): sample a path at local progress
   `u`; cut scenes with a whiteout, burst or tilt expressed as functions of `p`.
4. **Add the pointer layer** (`references/pointer-and-interaction.md`, and `references/hero-subject.md` for the
   hero object): cursor ring, hover, click, hold-to-charge, mouse velocity into a flow texture, refraction
   lens and light fluid on the hero image, glitching headline.
5. **Add sound** (`references/audio.md`): click-to-enter gate, a mix map, per-section stems and beds, velocity-driven
   loops, SFX groups, the hold set, a menu low-pass, mute at the master.
6. **Add media** (`references/media-and-assets.md`): layered key-frame planes, video, KTX2, sprites.
7. **Make it robust** (`references/performance-and-fallbacks.md`): reduced motion, touch, GPU tiers.
8. **Prove it** (`references/verification.md`): scrub equality, fast-vs-slow, hold, audio and
   threshold tests with a real browser, then screenshots and a recording.

Read a reference only when its step starts. `examples/lantern-tide/` (at the repository root, next to `skills/`) holds the
source of a working five-scene story that applies every step; copy from it instead of rewriting a pattern. When the skill
was installed without the repository, get it from https://github.com/rubykachu/cinematic-scroll-skill.

## Behaviours at a glance

| Behaviour | How it feels | Mechanism |
|---|---|---|
| Slow scroll | floating, trailing lag | Lenis lerp decay (about 98% of a move in 400 ms) |
| Fast scroll | rushing, stretching, louder | `vs` drives FOV, streak length, chroma, loop gain and rate |
| Reverse | exact rewind | state = f(`p`); `|v|` for speed effects so both directions feel the same |
| Click | soft tap on glass | scale pulse + ripple + SFX in the same handler that unlocks audio |
| Hold | charging, then release | threshold timer, ring `strokeDashoffset`, `uHold` uniform, one-shot ignite |
| Mouse move | hand through mist | ring lerp, pointer velocity into a low-res flow texture, layer parallax, speed-scaled particle swirl |
| Hover on the hero | the object bends light like liquid glass, smoke follows the cursor | damped lens with hysteresis hit test, per-channel sampling, thin-film tint, GPU dye fluid from pointer velocity |
| Text under the pointer | signal glitch | red and cyan copies offset by pointer speed, warped by a displacement filter, masked to a disc at the pointer |
| Hover | interface acknowledges you | ring scale + colour, text scramble, one SFX per enter |
| Camera transition | decisive cut with emotion | whiteout triangle on `p`, particle-burst mask, or slow tilt |

## Two tiers: the example is one instance

`examples/` follows one reference site closely so a human can compare them side by side. Do not read it as the
only valid look. What carries over is the **behaviour** of each section and its **tunable parameters with safe
ranges** (`references/sections.md`), all kept in one object (`examples/lantern-tide/src/tuning.js`). A layout such as "the subject faces
the camera" is a preset (`references/layout-presets.md`); a different style is a change of values or a `?preset=` name,
not new code. When asked for a different look, change values first and write code only for a behaviour that no parameter covers.

## Hard rules

- Nothing plays, loads audio or starts a context before the first click. A hover tick on the gate is
  the usual leak: guard every play call behind an `unlocked` flag.
- Mute at the master gain node — a per-bus mute is overwritten by per-frame volume updates.
- No `gsap.to` timeline that runs on its own for scroll visuals. Scroll-linked work uses `scrub` or
  direct reads of `p`. One-shots may use time but must be re-armable.
- `prefers-reduced-motion`: Lenis off, camera moves become short cross-fades, no whiteout flash.
- Touch has no hover and no long press: use tap-to-toggle.
- Content must keep working without WebGL: render a static image fallback.

## References

| File | Read when |
|---|---|
| `references/scroll-and-progress.md` | wiring Lenis, `p`, velocity classes, locking and unlocking scroll |
| `references/camera-and-scenes.md` | camera paths, baked clips, whiteout, burst, tilt, scene ranges |
| `references/pointer-and-interaction.md` | cursor ring, hover, click, hold, flow texture, parallax |
| `references/audio.md` | gate, mix map, stems on one clock, SFX groups, hold set, menu low-pass, mute, reverb, sourcing |
| `references/sections.md` | the behaviour, parameters with ranges and variants of each section (hero, run scene and its camera transition) and of scroll-scrubbed video, slow motion and guarded sound events |
| `references/layout-presets.md` | choosing a hero layout: frontal portrait, tilted subject beside a long headline, small subject in a wide scene |
| `references/hero-subject.md` | a photo-real hero subject with pointer refraction, headline RGB split, gaze and hold ring |
| `references/media-and-assets.md` | key-frame layering, video seek, KTX2, asset budgets, generating originals |
| `references/performance-and-fallbacks.md` | frame-budget measurement and the fixes that worked, adaptive resolution, worker rendering, GPU tiers, reduced motion, touch, no-WebGL |
| `references/verification.md` | writing the browser tests and capturing evidence |
| `references/technique-evidence.md` | the evidence behind each technique, and what was only inferred |
| `examples/lantern-tide/README.md` | a complete working story (scroll spine, camera, hold, audio, tests) to copy from |
