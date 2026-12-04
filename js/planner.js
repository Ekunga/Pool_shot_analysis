// Run-out planner: beam search over sequences of shots with position play.
import { isSolid, isStripe, dist } from './geometry.js';
import { SKILL_SIGMA, shotsOnBall, positionPlays, bestMake } from './physics.js';

export const GAMES = {
  '8ball': '8-ball',
  '9ball': '9-ball',
  '10ball': '10-ball',
  'clear': 'Clear the table',
};

function legalTargets(game, group, balls) {
  const obj = balls.filter(b => b.n > 0);
  if (!obj.length) return [];
  if (game === '8ball') {
    const mine = obj.filter(b => (group === 'solids' ? isSolid(b.n) : isStripe(b.n)));
    if (mine.length) return mine;
    return obj.filter(b => b.n === 8);
  }
  if (game === '9ball' || game === '10ball') {
    const lo = Math.min(...obj.map(b => b.n));
    return obj.filter(b => b.n === lo);
  }
  return obj.filter(b => b.n !== -1);
}

function isWin(game, potted, remaining) {
  if (game === '8ball') return potted.n === 8;
  if (game === '9ball') return potted.n === 9 || !remaining.some(b => b.n > 0);
  if (game === '10ball') return potted.n === 10 || !remaining.some(b => b.n > 0);
  return !remaining.some(b => b.n > 0);
}

// Options for the shot being played right now, for a "what are my choices" list.
function immediateOptions(table, cue, balls, game, group, sigma, banks) {
  const targets = legalTargets(game, group, balls);
  const all = [cue, ...balls];
  const shots = targets.flatMap(t => shotsOnBall(table, cue, t, all, { sigma, banks }));
  shots.sort((a, b) => b.makeP - a.makeP);
  return shots.slice(0, 8);
}

function planGroup(table, balls0, cue0, opts) {
  const { game, group, sigma, banks, beam = 12, perState = 6 } = opts;
  const start = { cue: cue0, balls: balls0, steps: [], logP: 0, h: 0 };
  let frontier = [start];
  const done = [];
  let bestPartial = start;
  const maxDepth = balls0.filter(b => b.n > 0).length + 1;

  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const next = [];
    for (const st of frontier) {
      const targets = legalTargets(game, group, st.balls);
      if (!targets.length) continue;
      const cueObj = { n: 0, x: st.cue.x, y: st.cue.y };
      const all = [cueObj, ...st.balls];
      const cands = [];
      for (const t of targets) {
        for (const shot of shotsOnBall(table, cueObj, t, all, { sigma, banks })) {
          if (shot.makeP < 0.04) continue;
          const others = st.balls.filter(b => b !== t);
          const plays = positionPlays(table, shot, others);
          const win = isWin(game, t, others);
          let kept = [];
          for (const play of plays) {
            if (win) {
              kept.push({ play, value: st.logP + Math.log(play.makeP), q: 1, win });
              continue;
            }
            const nextTargets = legalTargets(game, group, others);
            const cueNext = { n: 0, x: play.end.x, y: play.end.y };
            const q = bestMake(table, cueNext, nextTargets, [cueNext, ...others], sigma);
            if (q.p < 0.03) continue;
            kept.push({ play, value: st.logP + Math.log(play.makeP) + Math.log(q.p), q: q.p, nextShot: q.shot, win });
          }
          kept.sort((a, b) => b.value - a.value);
          cands.push(...kept.slice(0, 3).map(k => ({ ...k, t, others })));
        }
      }
      cands.sort((a, b) => b.value - a.value);
      // keep variety: at most two plays per target/pocket pair
      const seen = new Map();
      let n = 0;
      for (const c of cands) {
        const key = c.t.n + c.play.pocket.id + (c.play.bank ? c.play.bank.rail : '');
        const k = seen.get(key) || 0;
        if (k >= 2) continue;
        seen.set(key, k + 1);
        const step = { ...c.play, nextP: c.q, nextShot: c.nextShot ? { target: c.nextShot.target, pocket: c.nextShot.pocket.name, cutDeg: c.nextShot.cutDeg } : null, win: c.win };
        const child = { cue: c.play.end, balls: c.others, steps: [...st.steps, step], logP: st.logP + Math.log(c.play.makeP), h: c.value };
        if (c.win) done.push(child); else next.push(child);
        if (++n >= perState) break;
      }
      if (st.steps.length > bestPartial.steps.length || (st.steps.length === bestPartial.steps.length && st.logP > bestPartial.logP)) bestPartial = st;
    }
    next.sort((a, b) => b.h - a.h);
    // drop near-duplicate states (same balls, cue within 2")
    frontier = [];
    for (const s of next) {
      if (frontier.some(f => f.balls.length === s.balls.length && dist(f.cue, s.cue) < 2 && f.balls.every((b, i) => b === s.balls[i]))) continue;
      frontier.push(s);
      if (frontier.length >= beam) break;
    }
    for (const s of frontier) {
      if (s.steps.length > bestPartial.steps.length || (s.steps.length === bestPartial.steps.length && s.logP > bestPartial.logP)) bestPartial = s;
    }
  }
  done.sort((a, b) => b.logP - a.logP);
  return { complete: done[0] || null, partial: bestPartial, alternatives: done.slice(1, 4) };
}

// Main entry: table {L, W, balls:[{n,x,y}]}, options {game, group, skill, banks}.
export function planRun(table, options) {
  const sigma = SKILL_SIGMA[options.skill] || SKILL_SIGMA.intermediate;
  const banks = options.banks !== false;
  const cue = table.balls.find(b => b.n === 0);
  if (!cue) return { error: 'No cue ball found. Add the cue ball to the table to plan a run.' };
  const balls = table.balls.filter(b => b.n !== 0).map(b => ({ n: b.n, x: b.x, y: b.y }));
  if (!balls.length) return { error: 'No object balls on the table.' };
  const game = options.game || '8ball';
  const groups = game === '8ball'
    ? (options.group === 'open' || !options.group ? ['solids', 'stripes'] : [options.group])
    : [null];

  let best = null;
  for (const group of groups) {
    if (game === '8ball' && !balls.some(b => (group === 'solids' ? isSolid(b.n) : isStripe(b.n))) && !balls.some(b => b.n === 8)) continue;
    const r = planGroup(table, balls, { x: cue.x, y: cue.y }, { game, group, sigma, banks, beam: options.beam, perState: options.perState });
    const score = r.complete ? 100 + r.complete.logP : r.partial.steps.length + r.partial.logP / 100;
    if (!best || score > best.score) best = { ...r, group, score };
  }
  const options0 = immediateOptions(table, { n: 0, x: cue.x, y: cue.y }, balls, game, best?.group, sigma, banks);
  if (!best) return { error: 'Nothing to shoot at for that game and group.', options: options0 };
  const chosen = best.complete || best.partial;
  const targetsLeft = legalTargets(game, best.group, chosen.balls);
  return {
    group: best.group,
    complete: !!best.complete,
    steps: chosen.steps,
    runProbability: best.complete ? Math.exp(best.complete.logP) : 0,
    remainingAfter: targetsLeft.map(b => b.n),
    alternatives: (best.alternatives || []).map(a => ({ steps: a.steps, p: Math.exp(a.logP) })),
    options: options0,
  };
}
