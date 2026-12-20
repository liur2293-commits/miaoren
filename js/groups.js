// Word patterns shown to the learner, from tools/build_groups.py: word families (learned together), words that share a
// real root behind different prefixes (learned apart, export/import) and kinds of thing (one new word of a kind a day).

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const CAT_ZH = {
  feelings: '情緒、感受', character: '個性', illness: '疾病、症狀', treatment: '治療、用藥', body: '身體部位', money: '金錢',
  jobs: '職業', crime: '犯罪、司法', people: '各種身分的人', vehicles: '交通工具、載具', food: '食物、飲食', subjects: '學科',
  writing: '文字、作品', places: '場所', size: '大小', great: '很棒、很厲害', bad: '很糟、很怪', shake: '發抖、震動', slide: '滑、倒、灑',
};

const rootKey = (c) => (c.rt ? c.rt.join('|') : null);

/** Cards grouped by shared root (card.rt = [root, meaning]). */
export function rootIndex(cards) {
  const idx = new Map();
  for (const c of cards) if (c.rt) { const k = rootKey(c); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(c); }
  return idx;
}

/** The word with its root in bold. ex(s)pect and ex(s)ist drop the root's first letter. */
export function rootMark(w, r) {
  const alts = r.split('/').map((s) => s.trim());
  for (const a of [...alts, ...alts.map((s) => s.slice(1))]) {
    const i = w.indexOf(a);
    if (a.length > 1 && i >= 0) return `${esc(w.slice(0, i))}<b>${esc(w.slice(i, i + a.length))}</b>${esc(w.slice(i + a.length))}`;
  }
  return esc(w);
}

const row = (c, me, en, extra = '') => `<div class="fam-row${me ? ' me' : ''}" data-fam="${c.id}"><span class="en">${en}</span>`
  + `<span class="pos">${esc(c.senses[0].pos)}</span><span>${esc(c.senses[0].zh.join('；'))}</span>${extra}</div>`;

/**
 * Learn-card box for a word with a shared root: the root, its meaning, and only the words of that root already learned
 * (the others come at least 3 days apart, so they are counted, not shown). partsOf(card) adds a line with each word's parts.
 */
export function rootHtml(card, idx, isLearned, partsOf = () => '') {
  if (!card.rt) return '';
  const [r, zh] = card.rt;
  const sib = (idx.get(rootKey(card)) || []).filter((c) => c.id !== card.id);
  const known = sib.filter(isLearned), rest = sib.length - known.length;
  const rows = [card, ...known].map((c) => row(c, c.id === card.id, rootMark(c.w, r), partsOf(c))).join('');   // partsOf: every part of the word explained
  const more = rest ? `<div class="small muted">還有 ${rest} 個同字根的字，至少隔 3 天才出，免得一起學搞混</div>` : '';
  return `<div class="family"><div class="small muted">字根 <b class="en">${esc(r)}</b> 是「${esc(zh)}」${known.length ? '，你學過的同字根字：' : ''}</div>${rows}${more}</div>`;
}

/** The groups listed on the stats page, and how many words belong to none. */
export function patternGroups(cards) {
  const byFam = new Map();
  for (const c of cards) if (c.fam && c.fam.length) { if (!byFam.has(c.g)) byFam.set(c.g, []); byFam.get(c.g).push(c); }
  const fams = [...byFam.values()].map((cs) => ({ cs: cs.sort((a, b) => (a.gi || 0) - (b.gi || 0)) }))
    .sort((a, b) => a.cs[0].w.localeCompare(b.cs[0].w));
  const roots = [...rootIndex(cards).values()].map((cs) => ({ label: `<b class="en">${esc(cs[0].rt[0])}</b> ${esc(cs[0].rt[1])}`, cs, root: cs[0].rt[0] }))
    .sort((a, b) => a.root.localeCompare(b.root) || a.cs[0].w.localeCompare(b.cs[0].w));
  const byCat = new Map();
  for (const c of cards) for (const k of c.cat || []) { if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(c); }
  const cats = [...byCat.entries()].map(([k, cs]) => ({ label: esc(CAT_ZH[k] || k), cs: cs.sort((a, b) => a.w.localeCompare(b.w)) }));
  const other = cards.filter((c) => !(c.fam && c.fam.length) && !c.rt && !(c.cat && c.cat.length)).length;
  return { fams, roots, cats, other };
}

