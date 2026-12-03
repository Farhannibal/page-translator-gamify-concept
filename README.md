# Kotoba Quest — hover-to-quiz Japanese reader (Chrome extension)

Instead of translating a page for you, Kotoba Quest makes you decode it.
Hover a Japanese sentence and it splits into words; a quiz card walks you
through each one as a multiple-choice question. Each answer writes the
meaning above the word on the page, so the page translates as you go.

```
彼は見かけほど若くない。
 he  TOPIC  appearance  as…as  young  NOT
```

## Install (unpacked)

1. Open `chrome://extensions`, turn on **Developer mode**.
2. **Load unpacked** → select this folder.
3. Open `demo/sample.html` (to use it on local files, enable **Allow access to file URLs**
   on the extension's details page), or any Japanese site.

## How it plays

| Action | Mouse | Keys |
|---|---|---|
| Start a sentence | hover ~⅓ s (or Shift+hover, see settings) | |
| Answer | click an option | `1`–`4` |
| Next word | Next → (auto-advances on correct) | `Enter` / `→` |
| Previous word | click a chip | `←` |
| Show reading (half XP) | link under the word | `H` |
| Reveal without scoring | Reveal | `S` |
| Close | click outside / × | `Esc` |
| Toggle extension | popup switch | `Alt+J` |

- **XP:** +10 for each correct answer, +15 when on a streak of 5 or more, +5 if you used a hint,
  and a sentence bonus (+20 if every answer was right).
- **Known words:** after N correct answers (default 3) a word is labelled automatically
  on later sentences instead of being quizzed.
- **Roles:** nouns are tagged *topic / subject / object…* from the particle that follows them,
  and verbs and adjectives are tagged too.
- **Distractors:** wrong options come from words of the same part of speech, plus one word
  taken from the same sentence when possible, so you have to read the sentence.
- At the end you get a word-by-word gloss and an optional full translation to check against.

## How it works

| File | Role |
|---|---|
| `content/content.js` | Hover detection (`caretRangeFromPoint`), sentence wrapping, `Intl.Segmenter('ja')` word splitting, quiz card (shadow DOM) |
| `content/grammar.js` | Hand-written explanations for particles and endings (は, が, ほど, ない, ます…) |
| `content/deinflect.js` | Turns conjugated forms back into dictionary forms (若く→若い, 降って→降る) |
| `content/pools.js` | Distractor glosses by part of speech |
| `background.js` | Jisho lookups (cached in `chrome.storage.local`), optional translation, saving XP and vocab |
| `popup/` | On/off switch, stats, settings, recent-words list |

## Limitations

- **Network:** each new word is looked up on Jisho.org's public but unofficial API;
  results are cached locally after that.
  The full-sentence check calls Google Translate's unofficial `translate_a` endpoint;
  you can turn it off in Settings. Both send only the hovered word or sentence.
- **Word splitting:** done by Chrome's built-in ICU segmenter. Some splits are imperfect
  (e.g. 見|に|行き); a merge step fixes the common verb-ending cases.
- **Sentence length:** a sentence must sit inside a single text node, so a sentence
  broken up by `<b>`/`<a>` tags is quizzed in pieces.
- **Dynamic sites:** wrapping text changes the page's DOM, which may conflict with
  heavily scripted single-page apps.
- **Icons:** none yet, so Chrome shows a default letter icon.

## Ideas for next steps

- Bundle JMdict offline (as 10ten/rikaikun do) to remove the network dependency.
- Reading quizzes (pick the right furigana) and kanji-component questions.
- Spaced repetition: surface weak words again across sites; a daily goal.
- An LLM-backed "explain this sentence's grammar" step after completion.
