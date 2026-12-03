// Pick the four answer choices. Never offer a word whose Chinese meaning overlaps the answer's (no question with two right answers).
export const MATURE_DAYS = 21;

export function meaningLabel(card) {
  return card.senses.map((s) => `${s.pos} ${s.zh.join('；')}`).join('　');
}

const zhSet = (card) => new Set(card.senses.flatMap((s) => s.zh));
const mainPos = (card) => card.senses[0].pos.split(' ')[0];

export function overlaps(a, b) {
  const A = zhSet(a);
  for (const z of zhSet(b)) if (A.has(z)) return true;
  return false;
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * @param {object} card                    the answer card
 * @param {'recog'|'context'|'cloze'} kind  recog/context show meanings; cloze shows English words
 * @param {{cards: object[], states: object, rng: () => number, sentences?: object}} ctx
 * @returns {{id: number, label: string}[]} four options in random order, the answer among them once
 */
export function pickOptions(card, kind, { cards, states, rng, sentences }) {
  const byWord = new Map(cards.map((c) => [c.w, c]));
  const ok = (c) => c && c.id !== card.id && !overlaps(card, c);
  const chosen = [];
  const add = (c) => { if (ok(c) && !chosen.some((x) => x.id === c.id)) chosen.push(c); };

  const st = states[card.id] && states[card.id].s;
  const mature = st && st.stability >= MATURE_DAYS;

  if (kind === 'cloze' && sentences && sentences[card.id] && Array.isArray(sentences[card.id].cd)) {
    for (const w of sentences[card.id].cd) add(byWord.get(w));
  }
  if (mature && card.conf.length) {
    const look = shuffle(card.conf.map((i) => cards[i]).filter(ok), rng)[0];
    if (look) {
      if (chosen.length >= 3) chosen.pop();
      add(look);
    }
  }
  if (chosen.length < 3) {
    const pos = mainPos(card);
    const pool = cards.filter((c) => ok(c) && !chosen.some((x) => x.id === c.id));
    const same = shuffle(pool.filter((c) => mainPos(c) === pos), rng);
    const other = shuffle(pool.filter((c) => mainPos(c) !== pos), rng);
    for (const c of [...same, ...other]) { if (chosen.length >= 3) break; add(c); }
  }
  const label = (c) => (kind === 'cloze' ? c.w : meaningLabel(c));
  return shuffle([card, ...chosen.slice(0, 3)], rng).map((c) => ({ id: c.id, label: label(c) }));
}
