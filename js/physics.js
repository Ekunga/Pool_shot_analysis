// Shot geometry, make-probability model and cue-ball position simulation.
import { R, POCKET, pockets, sub, add, mul, dot, len, dist, norm, segDist, deg } from './geometry.js';

// Aim error (standard deviation of cue-ball direction, radians) per skill level.
export const SKILL_SIGMA = {
  beginner: 0.30 * Math.PI / 180,
  intermediate: 0.17 * Math.PI / 180,
  advanced: 0.10 * Math.PI / 180,
  pro: 0.06 * Math.PI / 180,
};

// Roll distance (inches) the cue ball would travel on the cloth at each speed.
export const SPEEDS = [
  { name: 'soft', D: 35 },
  { name: 'medium-soft', D: 65 },
  { name: 'medium', D: 105 },
  { name: 'firm', D: 160 },
  { name: 'hard', D: 240 },
];

// s = forward (+) / backward (-) bend of the cue ball after contact, as a
// fraction of the object-ball direction component (2/7 is natural roll).
export const SPINS = [
  { name: 'stun', tip: 'center', s: 0 },
  { name: 'follow', tip: 'above center', s: 0.29 },
  { name: 'draw', tip: 'below center', s: -0.5 },
  { name: 'soft draw', tip: 'just below center', s: -0.22 },
];

const MAX_CUT = 80 * Math.PI / 180;
const CORNER_MAX_APPROACH = 52 * Math.PI / 180;
const SIDE_MAX_APPROACH = 62 * Math.PI / 180;
const CUSHION_LOSS = 0.62;

// Gaussian error function (Abramowitz & Stegun 7.1.26).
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

const inBounds = (p, L, W, slack = 0.15) =>
  p.x >= R - slack && p.x <= L - R + slack && p.y >= R - slack && p.y <= W - R + slack;

export function hitFraction(cut) {
  const f = 1 - Math.sin(cut);
  const marks = [[1, 'full ball'], [0.75, '3/4 ball'], [0.5, '1/2 ball'], [0.25, '1/4 ball'], [0.12, '1/8 ball'], [0, 'very thin']];
  let best = marks[0];
  for (const m of marks) if (Math.abs(m[0] - f) < Math.abs(best[0] - f)) best = m;
  return best[1];
}

