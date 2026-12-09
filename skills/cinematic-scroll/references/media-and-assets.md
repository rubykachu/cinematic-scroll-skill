# Imagery, video and asset budgets

## Key frames

- One generated or illustrated key frame per scene (16:9, for example 1376 x 768), covering the
  viewport with cover scaling. Compose with generous negative space so type reads.
- Layer for depth: split subject, midground and haze or place the same image on two planes with
  different scale. The camera dolly then reads as 3D.
- Keep one warm accent per scene against a dark base, and reuse a palette table for CSS and shaders.
- Generate originals; never reuse a site's images. Record the generator and prompt in the project docs.

## Textures

- Use KTX2 / Basis (`KTX2Loader`, transcoder files served locally) for large images and texture
  arrays; both reference sites ship `.ktx2` including one texture array for all scenes. A PNG or WebP is
  fine for a small demo.
- Set `colorSpace = THREE.SRGBColorSpace` on colour textures; cap `anisotropy` at 4 to 8.
- MSDF fonts are used by one reference site for 3D text; plain DOM text is simpler and sharper for
  most stories.

## Models and cameras

`.glb` per scene, plus a camera-only `.glb` carrying the baked camera animation, plus curve files for
long moves. Draco / Meshopt compress geometry. Load the next scene while the current one plays.

## Video

- Heavy decode off the main thread: one reference site decodes its show-reel in a worker.
- Scroll-synchronised video seeks `video.currentTime = u * video.duration`. Seeking is smooth only if
  the file has dense keyframes (encode with `-g 1` or very short GOPs) and is short and low-res; if
  not, reproduce the motion procedurally from `p` and use the clip as a timing reference only.
- Autoplaying background video must be `muted playsinline`.
- Do not seek on every frame faster than the decoder can answer: skip a seek while `video.seeking`.

## Sprites and particles

- `Points` with a small soft-circle texture for lanterns, stars or dust; instanced quads when each
  needs rotation. Smoke, fur or fluid-looking effects use sprite textures and noise in a shader.
- Particle positions come from a seeded random generator and `uProgress`; streak length from the
  velocity uniform.

## Budgets

| Item | Budget |
|---|---|
| First paint before the gate click | gate only; under about 300 kB |
| Each scene key frame | under about 500 kB compressed (WebP or KTX2; the worked example ships 0.8 to 1.4 MB PNGs and loads all four up front, which a production page should not) |
| Each SFX | under about 30 kB, music loops under about 400 kB |
| Draw calls | under about 100 |

## Sourcing sounds and music

Synthesise (stacked partials, filtered noise, sweeps) and encode to Opus with ffmpeg
(`ffmpeg -i in.wav -c:a libopus -b:a 64k out.opus`). Loops: make the length an integer number of beats
and test the seam in a browser.
