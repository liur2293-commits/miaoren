// Example sentences: up to three per word, shown in turn, so that one memorized sentence never stands in for the word
// (and the fill-in-the-blank choices change with the sentence).

/** The sentences of a card, in order. Older bundles hold a single object instead of a list. */
export function variants(sentences, id) {
  const x = sentences && sentences[id];
  if (!x) return [];
  return (Array.isArray(x) ? x : [x]).filter((v) => v && v.s);
}

/** Recording key of sentence number i: 's', 's2', 's3'. */
export const sentKey = (i) => (i > 0 ? `s${i + 1}` : 's');

/** Which sentence to show: every answered question moves the card on to its next sentence. */
export function nextVariant(sentences, id, states) {
  const n = variants(sentences, id).length;
  if (!n) return 0;
  const seen = (states[id] && states[id].m && states[id].m.seen) || 0;
  return seen % n;
}