// Every pocketing line (direct and one-rail bank) for `obj` to each pocket.
// balls: every ball on the table (including cue and obj).
export function shotsOnBall(table, cue, obj, balls, { sigma, banks = true }) {
  const { L, W } = table;
  const out = [];
  for (const P of pockets(L, W)) {
    tryShot(P, null, P);
    if (banks) {
      const rails = [
        { name: 'top rail', axis: 'y', v: R }, { name: 'bottom rail', axis: 'y', v: W - R },
        { name: 'left rail', axis: 'x', v: R }, { name: 'right rail', axis: 'x', v: L - R },
      ];
      for (const rail of rails) {
        // skip rails that the pocket itself sits on
        if (rail.axis === 'y' && Math.abs(P.y - rail.v) < 3) continue;
        if (rail.axis === 'x' && Math.abs(P.x - rail.v) < 3) continue;
        const M = rail.axis === 'y' ? { x: P.x, y: 2 * rail.v - P.y } : { x: 2 * rail.v - P.x, y: P.y };
        const dir = sub(M, obj);
        const t = rail.axis === 'y' ? (rail.v - obj.y) / dir.y : (rail.v - obj.x) / dir.x;
        if (!(t > 0 && t < 1)) continue;
        const B = add(obj, mul(dir, t));
        if (rail.axis === 'y') {
          if (B.x < 7 || B.x > L - 7 || Math.abs(B.x - L / 2) < 5) continue;
        } else if (B.y < 6 || B.y > W - 6) continue;
        tryShot(P, { ...B, rail: rail.name }, B);
      }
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
    // cue must not reach the object ball before the ghost position
    if (segDist(obj, cue, sub(ghost, mul(vn, 0.08))) < 2 * R - 0.03) return;
    if (!pathClear(cue, ghost, balls, [cue, obj])) return;
    const legs = bank ? [[obj, bank], [bank, P]] : [[obj, P]];
    for (const [a, b] of legs) if (!pathClear(a, b, balls, [cue, obj])) return;
    // pocket acceptance
    const inDir = norm(sub(P, legs[legs.length - 1][0]));
    const approach = Math.acos(Math.max(-1, Math.min(1, -(inDir.x * P.nx + inDir.y * P.ny))));
    if (approach > (P.kind === 'corner' ? CORNER_MAX_APPROACH : SIDE_MAX_APPROACH)) return;
    const mouth = P.kind === 'corner' ? POCKET.corner : POCKET.side;
    const tol = (mouth / 2) * Math.cos(approach) - 0.55 * R;
    if (tol <= 0.1) return;
    const dOP = legs.reduce((s, [a, b]) => s + dist(a, b), 0);
    let angTol = tol / Math.max(dOP, 2);
    if (bank) angTol *= 0.5;
    const allow = (angTol * 2 * R * cosCut) / (dCG + 2 * R);
    let p = erf(allow / (sigma * Math.SQRT2));
    if (cut > 70 * Math.PI / 180) p *= 0.85;
    out.push({
      target: obj.n, obj: { x: obj.x, y: obj.y }, pocket: P, bank, ghost, cue: { x: cue.x, y: cue.y },
      d, vn, cut, cutDeg: deg(cut), dCG, dOP, makeP: p, hit: hitFraction(cut),
      objPath: bank ? [obj, bank, P].map(q => ({ x: q.x, y: q.y })) : [{ x: obj.x, y: obj.y }, { x: P.x, y: P.y }],
    });
  }
}

// Trace the cue ball after contact. Returns end point, path and fouls.
export function traceCue(table, start, dir, budget, balls) {
  const { L, W } = table;
  const lo = { x: R, y: R }, hi = { x: L - R, y: W - R };
  const P = pockets(L, W);
  let p = { ...start }, d = norm(dir), left = budget;
  const path = [{ ...p }];
  for (let bounce = 0; bounce < 7 && left > 0.2; bounce++) {
    const tx = d.x > 0 ? (hi.x - p.x) / d.x : d.x < 0 ? (lo.x - p.x) / d.x : Infinity;
    const ty = d.y > 0 ? (hi.y - p.y) / d.y : d.y < 0 ? (lo.y - p.y) / d.y : Infinity;
    const tw = Math.max(0, Math.min(tx, ty));
    const s = Math.min(left, tw);
    const q = add(p, mul(d, s));
    for (const pk of P) {
      const cap = (pk.kind === 'corner' ? POCKET.corner * 0.565 : POCKET.side * 0.48);
      const px = { x: pk.x, y: pk.kind === 'side' ? (pk.y < 0 ? 0 : W) : pk.y };
      if (segDist(px, p, q) < cap) { path.push(q); return { end: q, path, scratch: true }; }
    }
    for (const o of balls) {
      if (segDist(o, p, q) < 2 * R - 0.02) { path.push(q); return { end: q, path, kiss: o.n }; }
    }
    path.push(q);
    p = q; left -= s;
    if (s >= tw - 1e-6 && left > 0.2) {
      if (tw === tx) d = { x: -d.x, y: d.y }; else d = { x: d.x, y: -d.y };
      left *= CUSHION_LOSS;
    }
  }
  return { end: p, path };
}

// All speed/spin variations of a shot that pocket the ball and leave the
// cue ball safely on the table. `others` excludes cue and object ball.
export function positionPlays(table, shot, others) {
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
    for (const spin of SPINS) {
      if (spin.s < 0 && sp.D < 50) continue;            // draw needs some pace
      const decay = spin.s < 0 ? Math.max(0, 1 - shot.dCG / (sp.D * 0.8)) : 1;
      const s = spin.s * decay;
      if (spin.s < 0 && s > -0.08) continue;           // draw wore off
      const u = add(mul(tan, sinC), mul(shot.d, s * cosC));
      const ul = len(u);
      const run = (k) => ul < 0.03 ? { end: shot.ghost, path: [shot.ghost] } :
        traceCue(table, shot.ghost, u, Dc * k * ul * ul, others);
      const main = run(1);
      if (main.scratch || main.kiss !== undefined) continue;
      const risky = [0.8, 1.2].some(k => { const r = run(k); return r.scratch; });
      let p = shot.makeP * (1 - sp.D / 2000) * (spin.s < 0 ? 0.97 : 1) * (risky ? 0.8 : 1);
      plays.push({ ...shot, speed: sp.name, spin: spin.name, tip: spin.tip, makeP: p, risky, end: main.end, cuePath: main.path });
    }
  }
  return plays;
}

// Best single make probability for the cue ball sitting at `cue`.
export function bestMake(table, cue, targets, balls, sigma) {
  let best = 0, shot = null;
  for (const o of targets) {
    for (const s of shotsOnBall(table, cue, o, balls, { sigma, banks: false })) {
      if (s.makeP > best) { best = s.makeP; shot = s; }
    }
  }
  return { p: best, shot };
}
