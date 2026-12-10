// Thin wrapper over ts-fsrs. Same-day repeats are handled by the session, so FSRS short-term steps are off.
// A new card or a lapse comes back on the next study day at the latest (successive relearning).
import { fsrs, createEmptyCard, State } from './vendor/ts-fsrs.mjs?v=mxhoj01y';
import { nextBoundary } from './day.js?v=mxhoj01y';

const schedulers = new Map();
function scheduler(retention) {
  const key = retention.toFixed(3);
  if (!schedulers.has(key)) {
    schedulers.set(key, fsrs({ request_retention: retention, enable_short_term: false, enable_fuzz: true, maximum_interval: 365 }));
  }
  return schedulers.get(key);
}

function revive(s) {
  return { ...s, due: new Date(s.due), last_review: s.last_review ? new Date(s.last_review) : undefined };
}

function serialize(c) {
  return {
    due: new Date(c.due).toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps ?? 0,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? new Date(c.last_review).toISOString() : undefined,
  };
}

/**
 * @param {object|null} state  stored FSRS state, or null for a card never reviewed
 * @param {1|2|3|4} rating     Again / Hard / Good / Easy
 * @param {Date} now
 * @param {{retention?: number}} opts
 */
export function review(state, rating, now, { retention = 0.9 } = {}) {
  const card = state ? revive(state) : createEmptyCard(now);
  const { card: next } = scheduler(retention).next(card, now, rating);
  const boundary = nextBoundary(now);
  let due = new Date(next.due);
  if (!state || rating === 1) { if (due > boundary) due = boundary; }
  if (due < boundary) due = boundary;           // never twice in one study day through the scheduler
  return serialize({ ...next, due });
}

/** Probability of recall now, 0..1 (1 for a card never reviewed is meaningless; callers skip those). */
export function retrievability(state, now) {
  if (!state) return 0;
  return scheduler(0.9).get_retrievability(revive(state), now, false);
}

export { State };
