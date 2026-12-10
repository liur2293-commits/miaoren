// Typed answers: the learner sees the English word and types a Chinese meaning in their own words.
// Chinese has many ways to say one meaning, so the check is loose: an answer counts when it shares a meaningful
// piece with any meaning on the card. A wrong verdict can be overruled by the learner ("我其實答對了").

const PUNCT = /[\s，。、；;,.!！?？:：（）()「」『』"'“”‘’~〜…⋯\-—/／|]+/g;
const FILLER = /[的地得了著過之使被讓]/;          // a shared pair with one of these proves nothing

/** Normalise one piece of an answer or a card meaning. */
export function norm(s) {
  return String(s || '').toLowerCase().replace(/（[^）]*）|\([^)]*\)/g, '').replace(PUNCT, '');
}

// two-character pieces, leaving out any with a filler character (生氣的 → 生氣, not 氣的)
const pairs = (s) => { const r = []; for (let i = 0; i + 1 < s.length; i++) { const p = s.slice(i, i + 2); if (!FILLER.test(p)) r.push(p); } return r; };

function match(ans, t) {
  if (!ans || !t) return false;
  if (ans === t) return true;
  if (t.length === 1) return ans.includes(t) && ans.length <= 3;          // 毒, 拖, 縣: the character itself
  if (ans.includes(t)) return true;                                       // 很生氣的 ⊇ 生氣
  if (t.includes(ans)) return ans.length >= 2 || t.length <= 2;           // 抓 for 抓痕
  const tp = new Set(pairs(t));
  return pairs(ans).some((p) => tp.has(p));                               // 鬆一口氣 vs 一口氣
}

/**
 * @param {object} card  a card with senses[].zh
 * @param {string} input what the learner typed; several meanings may be separated by ，、/ or spaces
 * @returns {{ok: boolean, hit: string|null}} hit = the card meaning it matched
 */
export function judgeTyped(card, input) {
  const parts = String(input || '').split(/[，、,;；/／\s]+/).map(norm).filter(Boolean);
  if (!parts.length) return { ok: false, hit: null };
  const raw = [];
  for (const s of card.senses || []) for (const z of s.zh || []) raw.push(z);
  for (const z of card.zhAll || []) if (!raw.includes(z)) raw.push(z);
  for (const ans of parts) {
    for (const z of raw) {
      const pieces = [norm(z), ...String(z).split(/⋯+|…+/).map(norm).filter((p) => p.length >= 2)];
      if (pieces.some((t) => match(ans, t))) return { ok: true, hit: z };
    }
  }
  return { ok: false, hit: null };
}
