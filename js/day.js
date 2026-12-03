// Study days start at 04:00 local time, so a late-night session counts for the day before.
export const BOUNDARY_HOUR = 4;

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' of the study day that `date` belongs to. */
export function dayKey(date) {
  const d = new Date(date);
  if (d.getHours() < BOUNDARY_HOUR) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The first 04:00 strictly after `date`. */
export function nextBoundary(date) {
  const d = new Date(date);
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate(), BOUNDARY_HOUR, 0, 0, 0);
  if (b <= d) b.setDate(b.getDate() + 1);
  return b;
}

/** 04:00 on the given 'YYYY-MM-DD'. */
export function startOfDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, BOUNDARY_HOUR, 0, 0, 0);
}

/** Whole study days from key a to key b (b - a). */
export function daysBetween(a, b) {
  const ms = startOfDay(b) - startOfDay(a);
  return Math.round(ms / 86400000);
}

export function addDays(key, n) {
  const d = startOfDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
