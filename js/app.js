import { R, BALL_SETS, setBallSet, tableSize, ballColor, drawsStripe, drawsNumber, ballName, groupName, isRedYellow, isSolid, isStripe, applyH, dist } from './geometry.js';
import { analyse, tableHomography } from './vision.js';
import { planRun } from './planner.js';
import { viewport, drawScene, drawPhoto } from './render.js';
import { renderSamplePhoto, SAMPLE_LAYOUT, SAMPLE_LAYOUT_RY } from './sample.js';

{
  const $ = id => document.getElementById(id);
  const cv = $('cv'), g = cv.getContext('2d'), wrap = $('canvasWrap');
  const S = {
    L: 100, W: 50, balls: [], photo: null, imgData: null, corners: null,
    plan: null, step: 'all', view: 'plan', selected: null, addMode: false,
    drag: null, cssW: 800, isSample: false,
  };
  const settings = { ballSet: 'numbered', game: '8ball', group: 'open', skill: 'advanced', size: '9', banks: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('psp-settings') || '{}')); } catch (e) { /* storage unavailable */ }
  if (!BALL_SETS[settings.ballSet]) settings.ballSet = 'numbered';

  // Fill the game, group and table selects for the chosen ball set.
  function configureSelects() {
    setBallSet(settings.ballSet);
    const ry = isRedYellow();
    const games = ry ? [['8ball', 'Blackball (8-ball)'], ['clear', 'Clear the table']]
      : [['8ball', '8-ball'], ['9ball', '9-ball'], ['10ball', '10-ball'], ['clear', 'Clear the table']];
    if (!games.some(([v]) => v === settings.game)) settings.game = '8ball';
    $('game').innerHTML = games.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    $('group').innerHTML = (ry ? [['open', 'Open table'], ['solids', 'Reds'], ['stripes', 'Yellows']]
      : [['open', 'Open table'], ['solids', 'Solids (1–7)'], ['stripes', 'Stripes (9–15)']]).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    const spec = BALL_SETS[settings.ballSet];
    if (!spec.sizes[settings.size]) settings.size = spec.defaultSize;
    $('size').innerHTML = Object.entries(spec.sizes).map(([v, o]) => `<option value="${v}">${o.label}</option>`).join('');
    for (const k of ['ballSet', 'game', 'group', 'skill', 'size']) $(k).value = settings[k];
    $('banks').checked = settings.banks;
    $('groupWrap').hidden = settings.game !== '8ball';
    ({ L: S.L, W: S.W } = tableSize(settings.ballSet, settings.size));
  }
  configureSelects();

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = p => `${Math.min(99, Math.round(p * 100))}%`;
  const setStatus = (msg, err = false) => { $('status').textContent = msg; $('status').classList.toggle('err', err); };
  const pocketText = p => (p.kind === 'side' ? `${p.name} pocket` : `${p.name} pocket`);

  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const editHint = () => `Drag a ball to correct it. Tap a ball to change its ${isRedYellow() ? 'colour' : 'number'}.`;
  // Short label for a ball in text: "3" for numbered balls, "Red" for reds & yellows.
  const label = n => (isRedYellow() ? cap(ballName(n)) : String(n));
  // The ball as an object in a sentence: "the 5" / "a red" / "the black".
  const nameIn = n => (isRedYellow() ? (n === 8 ? 'the black' : `a ${ballName(n)}`) : `the ${n}`);

  function ballChip(n) {
    if (n === -1) return '<span class="ball" style="background:#9aa39f"><i>?</i></span>';
    const c = ballColor(n);
    const bg = drawsStripe(n) ? `linear-gradient(#f6f2e7 0 24%, ${c} 24% 76%, #f6f2e7 76%)` : c;
    return `<span class="ball" style="background:${bg}">${drawsNumber(n) ? `<i>${n}</i>` : ''}</span>`;
  }

  // ---- sizing & drawing ------------------------------------------------------
  function photoFit() {
    const img = S.photo;
    const maxH = Math.max(320, Math.min(window.innerHeight * 0.7, 720));
    const k = Math.min(S.cssW / img.width, maxH / img.height);
    return { k, ox: (S.cssW - img.width * k) / 2, oy: 0, h: img.height * k };
  }

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    S.cssW = wrap.clientWidth || 800;
    let cssH;
    if (S.view === 'photo' && S.photo) cssH = photoFit().h;
    else cssH = viewport(S.cssW, S.L, S.W).cssH;
    cv.style.height = cssH + 'px';
    cv.width = Math.round(S.cssW * dpr); cv.height = Math.round(cssH * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (S.view === 'photo' && S.photo) {
      const fit = photoFit();
      let ballsImg = [];
      if (S.corners) {
        const { Hinv } = tableHomography(S.corners, S.L, S.W);
        ballsImg = S.balls.map(b => { const p = applyH(Hinv, b.x, b.y); const q = applyH(Hinv, b.x + R, b.y); return { ...p, n: b.n, r: dist(p, q) }; });
      }
      drawPhoto(g, S.cssW, cssH, S.photo, fit, S.corners, ballsImg, S.drag && S.drag.corner);
    } else {
      drawScene(g, viewport(S.cssW, S.L, S.W), { L: S.L, W: S.W, balls: S.balls, plan: S.plan, step: S.step, selected: S.selected });
    }
  }
  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);

  // ---- analysis & planning ---------------------------------------------------
  function orient(corners) {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const horiz = d(corners[0], corners[1]) + d(corners[3], corners[2]);
    const vert = d(corners[1], corners[2]) + d(corners[0], corners[3]);
    return vert > horiz * 1.05 ? [corners[1], corners[2], corners[3], corners[0]] : corners;
  }

  function runVision(cornersOverride) {
    if (!S.imgData) return;
    const res = analyse(S.imgData, S.L, S.W, cornersOverride);
    if (res.error) {
      const { width: w, height: h } = S.imgData;
      S.corners = cornersOverride || [{ x: w * 0.1, y: h * 0.1 }, { x: w * 0.9, y: h * 0.1 }, { x: w * 0.9, y: h * 0.9 }, { x: w * 0.1, y: h * 0.9 }];
      S.balls = [];
      setStatus(res.error, true);
      setView('photo');
      replan();
      return;
    }
    if (!cornersOverride) {
      const oriented = orient(res.corners);
      if (oriented !== res.corners) return runVision(oriented);
    }
    S.corners = res.corners;
    S.balls = res.balls;
    const unsure = S.balls.filter(b => b.conf < 0.25 || b.n === -1).length;
    const cue = S.balls.some(b => b.n === 0);
    const have = new Set(S.balls.map(b => b.n));
    let miss = '';
    if (isRedYellow()) {
      const reds = S.balls.filter(b => isSolid(b.n)).length, yellows = S.balls.filter(b => isStripe(b.n)).length;
      miss = ` · ${reds} red${reds === 1 ? '' : 's'}, ${yellows} yellow${yellows === 1 ? '' : 's'}` + (have.has(8) ? '' : ', no black');
    } else {
      const missing = Array.from({ length: 15 }, (_, i) => i + 1).filter(n => !have.has(n));
      miss = missing.length && missing.length < 15 ? ` · not found: ${missing.join(', ')} (pocketed? if not, add them)` : '';
    }
    setStatus(`${S.balls.length} balls found` + (unsure ? ` · check the ${unsure} ringed in orange` : '') + (cue ? '' : ' · no cue ball found, add it') + miss, !cue || unsure > 0);
    replan();
  }

  let planTimer = 0;
  function replan(delay = 0) {
    clearTimeout(planTimer);
    planTimer = setTimeout(() => {
      S.plan = planRun({ L: S.L, W: S.W, balls: S.balls }, { game: settings.game, group: settings.group, skill: settings.skill, banks: settings.banks, beam: 16 });
      if (S.step !== 'all' && (!S.plan.steps || S.step >= S.plan.steps.length)) S.step = 'all';
      renderSide();
      draw();
    }, delay);
  }

  // ---- side panel ------------------------------------------------------------
  const describe = st => `${label(st.target)} in the ${pocketText(st.pocket)}${st.bank ? `, off the ${st.bank.rail}` : ''}`;
  const howText = st => `${Math.round(st.cutDeg)}° cut · ${st.hit} · ${st.speed}${st.spin ? `, ${st.spin}` : ''}`;

  function renderSide() {
    const P = S.plan || {};
    const steps = P.steps || [];
    const groupTxt = settings.game === '8ball' && P.group ? ` · ${groupName(P.group)}` : '';
    const sum = $('summary');
    if (P.error) {
      sum.className = 'summary fail';
      sum.innerHTML = `<span class="big">–</span><span class="lead">${esc(P.error)}</span><span class="meta">Fix the balls on the shot map, or upload another photo.</span>`;
    } else if (P.complete) {
      sum.className = 'summary';
      sum.innerHTML = `<span class="big">${pct(P.runProbability)}</span><span class="lead">chance to run out</span><span class="meta">${steps.length} shot${steps.length === 1 ? '' : 's'}${esc(groupTxt)} · ${esc(settings.skill)} player</span>`;
    } else {
      sum.className = 'summary fail';
      sum.innerHTML = steps.length
        ? `<span class="big">${steps.length}</span><span class="lead">shots before you're stuck</span><span class="meta">No full run-out found${esc(groupTxt)}. Play these, then a safety.</span>`
        : `<span class="big">0</span><span class="lead">no makeable shot</span><span class="meta">Every legal ball is blocked. Play a safety or kick.</span>`;
    }
    $('steps').innerHTML = steps.map((st, i) => `<li><button type="button" data-step="${i}" aria-current="${S.step === i}">
      <span class="num">${i + 1}</span>${ballChip(st.target)}
      <span class="what">${esc(describe(st))}<span class="how">${esc(howText(st))}</span></span>
      <span class="pct">${pct(st.makeP)}</span></button></li>`).join('');
    $('copyPlan').hidden = !steps.length;
    renderDetail();
    renderStepbar();
    const opts = P.options || [];
    $('options').innerHTML = opts.length ? opts.map(o => `<li>${ballChip(o.target)}<span>${esc(`${label(o.target)} in the ${pocketText(o.pocket)}`)}${o.bank ? esc(`, off the ${o.bank.rail}`) : ''}<span class="how">${esc(`${Math.round(o.cutDeg)}° cut · ${o.hit}`)}</span></span><span class="pct">${pct(o.makeP)}</span></li>`).join('')
      : '<li class="empty">No legal ball has a clear line to a pocket.</li>';
  }

  function renderDetail() {
    const steps = (S.plan && S.plan.steps) || [];
    const box = $('detail');
    if (S.step === 'all' || !steps[S.step]) {
      box.innerHTML = steps.length ? `<h3>The whole run</h3><p>Numbers on the balls give the order. Blue lines show where the cue ball travels after each shot. Tap a shot for the details.</p>` : '';
      return;
    }
    const st = steps[S.step];
    let after;
    if (st.win) after = 'Make it and the game is yours.';
    else if (st.nextShot) after = `The cue ball should stop by the blue ring, leaving ${nameIn(st.nextShot.target)} in the ${st.nextShot.pocket} pocket at about a ${Math.round(st.nextShot.cutDeg)}° cut.`;
    else after = '';
    const risk = st.risky ? ' Control the pace: a little harder or softer risks a scratch.' : '';
    box.innerHTML = `<h3>Shot ${S.step + 1}: ${esc(describe(st))}</h3>
      <p>Send the cue ball through the dashed ghost ball for a ${esc(st.hit)} hit${st.bank ? esc(`, banking off the ${st.bank.rail}`) : ''}. Strike ${esc(st.tip)} at ${esc(st.speed)} pace. ${esc(after)}${esc(risk)}</p>
      <div class="facts"><span>Make <b>${pct(st.makeP)}</b></span><span>Cut <b>${Math.round(st.cutDeg)}°</b></span><span>Cue to ball <b>${Math.round(st.dCG)}″</b></span><span>Ball to pocket <b>${Math.round(st.dOP)}″</b></span>${st.win ? '' : `<span>Next shot <b>${pct(st.nextP)}</b></span>`}</div>`;
  }

  function renderStepbar() {
    const n = (S.plan && S.plan.steps || []).length;
    $('stepLabel').textContent = !n ? 'No shots planned' : S.step === 'all' ? `${n} shot${n === 1 ? '' : 's'}` : `Shot ${S.step + 1} of ${n}`;
    $('prev').disabled = !n; $('next').disabled = !n; $('allBtn').disabled = !n;
    $('allBtn').setAttribute('aria-pressed', String(S.step === 'all'));
  }

  function setStep(s) {
    S.step = s;
    for (const b of document.querySelectorAll('#steps button')) b.setAttribute('aria-current', String(Number(b.dataset.step) === s));
    renderDetail(); renderStepbar();
    if (S.view !== 'plan') setView('plan'); else draw();
  }

  function setView(v) {
    S.view = v;
    $('tabPlan').setAttribute('aria-selected', String(v === 'plan'));
    $('tabPhoto').setAttribute('aria-selected', String(v === 'photo'));
    $('stepbar').hidden = v !== 'plan';
    $('editHint').textContent = v === 'plan'
      ? editHint()
      : 'Drag the four numbered corners onto the outer corners of the cloth, where it meets the wooden rail.';
    $('addBall').hidden = v !== 'plan';
    draw();
  }

  // ---- ball editor -----------------------------------------------------------
  function renderEditor() {
    const b = S.selected;
    $('ballEditor').hidden = !b;
    if (!b) return;
    if (isRedYellow()) {
      $('edTitle').textContent = b.n === -1 ? 'Unknown ball: pick its colour' : cap(ballName(b.n));
      const kinds = [['cue', 0, '#f6f3ea'], ['red', 1, ballColor(1)], ['yellow', 9, ballColor(9)], ['black', 8, ballColor(8)]];
      const kindOf = n => (n === 0 ? 'cue' : n === 8 ? 'black' : isSolid(n) ? 'red' : isStripe(n) ? 'yellow' : '');
      $('chips').innerHTML = kinds.map(([k, , c]) => `<button type="button" data-kind="${k}" aria-pressed="${kindOf(b.n) === k}" aria-label="${k}" style="background:${c}"></button>`).join('');
      return;
    }
    $('edTitle').textContent = b.n === 0 ? 'Cue ball' : b.n === -1 ? 'Unknown ball: pick its number' : `${b.n}-ball`;
    const nums = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    $('chips').innerHTML = nums.map(n => {
      const c = ballColor(n);
      const bg = isStripe(n) ? `linear-gradient(#f6f2e7 0 24%, ${c} 24% 76%, #f6f2e7 76%)` : c;
      const ink = [0, 1, 5, 9, 13].includes(n) || isStripe(n) ? '#111' : '#fff';
      return `<button type="button" data-n="${n}" aria-pressed="${b.n === n}" aria-label="${n === 0 ? 'cue ball' : n + '-ball'}" style="background:${bg};color:${ink}">${n === 0 ? '' : n}</button>`;
    }).join('');
  }

  $('chips').addEventListener('click', e => {
    const kb = e.target.closest('button[data-kind]');
    if (kb && S.selected) {
      const kind = kb.dataset.kind, b = S.selected;
      const range = { cue: [0, 0], black: [8, 8], red: [1, 7], yellow: [9, 15] }[kind];
      if (b.n >= range[0] && b.n <= range[1]) return;
      const used = new Set(S.balls.filter(x => x !== b).map(x => x.n));
      let n = -1;
      for (let k = range[0]; k <= range[1]; k++) if (!used.has(k)) { n = k; break; }
      if (n === -1) {
        if (kind === 'cue' || kind === 'black') { const other = S.balls.find(x => x !== b && x.n === range[0]); other.n = b.n; n = range[0]; }
        else { setStatus(`There are already 7 ${kind}s on the table.`, true); return; }
      }
      b.n = n; b.conf = 1;
      renderEditor(); replan();
      return;
    }
    const btn = e.target.closest('button[data-n]');
    if (!btn || !S.selected) return;
    const n = Number(btn.dataset.n);
    const other = S.balls.find(b => b !== S.selected && b.n === n);
    if (other) other.n = S.selected.n;
    S.selected.n = n; S.selected.conf = 1;
    renderEditor(); replan();
  });
  $('removeBall').addEventListener('click', () => {
    S.balls = S.balls.filter(b => b !== S.selected);
    S.selected = null; renderEditor(); replan();
  });
  $('addBall').addEventListener('click', () => {
    S.addMode = !S.addMode;
    $('addBall').setAttribute('aria-pressed', String(S.addMode));
    $('editHint').textContent = S.addMode ? 'Tap the table where the ball sits.' : editHint();
  });
  $('rotate').addEventListener('click', () => {
    if (S.photo && S.corners) { const c = S.corners; runVision([c[1], c[2], c[3], c[0]]); }
  });

  // ---- pointer handling ------------------------------------------------------
  function localPt(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  cv.addEventListener('pointerdown', e => {
    const p = localPt(e);
    if (S.view === 'photo') {
      if (!S.corners || !S.photo) return;
      const fit = photoFit();
      const i = S.corners.findIndex(c => Math.hypot(fit.ox + c.x * fit.k - p.x, fit.oy + c.y * fit.k - p.y) < 24);
      if (i >= 0) { S.drag = { corner: i }; cv.setPointerCapture(e.pointerId); draw(); }
      return;
    }
    const vp = viewport(S.cssW, S.L, S.W);
    const t = { x: vp.inv(p.x), y: vp.inv(p.y) };
    const hit = S.balls.reduce((best, b) => { const d = dist(b, t); return d < R * 1.6 && (!best || d < best.d) ? { b, d } : best; }, null);
    if (S.addMode) {
      if (t.x < 0 || t.y < 0 || t.x > S.L || t.y > S.W) return;
      const used = new Set(S.balls.map(b => b.n));
      const n = [0, ...Array.from({ length: 15 }, (_, i) => i + 1)].find(k => !used.has(k)) ?? -1;
      const nb = { n, x: Math.min(S.L - R, Math.max(R, t.x)), y: Math.min(S.W - R, Math.max(R, t.y)), conf: 1 };
      S.balls.push(nb); S.selected = nb; S.addMode = false;
      $('addBall').setAttribute('aria-pressed', 'false');
      $('editHint').textContent = editHint();
      renderEditor(); replan();
      return;
    }
    if (hit) {
      S.drag = { ball: hit.b, start: p, moved: false };
      cv.setPointerCapture(e.pointerId);
    } else if (S.selected) { S.selected = null; renderEditor(); draw(); }
  });
  cv.addEventListener('pointermove', e => {
    if (!S.drag) return;
    const p = localPt(e);
    if (S.drag.corner !== undefined) {
      const fit = photoFit();
      S.corners[S.drag.corner] = { x: (p.x - fit.ox) / fit.k, y: (p.y - fit.oy) / fit.k };
      draw(); return;
    }
    if (!S.drag.moved && Math.hypot(p.x - S.drag.start.x, p.y - S.drag.start.y) < 4) return;
    if (!S.drag.moved) { S.drag.moved = true; S.step = 'all'; S.plan = null; }
    const vp = viewport(S.cssW, S.L, S.W);
    S.drag.ball.x = Math.min(S.L - R, Math.max(R, vp.inv(p.x)));
    S.drag.ball.y = Math.min(S.W - R, Math.max(R, vp.inv(p.y)));
    S.drag.ball.conf = Math.max(S.drag.ball.conf ?? 1, 0.5);
    draw();
  });
  const endDrag = () => {
    if (!S.drag) return;
    const d = S.drag; S.drag = null;
    if (d.corner !== undefined) { runVision([...S.corners]); return; }
    if (d.moved) { S.selected = d.ball; renderEditor(); replan(); }
    else { S.selected = d.ball; renderEditor(); draw(); }
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  // ---- loading photos and video --------------------------------------------
  function useSource(source, label) {
    const k = Math.min(1, 1400 / Math.max(source.width, source.height));
    const c = document.createElement('canvas');
    c.width = Math.round(source.width * k); c.height = Math.round(source.height * k);
    const cg = c.getContext('2d', { willReadFrequently: true });
    cg.drawImage(source, 0, 0, c.width, c.height);
    S.photo = c;
    S.imgData = cg.getImageData(0, 0, c.width, c.height);
    S.selected = null; S.step = 'all'; renderEditor();
    setStatus(`Reading ${label}…`);
    setTimeout(() => runVision(), 20);
  }

  async function loadFile(file) {
    if (!file) return;
    S.isSample = false;
    if (file.type.startsWith('video/')) {
      const v = $('video');
      if (v.dataset.url) URL.revokeObjectURL(v.dataset.url);
      v.dataset.url = URL.createObjectURL(file);
      v.src = v.dataset.url;
      $('videoBar').hidden = false;
      setStatus('Video loaded. Looking for the last moment the balls were still…');
      await new Promise(res => v.addEventListener('loadeddata', res, { once: true }));
      findStill();
      return;
    }
    $('videoBar').hidden = true;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { useSource(img, 'photo'); URL.revokeObjectURL(url); };
    img.onerror = () => setStatus('That file could not be opened as an image.', true);
    img.src = url;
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
      if (i % 8 === 0) setStatus(`Scanning video ${Math.round((i / n) * 100)}%`);
    }
    const thr = Math.min(...diffs.map(d => d.s)) * 1.6 + 1.5;
    let pick = diffs.length ? diffs[diffs.length - 1].t : 0;
    for (let i = diffs.length - 1; i > 0; i--) if (diffs[i].s < thr && diffs[i - 1].s < thr) { pick = diffs[i].t; break; }
    await seek(v, pick);
    useSource(v, `video frame at ${pick.toFixed(1)} s`);
  }

  $('file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
  $('useFrame').addEventListener('click', () => { const v = $('video'); v.pause(); useSource(v, `video frame at ${v.currentTime.toFixed(1)} s`); });
  $('findStill').addEventListener('click', () => findStill());
  const stage = $('stage');
  stage.addEventListener('dragover', e => { e.preventDefault(); $('drop').hidden = false; });
  stage.addEventListener('dragleave', e => { if (!stage.contains(e.relatedTarget)) $('drop').hidden = true; });
  stage.addEventListener('drop', e => { e.preventDefault(); $('drop').hidden = true; loadFile(e.dataTransfer.files[0]); });

  function loadSample() {
    $('videoBar').hidden = true;
    S.isSample = true;
    const ry = isRedYellow();
    const size = ry ? '7' : '9';
    if (settings.size !== size) { settings.size = size; $('size').value = size; ({ L: S.L, W: S.W } = tableSize(settings.ballSet, size)); }
    useSource(renderSamplePhoto(ry ? SAMPLE_LAYOUT_RY : SAMPLE_LAYOUT, S.L, S.W, ry ? '#17734a' : '#0f6e5c'), 'example photo');
  }
  $('sampleBtn').addEventListener('click', loadSample);

  // ---- controls ---------------------------------------------------------------
  $('tabPlan').addEventListener('click', () => setView('plan'));
  $('tabPhoto').addEventListener('click', () => { if (S.photo) setView('photo'); });
  $('steps').addEventListener('click', e => { const b = e.target.closest('button[data-step]'); if (b) setStep(Number(b.dataset.step)); });
  $('allBtn').addEventListener('click', () => setStep('all'));
  const nSteps = () => (S.plan && S.plan.steps || []).length;
  $('prev').addEventListener('click', () => { const n = nSteps(); if (n) setStep(S.step === 'all' ? n - 1 : S.step === 0 ? 'all' : S.step - 1); });
  $('next').addEventListener('click', () => { const n = nSteps(); if (n) setStep(S.step === 'all' ? 0 : S.step === n - 1 ? 'all' : S.step + 1); });
  document.addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea')) return;
    if (e.key === 'ArrowRight') $('next').click();
    if (e.key === 'ArrowLeft') $('prev').click();
  });

  $('settings').addEventListener('change', () => {
    const oldSize = settings.size;
    if ($('ballSet').value !== settings.ballSet) {
      settings.ballSet = $('ballSet').value;
      configureSelects();
      try { localStorage.setItem('psp-settings', JSON.stringify(settings)); } catch (e) { /* ignore */ }
      S.selected = null; renderEditor();
      if (S.isSample || !S.imgData) loadSample(); else runVision(S.corners);
      return;
    }
    settings.game = $('game').value; settings.group = $('group').value; settings.skill = $('skill').value;
    settings.size = $('size').value; settings.banks = $('banks').checked;
    $('groupWrap').hidden = settings.game !== '8ball';
    try { localStorage.setItem('psp-settings', JSON.stringify(settings)); } catch (e) { /* ignore */ }
    if (settings.size !== oldSize) {
      const { L, W } = tableSize(settings.ballSet, settings.size);
      if (S.imgData) { S.L = L; S.W = W; runVision(S.corners); return; }
      S.balls.forEach(b => { b.x *= L / S.L; b.y *= W / S.W; });
      S.L = L; S.W = W;
    }
    replan();
  });
  $('settings').addEventListener('submit', e => e.preventDefault());
  $('groupWrap').hidden = settings.game !== '8ball';

  $('copyPlan').addEventListener('click', async () => {
    const P = S.plan; if (!P || !P.steps) return;
    const lines = [P.complete ? `Run-out plan (${pct(P.runProbability)} to finish)` : 'Partial plan, then play safe'];
    P.steps.forEach((st, i) => lines.push(`${i + 1}. ${describe(st)}: ${howText(st)}, strike ${st.tip}. Make ${pct(st.makeP)}.`));
    try { await navigator.clipboard.writeText(lines.join('\n')); $('copyPlan').textContent = 'Copied'; }
    catch (e) { $('copyPlan').textContent = 'Copy blocked by the browser'; }
    setTimeout(() => { $('copyPlan').textContent = 'Copy plan as text'; }, 1800);
  });

  setView('plan');
  loadSample();
}
