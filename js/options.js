// Pick the four answer choices. Never offer a word whose Chinese meaning overlaps the answer's (no question with two right answers).
import { variants } from './sent.js?v=mxw133vg';
import { meaningOverlap } from './groups.js?v=mxw133vg';
export const MATURE_DAYS = 21;

export function meaningLabel(card) {
  return card.senses.map((s) => (s.pos ? `${s.pos} ${s.zh.join('；')}` : s.zh.join('；'))).join('　');
}

const mainPos = (card) => card.senses[0].pos.split(' ')[0];

/**
 * Whether two words share a Chinese meaning, so that both would be right answers. Uses every meaning (zhAll, including the
 * near-synonyms merged away from the shorter meanings on screen) and also catches 小心 / 小心的 and 交通 / 交通工具:
 * the learner ignores parts of speech, as the exam does.
 */
export const overlaps = meaningOverlap;

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * How well the learner knows a word, for matching the distractors to the answer:
 * 0 never met, 1 learned on an earlier day, 2 met today. Without this the answer would be
 * the only meaning the learner has ever seen, and could be picked by familiarity alone.
 */
export function defaultLevel(states) {
  return (id) => (states[id] && states[id].s ? 1 : 0);
}
const gap = (a, b) => (a === b ? 0 : a && b ? 1 : 3);      // known vs never met matters most

/**
 * @param {object} card                    the answer card
 * @param {'recog'|'cloze'} kind  recog shows meanings; cloze shows English words
 * @param {{cards: object[], states: object, rng: () => number, sentences?: object, level?: (id: number) => number, variant?: number}} ctx
 *        variant: which of the card's sentences a cloze question shows (its own authored wrong words go with it)
 * @returns {{id: number, label: string}[]} four options in random order, the answer among them once
 */
export function pickOptions(card, kind, { cards, states, rng, sentences, level, variant = 0 }) {
  const lv = level || defaultLevel(states);
  const byWord = new Map(cards.filter((c) => !c.ph).map((c) => [c.w, c]));      // a phrase card can read like a word (stress)
  const chosen = [];
  // no option may share a Chinese meaning with the answer; when meanings are shown, not with another option either:
  // two options that share a meaning would both be ruled out without knowing the word
  const shown = kind !== 'cloze';
  const ok = (c) => c && c.id !== card.id && !chosen.some((x) => x.id === c.id) && !overlaps(card, c) && !(shown && chosen.some((x) => overlaps(x, c)));
  const add = (c) => { if (ok(c)) chosen.push(c); };

  const st = states[card.id] && states[card.id].s;
  const mature = st && st.stability >= MATURE_DAYS;

  const sen = kind === 'cloze' ? variants(sentences, card.id)[variant] || variants(sentences, card.id)[0] : null;
  if (sen && Array.isArray(sen.cd)) {
    for (const w of sen.cd) add(byWord.get(w));
  }
  if (mature && card.conf.length) {
    const look = shuffle(card.conf.map((i) => cards[i]).filter((c) => c && c.id !== card.id && !overlaps(card, c)), rng)[0];
    if (look && !chosen.some((x) => x.id === look.id)) {
      if (chosen.length >= 3) chosen.pop();
      add(look);
    }
  }
  if (chosen.length < 3) {
    // look-alike and same-root words only appear on purpose (above, once the word is mature), never by chance
    const near = new Set([...(card.conf || []), ...(card.fam || [])]);
    const pos = mainPos(card), mine = lv(card.id);
    // a phrase is asked among phrases, a word among words; a phrase of a verb group (look after) first among its own group
    // (look for, look into): telling those apart is what the handout's 易混淆片語 is for
    const near2 = (c) => (card.ph ? (card.pg ? (c.pg === card.pg ? 0 : 4) : (c.ph === card.ph ? 0 : 1)) : (mainPos(c) === pos ? 0 : 1));
    const pool = cards
      .filter((c) => c.id !== card.id && !near.has(c.id) && !!c.ph === !!card.ph)
      .map((c) => ({ c, k: card.ph ? gap(mine, lv(c.id)) + near2(c) : gap(mine, lv(c.id)) * 2 + near2(c), r: rng() }))
      .sort((a, b) => a.k - b.k || a.r - b.r);
    for (const { c } of pool) { if (chosen.length >= 3) break; add(c); }
  }
  const label = (c) => (kind === 'cloze' ? c.w : meaningLabel(c));
  return shuffle([card, ...chosen.slice(0, 3)], rng).map((c) => ({ id: c.id, label: label(c) }));
}
