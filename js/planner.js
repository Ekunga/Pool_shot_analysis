// Shot selection: the best next shot (with where the cue ball finishes) and a
// run-out search behind it, for 8-ball with an open table, reds or yellows.
import { isSolid, isStripe, dist } from './geometry.js';
import { shotsOnBall, positionPlays, bestMake } from './physics.js';

const inGroup = (group, n) => (group === 'solids' ? isSolid(n) : isStripe(n));

// Balls you may pot next. group: 'open' | 'solids' (reds) | 'stripes' (yellows)
export function legalTargets(group, balls) {
  const obj = balls.filter(b => b.n > 0);
  if (group === 'open') {
    const any = obj.filter(b => isSolid(b.n) || isStripe(b.n));
    return any.length ? any : obj.filter(b => b.n === 8);
  }
  const mine = obj.filter(b => inGroup(group, b.n));
  return mine.length ? mine : obj.filter(b => b.n === 8);
}

// After potting `n` from `group`, which group are you on?
const groupAfter = (group, n) => (group === 'open' && n !== 8 ? (isSolid(n) ? 'solids' : 'stripes') : group);

function runSearch(table, balls0, cue0, group, opts) {
  const { sigma, banks, actions, beam = 14, perState = 6 } = opts;
  let frontier = [{ cue: cue0, balls: balls0, steps: [], logP: 0, h: 0 }];
  const done = [];
  let bestPartial = frontier[0];
  for (let depth = 0; depth <= 8 && frontier.length; depth++) {
    const next = [];
    for (const st of frontier) {
      const targets = legalTargets(group, st.balls);
      if (!targets.length) continue;
      const cueObj = { n: 0, x: st.cue.x, y: st.cue.y };
      const all = [cueObj, ...st.balls];
      const cands = [];
      for (const t of targets) {
        for (const shot of shotsOnBall(table, cueObj, t, all, { sigma, banks })) {
          if (shot.potP < 0.05) continue;
          const others = st.balls.filter(b => b !== t);
          const win = t.n === 8;
          const kept = [];
          for (const play of positionPlays(table, shot, others, actions)) {
            if (win) { kept.push({ play, value: st.logP + Math.log(play.makeP), q: 1 }); continue; }
            const cueNext = { n: 0, x: play.end.x, y: play.end.y };
            const q = bestMake(table, cueNext, legalTargets(group, others), [cueNext, ...others], sigma);
            if (q.p < 0.03) continue;
            kept.push({ play, value: st.logP + Math.log(play.makeP) + Math.log(q.p), q: q.p });
          }
          kept.sort((a, b) => b.value - a.value);
          cands.push(...kept.slice(0, 3).map(k => ({ ...k, t, others, win })));
        }
      }
      cands.sort((a, b) => b.value - a.value);
      const seen = new Map();
      let n = 0;
      for (const c of cands) {
        const key = c.t.n + c.play.pocket.id + (c.play.bank ? c.play.bank.rail : '');
        if ((seen.get(key) || 0) >= 2) continue;
        seen.set(key, (seen.get(key) || 0) + 1);
        const child = { cue: c.play.end, balls: c.others, steps: [...st.steps, { ...c.play, win: c.win }], logP: st.logP + Math.log(c.play.makeP), h: c.value };
        (c.win ? done : next).push(child);
        if (++n >= perState) break;
      }
    }
    next.sort((a, b) => b.h - a.h);
    frontier = [];
    for (const s of next) {
      if (frontier.some(f => f.balls.length === s.balls.length && dist(f.cue, s.cue) < 2 && f.balls.every((b, i) => b === s.balls[i]))) continue;
      frontier.push(s);
      if (frontier.length >= beam) break;
    }
    for (const s of frontier) if (s.steps.length > bestPartial.steps.length || (s.steps.length === bestPartial.steps.length && s.logP > bestPartial.logP)) bestPartial = s;
  }
  done.sort((a, b) => b.logP - a.logP);
  return { complete: done[0] || null, partial: bestPartial };
}

