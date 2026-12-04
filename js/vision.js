// In-browser image analysis: find the table cloth, rectify it to a top-down
// view and locate/identify the balls. Pure JS on ImageData, no libraries.
import { R, CUSHION, homography, applyH, invertH, rgb2hsv, hueDiff, isRedYellow } from './geometry.js';

export const PX_PER_IN = 8;

// ---- cloth colour -----------------------------------------------------------
function dominantCloth(data, w, h, region) {
  const bins = new Float64Array(72);
  const { x0, y0, x1, y1 } = region;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 40000)));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * w + x) * 4;
    const [hh, s, v] = rgb2hsv(data[i], data[i + 1], data[i + 2]);
    if (s > 0.22 && v > 0.12) bins[Math.floor(hh / 5) % 72] += 1;
  }
  let pk = 0;
  for (let b = 0; b < 72; b++) {
    const sum = bins[b] + bins[(b + 1) % 72] + bins[(b + 71) % 72];
    const best = bins[pk] + bins[(pk + 1) % 72] + bins[(pk + 71) % 72];
    if (sum > best) pk = b;
  }
  const h0 = pk * 5 + 2.5;
  const ss = [], vs = [];
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * w + x) * 4;
    const [hh, s, v] = rgb2hsv(data[i], data[i + 1], data[i + 2]);
    if (s > 0.22 && v > 0.12 && hueDiff(hh, h0) < 15) { ss.push(s); vs.push(v); }
  }
  const med = a => { a.sort((p, q) => p - q); return a[Math.floor(a.length / 2)] || 0.5; };
  return { h: h0, s: med(ss), v: med(vs) };
}

const isClothPx = (hh, s, v, c, tol = 20) => hueDiff(hh, c.h) < tol && s > c.s * 0.45 && v > c.v * 0.3 && v < Math.min(1, c.v * 1.8 + 0.08);

// ---- table outline ----------------------------------------------------------
// Returns 4 image-space corners of the cloth (TL, TR, BR, BL) or null.
export function findTable(img) {
  const { width: W0, height: H0, data: D0 } = img;
  const sc = Math.min(1, 360 / Math.max(W0, H0));
  const w = Math.round(W0 * sc), h = Math.round(H0 * sc);
  // downsample
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(W0 - 1, Math.floor(x / sc)), sy = Math.min(H0 - 1, Math.floor(y / sc));
    const si = (sy * W0 + sx) * 4, di = (y * w + x) * 4;
    data[di] = D0[si]; data[di + 1] = D0[si + 1]; data[di + 2] = D0[si + 2]; data[di + 3] = 255;
  }
  const cloth = dominantCloth(data, w, h, { x0: Math.floor(w * 0.2), y0: Math.floor(h * 0.2), x1: Math.floor(w * 0.8), y1: Math.floor(h * 0.8) });
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const [hh, s, v] = rgb2hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    mask[i] = isClothPx(hh, s, v, cloth) ? 1 : 0;
  }
  // close small gaps (balls) so the cloth is one solid region
  const closed = erode(dilate(mask, w, h, 3), w, h, 3);
  const comp = largestComponent(closed, w, h);
  if (!comp || comp.count < w * h * 0.05) return null;
  const lab = comp.labels;
  const edge = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!lab[i]) continue;
    if (!lab[i - 1] || !lab[i + 1] || !lab[i - w] || !lab[i + w]) edge.push({ x, y });
  }
  if (edge.length < 20) return null;
  // first guess: extreme points along the diagonals
  const pick = (fx, fy) => edge.reduce((b, p) => (p.x * fx + p.y * fy > b.x * fx + b.y * fy ? p : b));
  let quad = [pick(-1, -1), pick(1, -1), pick(1, 1), pick(-1, 1)];
  // refine: fit a line to the middle of each side and intersect neighbours
  const diag = Math.hypot(w, h);
  for (let iter = 0; iter < 2; iter++) {
    const lines = [];
    for (let k = 0; k < 4; k++) {
      const a = quad[k], b = quad[(k + 1) % 4];
      const ab = { x: b.x - a.x, y: b.y - a.y }, L2 = ab.x * ab.x + ab.y * ab.y;
      const Ln = Math.sqrt(L2) || 1;
      const pts = edge.filter(p => {
        const t = ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / L2;
        const dd = Math.abs((p.x - a.x) * ab.y - (p.y - a.y) * ab.x) / Ln;
        return t > 0.15 && t < 0.85 && dd < diag * 0.03;
      });
      lines.push(pts.length > 8 ? fitLine(pts) : lineThrough(a, b));
    }
    const nq = [];
    for (let k = 0; k < 4; k++) {
      const p = intersect(lines[(k + 3) % 4], lines[k]);
      nq.push(p && Number.isFinite(p.x) ? p : quad[k]);
    }
    quad = nq;
  }
  return { corners: quad.map(p => ({ x: p.x / sc, y: p.y / sc })), cloth };
}

