# Evidence behind the techniques

Method: hands-on study of immersive production sites in a real Chrome session (1512 x 798) with real wheel, click
and hover input, then inspection of the resource list, bundle strings and per-frame scroll samples. No login, form or
purchase; no site asset or code was copied. Only the techniques are recorded, in generic terms.

## Shared architecture seen across the studied sites

Lenis for scroll, three.js (one build included a `WebGPURenderer` path chosen by a `navigator.gpu` check), Howler for
audio, GSAP with ScrollTrigger, and `.opus` audio, `.glb` models, `.ktx2` textures.

| | Site type A | Site type B |
|---|---|---|
| Scroll | Lenis; per-frame samples show exponential decay | Lenis `lerp: 0.1`; stopped during the intro |
| 3D | three.js in a worker via OffscreenCanvas; WebGPU path | three.js; baked camera clips per scene and path curves |
| Entry | black gate "Begin experience / better with speakers on" | "Click to start" pill following the cursor |
| Hold | "Hold to interact" ring; threshold 150 ms, extended window 4 s | none (pointer drives a fluid layer) |
| Audio | start SFX, hover/menu SFX, music per section, convolution impulse response | start, whoosh loops, ambience per scene, 3 music parts |
| Cuts | scrolling zooms through scenes | white flash and burst masks; reversing scroll replays them |

## Measured

- Wheel burst on type A: `scrollY` 2618 to 2766 with about 98% done in 400 ms; the way back returns to 2619, so
  state is a function of scroll position.
- On type B, scrolling up from chapter 04 shows chapters 03 and 02 in reverse.
- A 150 ms press already triggered the interactive state on type A.

## Read from code, not performed

- The long hold sequence (ring progress, extended window, in/out sounds debounced; below 0.35 progress the main layer
  is skipped; below 0.2 only the short "out" variant).
- On touch devices the hold is skipped and a tap toggles the state.

## Inferred, not verified

- Whoosh loop gain or rate following scroll speed (names and loop flags only).
- Music crossfade by scene trigger.
- Fur and shell rendering technique (inferred from texture names).
- The three.js revision of type B.
- Audio was not heard; evidence is network traffic and bundle strings.
