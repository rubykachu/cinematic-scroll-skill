# Section entries: behaviour, parameters, variants

Two tiers. The worked example (`examples/`) is one close instance of a reference site, so it can be compared
side by side. This file is the tier that travels: for each section the **behaviour** (what must be true), the
**parameters** that tune it with safe ranges, and **two variants** that differ only in values. Every parameter named
here lives in one object, `examples/lantern-tide/src/tuning.js`; a variant is a change of values there (or a `?preset=` name), never
a code change. Layouts such as "subject faces the camera" are presets in the same file, not rules.

Read the range as a band: under it the effect cannot be seen, over it the picture breaks up or starts to jitter.

## Hero section

**Behaviour.** A subject that is alive with no input (float, breath, body wave, rim light, reflection) and reacts to
three things: the pointer position (gaze and parallax, damped), the pointer speed (smoke and chromatic lens), and a
hold (the subject and headline respond). The hit test never reads the displaced picture. Pointer effects stop while
the pointer is over interface buttons (the ring hides and no smoke is emitted).

| Parameter (`tuning.js`) | Meaning | Range |
|---|---|---|
| `gaze.amplitude` | scales head and eye limits | 0.2 to 1.2 |
| `gaze.headLambda` / `gaze.eyeLambda` | turn rates; eyes lead the head by about 150 ms | 2 to 8 / 10 to 30 |
| `gaze.tilt`, `gaze.parallax` | body tilt per radian of head turn; image shift at full pointer offset | 0 to 0.4 / 0 to 0.06 |
| `frame.widthOfView`, `frame.offsetY` | how much of the screen the subject takes and where | 0.4 to 0.9 / -0.2 to 0.2 |
| `lens.radius`, `lens.rim`, `lens.milky` | lens size, brightness of the iridescent rim (the halo), milky centre | 0.06 to 0.16 / 0 to 0.5 / 0 to 0.5 |
| `smoke.dyeBase`, `smoke.dyePerSpeed` | smoke density per splat: force against pointer speed | 0.03 to 0.35 |
| `smoke.radiusBase`, `smoke.radiusPerSpeed` | ribbon thickness | 0.003 to 0.02 |
| `smoke.dyeHalfLifeSeconds`, `smoke.velocityDecayPerSecond` | how long the trail and the push last | 0.5 to 2.5 / 0.8 to 3 |
| `smoke.turbulence`, `smoke.blur`, `smoke.edgePower` | folding, edge softness, edge falloff | 0 to 4 / 0.8 to 3 texels / 1 to 2 |
| `glitch.radius`, `glitch.holdSpread`, `glitch.holdTearPx` | text glitch disc; letter spread and tear while held | 120 to 300 px / 0 to 0.1 em / 0 to 12 px |

**Variants (values only).**
- *Portrait, bright*: the defaults. Smoke `dyePerSpeed 0.22`, `dyeHalfLifeSeconds 1.1`, gaze amplitude 1.
- *Quiet*: `?preset=quiet`. Longer, thinner, softer smoke (`dyeHalfLifeSeconds 1.8`, `dyePerSpeed 0.12`, `blur 2.4`), lens rim 0.1.
  Same behaviour, a different mood.

**Verify.** Scripted pointer: dye sum rises well above the idle baseline after a sweep outside the subject and halves
within about a second; resting on the subject changes lens, parallax and hover by under 0.006 per frame; a resting
pointer on a button adds no dye; a hold on the headline raises the glitch amount with the pointer still.

## Run scene (second section) and the camera transition into it

**Behaviour.** The subject shares the hero's stage. As `p` crosses `run.transition` it moves from the hero pose to a
smaller anchor, the camera pulls back (a transient FOV swell at the middle of the move), a glossy floor with a warm
reflection fades in and the run headline appears. At the anchor the subject gallops: a stride-rate stretch and gather of
the whole picture, a travelling body wave, and a slow side-to-side drift. A hold builds a **charged state**: amber
emissive tint with afterimage smear behind the moving parts, the camera rolls, specks stretch into dotted streaks along
one shared direction, the headline spreads and fades, and two paragraphs scramble in letter by letter. Release returns
faster than the build. The whole stage fades out into the next scene's whiteout over `run.fadeOut`. Everything before the hold is a pure
function of `p`, so the move is exactly reversible; the charged state follows the press, not the lit grace period.

| Parameter (`tuning.js`) | Meaning | Range |
|---|---|---|
| `run.anchor.scale`, `.x`, `.y` | where the subject settles | 0.4 to 1 / -0.3 to 0.3 / -0.2 to 0.3 |
| `run.transition.from`, `.to`, `.pullDeg` | `p` range of the move; extra FOV at its middle | any, to - from at least 0.06 / 0 to 10 |
| `run.gallop.hz`, `.amp`, `.drift` | stride rate, body wave, side drift | 1.5 to 3 / 0 to 1.5 / 0 to 0.08 |
| `run.floor.strength`, `.reflection` | floor opacity, reflection alpha | 0 to 1 / 0 to 0.4 |
| `run.hold.buildSeconds`, `.releaseSeconds` | time to charged and back (release faster) | 0.3 to 1 / 0.2 to 0.8 |
| `run.hold.rollDeg`, `.scaleUp` | camera roll and subject growth while charged | 0 to 60 / 1 to 1.4 |
| `run.hold.fire`, `.trailLength` | amber tint, afterimage smear (image widths) | 0 to 1.5 / 0 to 0.12 |
| `run.hold.streakStretch`, `.streakAngleDeg` | speck stretch ratio, flow direction | 4 to 24 / 0 to 60 |
| `run.hold.textRevealFrom` | charged value where the paragraphs start | 0.2 to 0.7 |

