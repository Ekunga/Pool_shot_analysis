// In-browser photo analysis, no libraries:
//  1. find the cloth by its dominant colour and fit the four table edges
//  2. pick which pair of edges are the long rails (the ones with side pockets)
//  3. locate the six pockets
//  4. find each ball in the photo, correct for perspective (a ball's visible
//     centre sits one radius above the cloth) and read its colour.
import { R, CUSHION, POCKET, homography, applyH, invertH, rgb2hsv, hueDiff, isRedYellow, pockets } from './geometry.js';

// ---- helpers ----------------------------------------------------------------
function dominantCloth(data, w, h, region) {
  const bins = new Float64Array(72);
  const { x0, y0, x1, y1 } = region;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 40000)));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * w + x) * 4;
    const [hh, s, v] = rgb2hsv(data[i], data[i + 1], data[i + 2]);
    if (s > 0.25 && v > 0.15) bins[Math.floor(hh / 5) % 72] += 1;
  }
  let pk = 0, best = -1;
  for (let b = 0; b < 72; b++) {
    const sum = bins[b] * 2 + bins[(b + 1) % 72] + bins[(b + 71) % 72];
    if (sum > best) { best = sum; pk = b; }
  }
  const h0 = pk * 5 + 2.5;
  const ss = [], vs = [];
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * w + x) * 4;
    const [hh, s, v] = rgb2hsv(data[i], data[i + 1], data[i + 2]);
    if (s > 0.25 && v > 0.15 && hueDiff(hh, h0) < 15) { ss.push(s); vs.push(v); }
  }
  const med = a => { a.sort((p, q) => p - q); return a[Math.floor(a.length / 2)] || 0.5; };
  return { h: h0, s: med(ss), v: med(vs) };
}

const isCloth = (hh, s, v, c, tol = 20) => hueDiff(hh, c.h) < tol && s > c.s * 0.35 && v > c.v * 0.28 && v < Math.min(1, c.v * 1.7 + 0.1);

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
  const comps = [], stack = [];
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || lab[i]) continue;
    const id = comps.length + 1, px = [];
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
function fitLine(pts) {
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= pts.length; my /= pts.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of pts) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: { x: mx, y: my }, d: { x: Math.cos(th), y: Math.sin(th) } };
}
function intersect(l1, l2) {
  const den = l1.d.x * l2.d.y - l1.d.y * l2.d.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((l2.p.x - l1.p.x) * l2.d.y - (l2.p.y - l1.p.y) * l2.d.x) / den;
  return { x: l1.p.x + l1.d.x * t, y: l1.p.y + l1.d.y * t };
}