function fitLine(pts) {
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= pts.length; my /= pts.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of pts) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: { x: mx, y: my }, d: { x: Math.cos(th), y: Math.sin(th) } };
}
const lineThrough = (a, b) => ({ p: a, d: { x: b.x - a.x, y: b.y - a.y } });
function intersect(l1, l2) {
  const den = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((l2.p.x - l1.p.x) * l2.d.y - (l2.p.y - l1.p.y) * l2.d.x) / den;
  return { x: l1.p.x + l1.d.x * t, y: l1.p.y + l1.d.y * t };
}

function dilate(m, w, h, r) {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) o[Y * w + X] = 1;
    }
  }
  return o;
}
function erode(m, w, h, r) {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < w * h; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

function components(m, w, h) {
  const lab = new Int32Array(w * h);
  const comps = [];
  const stack = [];
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || lab[i]) continue;
    const id = comps.length + 1;
    const px = [];
    stack.push(i); lab[i] = id;
    while (stack.length) {
      const j = stack.pop();
      px.push(j);
      const x = j % w, y = (j - x) / w;
      if (x > 0 && m[j - 1] && !lab[j - 1]) { lab[j - 1] = id; stack.push(j - 1); }
      if (x < w - 1 && m[j + 1] && !lab[j + 1]) { lab[j + 1] = id; stack.push(j + 1); }
      if (y > 0 && m[j - w] && !lab[j - w]) { lab[j - w] = id; stack.push(j - w); }
      if (y < h - 1 && m[j + w] && !lab[j + w]) { lab[j + w] = id; stack.push(j + w); }
    }
    comps.push(px);
  }
  return comps;
}

function largestComponent(m, w, h) {
  const comps = components(m, w, h);
  if (!comps.length) return null;
  const big = comps.reduce((a, b) => (b.length > a.length ? b : a));
  const labels = new Uint8Array(w * h);
  for (const j of big) labels[j] = 1;
  return { labels, count: big.length };
}

// ---- rectification --------------------------------------------------------
// corners map to the cloth outline: (-c,-c), (L+c,-c), (L+c,W+c), (-c,W+c).
export function tableHomography(corners, L, W) {
  const c = CUSHION;
  const dst = [{ x: -c, y: -c }, { x: L + c, y: -c }, { x: L + c, y: W + c }, { x: -c, y: W + c }];
  const H = homography(corners, dst);
  return { H, Hinv: invertH(H) };
}

export function warpTopDown(img, Hinv, L, W, S = PX_PER_IN) {
  const c = CUSHION;
  const ow = Math.round((L + 2 * c) * S), oh = Math.round((W + 2 * c) * S);
  const out = new ImageData(ow, oh);
  const { width: iw, height: ih, data } = img;
  const o = out.data;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const p = applyH(Hinv, (x + 0.5) / S - c, (y + 0.5) / S - c);
    const di = (y * ow + x) * 4;
    o[di + 3] = 255;
    const fx = p.x - 0.5, fy = p.y - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    if (x0 < 0 || y0 < 0 || x0 >= iw - 1 || y0 >= ih - 1) continue;
    const ax = fx - x0, ay = fy - y0;
    const i00 = (y0 * iw + x0) * 4, i10 = i00 + 4, i01 = i00 + iw * 4, i11 = i01 + 4;
    for (let k = 0; k < 3; k++) {
      o[di + k] = (data[i00 + k] * (1 - ax) + data[i10 + k] * ax) * (1 - ay) + (data[i01 + k] * (1 - ax) + data[i11 + k] * ax) * ay;
    }
  }
  return out;
}

// ---- balls ------------------------------------------------------------------
const HUE_REF = { 1: 48, 2: 222, 3: 358, 4: 282, 5: 25, 6: 146, 7: 358 };

