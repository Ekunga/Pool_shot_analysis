// Canvas drawing for the top-down table diagram and the plan overlay.
import { R, CUSHION, POCKET, ballColor, drawsStripe, drawsNumber, isRedYellow, isSolid, pockets } from './geometry.js';

export const MARGIN = 6.4; // inches of rail drawn around the playing surface

export function viewport(cssW, L, W) {
  const s = cssW / (L + 2 * MARGIN);
  return { s, cssH: (W + 2 * MARGIN) * s, X: v => (v + MARGIN) * s, inv: p => p / s - MARGIN };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

export function drawTable(g, vp, L, W) {
  const { s, X } = vp;
  const c = CUSHION;
  // wooden rail
  const wood = g.createLinearGradient(0, 0, 0, X(W + MARGIN));
  wood.addColorStop(0, '#6e3b1d'); wood.addColorStop(0.5, '#4b2510'); wood.addColorStop(1, '#5e3017');
  g.fillStyle = wood; roundRect(g, X(-MARGIN) + 1, X(-MARGIN) + 1, (L + 2 * MARGIN) * s - 2, (W + 2 * MARGIN) * s - 2, 2.2 * s); g.fill();
  g.strokeStyle = 'rgba(255,220,180,0.18)'; g.lineWidth = 1; g.stroke();
  // cushions
  g.fillStyle = '#0d5a39'; g.fillRect(X(-c), X(-c), (L + 2 * c) * s, (W + 2 * c) * s);
  // bed
  const bed = g.createRadialGradient(X(L / 2), X(W / 2), s * 4, X(L / 2), X(W / 2), s * L * 0.62);
  bed.addColorStop(0, '#1a8556'); bed.addColorStop(1, '#0f6a43');
  g.fillStyle = bed; g.fillRect(X(0), X(0), L * s, W * s);
  // head string and spots
  g.strokeStyle = 'rgba(255,255,255,0.10)'; g.setLineDash([2, 5]); g.beginPath(); g.moveTo(X(L / 4), X(0)); g.lineTo(X(L / 4), X(W)); g.stroke(); g.setLineDash([]);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (const sx of [L / 4, (3 * L) / 4]) { g.beginPath(); g.arc(X(sx), X(W / 2), 0.35 * s, 0, 7); g.fill(); }
  // diamonds
  g.fillStyle = '#efe4c8';
  const rail = (MARGIN + c) / 2;
  for (let i = 1; i < 8; i++) if (i !== 4) for (const yy of [-rail, W + rail]) diamond(g, X((L * i) / 8), X(yy), 0.45 * s);
  for (let i = 1; i < 4; i++) for (const xx of [-rail, L + rail]) diamond(g, X(xx), X((W * i) / 4), 0.45 * s);
  // pockets
  for (const p of pockets(L, W)) {
    const off = p.kind === 'corner' ? 0.9 : 0.6;
    const px = X(p.x - p.nx * off), py = X(p.y - p.ny * off);
    g.fillStyle = '#050505'; g.beginPath(); g.arc(px, py, (p.kind === 'corner' ? POCKET.corner * 0.54 : POCKET.side * 0.47) * s, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 0.5 * s; g.stroke();
  }
}

function diamond(g, x, y, r) {
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.7, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.7, y); g.closePath(); g.fill();
}

export function drawBall(g, x, y, n, r, { alpha = 1, ring = null } = {}) {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + r * 0.18, y + r * 0.22, r, r * 0.95, 0, 0, 7); g.fill();
  g.beginPath(); g.arc(x, y, r, 0, 7); g.save(); g.clip();
  if (drawsStripe(n)) {
    g.fillStyle = '#f6f2e7'; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.fillStyle = ballColor(n); g.fillRect(x - r, y - r * 0.55, 2 * r, r * 1.1);
  } else { g.fillStyle = ballColor(n); g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  if (n === -1 || drawsNumber(n)) {
    g.fillStyle = '#fbf8ef'; g.beginPath(); g.arc(x, y, r * 0.5, 0, 7); g.fill();
    g.fillStyle = '#111'; g.font = `700 ${Math.max(7, r * 0.78)}px Barlow, system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(n === -1 ? '?' : String(n), x, y + r * 0.04);
  }
  const sh = g.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.05, x, y, r * 1.1);
  sh.addColorStop(0, 'rgba(255,255,255,0.6)'); sh.addColorStop(0.3, 'rgba(255,255,255,0.04)'); sh.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = sh; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  g.restore();
  if (ring) { g.strokeStyle = ring; g.lineWidth = Math.max(2, r * 0.22); g.beginPath(); g.arc(x, y, r + g.lineWidth, 0, 7); g.stroke(); }
  g.restore();
}

function arrow(g, pts, X, color, width, dash = []) {
  g.save();
  g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p.x), X(p.y)) : g.moveTo(X(p.x), X(p.y)))); g.stroke();
  g.setLineDash([]);
  const a = pts[pts.length - 2], b = pts[pts.length - 1];
  const ang = Math.atan2(b.y - a.y, b.x - a.x), hl = width * 3.4;
  g.fillStyle = color; g.beginPath(); g.moveTo(X(b.x), X(b.y));
  g.lineTo(X(b.x) - hl * Math.cos(ang - 0.45), X(b.y) - hl * Math.sin(ang - 0.45));
  g.lineTo(X(b.x) - hl * Math.cos(ang + 0.45), X(b.y) - hl * Math.sin(ang + 0.45));
  g.closePath(); g.fill();
  g.restore();
}

function badge(g, x, y, text, r, fill = '#49a8ff') {
  g.save();
  g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.strokeStyle = '#08110d'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#04121f'; g.font = `700 ${r * 1.15}px Barlow, system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 0.5);
  g.restore();
}

// Draw the balls as they stand before `stepIndex`, plus the plan overlay.
// view: {L, W, balls, plan, step ('all' | index), selected}
export function drawScene(g, vp, view) {
  const { L, W, balls, plan, step, selected } = view;
  const { s, X } = vp;
  drawTable(g, vp, L, W);
  const r = R * s;
  const steps = plan && plan.steps ? plan.steps : [];
  const ACC = '#49a8ff';

  if (!steps.length || step === 'all') {
    // whole run: cue-ball route with numbered stops
    if (steps.length) {
      g.save();
      g.globalAlpha = 0.9;
      steps.forEach((st, i) => {
        arrow(g, st.objPath, X, 'rgba(255,255,255,0.55)', Math.max(1.5, s * 0.22), [s * 0.8, s * 0.6]);
        if (!st.win && st.cuePath.length > 1) arrow(g, [st.ghost, ...st.cuePath.slice(1)], X, ACC, Math.max(1.5, s * 0.28));
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = Math.max(1, s * 0.15); g.setLineDash([s * 0.5, s * 0.5]);
        g.beginPath(); g.moveTo(X(st.cue.x), X(st.cue.y)); g.lineTo(X(st.ghost.x), X(st.ghost.y)); g.stroke(); g.setLineDash([]);
      });
      g.restore();
    }
    for (const b of balls) drawBall(g, X(b.x), X(b.y), b.n, r, { ring: selected === b ? '#ffd24a' : (b.conf !== undefined && b.conf < 0.25 ? '#ff8f3d' : null) });
    steps.forEach((st, i) => {
      const ob = st.obj;
      badge(g, X(ob.x) + r * 0.95, X(ob.y) - r * 0.95, String(i + 1), Math.max(8, r * 0.72));
    });
    return;
  }

  // single step
  const st = steps[step];
  const potted = new Set(steps.slice(0, step).map(x => x.target));
  for (const b of balls) {
    if (b.n === 0 || potted.has(b.n)) continue;
    drawBall(g, X(b.x), X(b.y), b.n, r, { alpha: b.n === st.target ? 1 : 0.55 });
  }
  // aim line, ghost ball, object path, cue path
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = Math.max(1.5, s * 0.2); g.setLineDash([s * 0.9, s * 0.6]);
  g.beginPath(); g.moveTo(X(st.cue.x), X(st.cue.y)); g.lineTo(X(st.ghost.x), X(st.ghost.y)); g.stroke(); g.setLineDash([]);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = Math.max(1.2, s * 0.14); g.setLineDash([3, 3]);
  g.beginPath(); g.arc(X(st.ghost.x), X(st.ghost.y), r, 0, 7); g.stroke(); g.setLineDash([]);
  g.restore();
  arrow(g, st.objPath, X, '#ffd24a', Math.max(2, s * 0.32));
  if (!st.win && st.cuePath.length > 1) arrow(g, [st.ghost, ...st.cuePath.slice(1)], X, ACC, Math.max(2, s * 0.3), [s * 0.4, s * 0.45]);
  drawBall(g, X(st.obj.x), X(st.obj.y), st.target, r, { ring: '#ffd24a' });
  drawBall(g, X(st.cue.x), X(st.cue.y), 0, r);
  if (!st.win) {
    drawBall(g, X(st.end.x), X(st.end.y), 0, r, { alpha: 0.45 });
    g.save(); g.strokeStyle = ACC; g.lineWidth = 2; g.beginPath(); g.arc(X(st.end.x), X(st.end.y), r * 1.35, 0, 7); g.stroke(); g.restore();
  }
  badge(g, X(st.obj.x) + r * 0.95, X(st.obj.y) - r * 0.95, String(step + 1), Math.max(8, r * 0.72), '#ffd24a');
}

// Photo overlay: corner handles and detected balls projected into the image.
export function drawPhoto(g, cw, ch, img, fit, corners, ballsImg, activeCorner) {
  g.fillStyle = '#060a08'; g.fillRect(0, 0, cw, ch);
  if (!img) return;
  g.drawImage(img, fit.ox, fit.oy, img.width * fit.k, img.height * fit.k);
  if (!corners) return;
  const P = c => ({ x: fit.ox + c.x * fit.k, y: fit.oy + c.y * fit.k });
  g.save();
  g.strokeStyle = '#49a8ff'; g.lineWidth = 2; g.setLineDash([8, 6]);
  g.beginPath(); corners.forEach((c, i) => { const p = P(c); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }); g.closePath(); g.stroke();
  g.setLineDash([]);
  for (const b of ballsImg) {
    const p = P(b);
    g.strokeStyle = b.n === 0 ? '#ffffff' : '#ffd24a'; g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, Math.max(6, b.r * fit.k), 0, 7); g.stroke();
    g.fillStyle = '#000a'; g.font = '700 12px Barlow, system-ui, sans-serif';
    const label = b.n === 0 ? 'cue' : b.n === -1 ? '?' : isRedYellow() ? (b.n === 8 ? 'black' : isSolid(b.n) ? 'red' : 'yellow') : String(b.n);
    const tw = g.measureText(label).width + 8;
    g.fillRect(p.x + 8, p.y - 22, tw, 16); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(label, p.x + 12, p.y - 14);
  }
  const names = ['1', '2', '3', '4'];
  corners.forEach((c, i) => {
    const p = P(c);
    g.fillStyle = i === activeCorner ? '#ffd24a' : '#49a8ff';
    g.beginPath(); g.arc(p.x, p.y, 11, 0, 7); g.fill();
    g.strokeStyle = '#04121f'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#04121f'; g.font = '700 12px Barlow, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(names[i], p.x, p.y + 0.5); g.textAlign = 'start';
  });
  g.restore();
}
