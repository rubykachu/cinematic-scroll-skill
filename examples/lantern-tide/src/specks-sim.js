// Speck field simulation (pure, no three.js): drift, curl-like noise, a pointer circle that stirs only while the
// pointer moves, and a keep-clear circle around the character. `project` maps a world position to NDC.
import { smoothstep as smooth } from './math.js';

export const SPECKS = {
  count: 2400,
  box: { x: 12, y: 8, z: 10 },        // world units, centred on the field origin
  drag: 0.97,                          // per 1/120 s
  noiseScale: 1.558, noiseAmp: 0.031, noiseTime: 0.8, noiseGain: 0.001,
  approach: 0.3,                       // units per second toward the camera
  maxSpeed: 0.02,
  pointerRadius: 0.1,                  // NDC, aspect corrected
  swirl: 1.2, push: 0.3, pushInner: 0.4,
  forceGain: 0.1,                      // scales the per-frame force so a resting pointer barely stirs
  restForce: 0.0005,                   // added to the pointer's NDC travel per frame
  repelRadius: 0.28, repelStrength: 1.5,
};

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// Cheap smooth 3D value noise in [-1, 1]; stands in for the simplex noise of the reference.
function hash(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295 * 2 - 1;
}
const fade = (t) => t * t * (3 - 2 * t);
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const c000 = hash(xi, yi, zi), c100 = hash(xi + 1, yi, zi), c010 = hash(xi, yi + 1, zi), c110 = hash(xi + 1, yi + 1, zi);
  const c001 = hash(xi, yi, zi + 1), c101 = hash(xi + 1, yi, zi + 1), c011 = hash(xi, yi + 1, zi + 1), c111 = hash(xi + 1, yi + 1, zi + 1);
  const x00 = c000 + (c100 - c000) * xf, x10 = c010 + (c110 - c010) * xf, x01 = c001 + (c101 - c001) * xf, x11 = c011 + (c111 - c011) * xf;
  const y0 = x00 + (x10 - x00) * yf, y1 = x01 + (x11 - x01) * yf;
  return y0 + (y1 - y0) * zf;
}

export function createSpecks({ count = SPECKS.count, seed = 11 } = {}) {
  const rand = rng(seed);
  const pos = new Float32Array(count * 3), vel = new Float32Array(count * 3), seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rand() - 0.5) * SPECKS.box.x;
    pos[i * 3 + 1] = (rand() - 0.5) * SPECKS.box.y;
    pos[i * 3 + 2] = (rand() - 0.5) * SPECKS.box.z;
    seeds[i] = rand();
  }
  const sim = { count, active: count, pos, vel, seeds, time: 0, stirred: 0, stirredCount: 0 };

  // frame: { dt, pointer: { x, y, delta }, aspect, project(x,y,z) -> array-like [nx, ny, w] (may be reused between calls), repel: { x, y } | null, speed }
  sim.step = (frame) => {
    const { dt, pointer, aspect, project, repel, speed = 1 } = frame;
    sim.time += dt;
    const f = dt * 60;                                       // 1 at 60 fps: every per-frame term below scales with it
    const dragK = Math.pow(SPECKS.drag, dt * 120);
    const force = (pointer.delta + SPECKS.restForce) * SPECKS.forceGain;   // delta: NDC travel this frame, 0 at rest
    let stir = 0, inside = 0;
    const halfZ = SPECKS.box.z / 2;
    for (let i = 0; i < sim.active; i++) {
      const k = i * 3;
      let x = pos[k], y = pos[k + 1], z = pos[k + 2];
      let vx = vel[k], vy = vel[k + 1], vz = vel[k + 2];
      x += vx * f; y += vy * f; z += vz * f;
      // curl-like noise force plus the constant approach toward the camera
      const nx = noise3(x * SPECKS.noiseScale, y * SPECKS.noiseScale, z * SPECKS.noiseScale + sim.time * SPECKS.noiseTime);
      const ny = noise3(y * SPECKS.noiseScale + 31.4, z * SPECKS.noiseScale, x * SPECKS.noiseScale + sim.time * SPECKS.noiseTime);
      const nz = noise3(z * SPECKS.noiseScale + 77.7, x * SPECKS.noiseScale, y * SPECKS.noiseScale + sim.time * SPECKS.noiseTime);
      const g = SPECKS.noiseAmp * SPECKS.noiseGain * (speed + 1) * 15.5;
      vx += nx * g * f; vy += ny * g * f; vz += nz * g * f;
      vz += SPECKS.approach * dt * speed * 0.02;
      vx *= dragK; vy *= dragK; vz *= dragK;
      const p = project(x, y, z);
      if (p[2] > 0) {
        const px = p[0] * aspect, py = p[1];
        const r = SPECKS.pointerRadius * aspect;
        const dx = pointer.x * aspect - px, dy = pointer.y - py;
        const d2 = dx * dx + dy * dy;
        if (d2 <= r * r) {
          const d = Math.sqrt(d2) || 1e-6;
          const fall = 1 - smooth(0, r, d);
          const swirlX = (-dy / d) * fall * SPECKS.swirl * force, swirlY = (dx / d) * fall * SPECKS.swirl * force;
          const pushK = (d - SPECKS.pushInner * r) * SPECKS.push * force;
          vx += (swirlX - (dx / d) * pushK) * f; vy += (swirlY - (dy / d) * pushK) * f;
          inside++; stir += Math.hypot(swirlX, swirlY);
        }
        if (repel) {
          const rr = SPECKS.repelRadius * aspect;
          const ex = repel.x * aspect - px, ey = repel.y - py, e2 = ex * ex + ey * ey;
          if (e2 <= rr * rr) {
            const d = Math.sqrt(e2) || 1e-6;
            const fall = 1 - smooth(0, rr, d);
            vx -= (ex / d) * fall * SPECKS.repelStrength * 0.002 * f; vy -= (ey / d) * fall * SPECKS.repelStrength * 0.002 * f;
          }
        }
      }
      const sp2 = vx * vx + vy * vy + vz * vz;
      if (sp2 > SPECKS.maxSpeed * SPECKS.maxSpeed) { const s = SPECKS.maxSpeed / Math.sqrt(sp2); vx *= s; vy *= s; vz *= s; }
      const outside = Math.abs(x) > SPECKS.box.x * 0.6 || Math.abs(y) > SPECKS.box.y * 0.6;   // drifted out of the field
      if (z > halfZ || z < -halfZ || outside) { z = z > halfZ ? z - SPECKS.box.z : z < -halfZ ? z + SPECKS.box.z : -halfZ + rand() * SPECKS.box.z * 0.2; vx = vy = vz = 0; x = (rand() - 0.5) * SPECKS.box.x; y = (rand() - 0.5) * SPECKS.box.y; }
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z; vel[k] = vx; vel[k + 1] = vy; vel[k + 2] = vz;
    }
    sim.stirred = stir;            // summed swirl force applied this frame (0 with a resting pointer inside radius ~ tiny)
    sim.stirredCount = inside;
    return sim;
  };
  return sim;
}

