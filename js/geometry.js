// Table geometry, ball sets and small maths helpers.
// Planning happens top-down in inches: x along the long rail (0..L),
// y along the short rail (0..W), origin at one corner of the playing surface.

export const CUSHION = 1.9; // cloth-covered cushion width beyond the playing surface

// Reds & yellows (English / Australian 8-ball): 2" balls, tight pockets.
// Numbered (American): 2 1/4" balls 1-15. Internally reds use ids 1-7 and
// yellows 9-15 (like solids/stripes), the black is 8 and the cue ball 0.
export const BALL_SETS = {
  redyellow: {
    label: 'Reds & yellows', ballD: 2.0, corner: 3.6, side: 3.9,
    sizes: { 6: { L: 66, W: 33, label: '6 ft' }, 7: { L: 72, W: 36, label: '7 ft' }, 8: { L: 84, W: 42, label: '8 ft' } },
    defaultSize: '7',
  },
  numbered: {
    label: 'Numbered balls', ballD: 2.25, corner: 4.6, side: 5.0,
    sizes: { 7: { L: 78, W: 39, label: '7 ft' }, 8: { L: 88, W: 44, label: '8 ft' }, 9: { L: 100, W: 50, label: '9 ft' } },
    defaultSize: '8',
  },
};

export let BALL_SET = 'redyellow';
export let R = 1;                               // ball radius (inches)
export let POCKET = { corner: 3.6, side: 3.9 }; // pocket mouth widths

export function setBallSet(name) {
  BALL_SET = BALL_SETS[name] ? name : 'redyellow';
  const spec = BALL_SETS[BALL_SET];
  R = spec.ballD / 2;
  POCKET = { corner: spec.corner, side: spec.side };
}

export function tableSize(set, size) {
  const spec = BALL_SETS[set] || BALL_SETS.redyellow;
  return spec.sizes[size] || spec.sizes[spec.defaultSize];
}

export const BALL_HEX = {
  0: '#f4f0e2', 1: '#f5c400', 2: '#1f4fd1', 3: '#d42a22', 4: '#6b2a8f',
  5: '#ff7a12', 6: '#138a43', 7: '#7a1f1f', 8: '#141414',
};
for (let n = 9; n <= 15; n++) BALL_HEX[n] = BALL_HEX[n - 8];
const RY_HEX = { red: '#d3182b', yellow: '#f7b81c' };

export const isRedYellow = () => BALL_SET === 'redyellow';
export const isSolid = n => n >= 1 && n <= 7;
export const isStripe = n => n >= 9 && n <= 15;

export function ballColor(n) {
  if (n === -1) return '#9aa39f';
  if (isRedYellow() && n > 0 && n !== 8) return isSolid(n) ? RY_HEX.red : RY_HEX.yellow;
  return BALL_HEX[n] || '#9aa39f';
}
export const drawsStripe = n => !isRedYellow() && isStripe(n);
export const drawsNumber = n => !isRedYellow() && n > 0;

export function ballName(n) {
  if (n === 0) return 'cue ball';
  if (n === -1) return 'unknown ball';
  if (n === 8) return isRedYellow() ? 'black' : '8-ball';
  if (isRedYellow()) return isSolid(n) ? 'red' : 'yellow';
  return `${n}-ball`;
}

// Group ids are 'solids' (reds / 1-7) and 'stripes' (yellows / 9-15).
export function groupName(group) {
  if (group === 'open') return 'open table';
  if (isRedYellow()) return group === 'solids' ? 'reds' : 'yellows';
  return group;
}

export function pockets(L, W) {
  const s = Math.SQRT1_2;
  const off = isRedYellow() ? 0.2 : 0.4;
  return [
    { id: 'tl', x: 0, y: 0, kind: 'corner', nx: s, ny: s },
    { id: 'ts', x: L / 2, y: -off, kind: 'side', nx: 0, ny: 1 },
    { id: 'tr', x: L, y: 0, kind: 'corner', nx: -s, ny: s },
    { id: 'bl', x: 0, y: W, kind: 'corner', nx: s, ny: -s },
    { id: 'bs', x: L / 2, y: W + off, kind: 'side', nx: 0, ny: -1 },
    { id: 'br', x: L, y: W, kind: 'corner', nx: -s, ny: -s },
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

export function segDist(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  let t = l2 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a.x + abx * t - p.x, a.y + aby * t - p.y);
}

// ---- homography ------------------------------------------------------------
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  return [...solve(A, b), 1];
}

export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

export function invertH(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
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
