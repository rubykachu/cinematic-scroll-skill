# Lantern Tide

A five-scene scroll and camera story (gate, drift, storm, lantern field, dawn) that exercises every
behaviour of the `cinematic-scroll` skill: fast and slow scroll in both directions, exactly reversible
scrubbed effects, click, long press, mouse move, hover, camera transitions, drawn-in-code imagery and sound.

## Run

```bash
npm ci
npm run dev                          # http://localhost:5173
# or
npm run build && npm run preview     # http://localhost:4173
```

Click "Begin" first: audio and scrolling stay locked until that click. Scroll with the wheel or trackpad,
move the pointer, hover the buttons, and press and hold anywhere in the lantern field scene (about 70%
down the page) to ignite the lanterns. Dawn offers a menu and a replay link.

## Test

Node unit tests: `node --test tests/*.test.mjs`.
Browser tests need Python 3 with `playwright` and a Chromium; they build and serve the demo themselves:

```bash
python3 -m unittest discover -s tests -v
```

`window.__story` exposes read-only state (progress, speed, FOV, hold, audio log, cue counters) for tests.

## Layout

| Path | Holds |
|---|---|
| `src/story.js` | one config: scene ranges, thresholds, sound sections, camera paths |
| `src/tuning.js` | every tuning knob and the layout presets (`?preset=`) |
| `src/scroll.js` | Lenis scroll spine, progress `p`, smoothed speed |
| `src/scene3d.js` | three.js stage: camera, backdrops, particles, burst |
| `src/hold.js` | hold-to-ignite state machine |
| `src/pointer.js`, `src/ui.js` | pointer, flow texture, hover, click, menu, headlines |
| `src/audio.js`, `src/audio-core.js` | WebAudio engine driven by `public/audio-v2/mix-map.json` and its pure rules |
| `src/hero.js`, `src/creatures/fox.js`, `src/character.js`, `src/specks-sim.js` | hero section: subject billboard with pointer refraction, gaze rig, speck field |
| `tools/make_fox_layers.py` | cuts a generated subject out of its background and writes the depth map (needs numpy, Pillow, scipy) |
| `src/procedural-art.js` | backdrops and the hero subject drawn on canvases; swap for your own pictures via `url`/`colorUrl` |
| `public/` | Opus sounds and the mix map; credits in `public/CREDITS.md` |
| `tests/` | behaviour tests and harness |

## Bring your own pictures and video

- Backdrops: give an entry in `BACKDROPS` (`src/story.js`) a `url` instead of `art`.
- Hero subject: set `subject.colorUrl` (cut-out RGBA) and `subject.depthUrl` in `src/tuning.js`; `tools/make_fox_layers.py` makes both from one photo.
- Scroll-scrubbed clip: put the file under `public/video/`, list it in `video.sources` and set `video.enabled: true` (`src/tuning.js`).