/* ---------- group drill: the words of one root or one family, asked by meaning only ---------- */

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const items = (z) => z.split('、');
/** Two root meanings that share an item ("看", "拿") cannot both be choices. */
export const sameMeaning = (a, b) => items(a).some((x) => items(b).includes(x));

// the Chinese meanings of a card as short items, notes in brackets dropped and a final 的/地 cut: 小心的 -> 小心
const zhItems = (c) => [...new Set((c.zhAll || c.senses.flatMap((s) => s.zh)).flatMap((z) => z.replace(/[（(][^）)]*[）)]/g, '').split(/[、，,；;／/]/))
  .map((z) => z.trim()).filter(Boolean).map((z) => (z.length > 1 ? z.replace(/[的地]$/, '') : z)))];
/**
 * Two words share a meaning, whatever their parts of speech (care 小心 / careful 小心的, notice 注意 / note 注意到): either
 * would be a right answer, so one is never a wrong choice for the other.
 */
export function meaningOverlap(a, b) {
  const A = zhItems(a), B = zhItems(b);
  return A.some((x) => B.some((y) => x === y || (x.length >= 2 && y.includes(x)) || (y.length >= 2 && x.includes(y))));
}
const mainPos = (c) => c.senses[0].pos.split(' ')[0];
const NEG = ['un', 'in', 'im', 'il', 'ir', 'dis', 'non', 'mis'];
const common = (x, y) => { let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++; return i; };
// careless / careful, unable / able, illegal / legal: one word says the opposite of the other
function negates(a, b) {
  if (/less/.test(a.w) !== /less/.test(b.w)) return true;
  const neg = (x, y) => NEG.some((p) => x.startsWith(p) && !y.startsWith(p) && common(x.slice(p.length), y) >= Math.min(4, y.length));
  return neg(a.w, b.w) || neg(b.w, a.w);
}
/**
 * Whether two words have different meanings, for the drill. Their Chinese must not overlap. Inside one word family that
 * is not enough, because the Chinese of a derived word is often worded differently (accurate 精確的 / accuracy 正確性)
 * while only the part of speech differs, so two words of a family differ only when they have the same part of speech
 * (employer 僱主 / employee 員工, sensible / sensitive) or one negates the other (careful / careless).
 */
export function differ(a, b) {
  if (meaningOverlap(a, b)) return false;
  if (a.g == null || a.g !== b.g) return true;
  return mainPos(a) === mainPos(b) || negates(a, b);
}
/** The Chinese meanings without parts of speech (the exam does not test them). */
export const zhLabel = (c) => [...new Set(c.senses.flatMap((s) => s.zh))].join('；');

/** Words of a group that do not differ in meaning, together: [succeed, success, successful] differ only in part of speech. */
export function meaningClusters(cs) {
  const par = cs.map((_, i) => i);
  const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) if (!differ(cs[i], cs[j])) par[find(j)] = find(i);
  const m = new Map();
  cs.forEach((c, i) => { const k = find(i); if (!m.has(k)) m.set(k, []); m.get(k).push(c); });
  return [...m.values()];
}

const byFirst = (a, b) => a.cs[0].w.localeCompare(b.cs[0].w);
/**
 * Groups worth drilling: at least two words in scope with different meanings. A family whose words differ only in part
 * of speech (succeed, success, successful; accurate, accuracy) has nothing to ask. inScope(c) is true for every word, or only for learned ones.
 */
