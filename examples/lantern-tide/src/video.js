// Scroll-scrubbed video. The clip is encoded with every frame a keyframe (`-g 1`) so a seek to any frame is one decode,
// and it is short and small. The page drives it from the smoothed scroll value: seek only when the target frame changes
// and never while a seek is pending, then tell the texture to upload.
import * as THREE from 'three';

// Frame index for progress u in 0..1.
export const frameIndexAt = (u, frames) => Math.min(frames - 1, Math.max(0, Math.round(u * (frames - 1))));

// Progress through the band [from, to] for master progress p, clamped to 0..1.
export const bandProgress = (p, from, to) => Math.min(1, Math.max(0, (p - from) / (to - from)));

// `onFrame(texture)` runs right after a frame has been drawn into the canvas (the caller uploads it there, outside the render pass).
export function createScrubVideo({ sources, frameRate, frames, preloadFrom, width, height }, { onFrame = () => {}, timer = () => {} } = {}) {
  const el = document.createElement('video');
  el.muted = true; el.playsInline = true; el.preload = 'auto'; el.loop = false;
  el.setAttribute('aria-hidden', 'true');
  // Each landed frame is copied into a canvas of the clip's size and uploaded from there: it uploads only when a seek has
  // landed, and a paused video element is not uploaded to WebGL directly (that came out black in Chrome).
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { alpha: false });
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
  const state = { ready: false, started: false, index: -1, wanted: -1, seeking: false, seeks: 0, uploads: 0 };

  const apply = () => {
    if (state.seeking || state.wanted === state.index || !state.ready) return;
    state.index = state.wanted; state.seeking = true; state.seeks += 1;
    el.currentTime = state.index / frameRate;
  };
  el.addEventListener('loadeddata', () => { state.ready = true; apply(); });
  el.addEventListener('seeked', () => {
    state.seeking = false;
    const t0 = performance.now();
    g.drawImage(el, 0, 0, width, height);
    const t1 = performance.now();
    texture.needsUpdate = true; state.uploads += 1;
    onFrame(texture);
    timer('video.draw', t1 - t0); timer('video.upload', performance.now() - t1);
    apply();
  });

  function start() {
    if (state.started) return;
    state.started = true;
    for (const [src, type] of sources) {
      const s = document.createElement('source'); s.src = src; s.type = type; el.appendChild(s);
    }
    el.load();
  }

  // Called every frame with u = progress through the band and p = master progress (to start loading early).
  function update(u, p) {
    if (p >= preloadFrom) start();
    state.wanted = frameIndexAt(u, frames);
    apply();
  }

  // Fetch the clip, decode the first frame and draw it into the canvas now, so the first seek inside the band does not pay
  // for the decoder start-up. Resolves after the first frame has landed.
  function warm() {
    start();
    if (state.uploads > 0) return Promise.resolve();
    const landed = new Promise((resolve) => el.addEventListener('seeked', resolve, { once: true }));
    state.wanted = frameIndexAt(0, frames);
    apply();
    return landed;
  }
  return { el, texture, state, update, warm, aspect: width / height };
}
