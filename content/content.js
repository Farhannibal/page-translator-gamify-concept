// Kotoba Quest — content script.
// Hover Japanese text → the sentence is split into words → a quiz card walks
// through each word. Every answered word gets its meaning written above it on
// the page, so the page "translates as you go".
(() => {
  'use strict';
  if (window.__jqLoaded) return;
  window.__jqLoaded = true;

  const JP = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ々〆ヵヶ]/;
  const KANJI = /[㐀-䶿一-鿿豈-﫿々]/;
  const SENT_END = /[。！？!?\n]/;
  const MAX_SENT = 160;
  const DWELL_MS = 350;
  const SKIP_SEL = 'script,style,textarea,input,select,code,pre,[contenteditable=""],[contenteditable="true"],rt,#jq-host';

  const DEFAULTS = {
    enabled: true, hoverKey: 'none', annotate: 'meaning', knownAfter: 3,
    quizKnown: false, autoAdvance: true, fullTranslate: true
  };
  let settings = { ...DEFAULTS };
  let stats = { xp: 0, streak: 0 };

  chrome.storage.local.get(['settings', 'stats']).then((r) => {
    settings = { ...DEFAULTS, ...r.settings };
    stats = { ...stats, ...r.stats };
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.settings) {
      settings = { ...DEFAULTS, ...ch.settings.newValue };
      if (!settings.enabled) closeCard();
    }
    if (ch.stats) {
      stats = { ...stats, ...ch.stats.newValue };
      if (card.open) render();
    }
  });

  function send(msg) {
    return new Promise((res) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => {
          void chrome.runtime.lastError;
          res(r || { error: 'no response' });
        });
      } catch (e) {
        res({ error: String(e) }); // extension reloaded: context invalidated
      }
    });
  }

  // ---------- Helpers ----------

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
  const norm = (s) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9; ]/g, '').trim();
  const shuffle = (a) => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  const KANA_ONLY = /^[぀-ゟ]+$/;
  const STEM_TAILS = new Set(['って', 'った', 'んで', 'んだ', 'いて', 'いた', 'いで', 'いだ']);
  function segment(text) {
    const raw = [...segmenter.segment(text)].map((s) => ({
      text: s.segment,
      quiz: !!s.isWordLike && JP.test(s.segment)
    }));
    // Re-join pieces ICU splits apart: ま|した → ました, 降|って → 降って.
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i];
      if (a.quiz) {
        const b = raw[i + 1], c = raw[i + 2];
        if (b && b.quiz && KANJI.test(a.text.slice(-1)) && STEM_TAILS.has(b.text)) {
          out.push({ text: a.text + b.text, quiz: true }); i++; continue;
        }
        if (b && c && b.quiz && c.quiz && KANA_ONLY.test(a.text + b.text + c.text) && JQ_GRAMMAR[a.text + b.text + c.text]) {
          out.push({ text: a.text + b.text + c.text, quiz: true }); i += 2; continue;
        }
        if (b && b.quiz && KANA_ONLY.test(a.text + b.text) && JQ_GRAMMAR[a.text + b.text]) {
          out.push({ text: a.text + b.text, quiz: true }); i++; continue;
        }
      }
      out.push(a);
    }
    return out;
  }

  function posGroup(p) {
    p = (p || '').toLowerCase();
    if (p.startsWith('adverb')) return 'adverb';
    if (p.includes('noun')) return 'noun';
    if (p.includes('adjective')) return 'adj';
    if (p.includes('verb')) return 'verb';
    return 'other';
  }

  // ---------- Dictionary ----------

  function fromGrammar(s) {
    const g = JQ_GRAMMAR[s];
    return {
      kind: 'grammar', key: 'g:' + s, word: s, reading: s,
      senses: [{ defs: [g.gloss], pos: [g.type] }],
      posLabel: g.type, group: 'grammar', short: g.gloss, tag: g.tag, note: g.note,
      all: [norm(g.gloss)], inflected: false
    };
  }

  function fromEntry(e, surface) {
    let senses = e.senses.filter((s) => s.defs.length && !s.pos.some((p) => /Wikipedia|Place|Full name|Surname|name/.test(p)));
    if (!senses.length) senses = e.senses.filter((s) => s.defs.length);
    if (!senses.length) return null;
    let last = [];
    senses = senses.map((s) => { const pos = s.pos.length ? s.pos : last; last = pos; return { ...s, pos }; });
    const pos = senses[0].pos;
    const defs = senses[0].defs;
    return {
      kind: 'word', key: e.word, word: e.word, reading: e.reading, senses,
      posLabel: [pos[0], e.jlpt ? e.jlpt.replace('jlpt-', '').toUpperCase() : ''].filter(Boolean).join(' · '),
      group: posGroup(pos[0]),
      short: clip(defs.slice(0, 2).join('; '), 42),
      tag: clip(defs[0], 20),
      all: senses.flatMap((s) => s.defs).map(norm),
      inflected: surface !== e.word && surface !== e.reading
    };
  }

  async function lookup(surface) {
    if (JQ_GRAMMAR[surface]) return { info: fromGrammar(surface) };
    const r = await send({ type: 'lookup', word: surface, candidates: jqDeinflect(surface) });
    if (r.error) return { failed: true };
    return { info: r.entry ? fromEntry(r.entry, surface) : null };
  }

  // ---------- Sentences on the page ----------

  const sentences = new Map();
  let sentCounter = 0;

  function hitTest(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || (host && (el === host || host.contains(el)))) return null;
    const sentEl = el.closest && el.closest('.jq-sentence');
    if (sentEl) {
      const segEl = el.closest('.jq-seg');
      return { sentEl, segIndex: segEl ? +segEl.dataset.i : -1 };
    }
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    if (!r || r.startContainer.nodeType !== Node.TEXT_NODE) return null;
    const node = r.startContainer;
    const text = node.data;
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP_SEL)) return null;

    // caretRangeFromPoint snaps to the nearest caret; confirm the pointer is on a character.
    const pick = [r.startOffset, r.startOffset - 1].find((o) =>
      o >= 0 && o < text.length && JP.test(text[o]) && charContains(node, o, x, y));
    if (pick === undefined) return null;

    let s = pick;
    while (s > 0 && !SENT_END.test(text[s - 1])) s--;
    let e = pick;
    while (e < text.length && !SENT_END.test(text[e])) e++;
    if (e < text.length && text[e] !== '\n') e++; // keep the 。 with its sentence
    while (s < pick && /\s/.test(text[s])) s++;
    if (e - s > MAX_SENT) { s = Math.max(s, pick - 60); e = Math.min(e, s + MAX_SENT); }
    return { node, s, e, off: pick };
  }

  function charContains(node, o, x, y) {
    const r = document.createRange();
    r.setStart(node, o);
    r.setEnd(node, o + 1);
    const b = r.getBoundingClientRect();
    return x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1;
  }

  function wrapSentence({ node, s, e }) {
    const mid = node.splitText(s);
    mid.splitText(e - s);
    const text = mid.data;
    const id = String(++sentCounter);
    const wrap = document.createElement('span');
    wrap.className = 'jq-sentence';
    wrap.dataset.jqId = id;
    let pos = 0;
    const segs = segment(text).map((sg, i) => {
      const span = document.createElement('span');
      span.className = 'jq-seg ' + (sg.quiz ? 'jq-pending' : 'jq-plain');
      span.dataset.i = i;
      span.textContent = sg.text;
      wrap.appendChild(span);
      const o = { ...sg, start: pos, el: span, status: sg.quiz ? 'pending' : 'skip', info: null, role: '' };
      pos += sg.text.length;
      return o;
    });
    mid.replaceWith(wrap);
    const st = { id, el: wrap, text, segs, ready: false, failed: false, translation: null, done: false };
    st.loaded = loadSentence(st);
    sentences.set(id, st);
    return st;
  }

  async function loadSentence(st) {
    const { vocab = {} } = await chrome.storage.local.get('vocab');
    await Promise.all(st.segs.filter((g) => g.quiz).map(async (g) => {
      const r = await lookup(g.text);
      if (r.failed) st.failed = true;
      g.info = r.info || null;
    }));
    for (const g of st.segs) {
      if (!g.quiz) continue;
      if (!g.info) {
        g.quiz = false;
        g.status = 'skip';
        g.el.className = 'jq-seg jq-plain';
        continue;
      }
      const v = vocab[g.info.key];
      if (v && isKnown(v) && !settings.quizKnown) {
        g.status = 'known';
        reveal(g);
      }
    }
    assignRoles(st);
    st.ready = true;
  }

  const isKnown = (v) => v.correct >= settings.knownAfter && v.correct > v.wrong;

  // Rough sentence roles, so a learner sees "topic / subject / object / verb".
  function assignRoles(st) {
    const q = st.segs.filter((g) => g.quiz);
    const ROLE_BY_PARTICLE = { 'は': 'topic', 'が': 'subject', 'を': 'object', 'に': 'target / time', 'で': 'place / means', 'の': 'modifier (owner)', 'も': 'topic ("also")', 'へ': 'destination', 'と': 'partner / quote' };
    q.forEach((g, k) => {
      if (g.info.kind !== 'word') return;
      const next = q[k + 1];
      if (next && next.info.kind === 'grammar' && ROLE_BY_PARTICLE[next.text]) g.role = ROLE_BY_PARTICLE[next.text];
      else if (g.info.group === 'verb') g.role = 'verb (predicate)';
      else if (g.info.group === 'adj') g.role = 'adjective';
    });
  }

  function annotation(g) {
    const i = g.info;
    if (!i) return '';
    if (i.kind === 'grammar') return i.tag;
    const reading = KANJI.test(g.text) && !i.inflected ? i.reading : '';
    if (settings.annotate === 'reading') return reading || i.tag;
    if (settings.annotate === 'both' && reading) return reading + ' · ' + i.tag;
    return i.tag;
  }

  function reveal(g) {
    g.el.textContent = '';
    const ruby = document.createElement('ruby');
    ruby.append(g.text);
    const rt = document.createElement('rt');
    rt.textContent = annotation(g);
    ruby.append(rt);
    g.el.append(ruby);
    g.el.className = `jq-seg jq-${g.status}${g.info.kind === 'grammar' ? ' jq-grammar' : ''}`;
    g.el.title = `${g.info.word}${g.info.reading && g.info.reading !== g.info.word ? '【' + g.info.reading + '】' : ''} — ${g.info.senses.map((s) => s.defs.join(', ')).join(' / ')}`;
  }

  // ---------- Hover handling ----------

  let dwell = null;
  let suppressEl = null; // sentence just closed: don't reopen until the pointer leaves it
  let rafQueued = false;
  let lastEvt = null;

  document.addEventListener('mousemove', (e) => {
    lastEvt = e;
    if (rafQueued) return;
    rafQueued = true;
    requestAnimationFrame(() => { rafQueued = false; onMove(lastEvt); });
  }, { passive: true });

  function cancelDwell() {
    if (dwell) clearTimeout(dwell.timer);
    dwell = null;
  }

  function sameHit(a, b) {
    return a.sentEl ? a.sentEl === b.sentEl : (a.node === b.node && a.s === b.s);
  }

  function onMove(e) {
    if (!settings.enabled || card.open) return cancelDwell();
    if (settings.hoverKey === 'shift' && !e.shiftKey) return cancelDwell();
    const hit = hitTest(e.clientX, e.clientY);
    if (suppressEl && !(hit && hit.sentEl === suppressEl)) suppressEl = null;
    if (!hit || (suppressEl && hit.sentEl === suppressEl)) return cancelDwell();
    if (dwell && sameHit(dwell.hit, hit)) { dwell.hit = hit; return; }
    cancelDwell();
    dwell = { hit, timer: setTimeout(() => { const h = dwell.hit; dwell = null; activate(h); }, DWELL_MS) };
  }

  function activate(hit) {
    if (hit.sentEl) {
      const st = sentences.get(hit.sentEl.dataset.jqId);
      if (st) openCard(st, hit.segIndex);
      return;
    }
    if (!hit.node.isConnected) return;
    const rel = hit.off - hit.s;
    const st = wrapSentence(hit);
    const idx = st.segs.findIndex((g) => g.start <= rel && rel < g.start + g.text.length);
    openCard(st, idx);
  }

  // ---------- Quiz card ----------

  const card = { open: false, st: null, idx: -1, phase: 'loading', options: [], chosen: null, hint: false, gained: 0, advanceTimer: null };
  let host = null, root = null, cardEl = null;

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = 'jq-host';
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;z-index:2147483647;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CARD_CSS}</style><div class="card" role="dialog" aria-label="Japanese word quiz"></div>`;
    cardEl = root.querySelector('.card');
    root.addEventListener('click', onCardClick);
    document.documentElement.appendChild(host);
  }

  async function openCard(st, idx) {
    ensureHost();
    card.open = true;
    card.st = st;
    card.idx = idx;
    card.phase = 'loading';
    host.style.display = '';
    render();
    position();
    await st.loaded;
    if (card.st !== st) return;
    if (st.segs.every((g) => !g.quiz)) {
      card.phase = 'empty';
      render();
      return;
    }
    goTo(idx >= 0 && st.segs[idx].quiz ? idx : nextPending(st, -1));
  }

  function closeCard() {
    if (!card.open) return;
    clearTimeout(card.advanceTimer);
    if (card.st) {
      suppressEl = card.st.el;
      card.st.segs.forEach((g) => g.el.classList.remove('jq-active'));
    }
    card.open = false;
    card.st = null;
    if (host) host.style.display = 'none';
  }

  function nextPending(st, from) {
    const n = st.segs.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k + n) % n;
      if (st.segs[i].quiz && st.segs[i].status === 'pending') return i;
    }
    return -1;
  }

  function goTo(i) {
    const st = card.st;
    clearTimeout(card.advanceTimer);
    if (i < 0) return complete();
    const g = st.segs[i];
    if (!g || !g.quiz) return;
    card.idx = i;
    card.hint = false;
    card.chosen = null;
    card.gained = 0;
    if (g.status === 'pending') {
      card.phase = 'ask';
      card.options = buildOptions(st, g);
    } else {
      card.phase = 'review';
    }
    st.segs.forEach((s, k) => s.el.classList.toggle('jq-active', k === i));
    render();
  }

  function buildOptions(st, g) {
    const info = g.info;
    const correct = info.short;
    const used = new Set([norm(correct)]);
    const overlaps = (n) => info.all.some((d) => d.length >= 4 && n.length >= 4 && (n.includes(d) || d.includes(n)));
    const ok = (x, strict = true) => {
      const n = norm(x);
      if (!n || used.has(n) || info.all.includes(n) || (strict && overlaps(n))) return false;
      used.add(n);
      return true;
    };
    const fromSentence = shuffle(st.segs
      .filter((s) => s !== g && s.info && s.info.kind === info.kind)
      .map((s) => s.info.short));
    const basePool = info.kind === 'grammar'
      ? Object.values(JQ_GRAMMAR).map((x) => x.gloss)
      : [...(JQ_POOL[info.group] || []), ...shuffle(Object.values(JQ_POOL).flat())];
    const ds = [];
    for (const x of fromSentence) { if (ds.length >= 1) break; if (ok(x)) ds.push(x); }
    for (const x of shuffle(basePool)) { if (ds.length >= 3) break; if (ok(x)) ds.push(x); }
    for (const x of shuffle(Object.values(JQ_POOL).flat())) { if (ds.length >= 3) break; if (ok(x, false)) ds.push(x); }
    return shuffle([correct, ...ds]);
  }

  async function answer(k) {
    if (card.phase !== 'ask') return;
    const st = card.st;
    const g = st.segs[card.idx];
    const correct = card.options[k] === g.info.short;
    card.chosen = k;
    card.phase = 'answered';
    g.status = correct ? 'correct' : 'wrong';
    reveal(g);
    render();
    const r = await send({
      type: 'record', key: g.info.key, word: g.info.word, reading: g.info.reading,
      gloss: g.info.tag, correct, hint: card.hint
    });
    if (r.stats) stats = r.stats;
    if (card.st === st && st.segs[card.idx] === g) {
      card.gained = r.gained || 0;
      render();
      if (correct && settings.autoAdvance) {
        card.advanceTimer = setTimeout(() => { if (card.st === st && card.phase === 'answered') next(); }, 900);
      }
    }
  }

  function skip() {
    if (card.phase !== 'ask') return;
    const g = card.st.segs[card.idx];
    g.status = 'revealed';
    reveal(g);
    card.chosen = -1;
    card.phase = 'answered';
    render();
  }

  function next() {
    if (!card.st) return;
    goTo(nextPending(card.st, card.idx));
  }

  async function complete() {
    const st = card.st;
    card.phase = 'complete';
    st.segs.forEach((s) => s.el.classList.remove('jq-active'));
    render();
    if (!st.done) {
      st.done = true;
      const q = st.segs.filter((g) => g.quiz);
      const perfect = q.every((g) => g.status === 'correct' || g.status === 'known');
      const r = await send({ type: 'sentence', perfect });
      if (r.stats) stats = r.stats;
      st.bonus = r.gained || 0;
      if (card.st === st) render();
    }
  }

  async function translate() {
    const st = card.st;
    st.translation = '…';
    render();
    const r = await send({ type: 'translate', text: st.text });
    st.translation = r.text || 'Translation unavailable right now.';
    if (card.st === st) render();
  }

  function onCardClick(e) {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') closeCard();
    else if (a === 'pick') answer(+b.dataset.k);
    else if (a === 'next') next();
    else if (a === 'skip') skip();
    else if (a === 'hint') { card.hint = true; render(); }
    else if (a === 'goto') goTo(+b.dataset.i);
    else if (a === 'translate') translate();
  }

  document.addEventListener('mousedown', (e) => {
    if (!card.open) return;
    if (host && e.composedPath().includes(host)) return;
    const segEl = e.target.closest && e.target.closest('.jq-seg');
    if (segEl && card.st && card.st.el.contains(segEl)) {
      const i = +segEl.dataset.i;
      if (card.st.segs[i] && card.st.segs[i].quiz && card.phase !== 'loading') { goTo(i); return; }
    }
    closeCard();
  }, true);

  window.addEventListener('keydown', (e) => {
    if (!card.open) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    let handled = true;
    const k = e.key.toLowerCase();
    if (k === 'escape') closeCard();
    else if (/^[1-4]$/.test(k) && card.phase === 'ask' && card.options[+k - 1] !== undefined) answer(+k - 1);
    else if ((k === 'enter' || k === ' ' || k === 'arrowright') && (card.phase === 'answered' || card.phase === 'review')) next();
    else if (k === 'arrowleft' && card.st && card.phase !== 'loading') {
      const n = card.st.segs.length;
      for (let s = 1; s < n; s++) { const i = (card.idx - s + n) % n; if (card.st.segs[i].quiz) { goTo(i); break; } }
    } else if (k === 'h' && card.phase === 'ask') { card.hint = true; render(); }
    else if (k === 's' && card.phase === 'ask') skip();
    else if ((k === 'enter' || k === 'escape') && card.phase === 'complete') closeCard();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  const reposition = () => card.open && position();
  window.addEventListener('scroll', reposition, { passive: true, capture: true });
  window.addEventListener('resize', reposition, { passive: true });

  function position() {
    if (!card.open || !card.st || !cardEl) return;
    const a = card.st.el.getBoundingClientRect();
    const w = cardEl.offsetWidth, h = cardEl.offsetHeight;
    let top = a.bottom + 10;
    if (top + h > innerHeight - 8 && a.top - h - 10 > 8) top = a.top - h - 10;
    top = Math.max(8, Math.min(top, innerHeight - h - 8));
    const left = Math.max(8, Math.min(a.left, innerWidth - w - 8));
    cardEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  // ---------- Rendering ----------

  function render() {
    if (!cardEl || !card.st) return;
    const st = card.st;
    const header = `
      <div class="top">
        <span class="brand">言葉 Quest</span>
        <span class="pill" title="Experience points">⭐ ${stats.xp} XP</span>
        <span class="pill ${stats.streak >= 5 ? 'hot' : ''}" title="Correct answers in a row">🔥 ${stats.streak}</span>
        <button class="x" data-a="close" title="Close (Esc)">×</button>
      </div>`;
    const chips = st.segs.map((g, i) => {
      if (!g.quiz) return /^\s+$/.test(g.text) ? '' : `<span class="chip plain">${esc(g.text)}</span>`;
      const gl = g.status === 'pending' ? '' : esc(annotation(g));
      return `<button class="chip s-${g.status}${i === card.idx && card.phase !== 'complete' ? ' active' : ''}" data-a="goto" data-i="${i}">
        <span class="gl">${gl || '&nbsp;'}</span><span class="jp">${esc(g.text)}</span></button>`;
    }).join('');
    cardEl.innerHTML = header + `<div class="chips">${chips}</div><div class="body">${body()}</div>
      <div class="foot">1–4 answer · Enter next · ← → move · H hint · S reveal · Esc close</div>`;
    requestAnimationFrame(position);
  }

  function body() {
    const st = card.st;
    if (card.phase === 'loading') return `<div class="loading"><span class="spin"></span>Looking up words…</div>`;
    if (card.phase === 'empty') {
      return `<div class="loading">${st.failed ? "Couldn't reach the dictionary. Check your connection and try again." : 'No dictionary words found in this sentence.'}</div>`;
    }
    if (card.phase === 'complete') return completeBody(st);

    const g = st.segs[card.idx];
    const i = g.info;
    const isG = i.kind === 'grammar';
    const meta = [i.posLabel && `<span class="tag">${esc(i.posLabel)}</span>`,
      g.role && `<span class="tag role">role: ${esc(g.role)}</span>`].filter(Boolean).join('');
    const showReading = card.hint || card.phase !== 'ask';
    const readingLine = isG ? '' : showReading
      ? `<div class="reading">${i.reading && i.reading !== g.text ? '【' + esc(i.reading) + '】' : ''}${i.inflected ? ` dictionary form: <b>${esc(i.word)}</b>` : ''}</div>`
      : (KANJI.test(g.text) || i.inflected ? `<button class="link" data-a="hint">Show reading (H) · half XP</button>` : '');

    let html = `<div class="q">
      <div class="word">${esc(g.text)}</div>
      <div class="meta">${meta}</div>
      ${readingLine}
      ${card.phase === 'ask' ? `<div class="prompt">${isG ? 'What is this doing in the sentence?' : 'What does this mean here?'}</div>` : ''}
    </div>`;

    if (card.phase !== 'review') {
      html += `<div class="opts">${card.options.map((o, k) => {
        let cls = '';
        if (card.phase === 'answered') {
          if (o === i.short) cls = 'right';
          else if (k === card.chosen) cls = 'wrongpick';
          else cls = 'dim';
        }
        return `<button class="opt ${cls}" data-a="pick" data-k="${k}" ${card.phase !== 'ask' ? 'disabled' : ''}><kbd>${k + 1}</kbd><span>${esc(o)}</span></button>`;
      }).join('')}</div>`;
    }

    if (card.phase === 'ask') {
      html += `<div class="actions"><button class="ghost" data-a="skip">Reveal (S)</button></div>`;
    } else {
      const res = card.phase === 'review'
        ? (g.status === 'known' ? '<div class="res known">✓ Already known — not quizzed</div>' : '')
        : g.status === 'correct' ? `<div class="res ok">✓ Correct!${card.gained ? ` +${card.gained} XP` : ''}</div>`
        : g.status === 'wrong' ? '<div class="res bad">✗ Not quite — here it is:</div>'
        : '<div class="res neutral">Revealed</div>';
      const defs = i.senses.slice(0, 3).map((s) => `<li>${esc(s.defs.join('; '))}${s.pos[0] && !isG ? ` <i>${esc(s.pos[0])}</i>` : ''}</li>`).join('');
      html += `${res}<div class="def"><ol>${defs}</ol>${i.note ? `<p class="note">${esc(i.note)}</p>` : ''}</div>
        <div class="actions"><button class="primary" data-a="next">${nextPending(st, card.idx) < 0 ? 'Finish ✓' : 'Next →'}</button></div>`;
    }
    return html;
  }

  function completeBody(st) {
    const q = st.segs.filter((g) => g.quiz);
    const right = q.filter((g) => g.status === 'correct').length;
    const known = q.filter((g) => g.status === 'known').length;
    const asked = q.length - known;
    const literal = st.segs.filter((g) => g.quiz).map((g) => esc(annotation(g))).join(' · ');
    const tr = st.translation
      ? `<div class="tr"><span>Full translation</span>${esc(st.translation)}</div>`
      : settings.fullTranslate ? `<button class="ghost" data-a="translate">Check against full translation</button>` : '';
    return `<div class="done">
      <div class="big">🎉 Sentence decoded!</div>
      <div class="score">${right}/${asked} correct${known ? ` · ${known} already known` : ''}${st.bonus ? ` · +${st.bonus} XP bonus` : ''}</div>
      <div class="literal"><span>Word by word</span>${literal}</div>
      ${tr}
      <div class="actions"><button class="primary" data-a="close">Done</button></div>
    </div>`;
  }

  const CARD_CSS = `
    :host { all: initial; }
    .card {
      position: fixed; top: 0; left: 0; width: 380px; max-width: calc(100vw - 16px);
      box-sizing: border-box; background: #fff; color: #1d1b26; border-radius: 14px;
      box-shadow: 0 12px 40px rgba(20, 10, 60, .28), 0 0 0 1px rgba(20, 10, 60, .08);
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif;
      overflow: hidden;
    }
    button { font: inherit; color: inherit; cursor: pointer; }
    .top { display: flex; align-items: center; gap: 6px; padding: 8px 10px; background: linear-gradient(90deg, #5b3fd6, #8e4fe0); color: #fff; }
    .brand { font-weight: 700; margin-right: auto; letter-spacing: .02em; }
    .pill { background: rgba(255,255,255,.18); border-radius: 999px; padding: 2px 8px; font-size: 12px; font-weight: 600; }
    .pill.hot { background: #ff7043; }
    .x { background: none; border: 0; color: #fff; font-size: 20px; line-height: 1; padding: 0 2px 0 6px; opacity: .85; }
    .x:hover { opacity: 1; }
    .chips { display: flex; flex-wrap: wrap; gap: 3px; padding: 10px 10px 4px; align-items: flex-end; }
    .chip { display: inline-flex; flex-direction: column; align-items: center; border: 1px solid #e3def5; background: #faf9ff; border-radius: 8px; padding: 1px 6px 3px; min-width: 22px; }
    .chip .jp { font-size: 17px; }
    .chip .gl { font-size: 10px; font-weight: 600; color: #888; white-space: nowrap; max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
    .chip.plain { border-color: transparent; background: none; padding-top: 14px; font-size: 17px; }
    .chip.s-pending { background: #fff8e1; border-color: #ffe08a; }
    .chip.s-correct { background: #e8f5e9; border-color: #a5d6a7; } .chip.s-correct .gl { color: #2e7d32; }
    .chip.s-wrong { background: #ffebee; border-color: #ef9a9a; } .chip.s-wrong .gl { color: #c62828; }
    .chip.s-known { background: #eceff1; border-color: #cfd8dc; } .chip.s-known .gl { color: #546e7a; }
    .chip.s-revealed { background: #efebe9; border-color: #d7ccc8; } .chip.s-revealed .gl { color: #6d4c41; }
    .chip.active { border-color: #7c4dff; box-shadow: 0 0 0 2px rgba(124,77,255,.3); }
    .body { padding: 6px 12px 10px; }
    .q { text-align: center; padding: 4px 0 6px; }
    .word { font-size: 34px; font-weight: 600; line-height: 1.2; }
    .meta { display: flex; gap: 4px; justify-content: center; flex-wrap: wrap; margin-top: 4px; }
    .tag { font-size: 11px; background: #f1eefc; color: #5b3fd6; border-radius: 999px; padding: 1px 8px; }
    .tag.role { background: #e0f2f1; color: #00796b; }
    .reading { margin-top: 4px; color: #555; font-size: 13px; }
    .prompt { margin-top: 8px; font-weight: 600; color: #444; }
    .link { background: none; border: 0; color: #7c4dff; font-size: 12px; margin-top: 4px; text-decoration: underline; }
    .opts { display: grid; gap: 6px; }
    .opt { display: flex; align-items: center; gap: 8px; text-align: left; padding: 8px 10px; border: 1px solid #ddd8ee; border-radius: 10px; background: #fff; transition: transform .05s, background .15s; }
    .opt:not([disabled]):hover { background: #f5f2ff; border-color: #b9a6f5; }
    .opt:not([disabled]):active { transform: scale(.98); }
    .opt[disabled] { cursor: default; }
    .opt kbd { font: 600 11px system-ui, sans-serif; background: #eee9fb; color: #5b3fd6; border-radius: 5px; padding: 1px 6px; }
    .opt.right { background: #e8f5e9; border-color: #66bb6a; }
    .opt.wrongpick { background: #ffebee; border-color: #e57373; }
    .opt.dim { opacity: .5; }
    .res { margin: 10px 0 4px; font-weight: 700; }
    .res.ok { color: #2e7d32; } .res.bad { color: #c62828; } .res.neutral, .res.known { color: #6d4c41; }
    .def { background: #faf9ff; border-radius: 10px; padding: 6px 10px; font-size: 13px; }
    .def ol { margin: 0; padding-left: 18px; } .def i { color: #888; font-size: 11px; }
    .note { margin: 6px 0 0; color: #555; font-size: 12px; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
    .primary { background: #6a42e0; color: #fff; border: 0; border-radius: 9px; padding: 7px 14px; font-weight: 600; }
    .primary:hover { background: #5933cc; }
    .ghost { background: none; border: 1px solid #ddd8ee; border-radius: 9px; padding: 6px 12px; color: #555; }
    .ghost:hover { background: #f5f2ff; }
    .foot { font-size: 10.5px; color: #999; padding: 6px 12px 8px; border-top: 1px solid #f0eef7; }
    .loading { padding: 18px 4px; text-align: center; color: #666; }
    .spin { display: inline-block; width: 14px; height: 14px; border: 2px solid #d9d0fa; border-top-color: #6a42e0; border-radius: 50%; margin-right: 8px; vertical-align: -2px; animation: spin .7s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .done { text-align: center; padding: 6px 0 0; }
    .done .big { font-size: 20px; font-weight: 700; }
    .done .score { color: #555; margin: 4px 0 10px; }
    .literal, .tr { text-align: left; background: #faf9ff; border-radius: 10px; padding: 8px 10px; margin-bottom: 8px; font-size: 13px; }
    .literal span, .tr span { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .06em; color: #8a80b0; margin-bottom: 2px; }
    .done > .ghost { width: 100%; }
  `;
})();
