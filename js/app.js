import { R, BALL_SETS, setBallSet, tableSize, ballColor, drawsStripe, drawsNumber, ballName, isRedYellow, isSolid, isStripe, applyH, dist } from './geometry.js';
import { analyse, ballProjector, imageToTable, tableHomography } from './vision.js';
import { suggest } from './planner.js';
import { ACCURACY, TECHNIQUES, actionsFor, sigmaFor } from './physics.js';
import { drawPhoto, drawTop, topViewport } from './render.js';

{
  const $ = id => document.getElementById(id);
  const cv = $('cv'), g = cv.getContext('2d'), wrap = $('canvasWrap');
  const S = {
    L: 84, W: 42, photo: null, imgData: null, an: null, balls: [], view: 'photo',
    selected: null, addMode: false, editCorners: false, drag: null, result: null, shown: null,
    rot: 0, names: null, cssW: 800, sizeNote: '', autoSize: null, picked: false, opts: [],
  };
  const settings = { ballSet: 'redyellow', group: 'open', techniques: ['straight', 'forward', 'stun'], accuracy: 'social', size: 'auto', banks: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('psp2') || '{}')); } catch (e) { /* storage unavailable */ }
  if (!BALL_SETS[settings.ballSet]) settings.ballSet = 'redyellow';
  if (!Array.isArray(settings.techniques)) settings.techniques = ['straight'];
  const save = () => { try { localStorage.setItem('psp2', JSON.stringify(settings)); } catch (e) { /* ignore */ } };

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = p => `${Math.max(1, Math.min(99, Math.round(p * 100)))}%`;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const label = n => (isRedYellow() ? cap(ballName(n)) : n === 0 ? 'Cue ball' : `${n}-ball`);
  const nameIn = n => (isRedYellow() ? (n === 8 ? 'the black' : `a ${ballName(n)}`) : `the ${n}`);
  const groupLabels = () => (isRedYellow() ? { open: 'Open table', solids: 'Reds', stripes: 'Yellows' } : { open: 'Open table', solids: 'Solids', stripes: 'Stripes' });
  const editHint = () => `Something wrong? Tap a ball to change its ${isRedYellow() ? 'colour' : 'number'}, or drag it into place.`;

  // ---- little pictures ---------------------------------------------------------
  function tipSvg(tip, size = 40) {
    const r = size / 2 - 2, cx = size / 2, cy = size / 2;
    const x = cx + tip.x * r * 0.8, y = cy - tip.y * r * 0.8;
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="#f4f0e2" stroke="rgba(0,0,0,.35)"/>
      <path d="M${cx - r} ${cy}H${cx + r}M${cx} ${cy - r}V${cy + r}" stroke="rgba(0,0,0,.14)"/>
      <circle cx="${x}" cy="${y}" r="${Math.max(3, size * 0.11)}" fill="#1f6fd6" stroke="#fff" stroke-width="1.5"/></svg>`;
  }
  function ballChip(n, big = false) {
    const c = ballColor(n);
    const bg = drawsStripe(n) ? `linear-gradient(#f6f2e7 0 24%, ${c} 24% 76%, #f6f2e7 76%)` : c;
    return `<span class="ball${big ? ' big' : ''}" style="background:${bg}">${n === -1 ? '<i>?</i>' : drawsNumber(n) ? `<i>${n}</i>` : ''}</span>`;
  }

  // ---- settings UI ---------------------------------------------------------------
  function buildControls() {
    setBallSet(settings.ballSet);
    $('ballSet').value = settings.ballSet;
    const gl = groupLabels();
    const dot = k => (k === 'open' ? '' : `<span class="ball" style="width:16px;height:16px;background:${k === 'solids' ? ballColor(1) : isRedYellow() ? ballColor(9) : `linear-gradient(#f6f2e7 0 28%, ${ballColor(9)} 28% 72%, #f6f2e7 72%)`}"></span>`);
    $('groupSeg').innerHTML = Object.entries(gl).map(([k, t]) => `<button type="button" role="radio" data-g="${k}" aria-checked="${settings.group === k}">${dot(k)}${t}</button>`).join('');
    $('skills').innerHTML = Object.entries(TECHNIQUES).map(([k, t]) => {
      const on = k === 'straight' || settings.techniques.includes(k);
      const tip = k === 'side' ? { x: 0.6, y: 0 } : t.tip;
      return `<button type="button" data-t="${k}" aria-pressed="${on}" ${k === 'straight' ? 'aria-disabled="true" title="Always on"' : ''}>${tipSvg(tip, 26)}${t.label}</button>`;
    }).join('');
    $('accuracy').innerHTML = Object.entries(ACCURACY).map(([k, a]) => `<option value="${k}">${a.label}</option>`).join('');
    $('accuracy').value = settings.accuracy;
    const spec = BALL_SETS[settings.ballSet];
    if (settings.size !== 'auto' && !spec.sizes[settings.size]) settings.size = 'auto';
    $('size').innerHTML = `<option value="auto">Auto${S.autoSize && spec.sizes[S.autoSize] ? ` (${spec.sizes[S.autoSize].label})` : ''}</option>` + Object.entries(spec.sizes).map(([v, o]) => `<option value="${v}">${o.label}</option>`).join('');
    $('size').value = settings.size;
    $('banks').checked = settings.banks;
    if (!S.addMode && !S.editCorners) $('editHint').textContent = editHint();
  }

  $('groupSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-g]'); if (!b) return;
    settings.group = b.dataset.g; save();
    for (const x of $('groupSeg').children) x.setAttribute('aria-checked', String(x === b));
    replan();
  });
  $('skills').addEventListener('click', e => {
    const b = e.target.closest('button[data-t]'); if (!b || b.dataset.t === 'straight') return;
    const k = b.dataset.t, on = settings.techniques.includes(k);
    settings.techniques = on ? settings.techniques.filter(x => x !== k) : [...settings.techniques, k];
    b.setAttribute('aria-pressed', String(!on)); save(); replan();
  });
  $('accuracy').addEventListener('change', () => { settings.accuracy = $('accuracy').value; save(); replan(); });
  $('banks').addEventListener('change', () => { settings.banks = $('banks').checked; save(); replan(); });
  $('size').addEventListener('change', () => { settings.size = $('size').value; save(); if (S.imgData) runAnalysis(S.an && S.an.corners); });
  $('ballSet').addEventListener('change', () => {
    settings.ballSet = $('ballSet').value; settings.size = 'auto'; S.sizeNote = ''; S.autoSize = null; save();
    buildControls(); S.selected = null; renderEditor();
    if (S.imgData) runAnalysis(S.an && S.an.corners); else replan();
  });

  // ---- photo geometry -----------------------------------------------------------
  function photoFit() {
    const img = S.photo;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (S.an && S.an.corners) {
      // zoom to the table, with room around it
      const xs = S.an.corners.map(p => p.x), ys = S.an.corners.map(p => p.y);
      const mx = (Math.max(...xs) - Math.min(...xs)) * 0.06, my = (Math.max(...ys) - Math.min(...ys)) * (S.editCorners ? 0.25 : 0.1);
      sx = Math.max(0, Math.min(...xs) - mx); sy = Math.max(0, Math.min(...ys) - my * 1.6);
      sw = Math.min(img.width, Math.max(...xs) + mx) - sx; sh = Math.min(img.height, Math.max(...ys) + my) - sy;
    }
    const maxH = Math.max(300, Math.min(window.innerHeight * 0.72, 780));
    const k = Math.min(S.cssW / sw, maxH / sh);
    return { k, ox: (S.cssW - sw * k) / 2 - sx * k, oy: -sy * k, h: sh * k };
  }
  const proj = () => ballProjector(S.an.H, S.an.Hinv, S.an.rScale || 1);
  const topVp = () => topViewport(S.cssW, S.L, S.W, S.rot, Math.max(320, Math.min(window.innerHeight * 0.72, 780)));

  function computeOrientation() {
    if (!S.an) { S.rot = 0; S.names = null; return; }
    const { Hinv } = S.an;
    const a = applyH(Hinv, S.L / 2, S.W / 2), b = applyH(Hinv, S.L / 2 + 5, S.W / 2);
    const d = { x: b.x - a.x, y: b.y - a.y };
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    S.rot = dirs.reduce((best, v, i) => (v[0] * d.x + v[1] * d.y > dirs[best][0] * d.x + dirs[best][1] * d.y ? i : best), 0);
    // name pockets as seen in the photo: far/near, left/right
    const at = { tl: [0, 0], tr: [S.L, 0], bl: [0, S.W], br: [S.L, S.W], ts: [S.L / 2, 0], bs: [S.L / 2, S.W] };
    const P = Object.fromEntries(Object.entries(at).map(([id, [x, y]]) => [id, applyH(Hinv, x, y)]));
    const corners = ['tl', 'tr', 'bl', 'br'].sort((p, q) => P[p].y - P[q].y);
    const names = {}, words = {};
    for (const [pair, v] of [[corners.slice(0, 2), 'far'], [corners.slice(2), 'near']]) {
      pair.sort((p, q) => P[p].x - P[q].x);
      words[pair[0]] = [v, 'left']; words[pair[1]] = [v, 'right'];
    }
    for (const id of ['tl', 'tr', 'bl', 'br']) names[id] = `${words[id][0]}-${words[id][1]} corner`;
    const across = Math.abs(P.ts.x - P.bs.x) >= Math.abs(P.ts.y - P.bs.y);
    const other = id => (id === 'ts' ? 'bs' : 'ts');
    const sideWord = id => (across ? (P[id].x < P[other(id)].x ? 'left' : 'right') : (P[id].y < P[other(id)].y ? 'far' : 'near'));
    names.ts = `${sideWord('ts')} middle pocket`; names.bs = `${sideWord('bs')} middle pocket`;
    const shared = (p, q) => (words[p][0] === words[q][0] ? words[p][0] : words[p][1]);
    S.names = { pocket: names, rail: { top: sideWord('ts'), bottom: sideWord('bs'), left: shared('tl', 'bl'), right: shared('tr', 'br') } };
  }
  const DEFAULT_NAMES = { tl: 'top-left corner', tr: 'top-right corner', bl: 'bottom-left corner', br: 'bottom-right corner', ts: 'top middle pocket', bs: 'bottom middle pocket' };
  const pocketName = p => (S.names ? S.names.pocket[p.id] : DEFAULT_NAMES[p.id]);
  const railName = r => (S.names ? S.names.rail[r] : r);
  const describe = st => `${label(st.target)} into the ${pocketName(st.pocket)}${st.bank ? `, off the ${railName(st.bank.rail)} cushion` : ''}`;

  function whereIs(p) {
    let best = null;
    for (const [id, x, y] of [['tl', 0, 0], ['tr', S.L, 0], ['bl', 0, S.W], ['br', S.L, S.W], ['ts', S.L / 2, 0], ['bs', S.L / 2, S.W]]) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.d) best = { id, d };
    }
    if (best.d < S.L * 0.2) return `near the ${pocketName({ id: best.id })}`;
    const near = S.balls.filter(b => b.n > 0).map(b => ({ b, d: dist(b, p) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 8) return `next to ${nameIn(near.b.n)}`;
    return 'out in the open';
  }

  // ---- drawing ------------------------------------------------------------------
  function draw() {
    const dpr = window.devicePixelRatio || 1;
    S.cssW = wrap.clientWidth || 800;
    let cssH = 420, vp = null;
    if (S.view === 'photo' && S.photo) cssH = photoFit().h;
    else { vp = topVp(); cssH = vp.cssH; }
    cv.style.height = cssH + 'px';
    cv.width = Math.round(S.cssW * dpr); cv.height = Math.round(cssH * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const shot = S.shown ? (S.shown.noSafePlay ? { ...S.shown, end: null } : S.shown) : null;
    if (S.view === 'photo' && S.photo) {
      drawPhoto(g, S.cssW, cssH, {
        img: S.photo, fit: photoFit(), corners: S.an && S.an.corners, Hinv: S.an && S.an.Hinv, pockets: S.an && S.an.pockets,
        proj: S.an ? proj() : null, balls: S.an ? S.balls : [], shot: S.an && !S.editCorners ? shot : null,
        selected: S.selected, editCorners: S.editCorners, activeCorner: S.drag && S.drag.corner,
      });
    } else {
      drawTop(g, vp, { L: S.L, W: S.W, balls: S.balls, shot, selected: S.selected });
    }
  }
  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);

  // ---- analysis ---------------------------------------------------------------------
  function nearestSize(impliedL) {
    const sizes = Object.entries(BALL_SETS[settings.ballSet].sizes);
    return sizes.reduce((a, b) => (Math.abs(b[1].L - impliedL) < Math.abs(a[1].L - impliedL) ? b : a))[0];
  }

  function runAnalysis(cornersOverride) {
    if (!S.imgData) return;
    $('busy').hidden = false;
    setTimeout(() => {
      const fixed = settings.size !== 'auto';
      ({ L: S.L, W: S.W } = tableSize(settings.ballSet, fixed ? settings.size : (S.autoSize || BALL_SETS[settings.ballSet].defaultSize)));
      let an = analyse(S.imgData, S.L, S.W, cornersOverride);
      if (!an.error && !fixed && an.impliedL) {
        const sz = nearestSize(an.impliedL);
        S.autoSize = sz;
        S.sizeNote = `looks like ${BALL_SETS[settings.ballSet].sizes[sz].label}`;
        const t = tableSize(settings.ballSet, sz);
        if (t.L !== S.L) { S.L = t.L; S.W = t.W; an = analyse(S.imgData, S.L, S.W, an.corners); }
        buildControls();
      }
      $('busy').hidden = true;
      if (an.error) {
        const { width: w, height: h } = S.imgData;
        const corners = cornersOverride || [{ x: w * 0.15, y: h * 0.2 }, { x: w * 0.85, y: h * 0.2 }, { x: w * 0.95, y: h * 0.85 }, { x: w * 0.05, y: h * 0.85 }];
        S.an = { corners, ...tableHomography(corners, S.L, S.W), rScale: 1, pockets: [] };
        S.balls = [];
        S.editCorners = true; $('editCorners').setAttribute('aria-pressed', 'true');
        $('editHint').textContent = 'Drag the blue dots onto the four outer corners of the cloth (where it meets the wood).';
        computeOrientation();
        setView('photo');
        renderFound(an.error);
        replan();
        return;
      }
      S.an = an;
      S.balls = an.balls;
      computeOrientation();
      renderFound();
      replan();
    }, 30);
  }

  function renderFound(error) {
    if (error) { $('found').innerHTML = `<span class="warn">${esc(error)}</span>`; return; }
    const b = S.balls;
    const has = n => b.some(x => x.n === n);
    const parts = [];
    if (isRedYellow()) {
      const reds = b.filter(x => isSolid(x.n)).length, yel = b.filter(x => isStripe(x.n)).length;
      parts.push(`<span><span class="dot" style="background:${ballColor(1)}"></span><b>${reds}</b> red${reds === 1 ? '' : 's'}</span>`);
      parts.push(`<span><span class="dot" style="background:${ballColor(9)}"></span><b>${yel}</b> yellow${yel === 1 ? '' : 's'}</span>`);
    } else {
      parts.push(`<span><b>${b.filter(x => x.n > 0 && x.n !== 8).length}</b> object balls</span>`);
    }
    parts.push(has(8) ? `<span><span class="dot" style="background:${ballColor(8)}"></span>black</span>` : '<span class="warn">no black found</span>');
    parts.push(has(0) ? `<span><span class="dot" style="background:${ballColor(0)}"></span>cue ball</span>` : '<span class="warn">no cue ball found: add it</span>');
    const pf = S.an && S.an.pockets ? S.an.pockets.filter(p => p.found).length : 0;
    parts.push(`<span><b>${pf}</b> of 6 pockets seen</span>`);
    const unsure = b.filter(x => x.n === -1 || x.conf < 0.35).length;
    if (unsure) parts.push(`<span class="warn">check the ${unsure} ringed in orange</span>`);
    if (S.sizeNote && settings.size === 'auto') parts.push(`<span>table ${esc(S.sizeNote)}</span>`);
    $('found').innerHTML = parts.join('');
  }

  let planTimer = 0;
  function replan() {
    clearTimeout(planTimer);
    planTimer = setTimeout(() => {
      S.result = suggest({ L: S.L, W: S.W, balls: S.balls }, {
        group: settings.group, actions: actionsFor(settings.techniques), sigma: sigmaFor(settings.accuracy), banks: settings.banks,
      });
      S.shown = S.result.best || null;
      S.picked = false;
      renderResult();
      draw();
    }, 10);
  }

  // ---- result panels -------------------------------------------------------------
  function renderResult() {
    const r = S.result || {};
    const card = $('bestCard');
    const st = S.shown;
    if (r.error || !st) {
      card.innerHTML = `<div class="head"><span></span><div><p class="eyebrow">Best next shot</p><h3>${r.error ? 'Can’t plan yet' : 'No pot on'}</h3></div><span></span></div>
        <p class="empty">${esc(r.error || 'Every ball you can play is blocked or too thin. Play safe: leave the cue ball tight behind a ball, or close to a cushion, so your opponent has no clear pot.')}</p>`;
    } else {
      const act = st.action || { label: TECHNIQUES.straight.label, tip: { x: 0, y: 0 }, key: 'straight' };
      const t = TECHNIQUES[(act.key || 'straight').split('-')[0]];
      const groupNote = settings.group === 'open' && st.target !== 8 ? `<p class="sub" style="margin-top:8px">Pot it and you're on ${(isSolid(st.target) ? groupLabels().solids : groupLabels().stripes).toLowerCase()}.</p>` : '';
      let finish;
      if (st.win) finish = 'Pot the black and the game is yours. Keep the cue ball away from the pockets.';
      else if (st.noSafePlay) finish = 'With the shots you play, the cue ball has no safe finish: it would scratch or hit another ball. Consider a safety.';
      else {
        const n = st.nextShot;
        finish = `<span class="ring"></span>Cue ball finishes in the blue ring, <b>${esc(whereIs(st.end))}</b>.` +
          (n ? ` That leaves ${esc(nameIn(n.target))} into the ${esc(pocketName(n.pocket))}: <b>${pct(st.nextP)}</b> to pot.` : ' No easy pot from there.');
        if (st.risky) finish += ' Watch the pace: a little more or less could scratch.';
      }
      card.innerHTML = `<div class="head">${ballChip(st.target, true)}
          <div><p class="eyebrow">${S.picked ? 'Shot you picked' : 'Best next shot'}</p><h3>${esc(describe(st))}</h3></div>
          <div class="pct">${pct(st.makeP)}<small>pots</small></div></div>
        <div class="how">
          <div><p class="lab">Contact</p><p class="val">${esc(cap(st.hit))} hit</p><p class="sub">${Math.round(st.cutDeg)}° cut${st.bank ? ', one cushion' : ''}</p></div>
          <div><p class="lab">Power</p><div class="power">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= (st.power || 2) ? 'on' : ''}"></i>`).join('')}</div><p class="val">${esc(cap(st.speed || 'soft'))}</p></div>
          <div style="grid-column:1/-1"><p class="lab">Cue ball</p><div class="tipRow">${tipSvg(act.tip, 44)}<div><p class="val">${esc(act.label)}</p><p class="sub">${esc(t ? cap(t.hint) : '')}${act.side ? `, ${act.side < 0 ? 'left' : 'right'} of centre` : ''}</p></div></div></div>
        </div>
        <p class="finish">${finish}</p>${groupNote}
        ${S.picked ? '<button class="btn small" id="backBest" type="button" style="margin-top:10px">Show best shot</button>' : ''}`;
      const back = $('backBest');
      if (back) back.addEventListener('click', () => { S.shown = r.best; S.picked = false; renderResult(); draw(); });
    }
    const opts = r.best ? [r.best, ...(r.options || [])] : r.options || [];
    $('others').innerHTML = opts.length ? opts.map((o, i) => `<li><button type="button" data-i="${i}" aria-current="${o === S.shown}">${ballChip(o.target)}
        <span class="what">${esc(describe(o))}<span class="sub">${esc(cap(o.hit))}${o.speed ? ` · ${esc(o.speed)}` : ''}${o.action ? `, ${esc(o.action.label.toLowerCase())}` : ''}</span></span>
        <span class="p">${pct(o.makeP)}<small>${o.win ? 'wins' : o.noSafePlay ? 'no safe finish' : `next ${pct(o.nextP)}`}</small></span></button></li>`).join('')
      : '<li class="empty">No other pots on.</li>';
    S.opts = opts;
    const plan = r.plan;
    $('runTitle').textContent = plan && plan.complete ? `Run-out plan · ${pct(plan.runP)} to finish` : 'Run-out plan';
    $('run').innerHTML = plan ? plan.steps.map(s => `<li>${esc(describe(s))} <span class="sub">· ${esc(s.speed)}, ${esc(s.action.label.toLowerCase())}</span></li>`).join('') +
      (plan.complete ? '' : '<li class="sub">Then play safe: no clear way to finish from there.</li>') : '<li class="empty">Nothing to plan yet.</li>';
  }
  $('others').addEventListener('click', e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    S.shown = S.opts[Number(b.dataset.i)];
    S.picked = S.shown !== (S.result && S.result.best);
    renderResult(); draw();
    if (window.innerWidth < 1000) $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ---- view & editing ---------------------------------------------------------------
  function setView(v) {
    S.view = v;
    $('tabPhoto').setAttribute('aria-selected', String(v === 'photo'));
    $('tabTop').setAttribute('aria-selected', String(v === 'top'));
    $('editCorners').hidden = v !== 'photo';
    draw();
  }
  $('tabPhoto').addEventListener('click', () => setView('photo'));
  $('tabTop').addEventListener('click', () => setView('top'));

  function renderEditor() {
    const b = S.selected;
    $('ballEditor').hidden = !b;
    if (!b) return;
    if (isRedYellow()) {
      $('edTitle').textContent = b.n === -1 ? 'Unknown: pick its colour' : label(b.n);
      const kinds = [['cue ball', 'cue'], ['red', 'red'], ['yellow', 'yellow'], ['black', 'black']];
      const kindOf = n => (n === 0 ? 'cue' : n === 8 ? 'black' : isSolid(n) ? 'red' : isStripe(n) ? 'yellow' : '');
      const col = { cue: ballColor(0), red: ballColor(1), yellow: ballColor(9), black: ballColor(8) };
      $('chips').innerHTML = kinds.map(([lab, k]) => `<button type="button" data-kind="${k}" aria-pressed="${kindOf(b.n) === k}" aria-label="${lab}" style="background:${col[k]}"></button>`).join('');
    } else {
      $('edTitle').textContent = b.n === -1 ? 'Unknown: pick its number' : label(b.n);
      $('chips').innerHTML = Array.from({ length: 16 }, (_, n) => {
        const c = ballColor(n);
        const bg = isStripe(n) ? `linear-gradient(#f6f2e7 0 24%, ${c} 24% 76%, #f6f2e7 76%)` : c;
        const ink = [0, 1, 5].includes(n) || isStripe(n) ? '#111' : '#fff';
        return `<button type="button" data-n="${n}" aria-pressed="${b.n === n}" aria-label="${n === 0 ? 'cue ball' : n + '-ball'}" style="background:${bg};color:${ink}">${n || ''}</button>`;
      }).join('');
    }
  }
  $('chips').addEventListener('click', e => {
    const b = S.selected; if (!b) return;
    const kb = e.target.closest('button[data-kind]'), nb = e.target.closest('button[data-n]');
    if (kb) {
      const range = { cue: [0, 0], black: [8, 8], red: [1, 7], yellow: [9, 15] }[kb.dataset.kind];
      if (b.n >= range[0] && b.n <= range[1]) return;
      const used = new Set(S.balls.filter(x => x !== b).map(x => x.n));
      let n = -1;
      for (let k = range[0]; k <= range[1]; k++) if (!used.has(k)) { n = k; break; }
      if (n === -1 && range[0] === range[1]) { const other = S.balls.find(x => x !== b && x.n === range[0]); other.n = b.n; n = range[0]; }
      if (n === -1) return;
      b.n = n;
    } else if (nb) {
      const n = Number(nb.dataset.n);
      const other = S.balls.find(x => x !== b && x.n === n);
      if (other) other.n = b.n;
      b.n = n;
    } else return;
    b.conf = 1;
    renderEditor(); renderFound(); replan();
  });
  $('removeBall').addEventListener('click', () => { S.balls = S.balls.filter(b => b !== S.selected); S.selected = null; renderEditor(); renderFound(); replan(); });
  $('addBall').addEventListener('click', () => {
    S.addMode = !S.addMode; $('addBall').setAttribute('aria-pressed', String(S.addMode));
    if (S.addMode) { S.editCorners = false; $('editCorners').setAttribute('aria-pressed', 'false'); }
    $('editHint').textContent = S.addMode ? 'Tap where the ball sits.' : editHint();
    draw();
  });
  $('editCorners').addEventListener('click', () => {
    S.editCorners = !S.editCorners; $('editCorners').setAttribute('aria-pressed', String(S.editCorners));
    $('editHint').textContent = S.editCorners ? 'Drag the blue dots onto the four outer corners of the cloth (where it meets the wood). The balls are read again when you let go.' : editHint();
    draw();
  });
  $('rotate').addEventListener('click', () => { if (S.an && S.an.corners) { const c = S.an.corners; runAnalysis([c[1], c[2], c[3], c[0]]); } });

  const localPt = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function toTable(p) {
    if (S.view === 'photo') {
      if (!S.an) return null;
      const f = photoFit();
      return imageToTable(S.an.H, S.an.Hinv, S.an.rScale || 1, { x: (p.x - f.ox) / f.k, y: (p.y - f.oy) / f.k });
    }
    return topVp().toTable(p);
  }
  function hitBall(p) {
    let best = null;
    const f = S.view === 'photo' ? photoFit() : null, pr = S.view === 'photo' && S.an ? proj() : null;
    const t = S.view === 'photo' ? null : toTable(p);
    for (const b of S.balls) {
      let d, r;
      if (pr) { const q = pr(b); d = Math.hypot(f.ox + q.x * f.k - p.x, f.oy + q.y * f.k - p.y); r = q.r * f.k + 8; }
      else { d = dist(t, b); r = R * 1.6; }
      if (d < r && (!best || d < best.d)) best = { b, d };
    }
    return best && best.b;
  }
  cv.addEventListener('pointerdown', e => {
    const p = localPt(e);
    if (S.view === 'photo' && S.editCorners && S.an) {
      const f = photoFit();
      const i = S.an.corners.findIndex(c => Math.hypot(f.ox + c.x * f.k - p.x, f.oy + c.y * f.k - p.y) < 26);
      if (i >= 0) { S.drag = { corner: i }; cv.setPointerCapture(e.pointerId); }
      return;
    }
    const t = toTable(p);
    if (!t) return;
    if (S.addMode) {
      if (t.x < 0 || t.y < 0 || t.x > S.L || t.y > S.W) return;
      const used = new Set(S.balls.map(b => b.n));
      const order = isRedYellow() ? [0, 8, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15] : [0, ...Array.from({ length: 15 }, (_, i) => i + 1)];
      const nb = { n: order.find(k => !used.has(k)) ?? -1, x: Math.min(S.L - R, Math.max(R, t.x)), y: Math.min(S.W - R, Math.max(R, t.y)), conf: 1 };
      S.balls.push(nb); S.selected = nb; S.addMode = false; $('addBall').setAttribute('aria-pressed', 'false');
      $('editHint').textContent = editHint();
      renderEditor(); renderFound(); replan();
      return;
    }
    const hit = hitBall(p);
    if (hit) { S.drag = { ball: hit, start: p, moved: false }; cv.setPointerCapture(e.pointerId); }
    else if (S.selected) { S.selected = null; renderEditor(); draw(); }
  });
  cv.addEventListener('pointermove', e => {
    if (!S.drag) return;
    const p = localPt(e);
    if (S.drag.corner !== undefined) {
      const f = photoFit();
      S.an.corners[S.drag.corner] = { x: (p.x - f.ox) / f.k, y: (p.y - f.oy) / f.k };
      Object.assign(S.an, tableHomography(S.an.corners, S.L, S.W));
      draw(); return;
    }
    if (!S.drag.moved && Math.hypot(p.x - S.drag.start.x, p.y - S.drag.start.y) < 5) return;
    if (!S.drag.moved) { S.drag.moved = true; S.shown = null; }
    const t = toTable(p);
    S.drag.ball.x = Math.min(S.L - R, Math.max(R, t.x)); S.drag.ball.y = Math.min(S.W - R, Math.max(R, t.y));
    draw();
  });
  const endDrag = () => {
    const d = S.drag; if (!d) return;
    S.drag = null;
    if (d.corner !== undefined) { runAnalysis([...S.an.corners]); return; }
    S.selected = d.ball; d.ball.conf = Math.max(d.ball.conf ?? 1, 0.5); renderEditor();
    if (d.moved) replan(); else draw();
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  // ---- loading photos and video ------------------------------------------------------
  function useSource(source, what) {
    const w = source.videoWidth || source.naturalWidth || source.width, h = source.videoHeight || source.naturalHeight || source.height;
    const k = Math.min(1, 1400 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const cg = c.getContext('2d', { willReadFrequently: true });
    cg.drawImage(source, 0, 0, c.width, c.height);
    S.photo = c; S.imgData = cg.getImageData(0, 0, c.width, c.height);
    S.an = null; S.balls = []; S.selected = null; S.editCorners = false; S.autoSize = null; S.sizeNote = ''; S.shown = null;
    $('editCorners').setAttribute('aria-pressed', 'false');
    renderEditor(); setView('photo');
    $('found').textContent = `Reading the ${what}…`;
    runAnalysis();
  }
  function loadImageUrl(url, what, revoke) {
    const img = new Image();
    img.onload = () => { useSource(img, what); if (revoke) URL.revokeObjectURL(url); };
    img.onerror = () => { $('found').innerHTML = '<span class="warn">That file could not be opened as an image.</span>'; };
    img.src = url;
  }
  async function loadFile(file) {
    if (!file) return;
    if (file.type.startsWith('video/')) {
      const v = $('video');
      if (v.dataset.url) URL.revokeObjectURL(v.dataset.url);
      v.dataset.url = URL.createObjectURL(file); v.src = v.dataset.url;
      $('videoBar').hidden = false;
      $('found').textContent = 'Looking for the last moment the balls were still…';
      await new Promise(res => v.addEventListener('loadeddata', res, { once: true }));
      findStill();
      return;
    }
    $('videoBar').hidden = true;
    loadImageUrl(URL.createObjectURL(file), 'photo', true);
  }
  const seek = (v, t) => new Promise(res => { v.addEventListener('seeked', res, { once: true }); v.currentTime = t; });
  async function findStill() {
    const v = $('video');
    if (!Number.isFinite(v.duration) || !v.videoWidth) { useSource(v, 'video frame'); return; }
    v.pause();
    const n = Math.min(160, Math.max(8, Math.floor(v.duration * 4)));
    const sw = 96, sh = Math.round((96 * v.videoHeight) / v.videoWidth);
    const c = document.createElement('canvas'); c.width = sw; c.height = sh;
    const cg = c.getContext('2d', { willReadFrequently: true });
    let prev = null; const diffs = [];
    for (let i = 0; i <= n; i++) {
      const t = Math.min(v.duration - 0.05, (i / n) * v.duration);
      await seek(v, t);
      cg.drawImage(v, 0, 0, sw, sh);
      const d = cg.getImageData(0, 0, sw, sh).data;
      if (prev) { let s = 0; for (let k = 0; k < d.length; k += 4) s += Math.abs(d[k] - prev[k]) + Math.abs(d[k + 1] - prev[k + 1]); diffs.push({ t, s: s / (sw * sh) }); }
      prev = d;
      if (i % 8 === 0) $('found').textContent = `Scanning video ${Math.round((i / n) * 100)}%`;
    }
    const thr = Math.min(...diffs.map(d => d.s)) * 1.6 + 1.5;
    let pick = diffs.length ? diffs[diffs.length - 1].t : 0;
    for (let i = diffs.length - 1; i > 0; i--) if (diffs[i].s < thr && diffs[i - 1].s < thr) { pick = diffs[i].t; break; }
    await seek(v, pick);
    useSource(v, 'video frame');
  }
  $('file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
  $('useFrame').addEventListener('click', () => { const v = $('video'); v.pause(); useSource(v, 'video frame'); });
  $('findStill').addEventListener('click', () => findStill());
  const stage = $('stage');
  stage.addEventListener('dragover', e => { e.preventDefault(); $('drop').hidden = false; });
  stage.addEventListener('dragleave', e => { if (!stage.contains(e.relatedTarget)) $('drop').hidden = true; });
  stage.addEventListener('drop', e => { e.preventDefault(); $('drop').hidden = true; loadFile(e.dataTransfer.files[0]); });
  $('exampleBtn').addEventListener('click', () => {
    if (settings.ballSet !== 'redyellow') { settings.ballSet = 'redyellow'; save(); buildControls(); }
    $('videoBar').hidden = true;
    loadImageUrl('assets/example-table.jpg', 'example photo');
  });

  buildControls();
  setView('photo');
  $('exampleBtn').click();
}
