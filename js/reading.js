// Mock reading tests (統測-style cloze + reading), one opened per 100 learned words. Pure helpers; screens are in app.js.
// A test: {id, unlock, topics, parts: [{kind: 'cloze' | 'reading', lead, body: [block], qs: [{q?, opts, ans, why, fixed?}]}],
// marks: [[word form, card id]]} (built by tools/build_reading.py).

const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Which tests are open at this many learned words, and how far the next one is. */
export function readingStatus(tests, learned) {
  const open = tests.filter((t) => learned >= t.unlock);
  const next = tests.find((t) => learned < t.unlock) || null;
  return { open, next, need: next ? next.unlock - learned : 0 };
}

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

/** List words used in the test, and those already learned. */
export function wordsUsed(test, isLearnedId) {
  const ids = [...new Set((test.marks || []).map(([, id]) => id))];
  return { ids, learned: ids.filter(isLearnedId) };
}

/**
 * Escape a text for the page. A blank [[n]] becomes blank(n); with `marks`, a learned list word becomes
 * <b class="lw" data-id>, so the result screen shows which words of the passage came from practice.
 */
export function markText(text, { marks = null, isLearnedId = () => false, blank = (n) => `<span class="blank">${n}</span>` } = {}) {
  const map = marks instanceof Map ? marks : new Map(marks || []);
  return String(text).split(/\[\[(\d+)\]\]/).map((piece, k) => {
    if (k % 2) return blank(Number(piece));
    let out = '', last = 0;
    for (const m of piece.matchAll(WORD)) {
      const id = map.get(m[0].toLowerCase().replace('’', "'"));
      if (id == null || !isLearnedId(id)) continue;
      out += esc(piece.slice(last, m.index)) + `<b class="lw" data-id="${id}">${esc(m[0])}</b>`;
      last = m.index + m[0].length;
    }
    return out + esc(piece.slice(last));
  }).join('');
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
