// Table geometry, ball data and small maths helpers.
// Planning happens top-down in inches: x along the long rail (0..L),
// y along the short rail (0..W), origin at the top-left cushion nose.

export const R = 1.125;            // ball radius (2.25" ball)
export const CUSHION = 1.9;         // cloth-covered cushion width beyond the playing surface

export const TABLE_SIZES = {
  7: { L: 78, W: 39 },
  8: { L: 88, W: 44 },
  9: { L: 100, W: 50 },
};

// Display colours for ball numbers (CSS hex). 9-15 reuse 1-7 as stripes.
export const BALL_HEX = {
  0: '#f6f3ea', 1: '#f5c400', 2: '#1f4fd1', 3: '#d42a22', 4: '#6b2a8f',
  5: '#ff7a12', 6: '#138a43', 7: '#7a1f1f', 8: '#151515',
};
for (let n = 9; n <= 15; n++) BALL_HEX[n] = BALL_HEX[n - 8];

export const COLOR_NAMES = { 1: 'yellow', 2: 'blue', 3: 'red', 4: 'purple', 5: 'orange', 6: 'green', 7: 'maroon', 8: 'black' };

export const isStripe = n => n >= 9 && n <= 15;
export const isSolid = n => n >= 1 && n <= 7;
export const ballName = n => (n === 0 ? 'cue ball' : `${n}-ball`);

export function pockets(L, W) {
  const s = Math.SQRT1_2;
  return [
    { id: 'tl', name: 'top-left corner', x: 0, y: 0, kind: 'corner', nx: s, ny: s },
    { id: 'ts', name: 'top side', x: L / 2, y: -0.4, kind: 'side', nx: 0, ny: 1 },
    { id: 'tr', name: 'top-right corner', x: L, y: 0, kind: 'corner', nx: -s, ny: s },
    { id: 'bl', name: 'bottom-left corner', x: 0, y: W, kind: 'corner', nx: s, ny: -s },
    { id: 'bs', name: 'bottom side', x: L / 2, y: W + 0.4, kind: 'side', nx: 0, ny: -1 },
    { id: 'br', name: 'bottom-right corner', x: L, y: W, kind: 'corner', nx: -s, ny: -s },
  ];
}

// ---- vectors -------------------------------------------------------------
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const len = a => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = a => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
export const deg = r => (r * 180) / Math.PI;

// Shortest distance from point p to segment a-b.
export function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y);
}

// ---- homography ------------------------------------------------------------
// Returns 3x3 matrix (flat array of 9) mapping src[i] -> dst[i] for 4 points.
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [...h, 1];
}

export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

export function invertH(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d];
  return inv.map(v => v / det);
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const pv = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / pv;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

// ---- colour ---------------------------------------------------------------
export function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx];
}

export const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
