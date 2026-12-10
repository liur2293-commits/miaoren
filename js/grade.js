// Turn an answer into an FSRS rating. Speed matters: a right but slow answer comes back sooner.
export const DEFAULT_MEDIAN = { recog: 2500, context: 3500, cloze: 6000, type: 9000 };

/**
 * @returns {1|2|3|4} 1 Again (wrong), 2 Hard (slow), 3 Good, 4 Easy (very fast, only after 3 reviews)
 */
export function grade({ correct, rtMs, medianMs, reps }) {
  if (!correct) return 1;
  if (rtMs > Math.max(4000, 1.6 * medianMs)) return 2;
  if (rtMs < 0.6 * medianMs && reps >= 3) return 4;
  return 3;
}

/** Median of the last `n` values (null when empty). */
export function median(values, n = 200) {
  const v = values.slice(-n).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Label shown to the learner for a response time. */
export function speedLabel(correct, rating) {
  if (!correct) return '答錯，等一下再考一次';
  if (rating === 4) return '秒答！';
  if (rating === 3) return '速度不錯';
  return '會，但有點慢，會提早再考';
}