// ---- 1. table outline -------------------------------------------------------
export function findTable(img) {
  const { width: W0, height: H0, data: D0 } = img;
  const sc = Math.min(1, 400 / Math.max(W0, H0));
  const w = Math.round(W0 * sc), h = Math.round(H0 * sc);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = (Math.min(H0 - 1, Math.floor(y / sc)) * W0 + Math.min(W0 - 1, Math.floor(x / sc))) * 4, di = (y * w + x) * 4;
    data[di] = D0[si]; data[di + 1] = D0[si + 1]; data[di + 2] = D0[si + 2];
  }
  const cloth = dominantCloth(data, w, h, { x0: Math.floor(w * 0.25), y0: Math.floor(h * 0.25), x1: Math.floor(w * 0.75), y1: Math.floor(h * 0.75) });
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const [hh, s, v] = rgb2hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    mask[i] = isCloth(hh, s, v, cloth) ? 1 : 0;
  }
  const closed = erode(dilate(mask, w, h, 4), w, h, 4);
  const comps = components(closed, w, h);
  if (!comps.length) return null;
  // the table is the big cloth region nearest the middle of the photo
  const score = c => {
    let sx = 0, sy = 0;
    for (const j of c) { sx += j % w; sy += Math.floor(j / w); }
    const dx = sx / c.length / w - 0.5, dy = sy / c.length / h - 0.5;
    return c.length * (1 - Math.min(0.8, Math.hypot(dx, dy)));
  };
  const big = comps.reduce((a, b) => (score(b) > score(a) ? b : a));
  if (big.length < w * h * 0.04) return null;
  const lab = new Uint8Array(w * h);
  for (const j of big) lab[j] = 1;
  const edge = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (lab[i] && (!lab[i - 1] || !lab[i + 1] || !lab[i - w] || !lab[i + w])) edge.push({ x, y });
  }
  if (edge.length < 30) return null;
  const pick = (fx, fy) => edge.reduce((b, p) => (p.x * fx + p.y * fy > b.x * fx + b.y * fy ? p : b));
  let quad = [pick(-1, -1), pick(1, -1), pick(1, 1), pick(-1, 1)];
  const diag = Math.hypot(w, h);
  for (let iter = 0; iter < 3; iter++) {
    const lines = [];
    for (let k = 0; k < 4; k++) {
      const a = quad[k], b = quad[(k + 1) % 4];
      const ab = { x: b.x - a.x, y: b.y - a.y }, L2 = ab.x * ab.x + ab.y * ab.y, Ln = Math.sqrt(L2) || 1;
      let pts = edge.filter(p => {
        const t = ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / L2;
        const dd = Math.abs((p.x - a.x) * ab.y - (p.y - a.y) * ab.x) / Ln;
        return t > 0.12 && t < 0.88 && dd < diag * (iter ? 0.015 : 0.04);
      });
      if (pts.length > 10) {
        // robust refit: drop the worst residuals (pocket notches)
        let f = fitLine(pts);
        const res = pts.map(p => Math.abs((p.x - f.p.x) * f.d.y - (p.y - f.p.y) * f.d.x));
        const cut = [...res].sort((x, y) => x - y)[Math.floor(res.length * 0.75)];
        pts = pts.filter((p, i) => res[i] <= cut + 0.5);
        f = fitLine(pts);
        lines.push(f);
      } else lines.push({ p: a, d: ab });
    }
    quad = quad.map((q, k) => { const p = intersect(lines[(k + 3) % 4], lines[k]); return p && Number.isFinite(p.x) ? p : q; });
  }
  return { corners: quad.map(p => ({ x: p.x / sc, y: p.y / sc })), cloth };
}

// corners (image) map to the cloth outline (-c,-c), (L+c,-c), (L+c,W+c), (-c,W+c).
export function tableHomography(corners, L, W) {
  const c = CUSHION;
  const H = homography(corners, [{ x: -c, y: -c }, { x: L + c, y: -c }, { x: L + c, y: W + c }, { x: -c, y: W + c }]);
  return { H, Hinv: invertH(H) };
}

function makeSampler(img) {
  const { width: w, height: h, data } = img;
  return (x, y) => {
    const X = Math.round(x), Y = Math.round(y);
    if (X < 0 || Y < 0 || X >= w || Y >= h) return null;
    const i = (Y * w + X) * 4;
    return rgb2hsv(data[i], data[i + 1], data[i + 2]);
  };
}

// Fraction of non-cloth pixels in a disk (table coords) around p.
function nonClothAround(sample, Hinv, cloth, p, rad) {
  let n = 0, bad = 0;
  for (let dy = -rad; dy <= rad; dy += 0.3) for (let dx = -rad; dx <= rad; dx += 0.3) {
    if (dx * dx + dy * dy > rad * rad) continue;
    const q = applyH(Hinv, p.x + dx, p.y + dy);
    const s = sample(q.x, q.y);
    if (!s) continue;
    n++;
    if (!isCloth(s[0], s[1], s[2], cloth)) bad++;
  }
  return n ? bad / n : 0;
}

// ---- 3. pockets ---------------------------------------------------------------
function findPockets(sample, Hinv, L, W) {
  return pockets(L, W).map(p => {
    const out = p.kind === 'corner' ? 1.6 : 1.4;
    const cx = p.x - p.nx * out, cy = p.y - p.ny * out;
    let sx = 0, sy = 0, n = 0, dark = 0;
    const rad = p.kind === 'corner' ? POCKET.corner * 0.55 : POCKET.side * 0.5;
    for (let dy = -rad; dy <= rad; dy += 0.25) for (let dx = -rad; dx <= rad; dx += 0.25) {
      if (dx * dx + dy * dy > rad * rad) continue;
      const q = applyH(Hinv, cx + dx, cy + dy);
      const s = sample(q.x, q.y);
      if (!s) continue;
      n++;
      if (s[2] < 0.3) { dark++; sx += q.x; sy += q.y; }
    }
    const expected = applyH(Hinv, cx, cy);
    const found = n > 0 && dark / n > 0.12;
    return { id: p.id, kind: p.kind, found, img: found ? { x: sx / dark, y: sy / dark } : expected, mouth: applyH(Hinv, p.x, p.y) };
  });
}

