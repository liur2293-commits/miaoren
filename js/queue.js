// Decide what today's practice contains: due reviews, new words, and (in the last 14 days) a sweep of every word.
import { dayKey, daysBetween, addDays } from './day.js?v=mxw20ewk';

export const SWEEP_DAYS = 14;
export const BACKLOG_SOFT = 150;   // more due than this: at most 10 new words
export const BACKLOG_HARD = 300;   // more due than this: no new words
export const APART_DAYS = 3;       // a look-alike, near-synonym or antonym of a word newer than this waits
export const PHRASES_SOFT = 2;     // new phrases a day while more than BACKLOG_SOFT cards are due

/**
 * @param {{cards: object[], states: Object<string, {s: object, m?: object}>, now: Date,
 *          settings: {newPerDay: number, phrasePerDay?: number, examDate: string}, prio?: number[]}} args
 * Phrase cards (card.ph, from the phrase handout) have their own daily quota (settings.phrasePerDay).
 * prio: cards the learner marked 不會 in a reading test; a new one among them comes before the other new words.
 * @returns {{due: number[], fresh: number[], sweep: number[], retention: number, newQuota: number, freshPhrases: number}}
 */
export function buildQueue({ cards, states, now, settings, prio = [] }) {
  const today = dayKey(now);
  const due = [];
  let introducedToday = 0, phrasesToday = 0, learned = 0;
  for (const c of cards) {
    const st = states[c.id];
    if (!st || !st.s) continue;
    learned++;
    if (st.m && st.m.first === today) { if (c.ph) phrasesToday++; else introducedToday++; }
    if (dayKey(new Date(st.s.due)) <= today) due.push(c.id);
  }
  due.sort((a, b) => new Date(states[a].s.due) - new Date(states[b].s.due));

  let quota = Math.max(0, (settings.newPerDay ?? 25) - introducedToday);
  let pquota = Math.max(0, (settings.phrasePerDay ?? 5) - phrasesToday);
  if (due.length > BACKLOG_HARD) quota = pquota = 0;
  else if (due.length > BACKLOG_SOFT) { quota = Math.min(quota, 10); pquota = Math.min(pquota, PHRASES_SOFT); }

  // New words come by word family, never by lesson (card.g = family, card.gi = place in it, base word first).
  // A family with a word already learned goes first: its base is known, only the affix is new.
  // Words that interfere when learned together wait: a look-alike, near-synonym or antonym (card.apart) learned
  // in the last APART_DAYS days or picked today, or a second word of the same kind (card.cat: feelings, jobs ...)
  // outside its family on the same day. Older bundles without families keep the old rule (look-alikes not the same day).
  const fam = (c) => (c.g != null ? c.g : c.id);
  const apartOf = (c) => c.apart || c.conf.filter((o) => !c.fam.includes(o));
  const recent = new Set(), knownFam = new Set(), kinds = new Map();
  for (const c of cards) {
    const st = states[c.id];
    if (!st || !st.s) continue;
    if (c.g != null) knownFam.add(c.g);
    const first = st.m && st.m.first;
    if (first && daysBetween(first, today) < APART_DAYS) recent.add(c.id);
    if (first === today) for (const k of c.cat || []) kinds.set(k, fam(c));
  }
  const first = new Set(prio);
  const pending = cards
    .filter((c) => !(states[c.id] && states[c.id].s))
    .sort((a, b) => (first.has(b.id) - first.has(a.id)) || (knownFam.has(fam(b)) - knownFam.has(fam(a))) || fam(a) - fam(b) || (a.gi || 0) - (b.gi || 0) || a.id - b.id);
  const fresh = [];
  const taken = new Set();
  const pick = (list, max) => {
    let n = 0;
    for (const c of list) {
      if (n >= max) break;
      if (apartOf(c).some((o) => taken.has(o) || recent.has(o))) continue;
      if ((c.cat || []).some((k) => kinds.has(k) && kinds.get(k) !== fam(c))) continue;
      fresh.push(c.id); taken.add(c.id); n++;
      for (const k of c.cat || []) if (!kinds.has(k)) kinds.set(k, fam(c));
    }
    return n;
  };
  pick(pending.filter((c) => !c.ph), quota);
  const freshPhrases = pick(pending.filter((c) => c.ph), pquota);

  const sweep = [];
  const exam = settings.examDate;
  const left = exam ? daysBetween(today, exam) : Infinity;
  if (left > 0 && left <= SWEEP_DAYS) {
    const windowStart = addDays(exam, -SWEEP_DAYS);
    const dueSet = new Set(due);
    const pending = cards
      .filter((c) => states[c.id] && states[c.id].s && !dueSet.has(c.id))
      .filter((c) => !states[c.id].m || !states[c.id].m.last || states[c.id].m.last < windowStart)
      .map((c) => c.id);
    pending.sort((a, b) => new Date(states[a].s.last_review || 0) - new Date(states[b].s.last_review || 0));
    sweep.push(...pending.slice(0, Math.ceil(pending.length / left)));
  }

  const retention = learned >= cards.length ? 0.95 : 0.9;
  return { due, fresh, sweep, retention, newQuota: quota, freshPhrases };
}

/** Rough minutes for a queue: 6 s per review, 40 s per new word (learning + same-day retries). */
export function estimateMinutes(q) {
  return Math.max(1, Math.round(((q.due.length + q.sweep.length) * 6 + q.fresh.length * 40) / 60));
}
