// Mock reading tests (統測-style cloze + reading). Pure helpers; screens are in app.js.
// A test: {id, unlock, topics, parts: [{kind: 'cloze' | 'reading', lead, body: [block], qs: [{q?, opts, ans, why, fixed?}]}],
// marks: [[word form, card id]], cov: {n, fixed, cards: [[card id, count]]}, hard: [[word, 中文]]} (tools/build_reading.py).

const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A test opens when the list words not yet learned make up at most this share of its words. */
export const ALLOW = 0.02;

/**
 * How much of a test's passages the learner can read: words always known (CEEC 大考 level 1-2, names, words glossed in
 * place) plus the list words already learned, over all words. Hard words off the list never count, as in the real exam.
 * pct now, ceil with every list word learned, need = pct to reach before it opens, left = distinct list words not learned.
 */
export function coverage(test, isLearnedId) {
  const c = test.cov;
  let known = c.fixed, all = c.fixed, missing = 0, left = 0;
  for (const [id, k] of c.cards) {
    all += k;
    if (isLearnedId(id)) known += k; else { missing += k; left++; }
  }
  return { pct: known / c.n, ceil: all / c.n, need: (all - ALLOW * c.n) / c.n, missing, left, ok: missing <= ALLOW * c.n };
}

/** Open tests, and the locked one nearest to opening (fewest unlearned list-word tokens over its allowance). */
export function readingStatus(tests, isLearnedId) {
  const rows = tests.map((t) => ({ t, c: coverage(t, isLearnedId) }));
  const open = rows.filter((r) => r.c.ok).map((r) => r.t);
  const gap = (r) => r.c.missing - ALLOW * r.t.cov.n;
  const next = rows.filter((r) => !r.c.ok).sort((a, b) => gap(a) - gap(b))[0] || null;
  return { open, next: next ? next.t : null, nextCov: next ? next.c : null };
}

/** A share as a percent with one decimal: rounded down, or up for a target, so a locked test never shows 'now' >= 'need'. */
export const pct = (x, up = false) => `${(up ? Math.ceil(x * 1000 - 1e-9) : Math.floor(x * 1000 + 1e-9)) / 10}%`;

/** Option order for one attempt (indexes into q.opts): shuffled, unless the options refer to each other. */
export function optionOrder(q, rng = Math.random) {
  const o = q.opts.map((_, i) => i);
  if (q.fixed) return o;
  for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
}

/** All questions of a test in order, numbered from 1, with their part index. */
export function questions(test) {
  const out = [];
  test.parts.forEach((p, pi) => p.qs.forEach((q) => out.push({ ...q, n: out.length + 1, pi })));
  return out;
}

/** picks[i] = chosen original option index (or null) for question i+1. */
export function scoreTest(test, picks) {
  const qs = questions(test);
  const wrong = qs.filter((q, i) => picks[i] !== q.ans).map((q) => q.n);
  return { right: qs.length - wrong.length, total: qs.length, wrong };
}

/** List words used in the test, those already learned, and the ones still to learn (above CEEC level 2, by count). */
export function wordsUsed(test, isLearnedId) {
  const ids = [...new Set((test.marks || []).map(([, id]) => id))];
  const todo = (test.cov ? test.cov.cards : []).filter(([id]) => !isLearnedId(id)).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return { ids, learned: ids.filter(isLearnedId), todo };
}

/** The key a word form is looked up under in a test's lx (tools/build_reading.py): lower case, straight apostrophe. */
export const wordKey = (w) => String(w).toLowerCase().replace(/’/g, "'");

/**
 * Escape a text for the page. A blank [[n]] becomes blank(n); with `marks`, a learned list word becomes
 * <b class="lw" data-id>, so the result screen shows which words of the passage came from practice.
 * With `tap`, every word becomes <span class="tw" data-w="key"> (a learned list word: <b class="lw tw">), so any word can
 * be tapped; words whose key is in `unk` (marked 不會) also get the class unk.
 */
export function markText(text, { marks = null, isLearnedId = () => false, blank = (n) => `<span class="blank">${n}</span>`, tap = false, unk = null } = {}) {
  const map = marks instanceof Map ? marks : new Map(marks || []);
  return String(text).split(/\[\[(\d+)\]\]/).map((piece, k) => {
    if (k % 2) return blank(Number(piece));
    let out = '', last = 0;
    for (const m of piece.matchAll(WORD)) {
      const key = wordKey(m[0]);
      const id = map.get(key);
      const lw = id != null && isLearnedId(id);
      if (!lw && !tap) continue;
      const u = tap && unk && unk.has(key) ? ' unk' : '';
      const attrs = `${tap ? ` data-w="${esc(key)}"` : ''}${lw ? ` data-id="${id}"` : ''}`;
      out += esc(piece.slice(last, m.index)) + (lw ? `<b class="lw${tap ? ' tw' : ''}${u}"${attrs}>${esc(m[0])}</b>` : `<span class="tw${u}"${attrs}>${esc(m[0])}</span>`);
      last = m.index + m[0].length;
    }
    return out + esc(piece.slice(last));
  }).join('');
}

/**
 * What a tapped word is, from the test's lx: {kind: 'card', id} for a list word, {kind: 'gloss', base, zh} for a word with a
 * meaning (the test's glossary, or the shared basic-word meanings), {kind: 'name'} for a name, or null (no entry).
 */
export function lookupWord(test, key, gloss = {}) {
  const e = test.lx && test.lx[key];
  if (e == null) return null;
  if (typeof e === 'number') return { kind: 'card', id: e };
  if (e === 'n') return { kind: 'name' };
  const base = e.slice(2);
  const zh = e[0] === 'g' ? (test.glossary || {})[base] : gloss[base];
  return zh ? { kind: 'gloss', base, zh, basic: e[0] === 'b' } : null;
}

/** One body block as HTML; `mt` marks a text (see markText). */
export function blockHtml(b, mt) {
  if (b.p != null) return `<p>${mt(b.p)}</p>`;
  if (b.h != null) return `<h4>${mt(b.h)}</h4>`;
  if (b.ul) return `<ul>${b.ul.map((x) => `<li>${mt(x)}</li>`).join('')}</ul>`;
  if (b.table) {
    const head = b.table.head ? `<thead><tr>${b.table.head.map((x) => `<th>${mt(x)}</th>`).join('')}</tr></thead>` : '';
    return `<div class="r-table"><table>${head}<tbody>${b.table.rows.map((r) => `<tr>${r.map((x) => `<td>${mt(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  if (b.chat) return `<div class="r-chat">${b.chat.map(([who, line]) => `<p><b>${mt(who)}:</b> ${mt(line)}</p>`).join('')}</div>`;
  return '';
}

/** m:ss */
export const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
