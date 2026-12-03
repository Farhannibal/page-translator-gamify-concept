const DEFAULTS = {
  enabled: true, hoverKey: 'none', annotate: 'meaning', knownAfter: 3,
  quizKnown: false, autoAdvance: true, fullTranslate: true
};
const $ = (id) => document.getElementById(id);
const FIELDS = ['enabled', 'hoverKey', 'annotate', 'knownAfter', 'quizKnown', 'autoAdvance', 'fullTranslate'];
let settings = { ...DEFAULTS };

async function load() {
  const r = await chrome.storage.local.get(['settings', 'stats', 'vocab']);
  settings = { ...DEFAULTS, ...r.settings };
  for (const f of FIELDS) {
    const el = $(f);
    if (el.type === 'checkbox') el.checked = !!settings[f];
    else el.value = settings[f];
  }
  renderStats(r.stats || {}, r.vocab || {});
}

function renderStats(s, vocab) {
  const total = (s.correct || 0) + (s.wrong || 0);
  const words = Object.values(vocab);
  const isKnown = (v) => v.correct >= settings.knownAfter && v.correct > v.wrong;
  $('xp').textContent = s.xp || 0;
  $('acc').textContent = total ? Math.round((100 * s.correct) / total) + '%' : '–';
  $('best').textContent = s.best || 0;
  $('sentences').textContent = s.sentences || 0;
  $('seen').textContent = words.length;
  $('known').textContent = words.filter(isKnown).length;

  const list = $('vocab');
  list.textContent = '';
  const recent = Object.entries(vocab).sort((a, b) => (b[1].last || 0) - (a[1].last || 0)).slice(0, 60);
  if (!recent.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Hover some Japanese text to start.';
    list.append(li);
    return;
  }
  for (const [, v] of recent) {
    const li = document.createElement('li');
    const add = (cls, text) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; li.append(s); };
    add('w', v.word);
    if (v.reading && v.reading !== v.word) add('r', v.reading);
    add('g', v.gloss || '');
    if (isKnown(v)) add('k', 'known');
    add('c', `✓${v.correct} ✗${v.wrong}`);
    list.append(li);
  }
}

for (const f of FIELDS) {
  $(f).addEventListener('change', async (e) => {
    const el = e.target;
    let val = el.type === 'checkbox' ? el.checked : el.value;
    if (f === 'knownAfter') val = Math.max(1, Math.min(20, parseInt(val, 10) || 3));
    settings = { ...settings, [f]: val };
    await chrome.storage.local.set({ settings });
    if (f === 'knownAfter') load();
  });
}

$('reset').addEventListener('click', async () => {
  if (!confirm('Reset XP, streaks and your word list?')) return;
  await chrome.runtime.sendMessage({ type: 'resetProgress' });
  load();
});
$('clear').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'clearCache' });
  $('clear').textContent = 'Cache cleared ✓';
});

chrome.storage.onChanged.addListener((ch) => { if (ch.stats || ch.vocab) load(); });
load();