// local image scale (pixels per inch) along the table axes at table point t
function localScale(Hinv, t) {
  const p0 = applyH(Hinv, t.x, t.y), px = applyH(Hinv, t.x + 1, t.y), py = applyH(Hinv, t.x, t.y + 1);
  const a = px.x - p0.x, c = px.y - p0.y, b = py.x - p0.x, d = py.y - p0.y;
  const S = a * a + b * b + c * c + d * d, D = a * d - b * c;
  const disc = Math.sqrt(Math.max(0, S * S - 4 * D * D));
  return { smax: Math.sqrt((S + disc) / 2), smin: Math.sqrt(Math.max(0, (S - disc) / 2)) };
}

function kmeans(pts, k) {
  if (k === 1) {
    let sx = 0, sy = 0;
    for (const p of pts) { sx += p.x; sy += p.y; }
    return [{ x: sx / pts.length, y: sy / pts.length }];
  }
  const f = fitLine(pts);
  const proj = pts.map(p => (p.x - f.p.x) * f.d.x + (p.y - f.p.y) * f.d.y);
  const lo = Math.min(...proj), hi = Math.max(...proj);
  let cs = Array.from({ length: k }, (_, i) => { const t = lo + ((i + 0.5) / k) * (hi - lo); return { x: f.p.x + f.d.x * t, y: f.p.y + f.d.y * t }; });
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

// ---- 4. balls -------------------------------------------------------------------
function findBalls(img, H, Hinv, cloth, L, W, rScale = 1) {
  const { width: w, height: h } = img;
  const sample = makeSampler(img);
  const m = 1.7;
  const poly = [[-m, -m], [L + m, -m], [L + m, W + m], [-m, W + m]].map(([x, y]) => applyH(Hinv, x, y));
  const x0 = Math.max(0, Math.floor(Math.min(...poly.map(p => p.x)))), x1 = Math.min(w - 1, Math.ceil(Math.max(...poly.map(p => p.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...poly.map(p => p.y)) - 20)), y1 = Math.min(h - 1, Math.ceil(Math.max(...poly.map(p => p.y))));
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw < 10 || bh < 10) return { balls: [], sizeHint: null };
  const colour = new Uint8Array(bw * bh), dark = new Uint8Array(bw * bh);
  const hsv = new Float32Array(bw * bh * 3);
  const pk = pockets(L, W);
  // dark relative to the cloth: a black ball often reflects the cloth colour
  const darkV = Math.min(0.38, cloth.v * 0.45);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const t = applyH(H, x, y);
    if (t.x < -m || t.y < -m || t.x > L + m || t.y > W + m) continue;
    const outside = t.x < 0 || t.y < 0 || t.x > L || t.y > W;
    if (outside && pk.some(p => Math.hypot(t.x - p.x, t.y - p.y) < 4.2)) continue; // pocket hardware
    const s = sample(x, y);
    const j = (y - y0) * bw + (x - x0);
    hsv[j * 3] = s[0]; hsv[j * 3 + 1] = s[1]; hsv[j * 3 + 2] = s[2];
    // much darker than the cloth: black ball (or a deep shadow, which the
    // size and roundness tests reject). A black ball often reflects the cloth.
    if (s[2] < darkV) { dark[j] = 1; continue; }
    if (isCloth(s[0], s[1], s[2], cloth, 16)) continue;
    colour[j] = 1;
  }
  const cands = [];
  for (const [mask, isDark] of [[colour, false], [dark, true]]) {
    const opened = dilate(erode(mask, bw, bh, 1), bw, bh, 1);
    for (const comp of components(opened, bw, bh)) {
      if (comp.length < 12) continue;
      let sx = 0, sy = 0;
      for (const j of comp) { sx += j % bw; sy += Math.floor(j / bw); }
      const c = { x: sx / comp.length + x0, y: sy / comp.length + y0 };
      const t = applyH(H, c.x, c.y);
      const sc = localScale(Hinv, t);
      // a sphere's outline is not foreshortened: compare with the table's
      // scale along the image horizontal (pixels per inch)
      const hs = 10 / Math.max(1e-6, Math.hypot(...(([a, b]) => [a.x - b.x, a.y - b.y])([applyH(H, c.x - 5, c.y), applyH(H, c.x + 5, c.y)])));
      const r = hs * R * rScale, a = Math.PI * r * r;
      if (comp.length < a * 0.3) continue;
      const pts = comp.map(j => ({ x: (j % bw) + x0, y: Math.floor(j / bw) + y0 }));
      const k = Math.max(1, Math.min(5, Math.round(comp.length / (a * 0.9))));
      if (isDark) {
        // a black ball is a roundish dark disc. A shadow hugs the ball that
        // casts it (centre within ~1.5 radii); a touching ball is 2 radii away.
        let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
        for (const p of pts) { mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x); mny = Math.min(mny, p.y); mxy = Math.max(mxy, p.y); }
        const ext = Math.max(mxx - mnx, mxy - mny) + 1;
        if (comp.length < a * 0.28 || comp.length / (Math.PI * (ext / 2) ** 2) < 0.45 || ext > r * 3.4) continue;
        if (cands.some(o => !o.isDark && Math.hypot(o.x - c.x, o.y - c.y) < r * 1.3)) continue;
        cands.push({ x: c.x, y: c.y, r, hs, sc, k: 1, area: comp.length, isDark });
        continue;
      }
      for (const cc of kmeans(pts, k)) cands.push({ x: cc.x, y: cc.y, r, hs, sc, k, area: comp.length / k, isDark });
    }
  }
  const balls = [];
  for (const cnd of cands) {
    // mean-shift onto the ball using both masks
    let c = { x: cnd.x, y: cnd.y };
    for (let it = 0; it < 4; it++) {
      let sx = 0, sy = 0, n = 0;
      const rr = Math.ceil(cnd.r);
      for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
        if (dx * dx + dy * dy > cnd.r * cnd.r) continue;
        const X = Math.round(c.x) + dx - x0, Y = Math.round(c.y) + dy - y0;
        if (X < 0 || Y < 0 || X >= bw || Y >= bh) continue;
        const j = Y * bw + X;
        if (colour[j] || dark[j]) { sx += X + x0; sy += Y + y0; n++; }
      }
      if (n) c = { x: sx / n, y: sy / n };
    }
    // the visible centre is one radius above the cloth: drop to the floor point
    const f = cnd.sc.smin / cnd.sc.smax;
    const floor = { x: c.x, y: c.y + cnd.r * Math.sqrt(Math.max(0, 1 - f * f)) };
    const t = applyH(H, floor.x, floor.y);
    if (t.x < -0.6 || t.y < -0.6 || t.x > L + 0.6 || t.y > W + 0.6) continue;
    // a ball fills the disc around its centre; a strip of cushion or shadow
    // (which k-means chops into ball-sized pieces) fills only a band of it
    let inD = 0, tot = 0, rows = 0;
    { const rr = Math.ceil(cnd.r * 0.9);
      for (let dy = -rr; dy <= rr; dy++) {
        let rowHit = 0;
        for (let dx = -rr; dx <= rr; dx++) {
          if (dx * dx + dy * dy > rr * rr) continue;
          const X = Math.round(c.x) + dx - x0, Y = Math.round(c.y) + dy - y0;
          tot++;
          if (X < 0 || Y < 0 || X >= bw || Y >= bh) continue;
          const j = Y * bw + X;
          if (colour[j] || dark[j]) { inD++; rowHit++; }
        }
        if (rowHit > rr * 0.5) rows++;
      } 
      cnd.fill = inD / Math.max(1, tot); cnd.rows = rows / (2 * rr + 1); }
    if (cnd.fill < 0.5 || cnd.rows < 0.6) continue;
    const feat = colourFeatures(hsv, bw, bh, { x: c.x - x0, y: c.y - y0 }, cnd.r, darkV);
    if (feat.px < cnd.r * cnd.r * 0.8) continue;
    balls.push({
      x: Math.min(L - R, Math.max(R, t.x)), y: Math.min(W - R, Math.max(R, t.y)),
      img: { x: c.x, y: c.y, r: cnd.r }, rMeas: cnd.k === 1 && !cnd.isDark ? Math.sqrt(cnd.area / Math.PI) / cnd.hs : null,
      area: cnd.area, ...feat,
    });
  }
  // remove duplicates (two detections of one ball), measured in the photo
  balls.sort((a, b) => b.area - a.area);
  const kept = [];
  for (const b of balls) if (!kept.some(k => Math.hypot(k.img.x - b.img.x, k.img.y - b.img.y) < Math.min(k.img.r, b.img.r) * 1.25)) kept.push(b);
  // shaded cloth (under the cushion lip, in a fold of light) is the cloth's
  // own hue, only darker: not a ball. The green 6 is bluer than any cloth.
  const shade = isRedYellow() ? 30 : 15;
  let final = kept.filter(b => !(b.fc > 0.6 && b.fw < 0.1 && b.fb < 0.1 && hueDiff(b.hue, cloth.h) < shade)).slice(0, 18);
  if (isRedYellow()) assignRedYellow(final); else assignNumbers(final);
  // pocket nets and fittings: weak detections right at a pocket
  final = final.filter(b => !(b.conf < 0.35 && pk.some(p => Math.hypot(b.x - p.x, b.y - p.y) < (p.kind === 'corner' ? 9 : 5))));
  for (const b of final) if (b.conf < 0.3 && b.n !== 0 && b.n !== 8) b.n = -1;
  final = final.slice(0, 16);
  const rm = final.map(b => b.rMeas).filter(Boolean).sort((a, b) => a - b);
  return { balls: final.map(b => ({ n: b.n, x: b.x, y: b.y, conf: b.conf, img: b.img })), sizeHint: rm.length ? rm[Math.floor(rm.length / 2)] : null };
}

