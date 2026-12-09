# Hero layout presets

A hero layout is a preset, not a rule. Pick by what the first screen has to say, then change values in
`examples/lantern-tide/src/tuning.js` (`PRESETS`, or `?preset=name`). The behaviours (gaze, lens, smoke, hold) stay the same;
only how much room the subject takes, how far it turns and how strong the ambient effects are change.

| Preset | Use when | Key values |
|---|---|---|
| `frontal` (demo) | One striking subject, a short headline, the subject should feel like it notices you. Highest gaze amplitude. | `gaze.amplitude 1`, `frame.widthOfView 0.74`, `lens.radius 0.095`, `gaze.tilt.yaw 0.2` |
| `tilted` | A long headline or copy takes half the screen and the subject sits to one side. Turning must stay small or it fights the text. | `gaze.amplitude 0.45`, `frame.widthOfView 0.52`, `frame.offsetY 0.12`, `gaze.tilt.yaw 0.1`, `run.anchor.x 0.18` |
| `wide` | A small subject inside an environment (landscape, ocean, street). The scene moves more than the subject. | `gaze.amplitude 0.3`, `frame.widthOfView 0.34`, `frame.floatAmp.x 0.02`, `lens.radius 0.12`, `smoke.dyePerSpeed 0.3` |

Choosing values, in order:
1. Set `frame.widthOfView` and `frame.offsetY` so the subject and the headline do not overlap.
2. Set `gaze.amplitude` to match how much of the screen the subject takes: the smaller the subject, the smaller the turn.
3. Scale `lens.radius` with the subject so the lens covers the same fraction of the body.
4. Raise ambient motion (`frame.floatAmp`, smoke density) as the subject shrinks, so the stage still feels alive.
5. Set the subject's own `subject.colorUrl`, `depthUrl`, `aspect` and `eye` for a different animal or object; no code changes.

A different subject is proven the same way as a different layout: build the cut-out and depth map with
`examples/lantern-tide/tools/make_fox_layers.py` on the new image, point `subject` at them, pick a preset, and run the same tests.

Worked proof of a different subject: `?preset=fish` is the `tilted` layout with a mandarin-fish picture. The layers come from
`examples/lantern-tide/tools/make_fox_layers.py fish-leap --mirror --key=18` (mirror so the head is on the left, a lower key so dark fins
survive), and the preset sets only `subject.colorUrl`, `depthUrl` and `eye`. Same code, same tests, a different animal.
