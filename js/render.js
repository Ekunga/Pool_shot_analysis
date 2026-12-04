// Drawing: the photo with the shot overlaid, and a top-down table view.
import { R, CUSHION, POCKET, ballColor, drawsStripe, drawsNumber, pockets, applyH } from './geometry.js';

export const MARGIN = 5.6; // inches of wooden rail drawn around the playing surface
const GOLD = '#ffd24a', BLUE = '#4fb0ff', WHITE = 'rgba(255,255,255,0.92)';

// ---- shared bits --------------------------------------------------------------
function arrowHead(g, a, b, size, color) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  g.fillStyle = color; g.beginPath(); g.moveTo(b.x, b.y);
  g.lineTo(b.x - size * Math.cos(ang - 0.45), b.y - size * Math.sin(ang - 0.45));
  g.lineTo(b.x - size * Math.cos(ang + 0.45), b.y - size * Math.sin(ang + 0.45));
  g.closePath(); g.fill();
}
function polyline(g, pts, color, width, dash = [], head = false) {
  if (pts.length < 2) return;
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  // dark outline keeps lines readable on any cloth
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = width + 2.5; g.setLineDash(dash);
  g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
  g.strokeStyle = color; g.lineWidth = width;
  g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
  g.setLineDash([]);
  if (head) arrowHead(g, pts[pts.length - 2], pts[pts.length - 1], width * 3.6, color);
  g.restore();
}
// split a table-space path into short pieces so it bends correctly in perspective
function densify(pts, step = 2) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function drawBall(g, x, y, n, r, { alpha = 1, ring = null, textRot = 0 } = {}) {
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + r * 0.15, y + r * 0.2, r, r * 0.95, 0, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
  if (drawsStripe(n)) {
    g.fillStyle = '#f6f2e7'; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.fillStyle = ballColor(n); g.fillRect(x - r, y - r * 0.55, 2 * r, r * 1.1);
  } else { g.fillStyle = ballColor(n); g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  if (n === -1 || drawsNumber(n)) {
    g.fillStyle = '#fbf8ef'; g.beginPath(); g.arc(x, y, r * 0.5, 0, 7); g.fill();
    g.translate(x, y); g.rotate(textRot);
    g.fillStyle = '#111'; g.font = `700 ${Math.max(7, r * 0.78)}px Barlow, system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n === -1 ? '?' : String(n), 0, r * 0.04);
    g.setTransform(g.getTransform());
  }
  g.restore();
  g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
  const sh = g.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.05, x, y, r * 1.1);
  sh.addColorStop(0, 'rgba(255,255,255,0.6)'); sh.addColorStop(0.3, 'rgba(255,255,255,0.04)'); sh.addColorStop(1, 'rgba(0,0,0,0.4)');
  g.fillStyle = sh; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  g.restore();
  if (ring) { g.strokeStyle = ring; g.lineWidth = Math.max(2, r * 0.22); g.beginPath(); g.arc(x, y, r + g.lineWidth, 0, 7); g.stroke(); }
  g.restore();
}

// ---- photo view -----------------------------------------------------------------
// view: { img, fit:{k,ox,oy}, analysis:{H,Hinv,corners,pockets}, proj(t)->{x,y,r} at ball height (image px),
//         balls, shot, selected, activeCorner, showDetections }
export function drawPhoto(g, cw, ch, v) {
  g.fillStyle = '#05080a'; g.fillRect(0, 0, cw, ch);
  if (!v.img) return;
  const { k, ox, oy } = v.fit;
  g.drawImage(v.img, ox, oy, v.img.width * k, v.img.height * k);
  if (!v.corners) return;
  const S = p => ({ x: ox + p.x * k, y: oy + p.y * k });
  const floor = t => S(applyH(v.Hinv, t.x, t.y));
  const lifted = t => { const p = v.proj(t); return { x: ox + p.x * k, y: oy + p.y * k, r: p.r * k }; };

  // table edge
  g.save();
  g.strokeStyle = 'rgba(79,176,255,0.9)'; g.lineWidth = 2; g.setLineDash([7, 6]);
  g.beginPath(); v.corners.forEach((c, i) => { const p = S(c); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }); g.closePath(); g.stroke();
  g.setLineDash([]);
  g.restore();

  // pockets
  for (const pk of v.pockets || []) {
    const p = S(pk.img);
    g.save();
    g.strokeStyle = pk.found ? 'rgba(255,255,255,0.9)' : 'rgba(255,155,82,0.95)'; g.lineWidth = 2;
    g.setLineDash(pk.found ? [] : [4, 4]);
    g.beginPath(); g.arc(p.x, p.y, Math.max(7, 10 * k * 1.4), 0, 7); g.stroke();
    g.restore();
  }

  // detected balls
  for (const b of v.balls) {
    const p = lifted(b);
    const unsure = b.n === -1 || (b.conf !== undefined && b.conf < 0.35);
    g.save();
    g.lineWidth = v.selected === b ? 3.5 : 2;
    g.strokeStyle = v.selected === b ? GOLD : unsure ? '#ff9b52' : b.n === 0 ? '#ffffff' : 'rgba(255,255,255,0.55)';
    g.beginPath(); g.arc(p.x, p.y, p.r + 3, 0, 7); g.stroke();
    g.restore();
  }

  // corner handles while editing
  if (v.editCorners) v.corners.forEach((c, i) => {
    const p = S(c);
    g.fillStyle = i === v.activeCorner ? GOLD : BLUE; g.beginPath(); g.arc(p.x, p.y, 12, 0, 7); g.fill();
    g.strokeStyle = '#03121f'; g.lineWidth = 2; g.stroke();
  });

  if (v.shot) drawShot(g, v.shot, t => lifted(t), floor, Math.max(2, 3 * Math.min(1, k * 2)));
}

// shot overlay. P(t) projects a table point at ball height, returns {x,y,r}.
function drawShot(g, st, P, floorP, w) {
  const ghost = P(st.ghost), cue = P(st.cue), obj = P(st.obj);
  // follow-up shot, faint
  if (st.nextShot && st.end) {
    const n = st.nextShot;
    polyline(g, densify([st.end, n.ghost]).map(P), 'rgba(255,255,255,0.45)', w * 0.6, [5, 6]);
    polyline(g, densify(n.objPath).map(P), 'rgba(255,210,74,0.5)', w * 0.6, [5, 6], true);
  }
  polyline(g, densify([st.cue, st.ghost]).map(P), WHITE, w, [9, 7]);
  // ghost ball outline
  g.save(); g.strokeStyle = WHITE; g.lineWidth = 1.8; g.setLineDash([4, 3]);
  g.beginPath(); g.arc(ghost.x, ghost.y, ghost.r, 0, 7); g.stroke(); g.restore();
  polyline(g, densify(st.objPath).map(P), GOLD, w * 1.15, [], true);
  g.save(); g.strokeStyle = GOLD; g.lineWidth = 3; g.beginPath(); g.arc(obj.x, obj.y, obj.r + 4, 0, 7); g.stroke(); g.restore();
  if (st.end && st.cuePath && st.cuePath.length > 1) {
    polyline(g, densify([st.ghost, ...st.cuePath.slice(1)]).map(P), BLUE, w, [3, 6], true);
    const e = P(st.end);
    g.save();
    g.fillStyle = 'rgba(79,176,255,0.28)'; g.strokeStyle = BLUE; g.lineWidth = 2.5;
    g.beginPath(); g.arc(e.x, e.y, e.r * 1.05, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.arc(e.x, e.y, e.r * 1.7, 0, 7); g.setLineDash([4, 4]); g.stroke();
    g.restore();
  }
  g.save(); g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.beginPath(); g.arc(cue.x, cue.y, cue.r + 4, 0, 7); g.stroke(); g.restore();
}

// ---- top-down view ----------------------------------------------------------------
// rot: number of quarter turns (0-3) so the drawing matches the photo.
export function topViewport(cssW, L, W, rot, maxH = Infinity) {
  const tw = L + 2 * MARGIN, th = W + 2 * MARGIN;
  const vert = rot % 2 === 1;
  const s = Math.min(cssW / (vert ? th : tw), maxH / (vert ? tw : th));
  const cssH = (vert ? tw : th) * s;
  const m = new DOMMatrix();
  const w0 = (vert ? th : tw) * s;
  const ox = (cssW - w0) / 2;
  m.translateSelf(ox, 0);
  if (rot === 1) m.translateSelf(th * s, 0).rotateSelf(90);
  if (rot === 2) m.translateSelf(tw * s, th * s).rotateSelf(180);
  if (rot === 3) m.translateSelf(0, tw * s).rotateSelf(270);
  m.scaleSelf(s, s).translateSelf(MARGIN, MARGIN);
  const inv = m.inverse();
  return { s, cssH, m, toTable: p => { const q = inv.transformPoint(new DOMPoint(p.x, p.y)); return { x: q.x, y: q.y }; }, textRot: -rot * Math.PI / 2 };
}

export function drawTop(g, vp, v) {
  const { L, W } = v;
  g.save();
  g.setTransform(g.getTransform().multiply(vp.m));
  const c = CUSHION;
  // rails, cushions, bed
  const wood = g.createLinearGradient(0, -MARGIN, 0, W + MARGIN);
  wood.addColorStop(0, '#6e3b1d'); wood.addColorStop(0.5, '#4b2510'); wood.addColorStop(1, '#5e3017');
  g.fillStyle = wood; g.fillRect(-MARGIN, -MARGIN, L + 2 * MARGIN, W + 2 * MARGIN);
  g.fillStyle = '#1d8a3c'; g.fillRect(-c, -c, L + 2 * c, W + 2 * c);
  g.fillStyle = '#25a046'; g.fillRect(0, 0, L, W);
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 0.15; g.setLineDash([0.6, 1]);
  g.beginPath(); g.moveTo(L / 5, 0); g.lineTo(L / 5, W); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#efe4c8';
  for (let i = 1; i < 8; i++) if (i !== 4) for (const yy of [-(MARGIN + c) / 2, W + (MARGIN + c) / 2]) { g.beginPath(); g.arc((L * i) / 8, yy, 0.35, 0, 7); g.fill(); }
  for (let i = 1; i < 4; i++) for (const xx of [-(MARGIN + c) / 2, L + (MARGIN + c) / 2]) { g.beginPath(); g.arc(xx, (W * i) / 4, 0.35, 0, 7); g.fill(); }
  for (const p of pockets(L, W)) {
    const off = p.kind === 'corner' ? 0.8 : 0.5;
    g.fillStyle = '#050505'; g.beginPath();
    g.arc(p.x - p.nx * off, p.y - p.ny * off, (p.kind === 'corner' ? POCKET.corner * 0.55 : POCKET.side * 0.5), 0, 7); g.fill();
  }
  // balls (in table units: radius R)
  for (const b of v.balls) {
    const unsure = b.n === -1 || (b.conf !== undefined && b.conf < 0.35);
    drawBall(g, b.x, b.y, b.n, R, { ring: v.selected === b ? GOLD : unsure ? '#ff9b52' : null, textRot: vp.textRot });
  }
  g.restore();
  if (v.shot) {
    const P = t => { const q = vp.m.transformPoint(new DOMPoint(t.x, t.y)); return { x: q.x, y: q.y, r: R * vp.s }; };
    drawShot(g, v.shot, P, P, Math.max(2, vp.s * 0.3));
  }
}
