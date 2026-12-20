// Typed answers: the learner sees the English word and types a Chinese meaning in their own words.
// Chinese has many ways to say one meaning, so the check is loose: an answer counts when it shares a meaningful
// piece with any meaning on the card, unless one of the two says 不/沒/無… and the other does not (that is the opposite
// meaning). A wrong verdict can be overruled by the learner ("我其實答對了").

const PUNCT = /[\s，。、；;,.!！?？:：（）()「」『』"'“”‘’~〜…⋯\-—/／|]+/g;
const FILLER = /[的地得了著過之使被讓]/;          // a shared pair with one of these proves nothing
const NEG = /[不沒無未非勿]/;                      // 不合法 is the opposite of 合法
const NOT_NEG = /非常|無論|不論|不管(?!理)|無瑕|無缺/g;   // words with these characters that do not turn the meaning round
const neg = (s) => NEG.test(s.replace(NOT_NEG, ''));

/** Normalise one piece of an answer or a card meaning. */
export function norm(s) {
  return String(s || '').toLowerCase().replace(/（[^）]*）|\([^)]*\)/g, '').replace(PUNCT, '');
}

// two-character pieces, leaving out any with a filler character (生氣的 → 生氣, not 氣的)
const pairs = (s) => { const r = []; for (let i = 0; i + 1 < s.length; i++) { const p = s.slice(i, i + 2); if (!FILLER.test(p)) r.push(p); } return r; };

function match(ans, t) {
  if (!ans || !t) return false;
  if (ans === t) return true;
  if (neg(ans) !== neg(t)) return false;                                   // 合法 for 不合法的, 不方便 for 方便的
  if (t.length === 1) return ans.includes(t) && ans.length <= 3;          // 毒, 拖, 縣: the character itself
  if (ans.includes(t)) return true;                                       // 很生氣的 ⊇ 生氣
  if (t.includes(ans)) return ans.length >= 2 || t.length <= 2;           // 抓 for 抓痕
  const tp = new Set(pairs(t));
  return pairs(ans).some((p) => tp.has(p));                               // 鬆一口氣 vs 一口氣
}

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// zhOk: near-synonyms the app adds to a card (phrase cards: 得到 for 獲得). Stricter than the card's own meanings, so a
// piece such as 下來 (from 寫下來) or 音量 (from 提高音量) proves nothing: the answer must hold a whole listed word
// (取得了 holds 取得), a one-character word counts only on its own, and a … gap takes up to 8 characters (跟…聯絡 ←
// 跟老師聯絡).
function matchOk(ans, z) {
  const parts = String(z).split(/⋯+|…+/).map(norm).filter(Boolean);
  if (!ans || !parts.length) return false;
  const t = parts.join('');
  if (ans === t) return true;
  if (t.length === 1 || neg(ans) !== neg(t)) return false;
  if (parts.length > 1) return new RegExp(parts.map(reEsc).join('.{0,8}')).test(ans);
  return ans.includes(t);
}

/**
 * @param {object} card  a card with senses[].zh (and optionally zhAll, zhOk)
 * @param {string} input what the learner typed; several meanings may be separated by ，、/ or spaces
 * @returns {{ok: boolean, hit: string|null, near?: boolean}} hit = the card meaning it matched; near = a zhOk word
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
  for (const ans of parts) for (const z of card.zhOk || []) if (matchOk(ans, z)) return { ok: true, hit: z, near: true };
  return { ok: false, hit: null };
}
