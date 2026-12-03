// Kotoba Quest — background service worker.
// Owns all network calls (dictionary + optional sentence translation) and all
// writes to progress data, so updates from many tabs never race each other.

const JISHO = 'https://jisho.org/api/v1/search/words?keyword=';
const TRANSLATE = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=en&dt=t&q=';

const DEFAULT_SETTINGS = {
  enabled: true,
  hoverKey: 'none',      // 'none' | 'shift'
  annotate: 'meaning',   // 'meaning' | 'reading' | 'both'
  knownAfter: 3,         // correct answers before a word counts as "known"
  quizKnown: false,      // keep quizzing words you already know
  autoAdvance: true,
  fullTranslate: true
};
const DEFAULT_STATS = { xp: 0, correct: 0, wrong: 0, streak: 0, best: 0, sentences: 0 };

chrome.runtime.onInstalled.addListener(async () => {
  const { settings, stats } = await chrome.storage.local.get(['settings', 'stats']);
  await chrome.storage.local.set({
    settings: { ...DEFAULT_SETTINGS, ...settings },
    stats: { ...DEFAULT_STATS, ...stats }
  });
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== 'toggle-enabled') return;
  const { settings } = await chrome.storage.local.get('settings');
  const next = { ...DEFAULT_SETTINGS, ...settings };
  next.enabled = !next.enabled;
  await chrome.storage.local.set({ settings: next });
});

// Serialise read-modify-write operations on progress data.
let queue = Promise.resolve();
function serial(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}

const handlers = {
  async lookup({ word, candidates = [] }) {
    const ck = 'd:' + word;
    const cached = await chrome.storage.local.get(ck);
    if (ck in cached) return { entry: cached[ck] };
    const entry = await resolve(word, candidates);
    await chrome.storage.local.set({ [ck]: entry }); // cache misses too (only reached on a successful fetch)
    return { entry };
  },

  async translate({ text }) {
    const r = await fetch(TRANSLATE + encodeURIComponent(text));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    return { text: (d[0] || []).map((x) => x[0]).join('') };
  },

  record: (m) => serial(async () => {
    const r = await chrome.storage.local.get(['stats', 'vocab']);
    const stats = { ...DEFAULT_STATS, ...r.stats };
    const vocab = r.vocab || {};
    const v = vocab[m.key] || { word: m.word, reading: m.reading, correct: 0, wrong: 0, first: Date.now() };
    v.gloss = m.gloss;
    v.last = Date.now();
    let gained = 0;
    if (m.correct) {
      v.correct++;
      stats.correct++;
      stats.streak++;
      stats.best = Math.max(stats.best, stats.streak);
      gained = m.hint ? 5 : 10 + (stats.streak >= 5 ? 5 : 0);
      stats.xp += gained;
    } else {
      v.wrong++;
      stats.wrong++;
      stats.streak = 0;
    }
    vocab[m.key] = v;
    await chrome.storage.local.set({ stats, vocab });
    return { stats, entry: v, gained };
  }),

  sentence: ({ perfect }) => serial(async () => {
    const r = await chrome.storage.local.get('stats');
    const stats = { ...DEFAULT_STATS, ...r.stats };
    const gained = perfect ? 20 : 5;
    stats.sentences++;
    stats.xp += gained;
    await chrome.storage.local.set({ stats });
    return { stats, gained };
  }),

  resetProgress: () => serial(async () => {
    await chrome.storage.local.set({ stats: { ...DEFAULT_STATS }, vocab: {} });
    return { ok: true };
  }),

  async clearCache() {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('d:')));
    return { ok: true };
  }
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const h = handlers[msg && msg.type];
  if (!h) return false;
  Promise.resolve(h(msg)).then(sendResponse, (err) => sendResponse({ error: String(err) }));
  return true; // async response
});

// ---------- Dictionary ----------

async function search(q) {
  const r = await fetch(JISHO + encodeURIComponent(q));
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()).data || [];
}

function matchesAny(entry, set) {
  return (entry.japanese || []).some((j) => set.has(j.word) || set.has(j.reading));
}

async function resolve(word, candidates) {
  const set = new Set([word, ...candidates]);
  const first = await search(word);
  let hit = first.find((e) => matchesAny(e, set));
  if (!hit) {
    // Try a few deinflected forms explicitly.
    for (const c of candidates.filter((c) => c !== word).slice(0, 3)) {
      const d = await search(c);
      hit = d.find((e) => matchesAny(e, new Set([c])));
      if (hit) break;
    }
  }
  if (!hit && first[0] && (first[0].japanese || []).some((j) => (j.word || j.reading || '').includes(word[0]))) {
    hit = first[0];
  }
  return hit ? simplify(hit) : null;
}

function simplify(e) {
  const j = (e.japanese || [])[0] || {};
  return {
    word: j.word || j.reading || '',
    reading: j.reading || '',
    common: !!e.is_common,
    jlpt: (e.jlpt || [])[0] || null,
    senses: (e.senses || []).slice(0, 4).map((s) => ({
      defs: (s.english_definitions || []).slice(0, 4),
      pos: s.parts_of_speech || []
    }))
  };
}
