// One practice session: serves cards in order, re-asks misses a few cards later, and turns answers into FSRS updates.
import { review } from './fsrs-wrap.js?v=mxk6g2tw';
import { grade, median, DEFAULT_MEDIAN } from './grade.js?v=mxk6g2tw';
import { pickOptions } from './options.js?v=mxk6g2tw';
import { dayKey } from './day.js?v=mxk6g2tw';
import { variants, nextVariant } from './sent.js?v=mxk6g2tw';

const REVIEWS_PER_NEW = 4;

/**
 * @param {{cards: object[], states: object, queue: {due:number[], fresh:number[], sweep:number[], retention?:number},
 *          settings: object, now: Date, rng: () => number, sentences?: object, rt?: {recog:number[],context:number[],cloze:number[]}}} a
 * `states` is updated in place; every answer also returns what to save.
 */
export function createSession({ cards, states, queue, settings, now, rng, sentences = {}, rt }) {
  const today = dayKey(now);
  const retention = queue.retention ?? 0.9;
  rt = rt || { recog: [], context: [], cloze: [], type: [] };
  if (!rt.type) rt.type = [];
  let seq = 0;
  const mk = (id, kind, role) => ({ key: ++seq, id, kind, role, answered: false });

  // reviews interleaved with new words: 4 reviews, 1 new word, ...
  // A new random order every time a session starts, so no word is remembered by the word before it.
  // Reviews keep one rule: cards overdue from an earlier day come before today's.
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const dueDays = new Map();
  for (const id of queue.due) {
    const d = states[id] && states[id].s ? dayKey(new Date(states[id].s.due)) : today;
    if (!dueDays.has(d)) dueDays.set(d, []);
    dueDays.get(d).push(id);
  }
  const dueOrder = [...dueDays.keys()].sort().flatMap((d) => shuffle(dueDays.get(d)));
  const reviews = [...dueOrder, ...shuffle([...queue.sweep])].map((id) => mk(id, null, 'review'));
  // new words: word families in a random order, the base word first inside a family (create before creativity)
  const byFam = new Map();
  for (const id of queue.fresh) {
    const g = cards[id] && cards[id].g != null ? cards[id].g : -1 - id;
    if (!byFam.has(g)) byFam.set(g, []);
    byFam.get(g).push(id);
  }
  const fresh = shuffle([...byFam.values()])
    .flatMap((ids) => ids.sort((a, b) => (cards[a].gi || 0) - (cards[b].gi || 0)))
    .map((id) => mk(id, 'learn', 'learn'));
  // words already met today (learn cards read, questions answered): their meanings are as fresh as the answer's
  const metToday = new Set();
  const level = (id) => (metToday.has(id) || (states[id] && states[id].m && states[id].m.last === today) ? 2 : states[id] && states[id].s ? 1 : 0);
  // a mixed test: the given cards in the given order, each asked once, no learn cards
  const list = (queue.test || []).map((id) => mk(id, null, 'test'));
  while (reviews.length || fresh.length) {
    for (let i = 0; i < REVIEWS_PER_NEW && reviews.length; i++) list.push(reviews.shift());
    if (fresh.length) list.push(fresh.shift());
  }
  let pos = 0;
  const missedNew = new Set();
  const stats = { reviewed: 0, learned: 0, correct: 0, wrong: 0, combo: 0, best: 0, wrongIds: [], known: 0 };

  function insertLater(item) {
    const gap = 3 + Math.floor(rng() * 3);               // 3..5 cards later
    list.splice(Math.min(list.length, pos + gap), 0, item);
  }

  // recog = pick the meaning; cloze = 統測第一大題: blank in a sentence, four words of one part of speech
  // (from 7 days of stability, needs a sentence). Typing the meaning is its own mode (queue.kind = 'type').
  function kindFor(id) {
    const st = states[id] && states[id].s;
    if (!st || st.stability < 7 || !variants(sentences, id).length) return 'recog';
    return rng() < 0.5 ? 'recog' : 'cloze';
  }

  function testKind(id) {
    if (queue.kind) return queue.kind;
    return variants(sentences, id).length && rng() < 0.5 ? 'cloze' : 'recog';
  }

  function prepare(item) {
    if (item.kind === null) item.kind = item.role === 'test' ? testKind(item.id) : kindFor(item.id);
    if (item.sv === undefined) item.sv = nextVariant(sentences, item.id, states);   // the sentence this card shows now
    if (item.kind !== 'learn' && item.kind !== 'type' && !item.options) {
      item.options = pickOptions(cards[item.id], item.kind, { cards, states, rng, sentences, level, variant: item.sv });
    }
    return item;
  }

  return {
    stats, rt,
    get remaining() { return list.length - pos; },
    /** The ids of the next few cards still to come (for fetching their recordings early). */
    upcoming(n) { const out = []; for (let i = pos; i < list.length && out.length < n; i++) if (!list[i].answered && !out.includes(list[i].id)) out.push(list[i].id); return out; },
    next() {
      while (pos < list.length && list[pos].answered) pos++;
      return pos < list.length ? prepare(list[pos]) : null;
    },
    /** A learn card was read: quiz it a few cards later. */
    done(item) {
      if (item.answered) return;
      item.answered = true; pos++;
      metToday.add(item.id);
      insertLater(mk(item.id, 'recog', 'firstquiz'));
    },
    /** @returns {null | {rating:number, state:object|null, meta:object|null, log:object, correct:boolean}} */
    answer(item, { correct, rtMs, at = new Date(), unsure = false }) {
      if (item.answered) return null;
      item.answered = true; pos++;
      metToday.add(item.id);
      const prev = states[item.id] || { s: null, m: {} };
      const m = { first: today, seen: 0, miss: 0, rts: [], ...prev.m };
      m.seen++; m.last = dayKey(at);
      if (!correct) m.miss++;
      else m.rts = [...(m.rts || []), Math.round(rtMs)].slice(-5);
      let rating = correct ? 3 : 1, state = prev.s;

      if (correct) { stats.correct++; stats.combo++; stats.best = Math.max(stats.best, stats.combo); }
      else { stats.wrong++; stats.combo = 0; }

      if (item.role === 'firstquiz') {
        if (correct) {
          rating = missedNew.has(item.id) ? 2 : 3;
          state = review(null, rating, at, { retention });
          m.first = today; stats.learned++;
        } else { missedNew.add(item.id); insertLater(mk(item.id, 'recog', 'firstquiz')); }
      } else if (item.role === 'review') {
        const med = median(rt[item.kind] || []) ?? DEFAULT_MEDIAN[item.kind];
        rating = grade({ correct, rtMs, medianMs: med, reps: (prev.s && prev.s.reps) || 0 });
        state = review(prev.s, rating, at, { retention });
        stats.reviewed++;
        if (!correct) insertLater(mk(item.id, 'recog', 'relearn'));
      } else if (item.role === 'test') {
        // learned word: an extra review on the schedule; new word answered right: counts as already known
        if (!correct) stats.wrongIds.push(item.id);
        if (prev.s) {
          const med = median(rt[item.kind] || []) ?? DEFAULT_MEDIAN[item.kind];
          rating = grade({ correct, rtMs, medianMs: med, reps: prev.s.reps || 0 });
          state = review(prev.s, rating, at, { retention });
          stats.reviewed++;
        } else if (correct) {
          rating = 3; state = review(null, 3, at, { retention });
          m.first = today; stats.known++;
        }
      } else if (item.role === 'relearn') {
        if (!correct) insertLater(mk(item.id, 'recog', 'relearn'));
      }
      if (correct && rt[item.kind]) { rt[item.kind].push(Math.round(rtMs)); if (rt[item.kind].length > 400) rt[item.kind].splice(0, 200); }

      const saved = state ? { s: state, m } : null;
      if (saved) states[item.id] = saved;
      else states[item.id] = { ...prev, m };
      return {
        rating, correct, state, meta: m, combo: stats.combo,
        log: { t: at.toISOString(), id: item.id, kind: item.kind, role: item.role, ok: correct, rt: Math.round(rtMs), rating, ...(unsure ? { idk: true } : {}) },
      };
    },
  };
}
