// Decide what today's practice contains: due reviews, new words, and (in the last 14 days) a sweep of every word.
import { dayKey, daysBetween, addDays } from './day.js?v=mxa9jlmv';

export const SWEEP_DAYS = 14;
export const BACKLOG_SOFT = 150;   // more due than this: at most 10 new words
export const BACKLOG_HARD = 300;   // more due than this: no new words

/**
 * @param {{cards: object[], states: Object<string, {s: object, m?: object}>, now: Date,
 *          settings: {newPerDay: number, examDate: string}}} args
 * @returns {{due: number[], fresh: number[], sweep: number[], retention: number, newQuota: number}}
 */
export function buildQueue({ cards, states, now, settings }) {
  const today = dayKey(now);
  const due = [];
  let introducedToday = 0, learned = 0;
  for (const c of cards) {
    const st = states[c.id];
    if (!st || !st.s) continue;
    learned++;
    if (st.m && st.m.first === today) introducedToday++;
    if (dayKey(new Date(st.s.due)) <= today) due.push(c.id);
  }
  due.sort((a, b) => new Date(states[a].s.due) - new Date(states[b].s.due));

  let quota = Math.max(0, (settings.newPerDay ?? 25) - introducedToday);
  if (due.length > BACKLOG_HARD) quota = 0;
  else if (due.length > BACKLOG_SOFT) quota = Math.min(quota, 10);

  const fresh = [];
  const taken = new Set();
  for (const c of cards) {
    if (fresh.length >= quota) break;
    if (states[c.id] && states[c.id].s) continue;
    const clash = c.conf.some((o) => taken.has(o) && !c.fam.includes(o));
    if (clash) continue;
    fresh.push(c.id); taken.add(c.id);
  }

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
  return { due, fresh, sweep, retention, newQuota: quota };
}

/** Rough minutes for a queue: 6 s per review, 40 s per new word (learning + same-day retries). */
export function estimateMinutes(q) {
  return Math.max(1, Math.round(((q.due.length + q.sweep.length) * 6 + q.fresh.length * 40) / 60));
}
