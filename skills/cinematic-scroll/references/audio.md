# Audio: gate, mix map, stems, SFX groups, hold set, menu

Browsers block audio until a user gesture, so nothing is created, fetched or played before the click on
the entry gate. The worked example builds one WebAudio graph from a JSON **mix map** and keeps every rule
(levels, which file belongs to which section, which SFX group reverbs) in that file or in a small pure
module that the unit tests import.

## Click-to-enter gate

A full-screen gate with one button. Its click handler, in one call:

1. create the `AudioContext` and `resume()` it; set `unlocked = true`;
2. fetch the mix map, decode the opening cue first and play it at once, then decode the rest in priority
   order (reverb impulse, stems, ambience, beds, then SFX);
3. start every loop at gain 0 and fade the music in over about 2 s;
4. `lenis.start()` and run the intro move.

Guard **every** play path with `unlocked`: hover ticks, scroll loops, threshold one-shots. Mouse move
and hover are live on the gate, so a hover tick is the usual leak. A test that hovers and moves on the
gate and then asserts an empty play log, no context and no audio request catches it.

## The mix map

One JSON file lists: tempo and bar length; the **sections** (page fifths) with a gain per music stem, a bed
file and an ambience level; SFX **groups** (files plus a one-line rule); one-shots; the hold set; the menu
filter; the reverb send. The engine reads it at runtime, so a designer can retune a mix without touching
code. Unit tests load the real file and check that every named file exists and every section defines every
stem.

## Buses

| Bus | Content |
|---|---|
| Music | looping stems that share one clock |
| Bed | one looping bed per section, only the current section audible |
| Ambience | looping sea, wind, bubbles, drone; levels per section |
| SFX | one-shots, hold loop, scroll whoosh loops |
| Reverb send | one convolver fed by the SFX groups the map lists |
| Master | **the only mute switch** |

Music and bed pass through one low-pass and gain stage, which the menu closes (below). Mute with the master
gain: persist the flag in `localStorage`, read it before building any node, and never mute per bus, because the
per-frame bus updates would undo it.

## Stems on one clock

All stems start from the same context time so they stay phase-locked. A section change only moves target gains
(`setTargetAtTime` with the map's crossfade time) and is **latched to the next bar line**, so music never
changes mid-bar. Record every section change with its bar position and assert in a test that each lands within
a small fraction of a bar of a whole number.

## Velocity-driven whoosh

Three always-running loops (low, slow, fast) are crossfaded by `k = clamp(vs / 60)`: the low loop fades out as
`k` rises, the slow loop is a bell peaking near `k = 0.35`, the fast loop rises with `k`; playback rate climbs
with `k` too. Gains and rate are set every frame with a short time constant (about 40 ms), so there is no
zipper noise. The same function gives the same sound scrolling up or down, because it uses `|vs|`.

## SFX groups

Each group is a list of files and a rule.

- Pick a random file that never repeats back to back (a small pool object: `next()`).
- Jitter the playback rate inside the map's range; tilt hover pitch up with pointer speed (about five semitones
  at full speed).
- A **sparkle** group plays one note per fixed scroll distance (240 px); the note index follows scroll speed, so
  fast scrolling climbs the scale and the direction mirrors it.
- Character reactions (a jump of the pointer of more than 0.35 NDC within 200 ms) are rate-limited to 1.2 s;
  calm idle sounds come every 6 to 11 s at low gain.
- A hover chime plays once when the pointer enters the hero subject, rate-limited to 0.7 s.
- One-shots may **duck** the ambience: a short hold, then a release back to full.

## Hold set

Three files: `in` plays once when the hold passes its threshold (150 ms), `loop` runs while held with a gain of
`0.4 * progress^1.5`, `out` plays on release while the loop fades over 150 ms. The same functions serve both
the hero hold and the scene hold. Stems may also gain a boost from hold progress (a per-stem `from + slope * progress`).

## Menu low-pass

When the menu opens, the music/bed stage ramps to a 300 Hz low-pass at half gain over 500 ms. While it is open,
cursor speed (px/s) sweeps the cutoff exponentially between two ends (100 Hz at 100 px/s up to 3 kHz at 2000 px/s);
after 500 ms without movement it returns to 300 Hz. Closing restores 18 kHz and full gain over 500 ms. Keep the
mapping in a pure function and test it for monotonicity.

## Threshold cues

Whiteout and similar cuts play a one-shot when `p` crosses the threshold in either direction, debounced
(see `camera-and-scenes.md`).

## Formats and sourcing

Opus (`.opus`) is small and decodes everywhere modern; keep an MP3 or AAC fallback if old Safari matters.
Do not use the reference sites' audio. Original synthesis (numpy + ffmpeg: stacked partials with exponential
decay for bells, filtered noise for whooshes, a sweep for charging) is the default. Externally sourced sounds
are allowed when the license permits reuse without restriction (CC0 or equivalent): read the license on the
source page before downloading, normalise and trim the file, and record source URL, author, license and the
changes made in a `CREDITS.md` next to the assets. Sites that block scripted downloads or require a login to
fetch are skipped rather than worked around.

## Verifying without ears

Tap an `AnalyserNode` between the master and the destination and read RMS of `getFloatTimeDomainData`. Because
the node sits after the master mute, "muted" is RMS below a tiny epsilon even while a fast scroll rewrites loop
gains every frame.

Expose a debug object with `unlocked`, mute state, the master gain, each stem's target gain, the whoosh gains
and rate, the current section, the menu cutoff and gain, and a log of every play and section change. Tests
assert on these, not on speakers. Record a walkthrough (idle, hover, slow and fast scroll, hold, menu) and store
the per-section RMS: it shows whether the sections really differ in loudness. Loudness varies by a dB or two
between runs on a loaded machine, so assert ranges, not exact values.
