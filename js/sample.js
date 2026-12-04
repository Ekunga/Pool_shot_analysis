// Renders a synthetic "photo" of a table in perspective, used as the
// built-in example and as a self-test for the detector.
import { R, CUSHION, POCKET, ballColor, drawsStripe, drawsNumber, homography, applyH } from './geometry.js';

export const SAMPLE_LAYOUT = [
  { n: 0, x: 31, y: 33 }, { n: 1, x: 61, y: 14 }, { n: 2, x: 76, y: 39 }, { n: 3, x: 18, y: 9 },
  { n: 4, x: 87, y: 11 }, { n: 5, x: 41, y: 43 }, { n: 6, x: 54, y: 29 }, { n: 7, x: 11, y: 37 },
  { n: 8, x: 70, y: 24 }, { n: 9, x: 91, y: 41 }, { n: 10, x: 36, y: 19 }, { n: 12, x: 66, y: 45.5 },
  { n: 14, x: 24, y: 26 },
];

// English blackball example on a 7 ft (72 x 36) table: reds are 1-7, yellows 9-15.
export const SAMPLE_LAYOUT_RY = [
  { n: 0, x: 22, y: 24 }, { n: 1, x: 44, y: 9 }, { n: 2, x: 55, y: 28 }, { n: 3, x: 13, y: 6 },
  { n: 4, x: 63, y: 8 }, { n: 5, x: 30, y: 31 }, { n: 8, x: 50, y: 17 },
  { n: 9, x: 66, y: 30 }, { n: 10, x: 26, y: 14 }, { n: 11, x: 39, y: 22 }, { n: 12, x: 47, y: 33 },
  { n: 13, x: 8, y: 27 }, { n: 15, x: 60, y: 19 },
];

function topTexture(balls, L, W, S, cloth) {
  const rail = 4.5, c = CUSHION, m = rail + c;
  const cv = new OffscreenCanvasOrCanvas(Math.round((L + 2 * m) * S), Math.round((W + 2 * m) * S));
  const g = cv.getContext('2d');
  const X = v => (v + m) * S;
  // wood rail
  const wood = g.createLinearGradient(0, 0, 0, cv.height);
  wood.addColorStop(0, '#6b3a1f'); wood.addColorStop(0.5, '#4a2612'); wood.addColorStop(1, '#5d3118');
  g.fillStyle = wood; g.fillRect(0, 0, cv.width, cv.height);
  // cloth incl. cushions
  g.fillStyle = cloth; g.fillRect(X(-c), X(-c), (L + 2 * c) * S, (W + 2 * c) * S);
  const glow = g.createRadialGradient(X(L / 2), X(W / 2), 10, X(L / 2), X(W / 2), L * S * 0.6);
  glow.addColorStop(0, 'rgba(255,255,220,0.10)'); glow.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = glow; g.fillRect(X(-c), X(-c), (L + 2 * c) * S, (W + 2 * c) * S);
  // pockets
  g.fillStyle = '#060606';
  for (const [px, py] of [[0, 0], [L / 2, -0.6], [L, 0], [0, W], [L / 2, W + 0.6], [L, W]]) {
    g.beginPath(); g.arc(X(px + (px === 0 ? -0.9 : px === L ? 0.9 : 0)), X(py + (py <= 0 ? -0.9 : 0.9)), POCKET.corner * 0.565 * S, 0, 7); g.fill();
  }
  // diamonds
  g.fillStyle = '#efe6cf';
  for (let i = 1; i < 8; i++) if (i !== 4) for (const yy of [-c - rail / 2, W + c + rail / 2]) { g.beginPath(); g.arc(X((L * i) / 8), X(yy), 0.35 * S, 0, 7); g.fill(); }
  for (let i = 1; i < 4; i++) for (const xx of [-c - rail / 2, L + c + rail / 2]) { g.beginPath(); g.arc(X(xx), X((W * i) / 4), 0.35 * S, 0, 7); g.fill(); }
  // balls
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const b of balls) {
    const x = X(b.x), y = X(b.y), r = R * S;
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(x + r * 0.25, y + r * 0.3, r * 1.02, r * 0.95, 0, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    if (drawsStripe(b.n)) {
      g.fillStyle = '#f4f1e8'; g.fillRect(x - r, y - r, 2 * r, 2 * r);
      const a = rnd() * Math.PI;
      g.translate(x, y); g.rotate(a);
      g.fillStyle = ballColor(b.n); g.fillRect(-r, -r * 0.5, 2 * r, r);
      g.rotate(-a); g.translate(-x, -y);
    } else {
      g.fillStyle = ballColor(b.n); g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    if (drawsNumber(b.n)) {
      const a = rnd() * 6.28, o = rnd() * r * 0.25;
      g.fillStyle = '#f7f4ec'; g.beginPath(); g.arc(x + Math.cos(a) * o, y + Math.sin(a) * o, r * 0.33, 0, 7); g.fill();
    }
    const sh = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.05);
    sh.addColorStop(0, 'rgba(255,255,255,0.55)'); sh.addColorStop(0.25, 'rgba(255,255,255,0.05)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = sh; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.restore();
  }
  return { cv, m };
}

function OffscreenCanvasOrCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Returns a canvas holding the perspective "photo".
export function renderSamplePhoto(balls = SAMPLE_LAYOUT, L = 100, W = 50, cloth = '#0f6e5c') {
  const S = 10;
  const { cv: tex, m } = topTexture(balls, L, W, S, cloth);
  const tg = tex.getContext('2d').getImageData(0, 0, tex.width, tex.height);
  const OW = 1200, OH = 820;
  const out = document.createElement('canvas');
  out.width = OW; out.height = OH;
  const og = out.getContext('2d');
  // floor
  const fl = og.createRadialGradient(OW / 2, OH * 0.45, 50, OW / 2, OH / 2, OW * 0.75);
  fl.addColorStop(0, '#3a3430'); fl.addColorStop(1, '#14110f');
  og.fillStyle = fl; og.fillRect(0, 0, OW, OH);
  const img = og.getImageData(0, 0, OW, OH);
  // outer rail corners in the photo (seen from behind one end, slightly turned)
  const dstQuad = [{ x: 215, y: 120 }, { x: 1010, y: 95 }, { x: 1150, y: 760 }, { x: 60, y: 745 }];
  const srcQuad = [{ x: 0, y: 0 }, { x: tex.width, y: 0 }, { x: tex.width, y: tex.height }, { x: 0, y: tex.height }];
  const Hinv = homography(dstQuad, srcQuad);
  const d = img.data, t = tg.data;
  for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
    const p = applyH(Hinv, x + 0.5, y + 0.5);
    const sx = Math.floor(p.x), sy = Math.floor(p.y);
    if (sx < 0 || sy < 0 || sx >= tex.width || sy >= tex.height) continue;
    const si = (sy * tex.width + sx) * 4, di = (y * OW + x) * 4;
    const n = (Math.random() - 0.5) * 10;
    d[di] = t[si] + n; d[di + 1] = t[si + 1] + n; d[di + 2] = t[si + 2] + n;
  }
  og.putImageData(img, 0, 0);
  // overhead lamp falloff
  const lamp = og.createRadialGradient(OW * 0.55, OH * 0.4, 80, OW * 0.55, OH * 0.45, OW * 0.8);
  lamp.addColorStop(0, 'rgba(255,240,200,0.06)'); lamp.addColorStop(1, 'rgba(0,0,0,0.25)');
  og.fillStyle = lamp; og.fillRect(0, 0, OW, OH);
  return out;
}
