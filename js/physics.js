// Shot geometry, make-probability model and cue-ball position simulation.
import { R, POCKET, pockets, sub, add, mul, dot, len, dist, norm, segDist, deg } from './geometry.js';

// Aim error (standard deviation of the cue-ball direction) per accuracy level.
export const ACCURACY = {
  learning: { label: 'Learning', sigma: 0.32 },
  social: { label: 'Social player', sigma: 0.2 },
  club: { label: 'Club player', sigma: 0.12 },
  strong: { label: 'Strong player', sigma: 0.07 },
};
export const sigmaFor = level => ((ACCURACY[level] || ACCURACY.social).sigma * Math.PI) / 180;

// Roll distance (inches) the cue ball would travel on the cloth at each pace.
export const SPEEDS = [
  { name: 'gentle', power: 1, D: 30 },
  { name: 'soft', power: 2, D: 55 },
  { name: 'medium', power: 3, D: 90 },
  { name: 'firm', power: 4, D: 140 },
  { name: 'hard', power: 5, D: 210 },
];

// The techniques a player can choose. s = how much the cue ball bends forward
// (+) or back (-) after contact, as a fraction of the object-ball direction
// component (natural roll is 2/7). tip = where to strike the cue ball
// (x: -1 left .. 1 right, y: -1 bottom .. 1 top).
export const TECHNIQUES = {
  straight: { label: 'Straight shot', hint: 'centre ball, cue ball rolls through', s: 0.29, tip: { x: 0, y: 0 } },
  forward: { label: 'Forward (top spin)', hint: 'strike above centre to follow through', s: 0.45, tip: { x: 0, y: 0.55 } },
  stun: { label: 'Stun', hint: 'just below centre so the cue ball stops dead on contact', s: 0, tip: { x: 0, y: -0.25 } },
  back: { label: 'Back spin', hint: 'strike low to draw the cue ball back', s: -0.5, tip: { x: 0, y: -0.65 } },
  side: { label: 'Side (English)', hint: 'strike left or right to change the angle off a cushion', tip: { x: 0.55, y: 0 } },
};

// Build the cue actions a player can play from their chosen techniques.
export function actionsFor(techniques) {
  const set = new Set(techniques && techniques.length ? techniques : ['straight']);
  set.add('straight');
  const base = ['straight', 'forward', 'stun', 'back'].filter(t => set.has(t));
  const acts = base.map(t => ({ key: t, label: TECHNIQUES[t].label, s: TECHNIQUES[t].s, tip: { ...TECHNIQUES[t].tip }, side: 0 }));
  if (set.has('side')) {
    for (const t of base) for (const side of [-1, 1]) {
      acts.push({
        key: `${t}-${side < 0 ? 'left' : 'right'}`,
        label: `${TECHNIQUES[t].label} with ${side < 0 ? 'left' : 'right'} side`,
        s: TECHNIQUES[t].s, side, tip: { x: side * 0.55, y: TECHNIQUES[t].tip.y },
      });
    }
  }
  return acts;
}

const MAX_CUT = 80 * Math.PI / 180;
const CORNER_MAX_APPROACH = 52 * Math.PI / 180;
const SIDE_MAX_APPROACH = 60 * Math.PI / 180;
const CUSHION_LOSS = 0.62;
const SIDE_BEND = 0.32; // how much side spin bends the rebound off the first cushion

function erf(x) {
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}

function pathClear(a, b, balls, skip, gap = 2 * R - 0.02) {
  for (const o of balls) {
    if (skip.includes(o)) continue;
    if (segDist(o, a, b) < gap) return false;
  }
  return true;
}

const inBounds = (p, L, W, slack = 0.15) => p.x >= R - slack && p.x <= L - R + slack && p.y >= R - slack && p.y <= W - R + slack;

export function hitFraction(cut) {
  const f = 1 - Math.sin(cut);
  const marks = [[1, 'full ball'], [0.75, '3/4 ball'], [0.5, '1/2 ball'], [0.25, '1/4 ball'], [0.12, '1/8 ball'], [0, 'very thin']];
  let best = marks[0];
  for (const m of marks) if (Math.abs(m[0] - f) < Math.abs(best[0] - f)) best = m;
  return best[1];
}

