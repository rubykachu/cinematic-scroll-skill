import { lerp, clamp } from './math.js';

export const pointer = {
  x: innerWidth / 2, y: innerHeight / 2, nx: 0, ny: 0, vx: 0, vy: 0,
  type: 'mouse', speed: 0, speed01: 0, travel: 0, moved: false, ndcDelta: 0, ringX: innerWidth / 2, ringY: innerHeight / 2, hasMoved: false,
  hoverCapable: matchMedia('(hover: hover)').matches,
};

// Low-resolution flow texture: decaying pointer velocity, read by the backdrop shader.
export const FLOW = { size: 128, decay: 0.985, radius: 0.12, rest: 0.0039 };   // rest: below this speed (0.5 / 127) a cell still reads 128 in the byte texture
// `active`: some cell still moves, so the texture is rewritten; `dirty`: it changed this frame and must be uploaded.
export const flow = { data: new Uint8Array(FLOW.size * FLOW.size * 4), vel: new Float32Array(FLOW.size * FLOW.size * 2), active: false, dirty: true };
for (let i = 0; i < flow.data.length; i += 4) { flow.data[i] = 128; flow.data[i + 1] = 128; flow.data[i + 3] = 255; }

export function initPointer() {
  addEventListener('pointermove', (e) => {
    pointer.type = e.pointerType;
    pointer.vx += e.clientX - pointer.x;
    pointer.vy += e.clientY - pointer.y;
    pointer.x = e.clientX; pointer.y = e.clientY;
    pointer.nx = (e.clientX / innerWidth) * 2 - 1;
    pointer.ny = (e.clientY / innerHeight) * 2 - 1;
    pointer.hasMoved = true;
  }, { passive: true });
  if (pointer.hoverCapable) document.body.classList.add('hover-capable');
}

// Called once per frame; consumes the accumulated pointer delta.
// One pass over the flow field: decay, optional stamp of a pointer velocity at (cx, cy) in cells, byte conversion. Returns
// the largest remaining speed. Kept apart from `updateFlow` so the warm-up can run exactly the loops a pointer move runs.
function stepFlow(stamp, cx, cy, nvx, nvy) {
  const { size, decay, radius } = FLOW;
  const vel = flow.vel;
  let peak = 0;
  for (let i = 0; i < vel.length; i++) { const v = (vel[i] *= decay); const a = v < 0 ? -v : v; if (a > peak) peak = a; }
  if (stamp) {
    const r = radius * size;
    for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(size, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(size, Math.ceil(cx + r)); x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d >= 1) continue;
        const w = (1 - d) * (1 - d);
        const k = (y * size + x) * 2;
        vel[k] = clamp(vel[k] + nvx * w, -1, 1);
        vel[k + 1] = clamp(vel[k + 1] + nvy * w, -1, 1);
      }
    }
  }
  const d = flow.data;
  for (let i = 0, j = 0; i < d.length; i += 4, j += 2) {
    d[i] = Math.round(128 + vel[j] * 127);
    d[i + 1] = Math.round(128 + vel[j + 1] * 127);
  }
  return peak;
}

// Runs the stamp and settle loops a few dozen times so the engine has compiled them before the first pointer move, then
// restores the field to rest. Without it the first moves run the loops in the interpreter (about 100 ms for the first call).
export function warmFlow() {
  for (let i = 0; i < 40; i++) stepFlow(true, 40 + i, 60, 0.5, -0.5);
  flow.vel.fill(0);
  stepFlow(false);
  flow.active = false; flow.dirty = true;
}

export function updateFlow() {
  const { size, rest } = FLOW;
  const stamping = pointer.hoverCapable && (pointer.vx || pointer.vy);
  flow.dirty = false;
  // A still pointer with a settled field costs nothing: no decay pass, no byte conversion, no texture upload.
  if (flow.active || stamping) {
    const cx = (pointer.x / innerWidth) * size, cy = (1 - pointer.y / innerHeight) * size;
    const peak = stepFlow(!!stamping, cx, cy, clamp(pointer.vx / 40, -1, 1), clamp(-pointer.vy / 40, -1, 1));
    flow.active = !!stamping || peak > rest;
    flow.dirty = true;
  }
  const frameDist = Math.hypot(pointer.vx, pointer.vy);
  pointer.speed = lerp(pointer.speed, frameDist, 0.2);       // px per frame, smoothed
  pointer.speed01 = clamp(pointer.speed / 40);
  pointer.travel += frameDist;
  pointer.moved = frameDist > 0.5;
  pointer.ndcDelta = Math.hypot((pointer.vx / innerWidth) * 2, (pointer.vy / innerHeight) * 2);
  pointer.vx = 0; pointer.vy = 0;
}

export function followRing(el) {
  pointer.ringX = lerp(pointer.ringX, pointer.x, 0.18);
  pointer.ringY = lerp(pointer.ringY, pointer.y, 0.18);
  el.style.transform = `translate(${pointer.ringX.toFixed(2)}px, ${pointer.ringY.toFixed(2)}px)`;
}
