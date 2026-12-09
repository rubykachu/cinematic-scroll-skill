# Camera paths and scene transitions

## Camera as a function of local progress

Two proven sources; both give `camera = f(u)` with no running clock:

1. **Path sampling.** Define a `THREE.CatmullRomCurve3` for position and one for the look-at target;
   per frame `curve.getPoint(u, out)` (`getPointAt` for equal arc-length speed).
2. **Baked glTF camera clip.** Author the move in a DCC tool, export the camera animation, then
   `mixer.setTime(u * clip.duration)` each frame (create the mixer once, never `play()` it). One of the
   reference sites ships one camera clip per scene plus a path curve for the longest scenes.

Easing comes from Lenis. If a little extra weight is wanted, damp the *rendered* value toward the
target (`z += (target - z) * 0.15`) — it converges to a pure function of `p` once scroll rests.

```js
const u = localU(scene, p);
curve.getPoint(u, camPos);
camera.position.copy(camPos);
camera.lookAt(look.getPoint(u, tmp));
camera.fov = baseFov + fovSwell(vs);  camera.updateProjectionMatrix();
camera.rotation.z = roll(vs, direction);   // small roll on fast scroll, scaled by signed velocity
```

## Layered key frames when full 3D is too heavy

The worked example parents the backdrop planes to the camera at a fixed distance and gives them depth
by scale (dolly zoom, compensated for FOV swell) and a partial offset from yaw and pitch, while the
particles live in world space; the dolly then separates the two layers. This keeps every backdrop
filling the view whatever the camera does.

Stack 3 to 5 textured planes at different depths (foreground haze, mid subject, back sky) in a three.js
scene. Move the camera along z by `u` and the planes separate with real parallax. A sea or sky plane
can use a small fragment shader reading `uProgress`, `uVelocity`, a flow texture and `uHold`.

## Scene cuts

Express every transition as a function of `p` so it plays backwards by itself.

| Cut | Recipe |
|---|---|
| Continuous | dolly continues; two backdrops cross-fade with weight `smoothstep(0.9, 1.0, u)` |
| Whiteout | white overlay opacity = triangle over `[a, b]`: `1 - abs(2 * (p - a) / (b - a) - 1)` clamped to 0..1; swap the visible scene exactly at the peak `(a + b) / 2` |
| Particle-burst mask | scene A dissolves into points over a short `p` window while scene B fades in from the same points; point positions are functions of `p` and a fixed seed |
| Slow tilt | pitch rotation by `lerp(0, angle, smoothstep(start, end, u))` while the backdrop cross-fades |

Observed on the reference sites: scene boundaries are cut by a full-screen white flash and by a golden
or particle burst; scrolling up from a later chapter shows the same bursts in reverse.

## Threshold one-shots

A flash can be reversible as a visual but its sound is a one-shot. Detect crossings of a threshold in
either direction, and fire once per crossing:

```js
function crossing(threshold, onCross) {
  let prev = null;
  return (p) => {
    if (prev !== null && (prev < threshold) !== (p < threshold)) onCross(p > prev ? 'down' : 'up');
    prev = p;
  };
}
```

Add a short refractory window (a few hundred ms) so pointer or touch jitter exactly at the threshold
cannot retrigger it.

## Swap at the peak

At the peak of the whiteout nothing else is visible, so toggle scene visibility there:
`sceneA.visible = p < peak; sceneB.visible = p >= peak`. Using `p` rather than a timer makes the swap
exact in both directions.

## Pitfalls

- Never start a `gsap` camera tween from a scroll callback: scrubbing backwards would need another
  tween to undo it.
- Keep all `p` boundaries in the scene config; the whiteout window, the burst window and the audio
  cues share them.
- Particle `Points` motion must come from `uProgress`, not `uTime`, if you want pixel-equal replays.
  A purely cosmetic twinkle may use time only if the design accepts non-identical frames.
