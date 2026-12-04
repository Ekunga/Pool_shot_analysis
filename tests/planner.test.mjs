// Run with: node tests/planner.test.mjs
import assert from 'node:assert/strict';
import { suggest, legalTargets } from '../js/planner.js';
import { shotsOnBall, actionsFor, sigmaFor, traceCue } from '../js/physics.js';
import { homography, applyH, invertH, setBallSet, R } from '../js/geometry.js';

setBallSet('redyellow');
const T = balls => ({ L: 84, W: 42, balls });

// homography round trip
{
  const src = [{ x: 10, y: 20 }, { x: 300, y: 40 }, { x: 280, y: 200 }, { x: 30, y: 190 }];
  const dst = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }];
  const H = homography(src, dst), Hi = invertH(H);
  const q = applyH(H, 120, 90), p = applyH(Hi, q.x, q.y);
  assert.ok(Math.abs(p.x - 120) < 1e-6 && Math.abs(p.y - 90) < 1e-6);
}

// a blocked line is rejected
{
  const cue = { n: 0, x: 20, y: 21 }, obj = { n: 1, x: 70, y: 21 }, block = { n: 9, x: 45, y: 21 };
  const shots = shotsOnBall(T([]), cue, obj, [cue, obj, block], { sigma: sigmaFor('club'), banks: false });
  assert.ok(shots.every(s => s.pocket.kind !== 'corner' || s.cutDeg > 5), 'no straight line through the yellow');
}

// group rules: open = any colour, reds = reds then black
{
  const balls = [{ n: 1, x: 1, y: 1 }, { n: 9, x: 2, y: 2 }, { n: 8, x: 3, y: 3 }];
  assert.equal(legalTargets('open', balls).length, 2);
  assert.deepEqual(legalTargets('solids', balls).map(b => b.n), [1]);
  assert.deepEqual(legalTargets('stripes', [{ n: 8, x: 3, y: 3 }]).map(b => b.n), [8]);
}

// side spin changes the rebound angle off a cushion
{
  const a = traceCue(T([]), { x: 40, y: 21 }, { x: 0.3, y: -1 }, 60, [], 0);
  const l = traceCue(T([]), { x: 40, y: 21 }, { x: 0.3, y: -1 }, 60, [], -1);
  const r = traceCue(T([]), { x: 40, y: 21 }, { x: 0.3, y: -1 }, 60, [], 1);
  assert.ok(Math.abs(l.end.x - a.end.x) > 1 && Math.abs(r.end.x - a.end.x) > 1, 'side bends the path');
  assert.ok((l.end.x - a.end.x) * (r.end.x - a.end.x) < 0, 'left and right bend opposite ways');
}

// techniques limit the suggestion
{
  const balls = [{ n: 0, x: 30, y: 21 }, { n: 1, x: 60, y: 21 }, { n: 2, x: 20, y: 10 }, { n: 9, x: 50, y: 35 }, { n: 8, x: 70, y: 8 }];
  const only = suggest(T(balls), { group: 'solids', actions: actionsFor(['straight']), sigma: sigmaFor('club') });
  assert.ok(only.best, 'has a best shot');
  assert.ok([only.best, ...only.options].every(o => !o.action || o.action.key === 'straight'), 'only straight shots offered');
  const all = suggest(T(balls), { group: 'solids', actions: actionsFor(['straight', 'forward', 'stun', 'back', 'side']), sigma: sigmaFor('club') });
  assert.ok(all.best.value >= only.best.value - 1e-9, 'more techniques never make it worse');
  assert.ok(isFinite(all.best.end.x), 'cue ball finish given');
  console.log('best:', all.best.target, all.best.pocket.id, all.best.action.label, all.best.speed, `pot ${(all.best.makeP * 100).toFixed(0)}%`, `next ${(all.best.nextP * 100).toFixed(0)}%`);
}

// open table picks a colour; reds only pots reds
{
  const balls = [{ n: 0, x: 42, y: 30 }, { n: 1, x: 60, y: 10 }, { n: 2, x: 20, y: 12 }, { n: 9, x: 70, y: 32 }, { n: 10, x: 15, y: 30 }, { n: 8, x: 42, y: 15 }];
  const reds = suggest(T(balls), { group: 'solids', actions: actionsFor(['straight', 'stun']), sigma: sigmaFor('social') });
  assert.ok([reds.best, ...reds.options].every(o => o.target >= 1 && o.target <= 7));
  const yel = suggest(T(balls), { group: 'stripes', actions: actionsFor(['straight', 'stun']), sigma: sigmaFor('social') });
  assert.ok([yel.best, ...yel.options].every(o => o.target >= 9));
  const open = suggest(T(balls), { group: 'open', actions: actionsFor(['straight', 'stun']), sigma: sigmaFor('social') });
  assert.ok(open.best.target !== 8);
}
assert.equal(R, 1);
console.log('all planner tests passed');