**Variants (values only).**
- *Charged fire* (default): `rollDeg 42`, `fire 1`, `trailLength 0.07`, `streakStretch 14`, `buildSeconds 0.5`.
- *Calm lean* (`?preset=quiet`): `rollDeg 10`, `fire 0.35`, `trailLength 0.02`, `streakStretch 6`, `buildSeconds 0.9`,
  `scaleUp 1.05`, `gallop.amp 0.5`. The subject leans in and glows instead of igniting.

**Verify.** The layout at the same `p` is equal going up and down; at the anchor the scale is within 0.02 of
`run.anchor.scale`; a hold reaches charged above 0.9 with roll beyond 0.5 rad and both paragraphs readable; the release
reaches 0.5 sooner than the build; after release charged is under 0.02 and the paragraphs are hidden.

## Scroll-scrubbed video (storm to lanterns)

A short clip whose frame is a function of scroll progress: the video plays forward and backward with the scroll, cross-faded
into the still before and after it.

**Technique.** Encode the clip with every frame a keyframe (`ffmpeg -g 1`, VP9 webm first and H.264 mp4 as fallback) so a seek
to any frame is one decode; keep it short (about 7 s at 25 fps) and small (about 1000 px wide, 3 to 5 MB). Per frame, map
the master progress to a frame index; seek only when that index changed and never while a seek is pending; on `seeked` copy
the frame into a canvas texture (a paused video element uploaded straight to WebGL came out black in Chrome). Start fetching
well before the band so the first seek does not stall. Use the clip's real motion only: a clip that holds a still tail
(check frame differences) should be trimmed to the part that moves.

| Parameter (`tuning.js`) | Meaning | Range |
|---|---|---|
| `video.from`, `video.to` | band in master progress | 0.1 to 0.25 wide; wider drags |
| `video.edge` | cross-fade with the neighbouring stills at each edge | 0.01 to 0.04 |
| `video.preloadFrom` | progress where fetching starts | 0.2 to 0.4 before the band |
| `video.frameRate`, `.frames`, `.width`, `.height` | properties of the clip file | the file's own values |

**Variants (values only).** *Short and sharp*: band width 0.1, `edge 0.015`. *Long dissolve*: band width 0.22, `edge 0.04`,
with `slowmo.scrollLerp` 0.04 so the scroll feels heavier inside it.

**Verify.** The frame at the same `p` is equal going in and out; the frame index is non-decreasing with `p`; the three
backdrops' opacities sum to 1 across the change (no flash); in a real browser the frame rate inside the band equals the
frame rate outside it.

## Slow motion

One world clock scales the time of everything that moves on its own (smoke, specks, gallop, particles); input smoothing
and the scroll stay on real time. Slow motion is that scale damped toward a target, never a per-effect change, so every
effect slows together and recovers as smoothly. The target is the slowest of the active reasons.

| Parameter (`tuning.js`) | Meaning | Range |
|---|---|---|
| `slowmo.lambda` | rate the clock follows its target, 1/s | 1 to 4 (2 settles in about 1.5 s) |
| `slowmo.held` | world speed while the hold is charged | 0.2 to 1 (1 = off) |
| `slowmo.band` | world speed inside the video band | 0.2 to 1 |
| `slowmo.scrollLerp` | scroll smoothing inside the band (0.1 elsewhere) | 0.03 to 0.1 |

**Variants.** *Heavy*: `held 0.25`, `band 0.35`. *Subtle*: `held 0.7`, `band 0.8`, `lambda 3`.

**Verify.** The scale reaches within 0.05 of the target and returns above 0.95 after the reason ends; world time over a fixed
real interval is lower while slowed.

## Guarded sound events

Sounds that follow gestures need guards so they do not fire for gestures that were not meant (`tuning.js`, `sound`):

| Parameter | Meaning | Range |
|---|---|---|
| `sound.holdOutMinMs` | the release sound plays only if the press lasted this long; a tap stays silent | 200 to 600 ms |
| `sound.transitionFadeMs` | a transition sound fades out this fast when the scroll reverses over it | 100 to 600 ms |
| `sound.transitions` | list of `{ name, at }`: each plays once when the scroll crosses `at` forward; crossing back fades it out and never replays it | any `p` |

**Verify.** A 250 ms press logs `out-skipped` and plays no release; a 1.5 s hold plays it; a forward crossing logs one
`transition-in`, a back crossing none, a second forward crossing one more.