export function drillGroups(cards, inScope) {
  const ok = (cs) => cs.length >= 2 && meaningClusters(cs).length >= 2;
  const roots = [];
  for (const cs of rootIndex(cards).values()) {
    const l = cs.filter(inScope);
    if (ok(l)) roots.push({ kind: 'root', key: 'r:' + rootKey(cs[0]), rt: cs[0].rt, cs: l });
  }
  const byFam = new Map();
  for (const c of cards) if (c.fam && c.fam.length && inScope(c)) { if (!byFam.has(c.g)) byFam.set(c.g, []); byFam.get(c.g).push(c); }
  const fams = [...byFam.entries()].map(([g, cs]) => ({ kind: 'fam', key: 'f:' + g, cs: cs.sort((a, b) => (a.gi || 0) - (b.gi || 0)) }))
    .filter((g) => ok(g.cs));
  return { roots: roots.sort((a, b) => a.rt[0].localeCompare(b.rt[0]) || byFirst(a, b)), fams: fams.sort(byFirst) };
}

/**
 * Three wrong choices for t: words of its group first (telling them apart is the point), then its look-alikes, then words
 * of the same part of speech, as in the exam, where the four choices always share one (official papers 111-115).
 * Each differs in meaning from t and from the other choices.
 */
function wrongChoices(t, g, cards, rng) {
  const out = [];
  const add = (c) => {
    if (out.length < 3 && c && c.id !== t.id && !out.includes(c) && differ(t, c) && out.every((o) => differ(o, c))) out.push(c);
  };
  shuffle(g.cs, rng).forEach(add);
  shuffle((t.conf || []).map((id) => cards[id]), rng).forEach(add);
  const pos = mainPos(t);
  for (let k = 0; out.length < 3 && k < 500; k++) { const c = cards[Math.floor(rng() * cards.length)]; if (c && mainPos(c) === pos) add(c); }
  return out;
}

/** One question about word t: 'pick' shows the meaning and offers words, 'mean' shows the word and offers meanings. */
export function question(t, g, cards, rng, type) {
  return { type, id: t.id, options: shuffle([t, ...wrongChoices(t, g, cards, rng)], rng).map((c) => c.id) };
}

/**
 * The questions of one group: root groups start with what the root means; then every word once, in random order,
 * alternately asked both ways. The other choices come from outside the group too, so the last word cannot be found
 * by elimination.
 */
export function groupQuestions(g, cards, rootMeanings, rng) {
  const qs = [];
  if (g.kind === 'root') {
    const c = shuffle(g.cs, rng)[0];
    const wrong = [];
    for (const z of shuffle(rootMeanings, rng)) {
      if (wrong.length === 3) break;
      if (!sameMeaning(z, g.rt[1]) && !wrong.some((w) => sameMeaning(w, z))) wrong.push(z);
    }
    if (wrong.length === 3) qs.push({ type: 'root', id: c.id, answer: g.rt[1], options: shuffle([g.rt[1], ...wrong], rng) });
  }
  const first = rng() < 0.5 ? 'pick' : 'mean';
  shuffle(g.cs, rng).forEach((t, i) => qs.push(question(t, g, cards, rng, i % 2 ? (first === 'pick' ? 'mean' : 'pick') : first)));
  return qs;
}

/** One round: random groups, two root groups to one family, until about `want` questions. `only`: that group alone. */
export function buildDrill(cards, inScope, rng, { want = 20, only = null } = {}) {
  const meanings = [...new Set(cards.filter((c) => c.rt).map((c) => c.rt[1]))];
  const make = (g) => ({ ...g, qs: groupQuestions(g, cards, meanings, rng) });
  if (only) return [make(only)];
  const { roots, fams } = drillGroups(cards, inScope);
  const r = shuffle(roots, rng), f = shuffle(fams, rng), blocks = [];
  let n = 0;
  while (n < want && (r.length || f.length)) {
    const b = make(r.length && (blocks.length % 3 !== 2 || !f.length) ? r.shift() : f.shift());
    blocks.push(b); n += b.qs.length;
  }
  return blocks;
}