// Every pocketing line (direct and one-cushion bank) for obj into each pocket.
// balls: every ball on the table including cue and obj (same objects).
export function shotsOnBall(table, cue, obj, balls, { sigma, banks = true }) {
  const { L, W } = table;
  const out = [];
  for (const P of pockets(L, W)) {
    tryShot(P, null, P);
    if (!banks) continue;
    const rails = [
      { name: 'top', axis: 'y', v: R }, { name: 'bottom', axis: 'y', v: W - R },
      { name: 'left', axis: 'x', v: R }, { name: 'right', axis: 'x', v: L - R },
    ];
    for (const rail of rails) {
      if (rail.axis === 'y' && Math.abs(P.y - rail.v) < 3) continue;
      if (rail.axis === 'x' && Math.abs(P.x - rail.v) < 3) continue;
      const M = rail.axis === 'y' ? { x: P.x, y: 2 * rail.v - P.y } : { x: 2 * rail.v - P.x, y: P.y };
      const dir = sub(M, obj);
      const t = rail.axis === 'y' ? (rail.v - obj.y) / dir.y : (rail.v - obj.x) / dir.x;
      if (!(t > 0 && t < 1)) continue;
      const B = add(obj, mul(dir, t));
      if (rail.axis === 'y') { if (B.x < 6 || B.x > L - 6 || Math.abs(B.x - L / 2) < 4.5) continue; }
      else if (B.y < 5 || B.y > W - 5) continue;
      tryShot(P, { x: B.x, y: B.y, rail: rail.name }, B);
    }
  }
  return out;

  function tryShot(P, bank, aim) {
    const d = norm(sub(aim, obj));
    const ghost = sub(obj, mul(d, 2 * R));
    if (!inBounds(ghost, L, W)) return;
    const v = sub(ghost, cue);
    const dCG = len(v);
    if (dCG < 0.3) return;
    const vn = norm(v);
    const cosCut = dot(vn, d);
    const cut = Math.acos(Math.max(-1, Math.min(1, cosCut)));
    if (cut > MAX_CUT) return;
    if (segDist(obj, cue, sub(ghost, mul(vn, 0.08))) < 2 * R - 0.03) return;
    if (!pathClear(cue, ghost, balls, [cue, obj])) return;
    const legs = bank ? [[obj, bank], [bank, P]] : [[obj, P]];
    for (const [a, b] of legs) if (!pathClear(a, b, balls, [cue, obj])) return;
    const inDir = norm(sub(P, legs[legs.length - 1][0]));
    const approach = Math.acos(Math.max(-1, Math.min(1, -(inDir.x * P.nx + inDir.y * P.ny))));
    if (approach > (P.kind === 'corner' ? CORNER_MAX_APPROACH : SIDE_MAX_APPROACH)) return;
    const mouth = P.kind === 'corner' ? POCKET.corner : POCKET.side;
    const tol = (mouth / 2) * Math.cos(approach) - 0.55 * R;
    if (tol <= 0.08) return;
    const dOP = legs.reduce((s, [a, b]) => s + dist(a, b), 0);
    let angTol = tol / Math.max(dOP, 2);
    if (bank) angTol *= 0.5;
    const allow = (angTol * 2 * R * cosCut) / (dCG + 2 * R);
    let p = erf(allow / (sigma * Math.SQRT2));
    if (cut > 70 * Math.PI / 180) p *= 0.85;
    out.push({
      target: obj.n, obj: { x: obj.x, y: obj.y }, pocket: P, bank, ghost, cue: { x: cue.x, y: cue.y },
      d, vn, cut, cutDeg: deg(cut), dCG, dOP, makeP: p, potP: p, hit: hitFraction(cut),
      objPath: (bank ? [obj, bank, P] : [obj, P]).map(q => ({ x: q.x, y: q.y })),
    });
  }
}

