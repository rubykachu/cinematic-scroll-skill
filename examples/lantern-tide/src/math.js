export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
// 0 -> 1 -> 0 across [a, b]; a pure function of x so it replays in reverse.
export const triangle = (a, b, x) => clamp(1 - Math.abs((2 * (x - a)) / (b - a) - 1));
// Frame-rate independent exponential approach: returns the new value after dt seconds.
export const damp = (current, target, tau, dt) => lerp(current, target, 1 - Math.exp(-dt / tau));
// Piecewise-linear lookup in [[x, y], ...] sorted by x.
export function keyframes(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1];
      const [x1, y1] = table[i];
      return lerp(y0, y1, (x - x0) / (x1 - x0));
    }
  }
  return table.at(-1)[1];
}
