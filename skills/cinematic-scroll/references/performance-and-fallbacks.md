# Performance, reduced motion, touch, fallbacks

## Rendering budget

- Cap pixel ratio: `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`; lower on weak GPUs.
- One render loop on `gsap.ticker`; pause it when the tab is hidden or when the canvas is off screen.
- Reuse vectors and uniforms; avoid allocation per frame.
- Dispose textures, geometries and materials of scenes the user left far behind.

## Off the main thread

Both sites render in or load heavy data off the main thread: `OffscreenCanvas` transferred to a worker
(one site), video decoding in a worker, and KTX2 transcoding in worker threads. Scroll and pointer
input stay on the main thread and are forwarded by `postMessage` as `{ p, vs, pointer }` per frame. Worth
it when a scene costs several milliseconds per frame; for small scenes keep it simple on the main thread.

## GPU tiers and API

- Measure with a GPU benchmark library (the sites fetch `detect-gpu` benchmark data) and choose
  quality: resolution scale, particle count, post effects.
- WebGPU only behind `'gpu' in navigator` and a successful `requestAdapter()`; otherwise WebGL.
  Keep one code path for the effect logic and swap only the renderer.

## Reduced motion

`matchMedia('(prefers-reduced-motion: reduce)')`: do not create Lenis (native scroll); replace camera
moves with 300 ms cross-fades between scene key frames; halve particles; replace the whiteout with a
200 ms fade; drop FOV swell and chromatic offset; keep sound off until the gate click as usual.

## Touch

- No hover and no long press: tap to toggle states; keep tap targets at least 44 px.
- `syncTouch: false` so native momentum scroll remains.
- Skip pointer-driven flow and parallax.

## No WebGL

Detect context creation failure and show the key-frame images as stacked sections with CSS parallax
and `IntersectionObserver` fades. The story text and chapter labels must remain readable.

## Accessibility

- The gate button is a real `<button>`; the canvas is `aria-hidden`; story text lives in the DOM.
- Mute toggle is a button with `aria-pressed`.
- Respect the reduced-motion path above; never rely on audio alone to carry information.

## Frame budget: what to measure and what was found

Measure in a real, headed browser at the user's likely setup (retina, device pixel ratio 2, a 1918 x 1012 viewport); a
headless software renderer says nothing about GPU cost. Bisect with switches (`?off=fluid,fox,glitch,text,backdrop,points`
in the demo) and read frame time, CPU time per tick, draw calls and triangles (`__story.perf`).

Found in the demo: the lag was not WebGL (about 10 draws, 0.5 to 1.5 ms of JS per frame) but the DOM text-glitch layers. Rules
that fixed it, in order of effect:
1. A text clone that inherits a blurred `text-shadow` repaints the blur every frame: set `text-shadow: none` on the clones
   with a selector that outranks the original's.
2. Layers that are idle are `display: none`; only active ones are in the render tree and only they pay for the SVG filter.
3. Measure rectangles on resize, not per frame; write a style only when its string changed.
4. Spread letters with `transform: scaleX`, never `letter-spacing` (layout every frame).
5. Throttle text scrambles to about 20 Hz.

Result (Apple M4, DPR 2, 1918 x 1012): hero idle 94 to 120 fps, pointer sweep 25-38 to 120, run idle 52-60 to 120, charged
hold 18-19 to 120 (the display cap).

**Adaptive resolution** (`quality` in `tuning.js`, `createGovernor` in `perf.js`): lowers the device pixel ratio by `step`
when frames are slow for `lowerAfterSeconds` and raises it after `raiseAfterSeconds` of calm; band `minRatio` to `maxRatio`,
so a slow GPU drops pixels, not frames. The band must be relative to the screen's refresh interval, never fixed
milliseconds: on a v-synced screen every frame interval is a whole multiple of the refresh interval (16.7 ms at 60 Hz,
8.3 ms at 120 Hz), so a fixed "calm below 14 ms" threshold is never met at 60 Hz and the ratio only ever goes down. The
governor measures the refresh interval (25th percentile of the first `calibrateFrames` frame intervals once assets are
loaded), then slow = above `slowFactor` x refresh and calm = below `fastFactor` x refresh. Frames over `ignoreAboveMs` (tab
switch, one-off stall) are not counted, and nothing runs before the assets are loaded. Ranges: `slowFactor` 1.4 to 2.2,
`fastFactor` 1.05 to 1.3 (always above 1, and at least 0.3 below `slowFactor`), `calibrateFrames` 20 to 60, `step` 0.25
to 0.5. Verify with fake v-synced frames at 60, 90, 120 and 144 Hz: full resolution stays, a load lowers it to the floor,
and calm brings it back to the maximum at every refresh rate.