// Trace the cue ball after contact. side (-1 left, 1 right) bends the
// rebound off the first cushion toward the side struck.
export function traceCue(table, start, dir, budget, balls, side = 0) {
  const { L, W } = table;
  const lo = { x: R, y: R }, hi = { x: L - R, y: W - R };
  const P = pockets(L, W);
  let p = { ...start }, d = norm(dir), left = budget, cushions = 0;
  const path = [{ ...p }];
  for (let bounce = 0; bounce < 7 && left > 0.2; bounce++) {
    const tx = d.x > 0 ? (hi.x - p.x) / d.x : d.x < 0 ? (lo.x - p.x) / d.x : Infinity;
    const ty = d.y > 0 ? (hi.y - p.y) / d.y : d.y < 0 ? (lo.y - p.y) / d.y : Infinity;
    const tw = Math.max(0, Math.min(tx, ty));
    const s = Math.min(left, tw);
    const q = add(p, mul(d, s));
    for (const pk of P) {
      const cap = pk.kind === 'corner' ? POCKET.corner * 0.565 : POCKET.side * 0.48;
      const px = { x: pk.x, y: pk.kind === 'side' ? (pk.y < 0 ? 0 : W) : pk.y };
      if (segDist(px, p, q) < cap) { path.push(q); return { end: q, path, scratch: true, cushions }; }
    }
    for (const o of balls) {
      if (segDist(o, p, q) < 2 * R - 0.02) { path.push(q); return { end: q, path, kiss: o.n, cushions }; }
    }
    path.push(q);
    p = q; left -= s;
    if (s >= tw - 1e-6 && left > 0.2) {
      const dIn = d;
      d = tw === tx ? { x: -d.x, y: d.y } : { x: d.x, y: -d.y };
      if (side && cushions === 0) {
        // left side (side = -1) throws the ball to the left of its incoming path
        const leftOf = { x: dIn.y, y: -dIn.x };
        d = norm(add(d, mul(leftOf, -side * SIDE_BEND)));
        const n = tw === tx ? { x: -Math.sign(dIn.x), y: 0 } : { x: 0, y: -Math.sign(dIn.y) };
        if (dot(d, n) < 0.15) d = norm(add(d, mul(n, 0.15 - dot(d, n)))); // still leaves the cushion
      }
      cushions++;
      left *= CUSHION_LOSS;
    }
  }
  return { end: p, path, cushions };
}

// All pace / technique variations of a shot that pot the ball and leave the
// cue ball safely on the table. others excludes cue and object ball.
export function positionPlays(table, shot, others, actions) {
  const plays = [];
  const t = sub(shot.vn, mul(shot.d, Math.cos(shot.cut)));
  const tl = len(t);
  const tan = tl > 1e-4 ? mul(t, 1 / tl) : { x: 0, y: 0 };
  const sinC = Math.sin(shot.cut), cosC = Math.cos(shot.cut);
  for (const sp of SPEEDS) {
    const Dc = sp.D - shot.dCG;
    if (Dc <= 0) continue;
    const objBudget = Dc * cosC * cosC * (shot.bank ? 0.6 : 1);
    if (objBudget < shot.dOP + 4) continue;
    for (const act of actions) {
      let s = act.s;
      if (act.s < 0) {
        if (sp.D < 50) continue;                         // back spin needs pace
        s *= Math.max(0, 1 - shot.dCG / (sp.D * 0.8));    // and wears off with distance
        if (s > -0.08) continue;
      }
      if (act.s === 0 && shot.dCG > sp.D * 0.45) continue; // a stun needs the ball still sliding
      if (act.s === 0.29 && shot.dCG < 8 && sp.D > 100) s = 0.12; // short firm centre ball is nearly a stun
      const u = add(mul(tan, sinC), mul(shot.d, s * cosC));
      const ul = len(u);
      const run = k => (ul < 0.03 ? { end: shot.ghost, path: [shot.ghost], cushions: 0 } : traceCue(table, shot.ghost, u, Dc * k * ul * ul, others, act.side));
      const main = run(1);
      if (main.scratch || main.kiss !== undefined) continue;
      const risky = [0.8, 1.2].some(k => run(k).scratch);
      const pen = (1 - sp.D / 2200) * (act.s < 0 ? 0.97 : 1) * (act.side ? 0.92 : 1) * (risky ? 0.8 : 1);
      plays.push({ ...shot, speed: sp.name, power: sp.power, action: act, makeP: shot.potP * pen, risky, end: main.end, cuePath: main.path, cushions: main.cushions });
    }
  }
  return plays;
}

export function bestMake(table, cue, targets, balls, sigma) {
  let best = 0, shot = null;
  for (const o of targets) {
    for (const s of shotsOnBall(table, cue, o, balls, { sigma, banks: false })) {
      if (s.makeP > best) { best = s.makeP; shot = s; }
    }
  }
  return { p: best, shot };
}
