// Lightweight deinflection: turns a conjugated surface form into likely
// dictionary forms. Intl.Segmenter often splits a verb stem from its endings
// (書か|ない, 若く|ない), so bare stems are handled too. Jisho also does its own
// deinflection; these candidates are used to verify / retry its results.
const JQ_DEINFLECT_RULES = [
  // i-adjectives
  ['くなかった', 'い'], ['くない', 'い'], ['かった', 'い'], ['くて', 'い'], ['ければ', 'い'], ['く', 'い'], ['さ', 'い'], ['そう', 'い'],
  // godan negatives
  ['わない', 'う'], ['かない', 'く'], ['がない', 'ぐ'], ['さない', 'す'], ['たない', 'つ'], ['なない', 'ぬ'], ['ばない', 'ぶ'], ['まない', 'む'], ['らない', 'る'],
  // godan polite
  ['います', 'う'], ['きます', 'く'], ['ぎます', 'ぐ'], ['します', 'す'], ['ちます', 'つ'], ['にます', 'ぬ'], ['びます', 'ぶ'], ['みます', 'む'], ['ります', 'る'],
  // godan past / te
  ['った', 'う'], ['った', 'つ'], ['った', 'る'], ['って', 'う'], ['って', 'つ'], ['って', 'る'],
  ['んだ', 'む'], ['んだ', 'ぶ'], ['んだ', 'ぬ'], ['んで', 'む'], ['んで', 'ぶ'], ['んで', 'ぬ'],
  ['いた', 'く'], ['いて', 'く'], ['いだ', 'ぐ'], ['いで', 'ぐ'], ['した', 'す'], ['して', 'す'],
  // ichidan
  ['なかった', 'る'], ['ない', 'る'], ['ました', 'る'], ['ません', 'る'], ['ます', 'る'], ['たい', 'る'],
  ['られる', 'る'], ['させる', 'る'], ['よう', 'る'], ['れば', 'る'], ['た', 'る'], ['て', 'る'], ['ろ', 'る'],
  // irregular する / 来る
  ['しない', 'する'], ['します', 'する'], ['した', 'する'], ['して', 'する'], ['し', 'する'], ['さ', 'する'], ['せ', 'する'],
  ['来ない', '来る'], ['来た', '来る'], ['来て', '来る'], ['来', '来る'], ['き', 'くる'], ['こ', 'くる'],
  // bare godan stems (a / i / e rows)
  ['わ', 'う'], ['か', 'く'], ['が', 'ぐ'], ['さ', 'す'], ['た', 'つ'], ['な', 'ぬ'], ['ば', 'ぶ'], ['ま', 'む'], ['ら', 'る'],
  ['い', 'う'], ['き', 'く'], ['ぎ', 'ぐ'], ['し', 'す'], ['ち', 'つ'], ['に', 'ぬ'], ['び', 'ぶ'], ['み', 'む'], ['り', 'る'],
  ['え', 'う'], ['け', 'く'], ['げ', 'ぐ'], ['せ', 'す'], ['て', 'つ'], ['ね', 'ぬ'], ['べ', 'ぶ'], ['め', 'む'], ['れ', 'る'],
  // bare adjective / ichidan stems (若 → 若い, 見 → 見る, 食べ → 食べる)
  ['', 'い'], ['', 'る']
];

function jqDeinflect(word) {
  const out = [word];
  const seen = new Set(out);
  for (const [from, to] of JQ_DEINFLECT_RULES) {
    if (word.length > from.length && word.endsWith(from)) {
      const c = word.slice(0, word.length - from.length) + to;
      if (!seen.has(c)) { seen.add(c); out.push(c); }
    }
  }
  return out;
}