export function findBalls(top, L, W, S = PX_PER_IN) {
  const c = CUSHION;
  const { width: w, height: h, data } = top;
  const toPx = v => Math.round((v + c) * S);
  const x0 = toPx(0), x1 = toPx(L), y0 = toPx(0), y1 = toPx(W);
  const cloth = dominantCloth(data, w, h, { x0, y0, x1, y1 });
  const hsv = new Float32Array(w * h * 3);
  const mask = new Uint8Array(w * h);
  const pocketPts = [[0, 0], [L / 2, 0], [L, 0], [0, W], [L / 2, W], [L, W]];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * w + x;
    const [hh, s, v] = rgb2hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    hsv[i * 3] = hh; hsv[i * 3 + 1] = s; hsv[i * 3 + 2] = v;
    if (isClothPx(hh, s, v, cloth, 8)) continue;
    const tx = x / S - c, ty = y / S - c;
    if (v < 0.2 && pocketPts.some(([px, py]) => Math.hypot(tx - px, ty - py) < 3.2)) continue;
    mask[i] = 1;
  }
  const opened = dilate(erode(mask, w, h, 1), w, h, 1);
  const r = R * S, area = Math.PI * r * r;
  const centers = [];
  for (const comp of components(opened, w, h)) {
    if (comp.length < area * 0.3) continue;
    const pts = comp.map(j => ({ x: j % w, y: Math.floor(j / w) }));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    // reject long thin strips (rail edges, cue stick)
    if (Math.min(maxX - minX, maxY - minY) < r * 1.1) continue;
    const k = Math.max(1, Math.round(comp.length / (area * 0.92)));
    centers.push(...kmeans(pts, Math.min(k, 6)));
  }
  // refine each centre with a few mean-shift steps on the mask
  const balls = [];
  for (let cc of centers) {
    for (let it = 0; it < 4; it++) {
      let sx = 0, sy = 0, n = 0;
      const rr = Math.ceil(r);
      for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
        const X = Math.round(cc.x) + dx, Y = Math.round(cc.y) + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h || dx * dx + dy * dy > r * r) continue;
        if (mask[Y * w + X]) { sx += X; sy += Y; n++; }
      }
      if (n) cc = { x: sx / n, y: sy / n };
    }
    if (balls.some(b => Math.hypot(b.px - cc.x, b.py - cc.y) < r * 1.3)) continue;
    const feat = colourFeatures(hsv, w, h, cc, r);
    if (feat.px < area * 0.3) continue;
    balls.push({ ...feat, px: cc.x, py: cc.y, x: cc.x / S - c, y: cc.y / S - c });
  }
  assignNumbers(balls);
  return balls.map(b => ({
    n: b.n,
    x: Math.min(L - R, Math.max(R, b.x)),
    y: Math.min(W - R, Math.max(R, b.y)),
    conf: b.conf,
  }));
}

function kmeans(pts, k) {
  if (k === 1) {
    let sx = 0, sy = 0;
    for (const p of pts) { sx += p.x; sy += p.y; }
    return [{ x: sx / pts.length, y: sy / pts.length }];
  }
  // seed along the principal axis
  const f = fitLine(pts);
  const proj = pts.map(p => (p.x - f.p.x) * f.d.x + (p.y - f.p.y) * f.d.y);
  const lo = Math.min(...proj), hi = Math.max(...proj);
  let cs = Array.from({ length: k }, (_, i) => {
    const t = lo + ((i + 0.5) / k) * (hi - lo);
    return { x: f.p.x + f.d.x * t, y: f.p.y + f.d.y * t };
  });
  for (let it = 0; it < 12; it++) {
    const acc = cs.map(() => ({ x: 0, y: 0, n: 0 }));
    for (const p of pts) {
      let bi = 0, bd = Infinity;
      cs.forEach((cc, i) => { const d = (p.x - cc.x) ** 2 + (p.y - cc.y) ** 2; if (d < bd) { bd = d; bi = i; } });
      acc[bi].x += p.x; acc[bi].y += p.y; acc[bi].n++;
    }
    cs = acc.map((a, i) => (a.n ? { x: a.x / a.n, y: a.y / a.n } : cs[i]));
  }
  return cs;
}

