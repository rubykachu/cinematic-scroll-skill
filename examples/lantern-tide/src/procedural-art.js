// Pictures drawn in code, so the demo ships no image files and never waits on one. Backdrops and the hero subject are
// canvases built once at start; the rest of the code treats them like loaded pictures. To use your own pictures instead, give
// a backdrop a `url` (story.js) and the subject a `colorUrl` and `depthUrl` (tuning.js).

export const ART_W = 1376, ART_H = 768;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const canvas = (w = ART_W, h = ART_H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const glow = (x, px, py, r, rgb, a) => {
  const g = x.createRadialGradient(px, py, 0, px, py, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
};
const sky = (x, stops) => {
  const g = x.createLinearGradient(0, 0, 0, ART_H);
  stops.forEach(([t, c]) => g.addColorStop(t, c));
  x.fillStyle = g; x.fillRect(0, 0, ART_W, ART_H);
};
const lanterns = (x, rand, n, y0, y1, size, alpha) => {
  for (let i = 0; i < n; i++) glow(x, rand() * ART_W, y0 + rand() * (y1 - y0), size * (0.5 + rand()), '255,176,80', alpha * (0.4 + rand() * 0.6));
};

const BACKDROP_PAINTERS = {
  'gate-sea': (x, rand) => {
    sky(x, [[0, '#050b1c'], [0.55, '#0c2a3d'], [0.62, '#134557'], [1, '#04121d']]);
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.6})`; x.fillRect(rand() * ART_W, rand() * ART_H * 0.55, 1.5, 1.5); }
    glow(x, ART_W * 0.5, ART_H * 0.6, 420, '63,208,192', 0.35);
    lanterns(x, rand, 14, ART_H * 0.62, ART_H * 0.95, 34, 0.9);
  },
  'storm-sea': (x, rand) => {
    sky(x, [[0, '#0a0d16'], [0.5, '#1d2736'], [0.58, '#0f1a26'], [1, '#05080e']]);
    for (let i = 0; i < 38; i++) { x.strokeStyle = `rgba(150,180,200,${0.04 + rand() * 0.1})`; x.lineWidth = 1 + rand() * 2; x.beginPath(); const y = ART_H * (0.58 + rand() * 0.4), x0 = rand() * ART_W; x.moveTo(x0, y); x.quadraticCurveTo(x0 + 120, y - 18, x0 + 260, y); x.stroke(); }
    glow(x, ART_W * 0.7, ART_H * 0.25, 360, '120,150,190', 0.25);
  },
  field: (x, rand) => {
    sky(x, [[0, '#0b0820'], [0.6, '#241437'], [1, '#07040f']]);
    lanterns(x, rand, 90, ART_H * 0.15, ART_H * 0.95, 26, 0.85);
    lanterns(x, rand, 30, ART_H * 0.3, ART_H * 0.9, 60, 0.35);
  },
  dawn: (x, rand) => {
    sky(x, [[0, '#2a2347'], [0.55, '#c26a5a'], [0.75, '#f5b36e'], [1, '#2b1d2e']]);
    glow(x, ART_W * 0.5, ART_H * 0.72, 520, '255,226,170', 0.7);
    for (let i = 0; i < 24; i++) glow(x, rand() * ART_W, ART_H * (0.2 + rand() * 0.5), 22, '255,214,160', 0.35);
  },
};

export function paintBackdrop(id) {
  const c = canvas(), x = c.getContext('2d');
  BACKDROP_PAINTERS[id](x, rng(id.length * 977 + id.charCodeAt(0)));
  return c;
}

// Hero subjects: a silhouette with its head on the left, drawn at the size and eye position the tuning block expects.
const SUBJECT_PAINTERS = {
  fox: (x) => {
    const W = ART_W, H = ART_H, P = (u, v) => [u * W, v * H];
    const fill = x.createLinearGradient(0, H * 0.4, 0, H * 0.8);
    fill.addColorStop(0, '#f08a3c'); fill.addColorStop(1, '#a8431a');
    x.fillStyle = fill; x.strokeStyle = fill; x.lineCap = 'round';
    x.beginPath(); x.ellipse(...P(0.5, 0.56), W * 0.24, H * 0.115, -0.1, 0, Math.PI * 2); x.fill();            // body
    x.beginPath(); x.arc(...P(0.215, 0.6), H * 0.085, 0, Math.PI * 2); x.fill();                                // head
    x.beginPath(); x.moveTo(...P(0.17, 0.57)); x.lineTo(...P(0.1, 0.65)); x.lineTo(...P(0.18, 0.67)); x.fill(); // snout
    for (const [a, b, c] of [[0.185, 0.54, 0.2], [0.225, 0.545, 0.255]]) { x.beginPath(); x.moveTo(...P(a, b)); x.lineTo(...P(c, 0.44)); x.lineTo(...P(a + 0.07, b + 0.01)); x.fill(); }   // ears
    x.lineWidth = W * 0.022;
    for (const [x0, y0, x1, y1] of [[0.34, 0.62, 0.26, 0.79], [0.3, 0.64, 0.21, 0.73], [0.65, 0.62, 0.74, 0.79], [0.7, 0.6, 0.8, 0.72]]) { x.beginPath(); x.moveTo(...P(x0, y0)); x.lineTo(...P(x1, y1)); x.stroke(); }  // legs
    x.lineWidth = W * 0.05;
    x.beginPath(); x.moveTo(...P(0.72, 0.54)); x.bezierCurveTo(...P(0.82, 0.5), ...P(0.88, 0.44), ...P(0.94, 0.36)); x.stroke();   // tail
    x.fillStyle = '#fff1dc'; x.beginPath(); x.arc(...P(0.94, 0.36), W * 0.026, 0, Math.PI * 2); x.fill();                             // tail tip
    x.fillStyle = '#1a0d08'; x.beginPath(); x.arc(...P(0.195, 0.622), W * 0.005, 0, Math.PI * 2); x.fill();                            // eye
  },
  fish: (x) => {
    const W = ART_W, H = ART_H, P = (u, v) => [u * W, v * H];
    const fill = x.createLinearGradient(0, H * 0.45, 0, H * 0.8);
    fill.addColorStop(0, '#5fe6d4'); fill.addColorStop(1, '#16506a');
    x.fillStyle = fill;
    x.beginPath(); x.ellipse(...P(0.45, 0.62), W * 0.32, H * 0.13, -0.1, 0, Math.PI * 2); x.fill();                                    // body
    for (const pts of [[[0.74, 0.6], [0.94, 0.42], [0.92, 0.78]], [[0.4, 0.5], [0.52, 0.36], [0.62, 0.52]], [[0.36, 0.7], [0.3, 0.84], [0.46, 0.74]]]) {   // tail, dorsal, pectoral fins
      x.beginPath(); x.moveTo(...P(...pts[0])); x.lineTo(...P(...pts[1])); x.lineTo(...P(...pts[2])); x.fill();
    }
    x.fillStyle = '#06161f'; x.beginPath(); x.arc(...P(0.262, 0.672), W * 0.006, 0, Math.PI * 2); x.fill();                             // eye
  },
};

// Colour (RGBA cut-out) and depth (bright = near the camera: the head side, softened) for the named subject.
export function paintSubject(name) {
  const color = canvas(), cx = color.getContext('2d');
  SUBJECT_PAINTERS[name](cx);
  const depth = canvas(), dx = depth.getContext('2d');
  dx.fillStyle = '#000'; dx.fillRect(0, 0, ART_W, ART_H);
  const shade = canvas(), sx = shade.getContext('2d');
  sx.drawImage(color, 0, 0);
  sx.globalCompositeOperation = 'source-in';
  const g = sx.createLinearGradient(0, 0, ART_W, 0);
  g.addColorStop(0, '#fff'); g.addColorStop(1, '#666');
  sx.fillStyle = g; sx.fillRect(0, 0, ART_W, ART_H);
  if ('filter' in dx) dx.filter = 'blur(10px)';
  dx.drawImage(shade, 0, 0);
  return { color, depth };
}