// table: {L, W, balls:[{n,x,y}]}; opts: {group, actions, sigma, banks}
export function suggest(table, opts) {
  const { group = 'open', actions, sigma, banks = true } = opts;
  const cue = table.balls.find(b => b.n === 0);
  if (!cue) return { error: 'No cue ball found. Tap "Add a ball" and place the cue ball.' };
  const balls = table.balls.filter(b => b.n > 0).map(b => ({ n: b.n, x: b.x, y: b.y }));
  // unknown balls (-1) stay on the table as obstacles
  const obstacles = table.balls.filter(b => b.n === -1).map(b => ({ n: -1, x: b.x, y: b.y }));
  const onTable = [...balls, ...obstacles];
  const targets = legalTargets(group, onTable);
  if (!targets.length) return { error: 'There is nothing left to pot for that colour.' };
  const cueObj = { n: 0, x: cue.x, y: cue.y };
  const all = [cueObj, ...onTable];

  // every shot available now, with its best way of playing it
  const byKey = new Map();
  for (const t of targets) {
    const others = onTable.filter(b => b !== t);
    const g2 = groupAfter(group, t.n);
    const nextTargets = legalTargets(g2, others);
    for (const shot of shotsOnBall(table, cueObj, t, all, { sigma, banks })) {
      const key = t.n + shot.pocket.id + (shot.bank ? shot.bank.rail : '');
      const plays = positionPlays(table, shot, others, actions);
      let best = null;
      for (const play of plays) {
        let q = 1, nextShot = null;
        if (t.n !== 8) {
          const cueNext = { n: 0, x: play.end.x, y: play.end.y };
          const r = bestMake(table, cueNext, nextTargets, [cueNext, ...others], sigma);
          q = r.p; nextShot = r.shot;
        }
        const value = play.makeP * (0.3 + 0.7 * q);
        if (!best || value > best.value) best = { ...play, value, nextP: q, nextShot, win: t.n === 8 };
      }
      if (!best) best = { ...shot, value: shot.potP * 0.2, nextP: 0, nextShot: null, noSafePlay: true, cuePath: [], end: null };
      if (!byKey.has(key) || byKey.get(key).value < best.value) byKey.set(key, best);
    }
  }
  const options = [...byKey.values()].sort((a, b) => b.value - a.value);

  // run-out search decides between close options
  const groups = group === 'open' ? ['solids', 'stripes'] : [group];
  let run = null;
  for (const g of groups) {
    if (!legalTargets(g, onTable).length) continue;
    const r = runSearch(table, onTable, { x: cue.x, y: cue.y }, g, { sigma, banks, actions });
    const score = r.complete ? 100 + r.complete.logP : r.partial.steps.length + r.partial.logP / 100;
    if (!run || score > run.score) run = { ...r, group: g, score };
  }
  const chosen = run && (run.complete || run.partial);
  const plan = chosen && chosen.steps.length ? {
    group: run.group, complete: !!run.complete, steps: chosen.steps,
    runP: run.complete ? Math.exp(run.complete.logP) : 0,
  } : null;

  let best = options[0] || null;
  if (plan) {
    const first = plan.steps[0];
    const key = first.target + first.pocket.id + (first.bank ? first.bank.rail : '');
    const opt = byKey.get(key);
    // prefer the run-out's first shot unless it is clearly harder to pot
    if (opt && best && opt.makeP > best.makeP - 0.12) {
      const nextT = plan.steps[1];
      best = { ...first, value: opt.value, nextP: nextT ? nextT.potP : 1, nextShot: nextT || null, win: first.target === 8 };
    }
  }
  return {
    best,
    options: options.filter(o => best && !(o.target === best.target && o.pocket.id === best.pocket.id && (o.bank?.rail || '') === (best.bank?.rail || ''))).slice(0, 5),
    plan,
    noShot: !best,
  };
}
