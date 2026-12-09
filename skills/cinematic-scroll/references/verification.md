# Verifying a creative site with a real browser

A pass of "it builds" proves nothing here. Drive a real Chromium with real wheel and pointer input,
read a debug object the page exposes, and take screenshots.

## Expose state

Publish a read-only object, for example `window.__story`: `p`, `vs`, `fov`, speed class, loop volume and
rate, hold value and phase, ring offset, audio `unlocked` and a play log, whiteout opacity and a counter
of threshold crossings, `scrollY`. It is part of the real code path; do not add test-only branches that
change rendering.

## Tests to write

| Check | Method |
|---|---|
| Exact scrub | wheel down to a first `p`, wait until settled, screenshot A; wheel further down, then back up to the same `scrollY`; settle; screenshot B; compare pixels (difference under 1%) and `scrollY` within 2 px. Park the pointer in the same place for both. |
| Fast vs slow | a few wheel ticks versus many; sample `vs`, FOV, loop volume and loop rate every frame; assert that the *applied* values differ (volume ratio, FOV only in the fast case). Print tick size and spacing in the output. |
| Hold | `pointerdown`, wait 100 ms, `pointerup`: no state change. Hold 1.6 s: ignite count is 1. Hold 0.8 s then release: ring offset increases again and no ignite. |
| Audio gate | start with empty storage, hover and move on the gate, assert the play log is empty and no context is running; click; assert sounds start. Mute toggle: assert the master gain is 0 and the meter reads silence while loops keep updating. |
| Threshold one-shots | wheel across a threshold up and down; assert exactly one cue per crossing and none when resting on it. |
| Network | record every request URL; assert every one is same-origin. |

## Waiting correctly

Wait for a **settle condition**, never a fixed sleep: `scrollY` unchanged for N frames and `vs` below a
small epsilon and the damped camera value within epsilon of its target. Express it as a helper that
polls the debug object with `requestAnimationFrame`.

## Tooling

A headless Chromium shell from the Playwright cache works when Playwright's own download is missing
or from another version: pass `executable_path` to `launch`. The worked example's `harness.py` falls
back to it automatically.

- Playwright (Python or Node) with Chromium. WebGL works in headless Chromium through software GL;
  add `--use-gl=angle --use-angle=swiftshader --ignore-gpu-blocklist` if the context fails. Autoplay
  restrictions may not be enforced in headless runs, so guarantee silence in code and test the log.
- `page.mouse.wheel(0, dy)` produces the same wheel events Lenis listens to. Space ticks by a fixed
  delay and report it.
- `page.mouse.down()` / `up()` with `page.wait_for_timeout` gives any hold length.
- Pixel diff: Pillow `ImageChops.difference` or `pixelmatch`; ignore animated elements (cursor ring)
  or hide them for the comparison via a CSS class that the page already supports.

## Evidence

Store test output, a screenshot per scene and a short screen recording (Playwright `record_video_dir`,
convert with ffmpeg) in an evidence folder next to the project. Name files after the behaviour they
show. State in the report what was *not* verified (for example actual audible output).