function colourFeatures(hsv, w, h, cc, r, darkV) {
  const S = [], V = [];
  let n = 0, white = 0, black = 0, col = 0, hx = 0, hy = 0, cv = 0;
  const rr = r * 0.72;
  for (let dy = -Math.ceil(rr); dy <= rr; dy++) for (let dx = -Math.ceil(rr); dx <= rr; dx++) {
    if (dx * dx + dy * dy > rr * rr) continue;
    const X = Math.round(cc.x + dx), Y = Math.round(cc.y + dy);
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const i = (Y * w + X) * 3;
    const hh = hsv[i], s = hsv[i + 1], v = hsv[i + 2];
    n++; S.push(s); V.push(v);
    if (v < darkV) black++;
    else if (s < 0.3 && v > 0.55) white++;
    else if (s > 0.45) { col++; hx += Math.cos(hh * Math.PI / 180); hy += Math.sin(hh * Math.PI / 180); cv += v; }
  }
  let hue = (Math.atan2(hy, hx) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const med = a => { a.sort((p, q) => p - q); return a[Math.floor(a.length / 2)] || 0; };
  return { px: n, fw: white / (n || 1), fb: black / (n || 1), fc: col / (n || 1), hue, cv: col ? cv / col : 0, ms: med(S), mv: med(V) };
}

// Reds & yellows: one cue, one black, then up to 7 of each colour.
function assignRedYellow(balls) {
  const sc = balls.map(b => {
    // reds and yellows are strongly saturated; the cue ball is white or cream
    const colour = Math.min(1, b.fc * 2) * Math.max(0, Math.min(1, (b.ms - 0.4) * 3));
    return {
      0: (0.6 - b.ms) * 2 + (b.mv - 0.6) - b.fb * 2,
      8: b.fb * 1.6 - Math.max(0, b.mv - 0.45) * 2,
      red: Math.exp(-((hueDiff(b.hue, 2) / 17) ** 2)) * colour,
      yellow: Math.exp(-((hueDiff(b.hue, 42) / 17) ** 2)) * colour,
    };
  });
  for (const b of balls) b.n = undefined;
  const pickOne = key => {
    let bi = -1;
    balls.forEach((b, i) => { if (b.n === undefined && (bi < 0 || sc[i][key] > sc[bi][key])) bi = i; });
    if (bi >= 0 && sc[bi][key] > Math.max(sc[bi].red, sc[bi].yellow, 0.08)) { balls[bi].n = Number(key); balls[bi].conf = Math.min(1, sc[bi][key] + 0.3); }
  };
  pickOne('0'); pickOne('8');
  const next = { red: 1, yellow: 9 }, lim = { red: 8, yellow: 16 };
  const order = balls.map((b, i) => i).filter(i => balls[i].n === undefined)
    .sort((a, b) => Math.max(sc[b].red, sc[b].yellow) - Math.max(sc[a].red, sc[a].yellow));
  for (const i of order) {
    const pref = sc[i].red >= sc[i].yellow ? 'red' : 'yellow';
    const alt = pref === 'red' ? 'yellow' : 'red';
    const c = next[pref] < lim[pref] ? pref : next[alt] < lim[alt] ? alt : null;
    if (!c) { balls[i].n = -1; balls[i].conf = 0; continue; }
    balls[i].n = next[c]++;
    balls[i].conf = c === pref ? Math.min(1, Math.max(sc[i].red, sc[i].yellow) + 0.2) : 0.1;
  }
}

const HUE_REF = { 1: 48, 2: 222, 3: 358, 4: 282, 5: 25, 6: 146, 7: 358 };
function assignNumbers(balls) {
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

// ---- full pipeline -----------------------------------------------------------
export function analyse(img, L, W, cornersOverride) {
  const sample = makeSampler(img);
  let corners, cloth;
  if (cornersOverride) {
    corners = cornersOverride;
    const ctr = corners.reduce((a, p) => ({ x: a.x + p.x / 4, y: a.y + p.y / 4 }), { x: 0, y: 0 });
    const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
    const span = (Math.max(...xs) - Math.min(...xs)) * 0.2, spanY = (Math.max(...ys) - Math.min(...ys)) * 0.2;
    cloth = dominantCloth(img.data, img.width, img.height, {
      x0: Math.max(0, Math.round(ctr.x - span)), y0: Math.max(0, Math.round(ctr.y - spanY)),
      x1: Math.min(img.width, Math.round(ctr.x + span)), y1: Math.min(img.height, Math.round(ctr.y + spanY)),
    });
  } else {
    const found = findTable(img);
    if (!found) return { error: 'Could not find the table cloth. Drag the four corners onto the corners of the cloth.' };
    cloth = found.cloth;
    // Try both ways round. The right one has holes at the long-rail midpoints
    // and balls whose measured size fits a real table (6-9 ft, aspect 2:1).
    const c0 = found.corners, c1 = [c0[1], c0[2], c0[3], c0[0]];
    let best = null;
    for (const c of [c0, c1]) {
      const run = runWith(c);
      const side = sideScore(sample, run.Hinv, cloth, L, W);
      const impliedL = run.sizeHint ? (L * R) / run.sizeHint : null;
      const sizeFit = impliedL ? Math.abs(Math.log(Math.min(Math.max(impliedL, 60), 108) / impliedL)) : 0.5;
      const score = side - sizeFit * 3 + Math.min(run.balls.length, 16) * 0.01;
      if (!best || score > best.score) best = { ...run, corners: c, score, impliedL };
    }
    return { ...best, cloth };
  }
  return { ...runWith(corners), corners, cloth };

  function runWith(c) {
    const { H, Hinv } = tableHomography(c, L, W);
    let { balls, sizeHint } = findBalls(img, H, Hinv, cloth, L, W);
    // second pass with the measured ball size, so touching balls split correctly
    let rScale = 1;
    if (sizeHint && Math.abs(sizeHint / R - 1) > 0.06) {
      rScale = Math.min(1.5, Math.max(0.67, sizeHint / R));
      ({ balls } = findBalls(img, H, Hinv, cloth, L, W, rScale));
    }
    return { H, Hinv, rScale, pockets: findPockets(sample, Hinv, L, W), balls, sizeHint, impliedL: sizeHint ? (L * R) / sizeHint : null };
  }
}

function sideScore(sample, Hinv, cloth, L, W) {
  const at = (x, y) => nonClothAround(sample, Hinv, cloth, { x, y }, 1.2);
  return at(L / 2, -1.1) + at(L / 2, W + 1.1) - at(-1.1, W / 2) - at(L + 1.1, W / 2);
}

// Where a ball at table point t appears in the photo: its centre (one radius
// above the cloth) and radius in image pixels.
export function ballProjector(H, Hinv, rScale = 1) {
  return t => {
    const p = applyH(Hinv, t.x, t.y);
    const a = applyH(H, p.x - 5, p.y), b = applyH(H, p.x + 5, p.y);
    const r = (10 / Math.max(1e-6, Math.hypot(a.x - b.x, a.y - b.y))) * R * rScale;
    const sc = localScale(Hinv, t);
    const f = sc.smin / sc.smax;
    return { x: p.x, y: p.y - r * Math.sqrt(Math.max(0, 1 - f * f)), r };
  };
}

// Inverse of ballProjector: the table point of a ball seen centred at image point q.
export function imageToTable(H, Hinv, rScale, q) {
  const proj = ballProjector(H, Hinv, rScale);
  let t = applyH(H, q.x, q.y);
  for (let i = 0; i < 3; i++) {
    const p = proj(t), f = applyH(Hinv, t.x, t.y);
    t = applyH(H, q.x, q.y + (f.y - p.y));
  }
  return t;
}
