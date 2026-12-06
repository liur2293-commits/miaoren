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

const row = (c, me, en) => `<div class="fam-row${me ? ' me' : ''}" data-fam="${c.id}"><span class="en">${en}</span>`
  + `<span class="pos">${esc(c.senses[0].pos)}</span><span>${esc(c.senses[0].zh.join('；'))}</span></div>`;

/**
 * Learn-card box for a word with a shared root: the root, its meaning, and only the words of that root already learned
 * (the others come at least 3 days apart, so they are counted, not shown).
 */
export function rootHtml(card, idx, isLearned) {
  if (!card.rt) return '';
  const [r, zh] = card.rt;
  const sib = (idx.get(rootKey(card)) || []).filter((c) => c.id !== card.id);
  const known = sib.filter(isLearned), rest = sib.length - known.length;
  const rows = [card, ...known].map((c) => row(c, c.id === card.id, rootMark(c.w, r))).join('');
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
