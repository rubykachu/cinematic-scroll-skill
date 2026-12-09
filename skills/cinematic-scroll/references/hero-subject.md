# Hero subject: a photo-real object that reacts to the pointer

The strongest first impression is a hero object that responds to the cursor: it turns toward it, bends light like
liquid glass under it, leaves a smoke trail, and a ring that follows the cursor invites a hold. The worked example builds this from a
single generated or photographed image; no 3D model is needed.

## 1. The image

Generate or shoot one subject on a near-black studio background (profile or three-quarter view, whole body in
frame). Original subject only; never use a reference site's model or textures. Keep the source image under the
design assets and derive the rest from it with a script that is kept in the repository
(`examples/lantern-tide/tools/make_fox_layers.py`):

- **Cut-out (RGBA).** Key the background with a brightness key combined with a warmth key (fur is warm, the
  background is neutral), drop small components, fill holes, feather the edge by about 1 px, and un-premultiply
  against the key colour so semi-transparent pixels carry no dark halo.
- **Depth map (grey).** A blurred distance from the silhouette edge, tilted so the head side reads nearer. It
  only has to be plausible: it drives parallax and nothing else.

Open the cut-out over a teal background before using it: lost limbs and fringes show immediately.

## 2. The billboard

A quad locked to the camera (child of the camera, fixed distance), sized from the visible width and height at
that distance so framing survives resizes and FOV changes. Color textures use no colour-space conversion and
the shader writes the sampled colour as is, so the picture looks exactly like the file.

- Parallax: shift the sampling uv against the pointer by `(depth - 0.35) * strength`.
- Body tilt: a gaze rig (head and eye damped toward the pointer with limits and an activity weight that relaxes
  after 600 ms of rest) rotates the quad a fraction of the head turn.
- Float: a slow sine bob and a breathing scale tied to the mood.

## 3. Pointer lens and light fluid

Two effects share one pointer signal and must never feed back into the hit test.

**Lens on the object.** The hit test and the lens centre use the raw pointer in quad uv, never the displaced
picture. Test the alpha of a low-resolution mask read from the cut-out with hysteresis (enter above 0.5, leave
below 0.15) so the edge cannot flicker. Damp everything the pointer drives: hover in 0.12 s and out 0.35 s,
lens centre with a lag of about 9 per second, parallax with a 0.18 s time constant. Lens strength depends on
hover only, not on whether the pointer moved this frame. In the fragment shader, around the lens centre:

1. a smooth magnifying bulge plus a small swirl, low frequency only (high frequency shimmers on fur);
2. sample the colour three times with the displacement scaled per channel (`1 + c, 1, 1 - c`, `c` from
   energy): the chromatic split, with no baseline so the object is clean at rest;
3. a thin-film hue that walks with luminance and displacement, a milky centre and a bright iridescent rim;
4. alpha is the maximum of the three samples, so fringes extend past the silhouette.

**Light fluid trail.** A small GPU simulation (`examples/lantern-tide/src/fluid.js`): a half-float velocity target
(160x90) and a dye target (320x180), both ping-pong. Each frame splat pointer position, velocity and a dye
amount scaled by pointer speed (up to 8 splats), advect velocity through itself with exponential decay, and
advect dye through the velocity with a half-life of about 1.1 s. Add turbulence as a bounded curl-noise warp of
the look-up point scaled by local speed; adding it to the velocity feeds back and blows up. Draw the dye as
a full-screen quad between the backdrop and the subject, and let the subject read the same textures so the
fur picks up the glow near the trail. A few faint ambient splats near the subject keep it from looking dead.

## Idle life

At rest the subject still moves: a slow float, a breathing scale, a body wave and tail sway in the shader, a
rim light that pulses with the breath, an eye glint, a dim mirrored reflection, a cold halo behind it and faint
mist. Reactions scale with pointer speed, not position.

## 4. Text glitch

For each hero text element add two aria-hidden copies (red and cyan, `mix-blend-mode: screen`) positioned over
the original. Per frame, a rate-limited amount rises with pointer speed while the pointer is near the element
and relaxes slowly; it sets the copies' opacity, an opposite horizontal offset, a CSS mask radius and a disc
centre at the pointer, and the `scale` of one SVG `feDisplacementMap` (fed by `feTurbulence`) that both copies
use. The original text stays readable.

## 5. Cursor ring with hold

The ring follows the pointer with a lerp (about 0.18 per frame). Its label ("Hold to interact") sits inside
the ring while the pointer is over the hero; a filled disc grows with the hold and an arc shows progress through `strokeDashoffset`.
The hold state machine is shared with the scenes (see `pointer-and-interaction.md`); here it also raises the
lens strength.

## 6. Particles in front

A few thousand additive point sprites drift toward the camera; pointer speed, not position, scales a tangential
swirl force inside a circle around the pointer, so a resting pointer leaves them still. Respawn particles that
leave the box. Draw them above the subject so they read as dust in the air.

## Verifying

Test with a scripted pointer at several speeds: the dye sum rises well above the resting baseline after a sweep outside the object and halves within about a
second; resting the pointer on the object changes lens, parallax and hover by under 0.006 per frame; the lens adds
hundreds of blue/green/magenta pixels near the cursor that a rest capture lacks (fur is orange); the
glitch amount is near zero at rest and high after a fast pass; the hold sets the label and the progress ring.
Save before and after screenshots at two viewport sizes.
