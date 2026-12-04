// Run with: node tests/planner.test.mjs
import assert from 'node:assert/strict';
import { planRun } from '../js/planner.js';
import { shotsOnBall, SKILL_SIGMA } from '../js/physics.js';
import { homography, applyH, invertH, setBallSet, R, POCKET } from '../js/geometry.js';

const T = (balls) => ({ L: 100, W: 50, balls });

// 1. straight-in shot exists and is very likely
{
  const cue = { n: 0, x: 50, y: 25 }, obj = { n: 1, x: 80, y: 25 };
  const shots = shotsOnBall(T([]), cue, obj, [cue, obj], { sigma: SKILL_SIGMA.advanced, banks: false });
  assert.ok(shots.length > 0, 'has shots');
  assert.ok(shots.every(s => s.cutDeg < 80));
}

// 2. blocked path is rejected
{
  const cue = { n: 0, x: 20, y: 25 }, obj = { n: 1, x: 80, y: 25 }, block = { n: 2, x: 50, y: 25 };
  const shots = shotsOnBall(T([]), cue, obj, [cue, obj, block], { sigma: SKILL_SIGMA.advanced, banks: false });
  assert.equal(shots.length, 0, 'cue path blocked by 2-ball');
}

// 3. homography round trip
{
  const src = [{ x: 10, y: 20 }, { x: 300, y: 40 }, { x: 280, y: 200 }, { x: 30, y: 190 }];
  const dst = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }];
  const H = homography(src, dst), Hi = invertH(H);
  const p = applyH(Hi, ...Object.values(applyH(H, 120, 90)));
  assert.ok(Math.abs(p.x - 120) < 1e-6 && Math.abs(p.y - 90) < 1e-6);
}

// 4. full 8-ball run-out on an open layout
{
  const balls = [
    { n: 0, x: 30, y: 30 }, { n: 1, x: 60, y: 15 }, { n: 2, x: 75, y: 38 }, { n: 3, x: 20, y: 10 },
    { n: 4, x: 85, y: 12 }, { n: 5, x: 40, y: 42 }, { n: 6, x: 55, y: 30 }, { n: 7, x: 12, y: 35 },
    { n: 8, x: 70, y: 25 }, { n: 9, x: 90, y: 40 }, { n: 10, x: 35, y: 20 }, { n: 12, x: 65, y: 44 },
  ];
  const t0 = Date.now();
  const r = planRun(T(balls), { game: '8ball', group: 'solids', skill: 'advanced' });
  const ms = Date.now() - t0;
  console.log(`8-ball plan: complete=${r.complete} steps=${r.steps.length} p=${(r.runProbability * 100).toFixed(1)}% in ${ms}ms`);
  for (const s of r.steps) console.log(`  ${s.target} -> ${s.pocket.name}${s.bank ? ' (bank ' + s.bank.rail + ')' : ''} cut ${s.cutDeg.toFixed(0)} ${s.speed}/${s.spin} make ${(s.makeP * 100).toFixed(0)}%`);
  assert.ok(r.steps.length >= 1);
  if (r.complete) assert.equal(r.steps.at(-1).target, 8, '8-ball last');
  assert.deepEqual(r.steps.slice(0, -1).map(s => s.target).every(n => n >= 1 && n <= 7), true);
}

// 5. 9-ball shoots in rotation
{
  const balls = [{ n: 0, x: 50, y: 25 }, { n: 1, x: 70, y: 10 }, { n: 2, x: 30, y: 40 }, { n: 9, x: 80, y: 30 }];
  const r = planRun(T(balls), { game: '9ball', skill: 'pro' });
  console.log('9-ball order:', r.steps.map(s => s.target).join(','), 'complete', r.complete);
  const order = r.steps.map(s => s.target);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
}
// 6. reds & yellows (English blackball): 2" balls, tighter pockets, 7 ft table
{
  setBallSet('redyellow');
  assert.equal(R, 1); assert.ok(POCKET.corner < 4);
  const balls = [
    { n: 0, x: 22, y: 24 }, { n: 1, x: 44, y: 9 }, { n: 2, x: 55, y: 28 }, { n: 3, x: 13, y: 6 },
    { n: 8, x: 50, y: 17 }, { n: 9, x: 66, y: 30 }, { n: 10, x: 26, y: 14 },
  ];
  const r = planRun({ L: 72, W: 36, balls }, { game: '8ball', group: 'open', skill: 'advanced' });
  console.log(`blackball plan: group=${r.group} complete=${r.complete} order=${r.steps.map(s => s.target).join(',')}`);
  assert.ok(r.steps.length >= 1);
  const groupOk = r.group === 'solids' ? n => n <= 7 : n => n >= 9;
  assert.ok(r.steps.slice(0, -1).every(s => groupOk(s.target)));
  if (r.complete) assert.equal(r.steps.at(-1).target, 8);
  setBallSet('numbered');
}
console.log('all planner tests passed');