function colourFeatures(hsv, w, h, cc, r) {
  let n = 0, white = 0, black = 0, col = 0, hx = 0, hy = 0, cv = 0;
  const rr = r * 0.78;
  for (let dy = -Math.ceil(rr); dy <= rr; dy++) for (let dx = -Math.ceil(rr); dx <= rr; dx++) {
    if (dx * dx + dy * dy > rr * rr) continue;
    const X = Math.round(cc.x + dx), Y = Math.round(cc.y + dy);
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const i = (Y * w + X) * 3;
    const hh = hsv[i], s = hsv[i + 1], v = hsv[i + 2];
    n++;
    if (v < 0.2) black++;
    else if (s < 0.28 && v > 0.62) white++;
    else if (s > 0.35) { col++; hx += Math.cos(hh * Math.PI / 180); hy += Math.sin(hh * Math.PI / 180); cv += v; }
  }
  let hue = (Math.atan2(hy, hx) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  return { px: n, fw: white / (n || 1), fb: black / (n || 1), fc: col / (n || 1), hue, cv: col ? cv / col : 0 };
}

// Reds & yellows: one cue, one black, then up to 7 of each colour. Reds get
// ids 1-7 and yellows 9-15 so the 8-ball rules apply unchanged.
function assignRedYellow(balls) {
  const score = b => {
    const colour = Math.min(1, b.fc * 2.5);
    const red = Math.exp(-((hueDiff(b.hue, 356) / 20) ** 2)) * colour;
    const yellow = Math.exp(-((hueDiff(b.hue, 47) / 20) ** 2)) * colour;
    return { 0: b.fw * 1.3 - b.fc * 1.2 - b.fb, 8: b.fb * 1.6 - b.fw * 0.8 - b.fc * 0.5, red, yellow };
  };
  const sc = balls.map(score);
  const pickOne = key => {
    let bi = -1;
    balls.forEach((b, i) => { if (b.n === undefined && (bi < 0 || sc[i][key] > sc[bi][key])) bi = i; });
    // only take it if this ball looks more like `key` than like a colour
    if (bi >= 0 && sc[bi][key] > Math.max(sc[bi].red, sc[bi].yellow, 0.05)) { balls[bi].n = +key; balls[bi].conf = Math.min(1, sc[bi][key]); }
  };
  pickOne('0'); pickOne('8');
  const next = { red: 1, yellow: 9 };
  const order = balls.map((b, i) => i).filter(i => balls[i].n === undefined)
    .sort((a, b) => Math.max(sc[b].red, sc[b].yellow) - Math.max(sc[a].red, sc[a].yellow));
  for (const i of order) {
    const pref = sc[i].red >= sc[i].yellow ? 'red' : 'yellow';
    const alt = pref === 'red' ? 'yellow' : 'red';
    const lim = { red: 8, yellow: 16 };
    const c = next[pref] < lim[pref] ? pref : next[alt] < lim[alt] ? alt : null;
    if (!c) { balls[i].n = -1; balls[i].conf = 0; continue; }
    balls[i].n = next[c]++;
    balls[i].conf = c === pref ? Math.min(1, Math.max(sc[i].red, sc[i].yellow)) : 0.1;
  }
}

function assignNumbers(balls) {
  if (isRedYellow()) return assignRedYellow(balls);
  const cands = [];
  balls.forEach((b, i) => {
    cands.push({ i, n: 0, s: b.fw * 1.3 - b.fc * 1.2 - b.fb });
    cands.push({ i, n: 8, s: b.fb * 1.6 - b.fw * 0.8 - b.fc * 0.5 });
    const stripeL = Math.max(0, Math.min(1, (b.fw - 0.2) / 0.22));
    for (let k = 1; k <= 7; k++) {
      let m = Math.exp(-((hueDiff(b.hue, HUE_REF[k]) / 22) ** 2)) * Math.min(1, b.fc * 2.5);
      if (k === 3) m *= b.cv > 0.55 ? 1 : 0.45;
      if (k === 7) m *= b.cv < 0.6 ? 1 : 0.4;
      cands.push({ i, n: k, s: m * (1 - stripeL) });
      cands.push({ i, n: k + 8, s: m * stripeL });
    }
  });
  cands.sort((a, b) => b.s - a.s);
  const usedB = new Set(), usedN = new Set();
  for (const c of cands) {
    if (usedB.has(c.i) || usedN.has(c.n)) continue;
    usedB.add(c.i); usedN.add(c.n);
    balls[c.i].n = c.n; balls[c.i].conf = Math.max(0, Math.min(1, c.s));
  }
  for (const b of balls) if (b.n === undefined) { b.n = -1; b.conf = 0; }
}

// Full pipeline from an ImageData.
export function analyse(img, L, W, cornersOverride) {
  const found = cornersOverride ? { corners: cornersOverride } : findTable(img);
  if (!found) return { error: 'Could not find the table cloth. Drag the four corners onto the cloth in the Photo view.' };
  const { Hinv } = tableHomography(found.corners, L, W);
  const top = warpTopDown(img, Hinv, L, W);
  const balls = findBalls(top, L, W);
  return { corners: found.corners, balls, top };
}
