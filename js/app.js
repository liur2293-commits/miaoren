import { createStore } from './store.js?v=mxw20ewk';
import { decryptBundle } from './crypto.js?v=mxw20ewk';
import { buildQueue, estimateMinutes } from './queue.js?v=mxw20ewk';
import { createSession } from './session.js?v=mxw20ewk';
import { dayKey, daysBetween, addDays } from './day.js?v=mxw20ewk';
import { sfx } from './sfx.js?v=mxw20ewk';
import { voice } from './audio.js?v=mxw20ewk';
import { tapLabel, optionHaptic, controlHaptic } from './haptics.js?v=mxw20ewk';
import { meaningLabel, pickOptions } from './options.js?v=mxw20ewk';
import { speedLabel, median, DEFAULT_MEDIAN } from './grade.js?v=mxw20ewk';
import { motion } from './motion.js?v=mxw20ewk';
import { playIntro } from './intro.js?v=mxw20ewk';
import { variants, sentKey } from './sent.js?v=mxw20ewk';
import { judgeTyped } from './typed.js?v=mxw20ewk';
import { rootIndex, rootHtml, rootMark, patternGroups, drillGroups, buildDrill, question, zhLabel, meaningClusters } from './groups.js?v=mxw20ewk';
import { readingStatus, coverage, pct as covPct, optionOrder, questions, scoreTest, wordsUsed, markText, blockHtml, clock, lookupWord } from './reading.js?v=mxw20ewk';

const DEFAULTS = { newPerDay: 25, phrasePerDay: 5, examDate: '2027-04-24', mode: 'think', haptics: 'all', volume: 1, playback: false, speak: 'after', autoNext: true, intro: true, drillScope: 'all' };
const BUNDLE_URL = 'data/bundle.bin';
const SPRINT_MS = 60000;

const root = document.getElementById('app');
const store = createStore();
const S = { settings: { ...DEFAULTS }, cards: [], sentences: {}, states: {}, meta: {}, gloss: {}, cog: {}, persistent: true, standalone: false };

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
function screen(...nodes) { document.querySelector('.wsheet')?.remove(); root.replaceChildren(...nodes); window.scrollTo(0, 0); }
function toast(msg, ms = 2200) { const t = h('div', 'toast', esc(msg)); document.body.append(t); setTimeout(() => t.remove(), ms); }
const today = () => dayKey(new Date());
function rng() { return Math.random(); }
function fmtDate(key) { const [, m, d] = key.split('-').map(Number); return `${m}/${d}`; }
const weekday = (d) => '日一二三四五六'[d.getDay()];
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function markSentence(s, t, mode) {
  const safe = esc(s);
  const re = new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\b`, 'i');
  if (mode !== 'blank' || !re.test(safe)) return safe;      // no colour on the word: the learner puts it back into the sentence himself
  return safe.replace(re, '<span class="blank" aria-label="空格"></span>');
}
/** Which of the card's senses this sentence uses: 此句＝粗略的. A '*' label is a use the card does not list. */
function senseTag(v) {
  if (!v || !v.sn) return '';
  const extra = v.sn.startsWith('*');
  return `<span class="sense-tag">此句＝${esc(extra ? v.sn.slice(1) : v.sn)}${extra ? '<span class="muted">（卡片沒列的用法）</span>' : ''}</span>`;
}
/** Where the word comes from (checked against Wiktionary). k: 拆 = split into parts, 單 = no reliable split, 不明 = origin unknown. */
/* 片語拆解 (card.px from tools/phrase_ety.py): each phrase on the card, its words' own meaning and the particle's direction
   (→ is a way to understand it, not etymology); 源 lines and source notes are what Wiktionary records. */
const PX_SHOW = 3;
function pxHtml(card) {
  const px = card.px;
  if (!px) return '';
  const bold = (s) => esc(s).replace(/([A-Za-z][A-Za-z'’-]*)（/g, '<b>$1</b>（');
  const row = (e) => `<div class="px-row"><div><span class="en px-t">${phText(phAlt(e.t))}</span>${e.k === '不明' ? '<span class="pill">來源不明</span>' : ''}</div>`
    + `<div class="ety-x">${bold(e.x)}</div>`
    + (e.o ? `<div class="px-o">${/^維基詞典：/.test(e.o) ? `維基詞典記載：${esc(e.o.slice(5))}` : `字源：${esc(e.o)}`}</div>` : '') + '</div>';
  const l = px.l || [], w = px.w || [];
  let out = '';
  if (l.length) {
    out += l.slice(0, PX_SHOW).map(row).join('');
    if (l.length > PX_SHOW) out += `<details class="ety-o"><summary>其他 ${l.length - PX_SHOW} 個片語的拆解</summary>${l.slice(PX_SHOW).map(row).join('')}</details>`;
  }
  if (w.length) {
    const body = w.map(row).join('');
    out += w.length > 2 && l.length ? `<details class="ety-o"><summary>卡上單字的字源（${w.length} 個）</summary>${body}</details>`
      : `<div class="lbl px-sub">卡上單字的字源</div>${body}`;
  }
  // what 拆解 is (a way to remember, not etymology) is said once on the 片語講義 page, not on every card
  return `<section class="ph-px"><div class="lbl">${l.length ? '拆解・幫助記憶，不是字源' : '字源'}</div>${out}</section>`;
}
/** A phrase card's example (tools: private/tools/phrase_ex_check.py): a 統測 sentence, cited by year and question, or one
 *  written for the app (自編例句). The phrase's parts (b) are bold; a split phrase (take … into account) has several. */
function exHtml(card) {
  const e = card.ex;
  if (!e) return '';
  const s = esc(e.s);
  let out = '', pos = 0;
  for (const part of e.b || []) {
    const p = esc(part), k = s.indexOf(p, pos);
    if (k < 0) { out = null; break; }
    out += `${s.slice(pos, k)}<b>${p}</b>`; pos = k + p.length;
  }
  const en = out === null ? s : out + s.slice(pos);
  const exam = e.src !== '自編例句';
  return `<div class="sentence ph-ex" data-say="s" data-sk="s"><div class="ex-en">${en}</div><div class="ex-zh">${esc(e.zh)}</div>`
    + `<div class="ex-src${exam ? ' exam' : ''}">${exam ? '統測真題・' : ''}${esc(e.src)}</div></div>`;
}
/* ---------- every part of a word explained: its own split (cards) or the 同根 list's (S.cog, other words) ---------- */
let wordIdx = null;
const cardByWord = (w) => (wordIdx || (wordIdx = new Map(S.cards.filter((c) => !c.ph).map((c) => [c.w.toLowerCase(), c])))).get(w.toLowerCase());
/** "sub（在下）＋ ject（丟）→ ..." → [['sub', '在下'], ['ject', '丟']]; null when it is not a split into parts. */
function splitParts(x) {
  const parts = [];
  for (const s of String(x).split('→')[0].split('＋')) {
    const m = s.trim().match(/^([A-Za-z]+)（([^（）]+)）$/);
    if (!m) return null;
    parts.push([m[1], m[2]]);
  }
  return parts.length > 1 ? parts : null;
}
/** { p: parts } for a word with a split, { n: note } for a word with none but a short note, {} otherwise; id: its card. */
function partsOf(w) {
  const c = cardByWord(w);
  if (c) {
    const e = c.ety, p = e && e.k === '拆' ? splitParts(e.x) : null;
    return { id: c.id, ...(p ? { p } : e && e.k === '單' && e.x ? { n: e.x } : {}) };
  }
  const e = S.cog[String(w).toLowerCase()];
  if (!e) return {};
  return e.k === '拆' ? { p: e.p } : e.x ? { n: e.x } : {};
}
const partsLine = (q) => (q.p ? `<div class="fam-x">${q.p.map(([t, m]) => `<b>${esc(t)}</b>（${esc(m)}）`).join(' ＋ ')}</div>`
  : q.n ? `<div class="fam-x muted">${esc(q.n)}</div>` : '');
/** The parts of a card's own word, for lists of words (same root, same family). */
const cardParts = (c) => partsLine(partsOf(c.w));
/** The 同根 words of a card ("project（計畫）、reject（拒絕）"), each with its parts. Words that are cards can be tapped to hear them. */
function cognateHtml(list) {
  const rows = list.split('、').map((s) => s.trim().match(/^([A-Za-z][A-Za-z\- ]*)（([^）]*)）$/)).filter(Boolean).map(([, w, zh]) => {
    const q = partsOf(w);
    return `<div class="fam-row cg"${q.id != null ? ` data-fam="${q.id}"` : ''}><span class="en">${esc(w)}</span><span>${esc(zh)}</span>${partsLine(q)}</div>`;
  }).join('');
  return rows ? `<div class="ety-c"><div class="small muted">同根字（每個字都拆開）</div>${rows}<div class="small muted">拆法依維基詞典的字源整理；查不到可靠拆法的字只寫原意。</div></div>` : '';
}
function etyHtml(card) {
  if (card.ph) return pxHtml(card);
  const e = card.ety;
  if (!e) return '';
  const head = e.k === '拆' ? '詞根拆解' : e.k === '單' ? '詞根：無可靠詞根拆解' : '詞根：來源不明';
  // the parts of the English spelling in bold: <b>ex</b>（出）＋ <b>hibit</b>（拿、持）→ ...
  const x = e.k === '拆' ? esc(e.x).replace(/([A-Za-z]+)（/g, '<b>$1</b>（') : esc(e.x);
  const cog = e.c ? cognateHtml(e.c) : '';
  // the Latin / Greek source forms stay out of the way, one tap to open
  const src = e.o ? `<details class="ety-o"><summary class="small muted">字源出處</summary><div>${esc(e.o)}</div></details>` : '';
  return `<div class="family ety"><div class="small muted">${head}</div>${e.x ? `<div class="ety-x">${x}</div>` : ''}${cog}${src}</div>`;
}
/** The word with the part it does not share with the family's base in bold: creat<b>ivity</b>, <b>un</b>fortun<b>ately</b>. */
function affixHtml(w, base) {
  if (w === base) return esc(w);
  let best = [0, 0, 0];                                  // longest common run: [length, start in w, start in base]
  for (let i = 0; i < w.length; i++) for (let j = 0; j < base.length; j++) {
    let k = 0; while (w[i + k] && w[i + k] === base[j + k]) k++;
    if (k > best[0]) best = [k, i, j];
  }
  const [k, i] = best;
  if (k < 3) return esc(w);
  const b = (s) => (s ? `<b>${esc(s)}</b>` : '');
  return b(w.slice(0, i)) + esc(w.slice(i, i + k)) + b(w.slice(i + k));
}
/** The other words of the card's family (built from affixes, reviewed by hand), base word first. */
function familyHtml(card) {
  if (!card.fam || !card.fam.length || card.g == null) return '';
  const all = [card, ...card.fam.map((i) => S.cards[i])].filter(Boolean).sort((a, b) => (a.gi || 0) - (b.gi || 0));
  const base = all[0].w;
  const rows = all.map((c) => `<div class="fam-row${c.id === card.id ? ' me' : ''}" data-fam="${c.id}"><span class="en">${affixHtml(c.w, base)}</span><span class="pos">${esc(c.senses[0].pos)}</span><span>${esc(c.senses[0].zh.join('；'))}</span>${cardParts(c)}</div>`).join('');
  return `<div class="family"><div class="small muted">同一家族（粗體是不同的字首字尾）</div>${rows}</div>`;
}
/* ---------- phrases (統測片語總整理): cards with ph set, after the 1693 words ---------- */
const PH_SECTION = { syn: '同義替換', mix: '易混淆片語', col: '克漏字常考' };
const wordCards = () => S.cards.filter((c) => !c.ph);
const phraseCards = () => S.cards.filter((c) => c.ph);
/* How a phrase is written on screen. The handout writes "turn down + N / turn one's back on... / refuse + to Vrt": each way of
   saying it is shown on its own, "+ N" becomes 後面接名詞, "(v.)" a part-of-speech tag, and the gap "let... down" a word (let 某人 down). */
const PH_USE = { N: '名詞', '名詞': '名詞', 'N/Ving': '名詞或 V-ing', Ving: 'V-ing', Vrt: '原形動詞', 'to Vrt': 'to 加原形動詞',
  sb: '人', '人': '人', '地方': '地方', '大地方': '大地方', '小地方': '小地方', '子句': '子句', '子句 (S + V...)': '子句' };
const PH_WHO = new Set(['let', 'meet', 'back', 'call', 'ring', 'give']);   // whose gap is a person; take... into account: a thing
/** One way of saying it: { t: plain text, slot: [before, 某人|某事, after] | null, pos, use: [notes] }. prev: the one before it, for
 *  the handout's "arrive in + 大地方 / at + 小地方", where "at" means "arrive at". */
function phAlt(raw, prev) {
  let s = String(raw).trim(), pos = '';
  const use = [];
  s = s.replace(/\s*（([^（）]+)）$/, (_, n) => { use.push(n); return ''; });
  s = s.replace(/\s*\((v|n|adj|adv|prep)\.\)/, (_, p) => { pos = p + '.'; return ''; });
  const m = s.match(/^(.*?)\s*\+\s*(.+)$/);
  if (m) { const u = PH_USE[m[2].trim()] || m[2].trim(); s = m[1]; use.unshift(`後面接${/^[A-Za-z]/.test(u) ? ' ' : ''}${u}`); }
  if (prev && /^(at|in|on|to)$/.test(s)) s = `${prev.t.split(' ')[0]} ${s}`;
  s = s.replace(/(\.\.\.|…)$/, '').trim();
  const k = s.search(/\.\.\.|…/);
  const slot = k < 0 ? null : [s.slice(0, k).trim(), PH_WHO.has(s.split(/[\s.…]/)[0].toLowerCase()) ? '某人' : '某事', s.slice(k).replace(/^(\.\.\.|…)/, '').trim()];
  return { t: slot ? slot.join(' ') : s, slot, pos, use };
}
const phAlts = (str) => String(str || '').split(' / ').filter((x) => x.trim()).reduce((out, raw) => [...out, phAlt(raw, out[out.length - 1])], []);
const phText = (a) => (a.slot ? `${esc(a.slot[0])} <span class="slot">${a.slot[1]}</span> ${esc(a.slot[2])}` : esc(a.t));
const phTags = (a) => (a.pos ? `<span class="pos">${a.pos}</span>` : '') + a.use.map((u) => `<span class="use">${esc(u)}</span>`).join('');
/** A card's name in lists and answers: a phrase card by its first way of saying it. */
const headHtml = (c) => (c.ph ? phText(phAlts(c.w)[0]) : esc(c.w));
/** The big word on a card. A phrase shows its first way of saying it; others (by chance, unexpectedly) go below it one by one,
 *  or, on a new card (others: false), into the meaning sheet. */
function faceHtml(card, others = true) {
  if (!card.ph) return `<div class="word">${esc(card.w)}</div>`;
  const [a, ...rest] = phAlts(card.w), tags = phTags(a);
  return `<div class="word phrase${a.t.length > 22 ? ' long' : ''}">${phText(a)}</div>${tags ? `<div class="ph-tags">${tags}</div>` : ''}`
    + (others && rest.length ? `<div class="ph-others"><span class="lbl">同義說法</span><div>${rest.map((x) => `<span>${phText(x)}</span>`).join('')}</div></div>` : '');
}
/** A phrase card's meaning, the other ways of saying it, the other side of the handout's '=' line and its notes, on one sheet. */
function phraseMainHtml(card) {
  const mean = card.senses.map((x) => esc(x.zh.join('；'))).join('；');
  return `<div class="card ph-main"><div class="ph-mean">${mean}</div>${phraseEqHtml(card, true)}</div>`;
}
/** 同義說法, one per line: the card's other ways of saying it (others) and the handout's '=' side; then 補充 and ⚠ notes. */
function phraseEqHtml(card, others) {
  const list = [...(others ? phAlts(card.w).slice(1) : []), ...phAlts(card.eq)];
  const syn = list.length ? `<div class="ph-syn"><div class="lbl">同義說法</div>${list.map((a) => `<div class="ph-say"><span class="en">${phText(a)}</span>${phTags(a)}</div>`).join('')}</div>` : '';
  const note = card.note ? `<div class="ph-note">補充：${esc(card.note).replace(/\n/g, '<br>')}</div>` : '';
  const warn = card.warn ? `<div class="ph-note ph-warn">${esc(card.warn).replace(/\n/g, '<br>')}</div>` : '';
  return syn + note + warn;
}
/** Where the card is in the handout. */
const phraseMetaHtml = (card) => `<p class="ph-meta">片語講義第 ${esc(card.pk)} 項・${PH_SECTION[card.ph]}${card.pg ? `・${esc(card.pg)}` : ''}</p>`;
/** Everything under a new phrase, in reading order: meaning, example, breakdown, where it is in the handout. */
const phraseBodyHtml = (card) => phraseMainHtml(card) + exHtml(card) + pxHtml(card) + phraseMetaHtml(card);
const isLearned = (c) => !!(S.states[c.id] && S.states[c.id].s);
const isLearnedId = (id) => isLearned(S.cards[id]);
let rootIdx = null;
const roots = () => rootIdx || (rootIdx = rootIndex(S.cards));

function sensesHtml(card) {
  return `<div class="senses">${card.senses.map((s) => `<div class="sense">${s.pos ? `<span class="pos">${esc(s.pos)}</span>` : ''}<span>${esc(s.zh.join('；'))}</span></div>`).join('')}</div>`;
}

async function saveMeta() { try { await store.putKV('meta', S.meta); } catch { /* storage full or blocked */ } }
async function saveSettings() { try { await store.putSettings(S.settings); } catch { /* ignore */ } applySettings(); }
function applySettings() { sfx.setVolume(S.settings.volume); sfx.setSilentSwitchOverride(S.settings.playback); }

function streak() {
  const days = new Set(S.meta.days || []);
  let k = today(); if (!days.has(k)) k = addDays(k, -1);
  let n = 0; while (days.has(k)) { n++; k = addDays(k, -1); }
  return n;
}
function noteActivity(card) {
  const d = today();
  S.meta.days = S.meta.days || [];
  if (!S.meta.days.includes(d)) { S.meta.days.push(d); S.meta.days = S.meta.days.slice(-500); }
  if (!S.meta.today || S.meta.today.key !== d) S.meta.today = { key: d, answered: 0 };
  if (card && card.ph) S.meta.today.pAnswered = (S.meta.today.pAnswered || 0) + 1;   // phrases have their own page
  else S.meta.today.answered++;
}
const answeredToday = (ph) => (S.meta.today && S.meta.today.key === today() ? (ph ? S.meta.today.pAnswered || 0 : S.meta.today.answered) : 0);
// words only: the reading tests, the finish date and '已學 N / 1693' are about the word list; phrases are counted apart
const learnedCount = () => S.cards.reduce((n, c) => n + (!c.ph && S.states[c.id] && S.states[c.id].s ? 1 : 0), 0);
const phraseLearnedCount = () => S.cards.reduce((n, c) => n + (c.ph && S.states[c.id] && S.states[c.id].s ? 1 : 0), 0);

/* ---------- boot ---------- */
async function sha(buf) { const d = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join(''); }

async function boot() {
  let introOn = true;
  try { const saved = JSON.parse(localStorage.getItem('miaoren-intro') ?? 'true'); introOn = saved !== false; } catch { /* ignore */ }
  playIntro({ enabled: introOn });                       // runs while the data loads underneath
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => toast('已更新到新版本'));
  }
  S.standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  S.persistent = await store.ready();
  if (S.persistent && navigator.storage && navigator.storage.persist) { try { S.persisted = await navigator.storage.persist(); } catch { /* ignore */ } }
  S.settings = { ...DEFAULTS, ...(await store.getSettings()) };
  S.states = (await store.getStates()) || {};
  S.meta = (await store.getKV('meta')) || {};
  S.meta.rt = S.meta.rt || { recog: [], context: [], cloze: [] };
  if (!S.meta.rt.type) S.meta.rt.type = [];
  if (!S.meta.rtWhole) { S.meta.rt.recog = []; S.meta.rtWhole = true; }   // older recognition times stopped at "想到了", not at the answer
  applySettings();

  let buf = null, ver = null;
  try {
    const r = await fetch(BUNDLE_URL, { cache: 'no-cache' });
    if (r.ok) { buf = await r.arrayBuffer(); ver = await sha(buf); }
  } catch { /* offline */ }
  const cached = await store.getKV('bundle');
  if (cached && (!ver || cached.v === ver)) return start(cached.data);
  if (!buf) return screen(errorView('連不上網路，也還沒有離線資料。請連上網路後再打開一次。'));
  const pw = await store.getKV('pw');
  if (pw) {
    try { const data = await decryptBundle(buf, pw); await store.putKV('bundle', { v: ver, data }); return start(data); }
    catch { /* password changed: ask again */ }
  }
  screen(unlockView(buf, ver));
}

function start(data) {
  S.cards = data.cards; S.sentences = data.sentences || {}; S.audioMap = data.audio || {}; S.reading = data.reading || []; S.gloss = data.gloss || {}; S.cog = data.cog || {}; wordIdx = null;
  voice.setMap(S.audioMap, './');
  route();
}

function route() {
  const v = location.hash.slice(1);
  if (v === 'settings') return screen(settingsView());
  if (v === 'stats') return screen(statsView());
  if (v === 'backup') return screen(backupView());
  if (v === 'mix') return screen(mixView());
  if (v === 'type') return screen(mixView('type'));
  if (v === 'drill') return screen(drillView());
  if (v === 'reading') return screen(readingView());
  if (v === 'vocab') return screen(vocabView());
  if (v === 'phrases') return screen(phraseView());
  if (v === 'phmix') return screen(mixView('phrase'));
  if (v === 'phtype') return screen(mixView('phtype'));
  return screen(homeView());
}
window.addEventListener('hashchange', () => { if (S.cards.length && !S.inSession) route(); });

/* ---------- unlock ---------- */
function unlockView(buf, ver) {
  const wrap = h('div', 'unlock');
  wrap.append(h('div', 'brand', '<span class="timing" aria-hidden="true"></span>秒認'));
  wrap.append(h('h1', null, '輸入密碼'));
  wrap.append(h('p', 'muted', '單字資料有加密，第一次打開要輸入密碼。之後會記住，不用再輸入。'));
  const form = h('form', 'field');
  form.innerHTML = '<label for="pw">密碼</label><input id="pw" type="password" autocomplete="current-password" required><div class="err" id="err" role="alert"></div>';
  const btn = h('button', 'btn primary', '解鎖'); btn.type = 'submit';
  form.append(btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = form.querySelector('#pw').value;
    btn.setAttribute('aria-disabled', 'true'); btn.textContent = '解鎖中…';
    try {
      const data = await decryptBundle(buf, pw);
      await store.putKV('pw', pw); await store.putKV('bundle', { v: ver, data });
      sfx.unlock(); start(data);
    } catch (err) {
      form.querySelector('#err').textContent = err.message;
      btn.removeAttribute('aria-disabled'); btn.textContent = '解鎖';
    }
  });
  wrap.append(form);
  return wrap;
}

function errorView(msg) {
  const d = h('div', 'unlock');
  d.append(h('h1', null, '打不開'), h('p', null, esc(msg)));
  const b = h('button', 'btn primary', '重新整理'); b.addEventListener('click', () => location.reload());
  d.append(b);
  return d;
}

/* ---------- home ---------- */
function homeView() {
  // words only: the phrase handout has its own page (#phrases) with its own daily practice
  const q = buildQueue({ cards: wordCards(), states: S.states, now: new Date(), settings: S.settings, prio: prioIds() });
  const left = q.due.length + q.sweep.length + q.fresh.length;
  // fetch the recordings of the first cards today's practice is likely to start with, while the home screen is up
  voice.prefetch([...q.due.slice(0, 6), ...q.fresh.slice(0, 6)]);
  const done = answeredToday(false);
  const pct = left + done ? Math.round((done / (done + left)) * 100) : 100;
  const learned = learnedCount();
  const examLeft = daysBetween(today(), S.settings.examDate);
  const d = new Date();
  const frag = document.createDocumentFragment();

  const top = h('div', 'top');
  top.append(h('div', 'brand', '<span class="timing" aria-hidden="true"></span>秒認'));
  top.append(h('div', 'small muted', `${fmtDate(today())}（${weekday(d)}）· 連續 <span class="num">${streak()}</span> 天`));
  frag.append(top);

  if (!S.persistent) frag.append(h('div', 'banner warn', '<b>這個瀏覽器不能存進度。</b><span>可能是無痕模式。關掉無痕模式，或從主畫面圖示打開。</span>'));
  else if (!S.standalone && /iPhone|iPad/.test(navigator.userAgent) && !S.meta.hideA2HS) {
    const b = h('div', 'banner info', '<b>請先加入主畫面</b><span>Safari 底下的「分享」→「加入主畫面」。從主畫面打開，進度才不會被 Safari 自動清掉。</span>');
    const x = h('button', 'btn ghost small', '知道了'); x.addEventListener('click', () => { S.meta.hideA2HS = true; saveMeta(); b.remove(); });
    b.append(x); frag.append(b);
  }
  const lastBackup = S.meta.lastBackup ? daysBetween(dayKey(new Date(S.meta.lastBackup)), today()) : null;
  if (learned >= 20 && (lastBackup === null || lastBackup >= 7)) {
    const b = h('div', 'banner warn', `<b>${lastBackup === null ? '還沒備份過' : `上次備份是 ${lastBackup} 天前`}</b><span>手機壞掉或資料被清掉時，備份檔可以把進度救回來。</span>`);
    const a = h('a', 'btn ghost small', '去備份'); a.href = '#backup'; b.append(a); frag.append(b);
  }

  const card = h('section', 'card');
  const t = h('div', 'today');
  const ring = h('div', 'ring', `<div><b>${pct}%</b><span class="small muted">今日</span></div>`); ring.style.setProperty('--p', pct);
  const counts = h('div', 'counts');
  counts.innerHTML = `<div class="count"><span>到期複習</span><span class="num">${q.due.length}</span></div>`
    + `<div class="count"><span>新字</span><span class="num">${q.fresh.length}</span></div>`
    + (q.sweep.length ? `<div class="count"><span>考前總複習</span><span class="num">${q.sweep.length}</span></div>` : '')
    + `<div class="count"><span>今天已答</span><span class="num">${done}</span></div>`;
  t.append(ring, counts); card.append(t);
  if (left) {
    card.append(tapLabel('btn primary big-start', `開始（約 ${estimateMinutes(q)} 分鐘）`, () => { sfx.unlock(); runSession(q); }, { haptic: controlHaptic(S.settings.haptics) }));
  } else {
    card.append(h('p', null, '<b>今天的份量完成了。</b>明天再來，間隔一天複習記得最牢。'));
  }
  if (learned >= 8) card.append(tapLabel('btn ghost', '60 秒速度挑戰', () => { sfx.unlock(); runSprint(); }, { haptic: controlHaptic(S.settings.haptics) }));
  card.append(tapLabel('btn ghost', '全部混考', () => { location.hash = '#mix'; }, { haptic: controlHaptic(S.settings.haptics) }));
  card.append(tapLabel('btn ghost', '看英文打中文', () => { location.hash = '#type'; }, { haptic: controlHaptic(S.settings.haptics) }));
  card.append(tapLabel('btn ghost', '同字根・同家族練習', () => { location.hash = '#drill'; }, { haptic: controlHaptic(S.settings.haptics) }));
  if (phraseCards().length) {
    const pq = phraseQueue(), pn = pq.due.length + pq.fresh.length + pq.sweep.length;
    card.append(tapLabel('btn ghost', `片語講義${pn ? ` <span class="pill mark">今天 ${pn} 張</span>` : ''}`, () => { location.hash = '#phrases'; }, { haptic: controlHaptic(S.settings.haptics) }));
  }
  if (S.reading.length) {
    const fresh = readingStatus(S.reading, isLearnedId).open.filter((t) => !readingDone(t)).length;
    card.append(tapLabel('btn ghost', `閱讀成果測驗${fresh ? ` <span class="pill mark">${fresh} 份新解鎖</span>` : ''}`, () => { location.hash = '#reading'; }, { haptic: controlHaptic(S.settings.haptics) }));
  }
  frag.append(card);

  const prog = h('section', 'card');
  const nWords = wordCards().length;
  const remain = nWords - learned;
  const finish = remain ? addDays(today(), Math.ceil(remain / Math.max(1, S.settings.newPerDay)) - 1) : null;
  prog.innerHTML = `<div class="top"><b>已學 <span class="num">${learned}</span> / <span class="num">${nWords}</span> 字</b><span class="small muted">離統測 <span class="num">${examLeft}</span> 天</span></div>`
    + `<div class="progress"><i style="width:${(learned / Math.max(1, nWords)) * 100}%"></i></div>`
    + `<p class="small muted">${finish ? `照每天 ${S.settings.newPerDay} 個新字，預計 ${fmtDate(finish)} 學完全部新字。` : '新字全部學完了，現在專心複習與加速。'}</p>`;
  const rs = S.reading.length ? readingStatus(S.reading, isLearnedId) : null;
  if (rs && rs.next) prog.append(h('p', 'small muted', `閱讀成果測驗第 ${S.reading.indexOf(rs.next) + 1} 份最接近解鎖：你認得 <span class="num">${covPct(rs.nextCov.pct)}</span> 的字，到 <span class="num">${covPct(rs.nextCov.need, true)}</span> 就開。`));
  frag.append(prog);

  const nav = h('nav', 'nav');
  const nUnk = unkCount();
  for (const [href, label] of [['#stats', '統計'], ...(nUnk ? [['#vocab', `生字本 ${nUnk}`]] : []), ['#settings', '設定'], ['#backup', '備份']]) { const a = h('a', 'btn ghost', label); a.href = href; nav.append(a); }
  frag.append(nav);
  const wrap = h('div', 'home'); wrap.style.display = 'contents'; wrap.append(frag);
  return wrap;
}

/* ---------- session ---------- */
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed */ }
}

function runSession(q, mode = 'daily') {
  S.inSession = true; keepAwake(true);
  const session = createSession({ cards: S.cards, states: S.states, queue: q, settings: S.settings, now: new Date(), rng, sentences: S.sentences, rt: S.meta.rt });
  const total = q.due.length + q.sweep.length + q.fresh.length * 2 + (q.test ? q.test.length : 0);
  let answeredCount = 0;
  const startedAt = Date.now();

  const wrap = h('div', 'session');
  const topBar = h('div', 's-top');
  const close = h('button', 'icon-btn', '✕'); close.setAttribute('aria-label', mode === 'phrase' || q.tag === 'phrase' ? '結束，回片語講義' : '結束，回首頁');
  close.addEventListener('click', () => leave());
  const bar = h('div', 's-bar', '<i></i>');
  const combo = h('div', 'combo', '');
  topBar.append(close, bar, combo);
  const stage = h('div', 'stage');
  wrap.append(topBar, stage);
  screen(wrap);

  // Tap anything that is not a control: the word is read out. Tap the sentence: the sentence is read out.
  let say = null;                          // { id, ask (question still open), kind, sk (which sentence), onTap }
  wrap.classList.add('tap-say');
  wrap.addEventListener('click', (e) => {
    if (!say || e.target.closest('label, button, a, input, select, summary, details, .s-top, .dock, .opt, .reveal')) return;
    const { id } = say;
    if (say.ask && say.kind === 'cloze') return;          // hearing the word would give the answer away
    if (say.onTap) say.onTap();
    const famRow = e.target.closest('[data-fam]');
    if (famRow) { const fid = Number(famRow.dataset.fam); if (voice.has(fid)) { voice.playWord(fid); pulse(famRow); } return; }
    const line = e.target.closest('[data-say="s"]');
    const sk = (line && line.dataset.sk) || say.sk || 's';
    if (line && voice.has(id, sk)) { voice.playSentence(id, sk); pulse(line); }
    else if (voice.has(id)) { voice.playWord(id); pulse(stage.querySelector('.word') || stage.querySelector('[data-say="w"]')); }
  });
  function pulse(el) {
    if (!el || reduceMotion()) return;
    el.classList.remove('saying'); void el.offsetWidth; el.classList.add('saying');
  }
  const sayHint = (card) => h('p', 'small muted say-hint', card && card.ph && !voice.has(card.id, 's') ? '點空白處聽片語' : `點空白處聽${card && card.ph ? '片語' : '單字'}・點例句聽例句`);

  const homeHash = mode === 'phrase' || q.tag === 'phrase' ? '#phrases' : '';
  function leave() { S.inSession = false; voice.stop(); keepAwake(false); saveMeta(); location.hash = homeHash; route(); }
  function setProgress() { motion.bar(bar.firstChild, answeredCount / Math.max(1, total)); }
  function setCombo(n) {
    combo.textContent = n >= 2 ? `連對 ×${n}` : '';
    if (n >= 2) motion.combo(combo);
  }

  function next() {
    voice.stop();
    const item = session.next();
    if (!item) return finish();
    voice.prefetch(session.upcoming(8));          // this card and the next seven
    if (item.kind === 'learn') return showLearn(item);
    if (item.kind === 'type') return showTyped(item);
    showQuestion(item);
  }

  // the sentence this card shows now (cards rotate through up to three) and its recording key
  const sentOf = (item) => { const vs = variants(S.sentences, item.id); return vs.length ? vs[(item.sv || 0) % vs.length] : null; };
  const skOf = (item) => { const n = variants(S.sentences, item.id).length; return sentKey(n ? (item.sv || 0) % n : 0); };

  function showLearn(item) {
    const card = S.cards[item.id], sen = sentOf(item), sk = skOf(item);
    stage.replaceChildren();
    say = { id: item.id, ask: false, kind: 'learn', sk };
    const p = h('div', 'prompt', `<span class="kind">${card.ph ? '新片語' : '新字'}</span>${faceHtml(card, false)}`);
    if (voice.has(item.id)) p.append(sayHint(card));
    stage.append(p);
    if (card.ph) stage.append(...h('div', null, phraseBodyHtml(card)).children);
    else stage.append(h('div', 'card', sensesHtml(card)));
    // A new word shows all its sentences: meeting it in several different sentences at once helps the meaning carry
    // over to new text. The one that is read out comes first; later questions still take them in turn.
    if (sen) {
      const vs = variants(S.sentences, item.id), first = (item.sv || 0) % vs.length;
      vs.forEach((_, k) => {
        const i = (first + k) % vs.length, v = vs[i];
        const s = h('div', 'sentence', `${markSentence(v.s, v.t)}<div class="small muted" style="font-family:var(--f-zh)">${esc(v.zh)}${senseTag(v)}</div>`);
        s.dataset.say = 's'; s.dataset.sk = sentKey(i);
        stage.append(s);
      });
    }
    const eHtml = card.ph ? '' : etyHtml(card);
    if (eHtml) stage.append(h('div', null, eHtml).firstChild);
    const famHtml = familyHtml(card);
    if (famHtml) stage.append(h('div', null, famHtml).firstChild);
    const rtHtml = rootHtml(card, roots(), isLearned, cardParts);
    if (rtHtml) stage.append(h('div', null, rtHtml).firstChild);
    if (card.fix) stage.append(h('p', 'small muted', `註：${esc(card.fix)}`));
    motion.enter(p, [...stage.children].slice(1));
    const dock = h('div', 'dock');
    dock.append(tapLabel('btn primary', '記住了，等一下考我', () => { session.done(item); answeredCount++; setProgress(); next(); }, { haptic: controlHaptic(S.settings.haptics) }));
    stage.append(dock);
    if (S.settings.speak !== 'off') voice.playAll(item.id, sk);
  }

  /** Only the English word: the learner types a Chinese meaning. The loose check can be overruled before it counts. */
  function showTyped(item) {
    const card = S.cards[item.id], sk = skOf(item);
    stage.replaceChildren();
    const prompt = h('div', 'prompt', `<span class="kind">打出這個${card.ph ? '片語' : '字'}的中文意思（意思相近就算，可以打多個，用逗號隔開）</span>${faceHtml(card)}`);
    const timer = h('div', 'timer', '<i></i>');
    say = { id: item.id, ask: true, kind: item.kind, sk };
    stage.append(prompt, timer);
    if (S.settings.speak === 'before') voice.playWord(item.id);
    const t0 = performance.now();
    let raf = 0, over = false;
    const limit = 2 * (median(S.meta.rt.type || []) ?? DEFAULT_MEDIAN.type);
    const tick = () => { const e = performance.now() - t0; timer.firstChild.style.width = `${Math.min(100, (e / limit) * 100)}%`; if (!over && e < limit) raf = requestAnimationFrame(tick); };
    if (!reduceMotion()) raf = requestAnimationFrame(tick);
    const form = h('form', 'typed');
    const input = h('input', 'typed-in');
    Object.assign(input, { type: 'text', autocomplete: 'off', placeholder: card.ph ? '打中文意思' : '例如：粗略的', enterKeyHint: 'done' });
    input.setAttribute('lang', 'zh-Hant');
    input.setAttribute('aria-label', '中文意思');
    const send = h('button', 'btn primary', '送出');
    send.type = 'submit';
    form.append(input, send);
    const idk = tapLabel('btn ghost small idk', '想不起來', () => submit(true), { haptic: controlHaptic(S.settings.haptics) });
    stage.append(form, idk);
    motion.enter(prompt);
    setTimeout(() => input.focus(), 50);
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(false); });

    function submit(giveUp) {
      if (over) return;
      const text = input.value.trim();
      if (!giveUp && !text) { input.focus(); return; }
      over = true; cancelAnimationFrame(raf);
      const rtMs = performance.now() - t0;
      input.disabled = true; send.remove(); idk.remove();
      if (giveUp) return commit(false, true, rtMs, '');
      const j = judgeTyped(card, text);
      if (j.ok) return commit(true, false, rtMs, text, j.hit, false, !!j.near);
      // judged wrong: show the meanings and let the learner overrule before it is saved
      const box = h('div', 'fb bad');
      box.append(h('div', 'fb-head', '<b>看起來不太對</b><span class="small muted">比對的是卡片上的中文，同義的說法可能比對不到</span>'));
      box.append(h('div', null, `你打的：${esc(text)}`));
      box.append(h('div', null, `<b class="en">${headHtml(card)}</b>　${esc(meaningLabel(card))}`));
      const row = h('div', 'row');
      row.append(
        tapLabel('btn', '我其實答對了', () => { box.remove(); commit(true, false, rtMs, text, null, true); }, { haptic: controlHaptic(S.settings.haptics) }),
        tapLabel('btn primary', '算錯，繼續', () => { box.remove(); commit(false, false, rtMs, text); }, { haptic: controlHaptic(S.settings.haptics) }),
      );
      box.append(row);
      stage.append(box);
      motion.feedback(box);
    }

    function commit(correct, unsure, rtMs, text, hit = null, overruled = false, near = false) {
      const res = session.answer(item, { correct, rtMs, at: new Date(), unsure });
      if (!res) return;
      res.unsure = unsure;
      if (text) res.log.typed = text;
      if (overruled) res.log.over = true;
      answeredCount++; setProgress(); noteActivity(S.cards[item.id]);
      persist(item.id, res.log);
      if (correct) { if (res.combo >= 3) sfx.combo(res.combo); else sfx.correct(); motion.correct(stage, input); }
      else if (unsure) sfx.tap();
      else { sfx.wrong(); motion.wrong(stage, input); }
      setCombo(res.combo);
      if (S.settings.speak === 'after') { if (correct && S.settings.autoNext) voice.playWord(item.id); else voice.playAll(item.id, sk); }
      item.typed = text ? { text, hit, overruled, near } : null;
      feedback(item, res, null, rtMs, null);
    }
  }

  function showQuestion(item) {
    const card = S.cards[item.id], sen = sentOf(item), sk = skOf(item);
    stage.replaceChildren();
    const think = S.settings.mode === 'think' && item.kind === 'recog';
    let prompt;
    if (item.kind === 'recog') prompt = h('div', 'prompt', `<span class="kind">這個${card.ph ? '片語' : '字'}是什麼意思？</span>${faceHtml(card)}`);
    else prompt = h('div', 'prompt', `<span class="kind">選出最適合填入空格的字${sen.t.toLowerCase() !== card.w.toLowerCase() ? '（選項是原形，空格要的是變化後的形式）' : ''}</span><div class="sentence">${markSentence(sen.s, sen.t, 'blank')}</div>`);
    const timer = h('div', 'timer', '<i></i>');
    say = { id: item.id, ask: true, kind: item.kind, sk };
    stage.append(prompt, timer);
    if (S.settings.speak === 'before' && item.kind === 'recog') voice.playWord(item.id);

    const t0 = performance.now();
    let recallMs = null, raf = 0, over = false;
    const limit = 2 * (median(S.meta.rt[item.kind] || []) ?? DEFAULT_MEDIAN[item.kind]);
    const tick = () => { const e = performance.now() - t0; timer.firstChild.style.width = `${Math.min(100, (e / limit) * 100)}%`; if (!over && e < limit) raf = requestAnimationFrame(tick); };
    if (!reduceMotion()) raf = requestAnimationFrame(tick);

    const area = h('div', 'opts');
    // not sure: say so instead of guessing, so a lucky guess never counts as knowing the word
    const idk = tapLabel('btn ghost small idk', '想不起來', () => choose(null, null), { haptic: controlHaptic(S.settings.haptics) });
    stage.append(area, idk);
    const showOptions = () => {
      area.replaceChildren();
      item.options.forEach((o, i) => {
        const isAns = o.id === item.id;
        const el = tapLabel(`opt${item.kind === 'cloze' ? ' en-opt' : ''}`, `<span class="bub">${'ABCD'[i]}</span><span>${esc(o.label)}</span>`, () => choose(o, el), { haptic: optionHaptic(S.settings.haptics, isAns) });
        el.dataset.id = o.id;
        area.append(el);
      });
      motion.choices([...area.children]);
    };
    motion.enter(prompt);
    if (think) {
      const rv = tapLabel('reveal', '<span>在心裡說出意思，想到就點這裡</span><span class="small muted">從出題到選好答案都算時間</span>', () => { recallMs = performance.now() - t0; sfx.tap(); rv.remove(); showOptions(); }, { haptic: controlHaptic(S.settings.haptics) });
      area.append(rv);
    } else showOptions();

    function choose(o, el) {
      if (over) return;
      over = true; cancelAnimationFrame(raf);
      idk.remove();
      // the whole time to the answer: hesitating over the choices after "想到了" means the word was not really there yet
      const rtMs = performance.now() - t0;
      const split = recallMs != null && o ? { think: recallMs, pick: rtMs - recallMs } : null;
      const unsure = !o;
      const correct = !unsure && o.id === item.id;
      const res = session.answer(item, { correct, rtMs, at: new Date(), unsure });
      if (!res) return;
      res.unsure = unsure;
      answeredCount++; setProgress(); noteActivity(S.cards[item.id]);
      persist(item.id, res.log);
      if (!area.querySelector('.opt')) showOptions();       // gave up before the choices were shown
      area.querySelectorAll('.opt').forEach((n) => {
        const id = Number(n.dataset.id);
        n.classList.add(id === item.id ? 'right' : n === el ? 'wrong' : 'dim');
      });
      const rightRow = area.querySelector(`.opt[data-id="${item.id}"]`);
      if (correct) { if (res.combo >= 3) sfx.combo(res.combo); else sfx.correct(); motion.correct(stage, el); }
      else if (unsure) { sfx.tap(); motion.show(rightRow); }
      else { sfx.wrong(); motion.wrong(stage, rightRow); }
      setCombo(res.combo);
      // a quick right answer moves on by itself, so only the word; otherwise the word and then its sentence
      if (S.settings.speak === 'after') { if (correct && S.settings.autoNext) voice.playWord(item.id); else voice.playAll(item.id, sk); }
      feedback(item, res, o, rtMs, split);
    }
  }

  function feedback(item, res, chosen, rtMs, split) {
    const card = S.cards[item.id], sen = sentOf(item), sk = skOf(item);
    const fb = h('div', `fb${res.correct ? '' : ' bad'}`);
    const note = res.correct
      ? (item.role === 'firstquiz' ? '學起來了，明天再考一次' : item.role === 'relearn' ? '記回來了' : speedLabel(true, res.rating))
      : item.role === 'test' ? '記下來了，考完會列出來' : res.unsure ? '沒關係，看一下答案，等一下再考一次' : speedLabel(false, res.rating);
    fb.append(h('div', 'fb-head', `<b>${res.correct ? '答對' : res.unsure ? '想不起來' : '答錯'}</b>${res.unsure ? '' : `<span class="num">${(rtMs / 1000).toFixed(1)} 秒</span>${split ? `<span class="small muted">想 ${(split.think / 1000).toFixed(1)}＋選 ${(split.pick / 1000).toFixed(1)}</span>` : ''}`}<span class="small muted">${note}</span>`));
    if (item.kind !== 'recog') fb.append(h('div', null, `<b class="en" data-say="w">${headHtml(card)}</b>　${esc(meaningLabel(card))}`));
    if (item.typed) fb.append(h('div', 'small', `你打的：${esc(item.typed.text)}${item.typed.hit ? `　（對到${item.typed.near ? '相近說法' : ''}「${esc(item.typed.hit)}」）` : item.typed.overruled ? '　（你判定為答對）' : ''}`));
    if (sen) fb.append(h('div', 'en', markSentence(sen.s, sen.t)));
    if (sen) fb.append(h('div', 'small muted', esc(sen.zh) + senseTag(sen)));
    fb.querySelectorAll(':scope > .en, :scope > .small.muted').forEach((n) => { n.dataset.say = 's'; });
    if (card.ph) {
      // a phrase: the handout's '=' side and notes, its example, its breakdown
      const eq = phraseEqHtml(card);
      if (eq) fb.append(h('div', 'ph-fb-eq', eq));
      fb.append(...h('div', null, exHtml(card) + pxHtml(card) + phraseMetaHtml(card)).children);
    } else {
      const eHtml = etyHtml(card);
      if (eHtml) fb.append(h('div', null, eHtml).firstChild);
    }
    if (!res.correct && chosen) {
      const other = S.cards[chosen.id];
      const look = card.conf.includes(chosen.id);
      fb.append(h('div', 'vs', `<div><b class="en">${headHtml(card)}</b><br><span class="small">${esc(meaningLabel(card))}</span></div><div><span class="pill ${look ? 'mark' : ''}">${look ? '易混字' : '你選的'}</span><br><b class="en">${headHtml(other)}</b><br><span class="small">${esc(meaningLabel(other))}</span></div>`));
    }
    let hold = false;                       // listening again or flagging stops the automatic next card
    say = { id: item.id, ask: false, kind: item.kind, sk, onTap: () => { hold = true; } };
    const tools = h('div', 'row');
    tools.style.alignItems = 'center';
    const flagged = () => (S.meta.flags || []).includes(item.id);
    const fl = h('button', 'speaker', flagged() ? '已標記' : '這張卡怪怪的');
    fl.addEventListener('click', () => {
      hold = true;
      S.meta.flags = S.meta.flags || [];
      if (flagged()) S.meta.flags = S.meta.flags.filter((x) => x !== item.id); else S.meta.flags.push(item.id);
      fl.textContent = flagged() ? '已標記' : '這張卡怪怪的'; saveMeta();
      if (flagged()) toast('已標記，可到「統計」頁複製清單給我');
    });
    tools.append(fl);
    if (voice.has(item.id)) tools.append(sayHint(card));
    fb.append(tools);
    stage.append(fb);
    motion.feedback(fb);
    const dock = h('div', 'dock');
    let moved = false;
    const go = () => { if (moved) return; moved = true; next(); };
    dock.append(tapLabel('btn primary', res.correct ? '下一題' : '知道了，等一下再考我', go, { haptic: controlHaptic(S.settings.haptics) }));
    stage.append(dock);
    if (res.correct && S.settings.autoNext) setTimeout(() => { if (!hold) go(); }, 1100);
  }

  async function persist(id, log) {
    try { await store.putState(id, S.states[id]); await store.logReview(log); } catch { if (!S.warned) { S.warned = true; toast('進度存不進去，請到「備份」匯出一份'); } }
    saveMeta();
  }

  function finish() {
    say = null;
    S.inSession = false; keepAwake(false); voice.stop();
    sfx.finish();
    const st = session.stats;
    const acc = st.correct + st.wrong ? Math.round((st.correct / (st.correct + st.wrong)) * 100) : 100;
    const mins = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
    const end = h('div', 'end');
    if (mode === 'test') return finishTest(st, acc, mins, end);
    end.innerHTML = `<p class="kind">${mode === 'phrase' ? '片語這輪完成' : '今天這輪完成'}</p><div class="score">0%</div><p class="muted">答對率</p>`
      + `<div class="stats3"><div><b>${st.learned}</b><span class="small">新學會</span></div><div><b>${st.reviewed}</b><span class="small">複習</span></div><div><b>${st.best}</b><span class="small">最高連對</span></div></div>`
      + `<p class="small muted">花了約 ${mins} 分鐘。連續 ${streak()} 天。</p>`;
    const home = h('button', 'btn primary', mode === 'phrase' ? '回片語講義' : '回首頁'); home.addEventListener('click', () => { location.hash = homeHash; route(); });
    end.append(home);
    stage.replaceChildren(end); topBar.remove();
    motion.finish(end, end.querySelector('.score'), acc, '%');
    saveMeta();
  }

  function finishTest(st, acc, mins, end) {
    const n = st.correct + st.wrong;
    const typed = q.kind === 'type', phr = q.tag === 'phrase';   // q.kind would change the question type
    S.meta[mixKey(typed, phr)] = { at: new Date().toISOString(), n, acc };
    end.innerHTML = `<p class="kind">${mixTitle(typed, phr)}結果</p><div class="score">0%</div><p class="muted">答對 ${st.correct} / ${n} 題，花了約 ${mins} 分鐘</p>`
      + `<div class="stats3"><div><b>${st.wrong}</b><span class="small">答錯</span></div><div><b>${st.known}</b><span class="small">${phr ? '新片語已會' : '新字已會'}</span></div><div><b>${st.best}</b><span class="small">最高連對</span></div></div>`;
    const wrong = [...new Set(st.wrongIds)].map((id) => S.cards[id]);
    if (wrong.length) {
      const box = h('div', 'card');
      box.style.textAlign = 'left';
      box.append(h('b', null, phr ? '答錯的片語（已學過的會提早再複習）' : '答錯的字（已學過的會提早再複習）'));
      wrong.forEach((c) => box.append(h('div', 'list-row', `<span class="en"><b>${headHtml(c)}</b></span><span class="small">${esc(meaningLabel(c))}</span>`)));
      end.append(box);
    }
    const again = h('button', 'btn ghost', '再考一次'); again.addEventListener('click', () => { location.hash = typed ? (phr ? '#phtype' : '#type') : phr ? '#phmix' : '#mix'; route(); });
    const home = h('button', 'btn primary', phr ? '回片語講義' : '回首頁'); home.addEventListener('click', () => { location.hash = phr ? '#phrases' : ''; route(); });
    end.append(again, home);
    stage.replaceChildren(end); topBar.remove();
    motion.finish(end, end.querySelector('.score'), acc, '%');
    saveMeta();
  }

  next();
}

/* ---------- mixed test across all lessons (kind 'type': type the meaning; 'phrase': the phrase handout only;
   'phtype': type the meaning of phrases) ---------- */
const mixTitle = (typed, phr) => (typed ? (phr ? '片語看英文打中文' : '看英文打中文') : phr ? '片語混考' : '全部混考');
const mixKey = (typed, phr) => (typed ? (phr ? 'lastPhType' : 'lastType') : phr ? 'lastPhMix' : 'lastMix');
function mixView(kind) {
  const typed = kind === 'type' || kind === 'phtype', phr = kind === 'phrase' || kind === 'phtype';
  const title = mixTitle(typed, phr);
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', phr ? '‹ 片語講義' : '‹ 首頁'); back.href = phr ? '#phrases' : '#'; top.append(back, h('h2', null, title)); wrap.append(top);
  const ids = (cs) => cs.map((c) => c.id);
  const learnedIds = ids(wordCards().filter(isLearned)), phIds = ids(phraseCards()), phLearned = ids(phraseCards().filter(isLearned));
  const pools = { all: ids(wordCards()), learned: learnedIds, ph: phIds, phl: phLearned };
  const opt = phr ? { scope: phLearned.length >= 10 ? 'phl' : 'ph', n: 20 } : { scope: learnedIds.length >= 20 ? 'learned' : 'all', n: 20 };
  const c1 = h('section', 'card');
  c1.append(h('p', null, typed
    ? `只給英文${phr ? '片語' : '單字'}，你自己打出中文意思。意思相近就算對，可以用逗號打好幾個；系統判錯時可以按「我其實答對了」。每題只考一次。${phr ? '從片語講義隨機抽題；除了卡片上的中文，也收了意思相近的說法（App 自己整理的）。' : ''}`
    : phr ? '從片語講義隨機抽題，看片語選意思，每題只考一次。選項都是別的片語。'
      : '從全部單字隨機抽題，題型混合「看字選意思」與「例句填空」，每題只考一次。'));
  const choices = phr
    ? [['ph', `全部片語 ${phIds.length} 個`], ...(phLearned.length >= 10 ? [['phl', `學過的片語 ${phLearned.length}`]] : [])]
    : [['all', `全部 ${pools.all.length} 字`], ...(learnedIds.length >= 20 ? [['learned', `學過的 ${learnedIds.length} 字`]] : [])];
  const scopeNote = phr ? (phLearned.length < 10 ? '學過 10 個片語以上才能只考學過的' : null) : (learnedIds.length < 20 ? '學過 20 個字以上才能只考學過的' : null);
  c1.append(row('出題範圍', scopeNote, seg('出題範圍', opt.scope, choices, (v) => { opt.scope = v; })));
  c1.append(row('題數', null, seg('題數', opt.n, [[20, '20'], [50, '50'], [100, '100']], (v) => { opt.n = v; })));
  c1.append(h('p', 'small muted', `計分方式：學過的${phr ? '片語' : '字'}照常算進複習排程，答錯會提早再考；還沒學的答對，就當作你已經會了，不用再從頭學；答錯的之後照正常進度學。`));
  wrap.append(c1);
  wrap.append(tapLabel('btn primary big-start', typed ? '開始' : '開始混考', () => {
    sfx.unlock();
    const pool = pools[opt.scope].slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const all = S.cards.every((c) => S.states[c.id] && S.states[c.id].s);
    runSession({ due: [], fresh: [], sweep: [], test: pool.slice(0, opt.n), retention: all ? 0.95 : 0.9, ...(typed ? { kind: 'type' } : {}), ...(phr ? { tag: 'phrase' } : {}) }, 'test');
  }, { haptic: controlHaptic(S.settings.haptics) }));
  const last = S.meta[mixKey(typed, phr)];
  if (last) wrap.append(h('p', 'small muted', `上次：${new Date(last.at).toLocaleDateString('zh-TW')}，${last.n} 題答對 ${last.acc}%`));
  return wrap;
}

/* ---------- the phrase handout (統測片語總整理): its own daily practice, apart from the words ---------- */
const phraseQueue = () => buildQueue({ cards: phraseCards(), states: S.states, now: new Date(), settings: S.settings });
function phraseView() {
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '片語講義')); wrap.append(top);
  const q = phraseQueue();
  const left = q.due.length + q.sweep.length + q.fresh.length, done = answeredToday(true);
  voice.prefetch([...q.due.slice(0, 6), ...q.fresh.slice(0, 6)]);
  const c1 = h('section', 'card');
  c1.append(h('p', 'small muted', '統測片語總整理 160 項，重複的片語合併成一張卡。片語跟單字分開練：首頁的每日練習只有單字，片語的新卡和複習都在這裡。'));
  c1.append(h('div', 'counts', `<div class="count"><span>到期複習</span><span class="num">${q.due.length}</span></div>`
    + `<div class="count"><span>新片語</span><span class="num">${q.fresh.length}</span></div>`
    + (q.sweep.length ? `<div class="count"><span>考前總複習</span><span class="num">${q.sweep.length}</span></div>` : '')
    + `<div class="count"><span>今天已答</span><span class="num">${done}</span></div>`));
  if (left) c1.append(tapLabel('btn primary big-start', `開始（約 ${estimateMinutes(q)} 分鐘）`, () => { sfx.unlock(); runSession(q, 'phrase'); }, { haptic: controlHaptic(S.settings.haptics) }));
  else c1.append(h('p', null, S.settings.phrasePerDay ? '<b>今天的片語完成了。</b>明天再來。' : '<b>沒有到期的片語。</b>每天新片語設成 0，到「設定」可以打開。'));
  c1.append(tapLabel('btn ghost', '片語混考', () => { location.hash = '#phmix'; }, { haptic: controlHaptic(S.settings.haptics) }));
  c1.append(tapLabel('btn ghost', '看英文打中文', () => { location.hash = '#phtype'; }, { haptic: controlHaptic(S.settings.haptics) }));
  wrap.append(c1);
  const nExam = phraseCards().filter((c) => c.ex && c.ex.src !== '自編例句').length;
  const about = h('details', 'card ph-about');
  about.innerHTML = '<summary>卡片上的例句和拆解是怎麼來的</summary>'
    + `<p><b>例句</b>：標「統測真題」的 ${nExam} 句，照抄 100–115 年統測英文試題（技專校院入學測驗中心公布的試題與答案，填空已填入公告答案），並註明哪一年、第幾題（綜合測驗和閱讀測驗只寫大題）；其他標「自編例句」的是 App 自己寫的。中文翻譯都是 App 翻的。</p>`
    + '<p><b>拆解</b>：用每個字的字面意思和介副詞的方向串起來，幫助記住片語，<b>不是字源考證</b>。標「維基詞典記載」的那一行，才是字典寫的來源。</p>';
  wrap.append(about);
  const phs = phraseCards(), nPh = phs.length, phLearned = phraseLearnedCount();
  const phRemain = nPh - phLearned, per = S.settings.phrasePerDay;
  const phFinish = phRemain && per ? addDays(today(), Math.ceil(phRemain / per) - 1) : null;
  const c2 = h('section', 'card');
  c2.innerHTML = `<div class="top"><b>已學 <span class="num">${phLearned}</span> / <span class="num">${nPh}</span> 張</b></div>`
    + `<div class="progress"><i style="width:${(phLearned / Math.max(1, nPh)) * 100}%"></i></div>`
    + `<p class="small muted">${!phRemain ? '片語全部學完了。' : phFinish ? `照每天 ${per} 個新片語，預計 ${fmtDate(phFinish)} 學完。每天幾個可以到「設定」調整。` : '每天新片語設成 0，到「設定」可以打開。'}</p>`;
  for (const [k, name] of Object.entries(PH_SECTION)) {
    const cs = phs.filter((c) => c.ph === k), l = cs.filter(isLearned).length;
    c2.insertAdjacentHTML('beforeend', `<div class="list-row"><span>${name}</span><span class="num small">${l} / ${cs.length}</span></div>`);
  }
  wrap.append(c2);
  return wrap;
}

/* ---------- 60-second sprint (practice only, does not change the schedule) ---------- */
function runSprint() {
  S.inSession = true; keepAwake(true);
  const learned = S.cards.filter((c) => !c.ph && S.states[c.id] && S.states[c.id].s);   // words; phrases have their own page
  const weight = (c) => { const m = S.states[c.id].m || {}; const r = median(m.rts || []) ?? 3000; return r / 1000 + (m.miss || 0); };
  const pool = learned.map((c) => ({ c, w: weight(c) }));
  const pick = () => { const tot = pool.reduce((a, b) => a + b.w, 0); let x = Math.random() * tot; for (const p of pool) { x -= p.w; if (x <= 0) return p.c; } return pool[0].c; };
  let score = 0, combo = 0, last = -1;
  const misses = [];
  const endAt = Date.now() + SPRINT_MS;
  const wrap = h('div', 'session');
  const topBar = h('div', 's-top');
  const close = h('button', 'icon-btn', '✕'); close.setAttribute('aria-label', '結束挑戰');
  const bar = h('div', 's-bar', '<i style="transform:scaleX(1)"></i>');
  const sc = h('div', 'combo', '0');
  topBar.append(close, bar, sc);
  const stage = h('div', 'stage');
  wrap.append(topBar, stage); screen(wrap);
  let done = false, timerId = 0;
  close.addEventListener('click', () => end());
  const tick = () => { const left = endAt - Date.now(); bar.firstChild.style.transform = `scaleX(${Math.max(0, left / SPRINT_MS)})`; if (left <= 0) return end(); timerId = requestAnimationFrame(tick); };
  timerId = requestAnimationFrame(tick);

  function q() {
    if (done) return;
    let c = pick(); if (c.id === last && pool.length > 1) c = pick(); last = c.id;
    const opts = pickOptions(c, 'recog', { cards: S.cards, states: S.states, rng, sentences: S.sentences });
    stage.replaceChildren(h('div', 'prompt', `<span class="kind">快！</span>${faceHtml(c)}`));
    const area = h('div', 'opts'); stage.append(area);
    opts.forEach((o, i) => {
      const el = tapLabel('opt', `<span class="bub">${'ABCD'[i]}</span><span>${esc(o.label)}</span>`, () => {
        if (done) return;
        const ok = o.id === c.id;
        if (ok) { score++; combo++; if (combo >= 3) sfx.combo(combo); else sfx.correct(); el.classList.add('right'); motion.correct(stage, el); }
        else { combo = 0; sfx.wrong(); el.classList.add('wrong'); misses.push(c.id); motion.wrong(stage, area.querySelector(`.opt[data-id="${c.id}"]`)); }
        sc.textContent = String(score); motion.combo(sc);
        setTimeout(q, ok ? 180 : 650);
      }, { haptic: optionHaptic(S.settings.haptics, o.id === c.id) });
      el.dataset.id = o.id;
      area.append(el);
    });
    motion.choices([...area.children]);
  }
  function end() {
    if (done) return; done = true; cancelAnimationFrame(timerId); keepAwake(false); S.inSession = false;
    sfx.finish();
    const best = Math.max(S.meta.bestSprint || 0, score); const isBest = score > (S.meta.bestSprint || 0);
    S.meta.bestSprint = best; saveMeta();
    const e = h('div', 'end');
    e.innerHTML = `<p class="kind">60 秒速度挑戰</p><div class="score">0</div><p class="muted">${isBest ? '新紀錄！' : `最佳紀錄 ${best}`}</p>`;
    const uniq = [...new Set(misses)];
    if (uniq.length) e.append(h('div', 'card', `<b>答錯的字</b>${uniq.map((id) => `<div class="list-row"><span class="en">${headHtml(S.cards[id])}</span><span class="small">${esc(meaningLabel(S.cards[id]))}</span></div>`).join('')}`));
    const b = h('button', 'btn primary', '回首頁'); b.addEventListener('click', () => { location.hash = ''; route(); });
    e.append(b); stage.replaceChildren(e); topBar.remove();
    motion.finish(e, e.querySelector('.score'), score);
  }
  q();
}

/* ---------- group drill: one root or one family at a time, meaning only (practice only, does not change the schedule) ---------- */
const drillScope = () => (S.settings.drillScope === 'learned' ? isLearned : () => true);
function startDrill(only) {
  sfx.unlock();
  const make = () => buildDrill(S.cards, drillScope(), rng, { only });
  runDrill(make(), make);
}
const drillWords = (g) => g.cs.map((c) => (g.kind === 'root' ? rootMark(c.w, g.rt[0]) : esc(c.w))).join('・');
// a group's words, the ones whose meanings overlap side by side (they never count against each other)
function groupTable(b, missed) {
  const word = (c) => (b.kind === 'root' ? rootMark(c.w, b.rt[0]) : affixHtml(c.w, b.cs[0].w));
  const rowOf = (c) => `<div class="fam-row${missed && missed.has(c.id) ? ' miss' : ''}" data-fam="${c.id}"><span class="en">${word(c)}</span><span>${esc(zhLabel(c))}</span>${cardParts(c)}</div>`;
  const parts = meaningClusters(b.cs).map((cl) => (cl.length > 1 ? `<div class="same-mean"><div class="small muted">意思重疊（多半只差詞性），不會互相當錯誤選項</div>${cl.map(rowOf).join('')}</div>` : rowOf(cl[0])));
  return `<div class="family"><div class="small muted">點字可以聽發音${missed && missed.size ? '・紅色是這組答錯的' : ''}</div>${parts.join('')}</div>`;
}

function drillView() {
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '同字根・同家族練習')); wrap.append(top);
  const scope = S.settings.drillScope === 'learned' ? 'learned' : 'all';
  const { roots, fams } = drillGroups(S.cards, drillScope());
  const c1 = h('section', 'card');
  c1.append(h('p', null, '一次練一組長得像的字，只考意思：看中文選英文、看英文選中文，每個字都會考到，答錯的稍後再考一次。'));
  c1.append(h('p', 'small muted', '統測不考詞性，所以意思重疊、只差詞性的字（care 小心／careful 小心的）不會互相當錯誤選項。這個練習不會改變複習排程。'));
  c1.append(row('出題範圍', scope === 'all' ? '有沒學過的字時，先把整組看一遍再考' : '只用你已經學會的字', seg('出題範圍', scope, [['all', '整組'], ['learned', '只用學過的']], (v) => { S.settings.drillScope = v; saveSettings(); screen(drillView()); })));
  c1.append(h('div', 'counts', `<div class="count"><span>同字根組</span><span class="num">${roots.length}</span></div><div class="count"><span>同家族組</span><span class="num">${fams.length}</span></div>`));
  wrap.append(c1);
  if (!roots.length && !fams.length) {
    wrap.append(h('p', 'small muted', '還沒有可以練的組：同一組要學會至少 2 個意思不同的字。可以改成「整組」，或照每天的進度學新字。'));
    return wrap;
  }
  wrap.append(tapLabel('btn primary big-start', '隨機練幾組（約 20 題）', () => startDrill(null), { haptic: controlHaptic(S.settings.haptics) }));
  wrap.append(h('p', 'small muted', '提醒：長得像的字一起學容易互相干擾，所以每天學新字時會把它們隔開；這裡是刻意放在一起比較。練完反而更混的話，先回去照每天的進度。'));
  const c2 = h('section', 'card');
  c2.append(h('h3', null, '挑一組練'));
  const list = (title, groups) => {
    const d = h('details', 'groups');
    d.append(h('summary', null, `<span>${title}<span class="small muted">　${groups.length} 組</span></span>`));
    const l = h('div', 'list');
    groups.forEach((g) => {
      const r = tapLabel('list-row pick-group', `<span>${g.kind === 'root' ? `<span class="small muted"><b class="en">${esc(g.rt[0])}</b> ${esc(g.rt[1])}</span>　` : ''}<span class="en">${drillWords(g)}</span></span><span class="num small">${g.cs.length} 字 ›</span>`, () => startDrill(g), { haptic: controlHaptic(S.settings.haptics), once: false });
      l.append(r);
    });
    d.append(l);
    return d;
  };
  if (roots.length) c2.append(list('同字根', roots));
  if (fams.length) c2.append(list('同一家族', fams));
  wrap.append(c2);
  return wrap;
}

function runDrill(blocks, again) {
  S.inSession = true; keepAwake(true);
  let total = blocks.reduce((n, b) => n + b.qs.length, 0);
  let answered = 0, score = 0, combo = 0, bi = 0, qi = 0, done = false, studied = false;
  let blockMiss = new Set(), retried = new Set();
  const misses = [], rootMisses = [];
  const wrap = h('div', 'session');
  const topBar = h('div', 's-top');
  const close = h('button', 'icon-btn', '✕'); close.setAttribute('aria-label', '結束練習');
  const bar = h('div', 's-bar', '<i></i>');
  const cb = h('div', 'combo', '');
  topBar.append(close, bar, cb);
  const stage = h('div', 'stage');
  wrap.append(topBar, stage); screen(wrap);
  close.addEventListener('click', () => end());
  stage.addEventListener('click', (e) => {            // tap a word in a list: hear it
    const r = e.target.closest('[data-fam]');
    if (r) { const id = Number(r.dataset.fam); if (voice.has(id)) voice.playWord(id); }
  });
  const go = (fn) => { voice.stop(); fn(); };
  const head = (b) => (b.kind === 'root' ? `同字根 <b class="en">${esc(b.rt[0])}</b>` : '同一家族');
  const word = (b, c) => (b.kind === 'root' ? rootMark(c.w, b.rt[0]) : affixHtml(c.w, b.cs[0].w));
  const dockBtn = (label, fn) => { const d = h('div', 'dock'); d.append(tapLabel('btn primary', label, () => go(fn), { haptic: controlHaptic(S.settings.haptics) })); stage.append(d); };

  function startBlock() {
    const b = blocks[bi];
    qi = 0; blockMiss = new Set(); retried = new Set();
    studied = b.cs.some((c) => !isLearned(c));
    if (studied) study(); else ask();
  }
  // a group with words not learned yet: look at all of it first
  function study() {
    const b = blocks[bi];
    stage.replaceChildren();
    stage.append(h('div', 'prompt', `<span class="kind">${head(b)}・先看一遍</span>${b.kind === 'root' ? `<p>字根 <b class="en">${esc(b.rt[0])}</b> 是「${esc(b.rt[1])}」</p>` : ''}<p class="small muted">這組有還沒學過的字，先看過、聽過再考。</p>`));
    stage.append(h('div', null, groupTable(b)).firstChild);
    dockBtn('開始考這組', ask);
  }
  function ask() {
    if (done) return;
    const b = blocks[bi], q = b.qs[qi], card = S.cards[q.id];
    stage.replaceChildren();
    let prompt;
    if (q.type === 'root') prompt = `<span class="kind">${head(b)}</span><div class="word">${rootMark(card.w, b.rt[0])}</div><p>字根 <b class="en">${esc(b.rt[0])}</b> 是什麼意思？</p>`;
    else if (q.type === 'pick') prompt = `<span class="kind">${head(b)}・哪一個字是這個意思？</span><div class="mean">${esc(zhLabel(card))}</div>`;
    else prompt = `<span class="kind">${head(b)}・這個字是什麼意思？</span><div class="word">${word(b, card)}</div>`;
    stage.append(h('div', 'prompt', prompt));
    if (q.type === 'mean' && S.settings.speak === 'before' && voice.has(q.id)) voice.playWord(q.id);
    const area = h('div', 'opts'); stage.append(area);
    q.options.forEach((o, i) => {
      const right = q.type === 'root' ? o === q.answer : o === q.id;
      const label = q.type === 'root' ? esc(o) : q.type === 'pick' ? `<span class="en">${esc(S.cards[o].w)}</span>` : esc(zhLabel(S.cards[o]));
      const el = tapLabel('opt', `<span class="bub">${'ABCD'[i]}</span><span>${label}</span>`, () => answer(el, right, o), { haptic: optionHaptic(S.settings.haptics, right) });
      if (right) el.dataset.right = '1';
      area.append(el);
    });
    motion.choices([...area.children]);
    function answer(el, ok, o) {
      if (area.dataset.done) return;
      area.dataset.done = '1'; answered++;
      area.querySelectorAll('.opt').forEach((n) => n.classList.add(n.dataset.right ? 'right' : n === el ? 'wrong' : 'dim'));
      if (ok) { score++; combo++; if (combo >= 3) sfx.combo(combo); else sfx.correct(); motion.correct(stage, el); }
      else {
        combo = 0; sfx.wrong(); motion.wrong(stage, area.querySelector('.opt[data-right]'));
        if (q.type === 'root') rootMisses.push(b.rt);
        else {
          misses.push(q.id); blockMiss.add(q.id);
          if (!retried.has(q.id)) {                     // once more a few questions later, the other way round
            retried.add(q.id);
            b.qs.splice(Math.min(qi + 3, b.qs.length), 0, question(card, b, S.cards, rng, q.type === 'pick' ? 'mean' : 'pick'));
            total++;
          }
        }
      }
      motion.bar(bar.firstChild, answered / Math.max(1, total));
      cb.textContent = combo >= 2 ? `連對 ×${combo}` : ''; if (combo >= 2) motion.combo(cb);
      if (q.type !== 'root' && voice.has(q.id)) voice.playWord(q.id);
      const fb = h('div', `fb${ok ? '' : ' bad'}`);
      fb.append(h('div', 'fb-head', `<b>${ok ? '答對' : '答錯'}</b>${!ok && q.type !== 'root' ? '<span class="small">　等一下會再考一次</span>' : ''}`));
      if (q.type === 'root') fb.append(h('div', null, `字根 <b class="en">${esc(b.rt[0])}</b> 是「${esc(q.answer)}」<div><b class="en">${esc(card.w)}</b>　${esc(zhLabel(card))}${cardParts(card)}</div>`));
      else {
        fb.append(h('div', null, `<b class="en">${esc(card.w)}</b>　${esc(zhLabel(card))}${cardParts(card)}`));
        if (!ok) { const other = S.cards[o]; fb.append(h('div', 'small', `你選的 <b class="en">${esc(other.w)}</b> 是 ${esc(zhLabel(other))}${cardParts(other)}`)); }
      }
      stage.append(fb);
      dockBtn('下一題', nextQ);
    }
  }
  function nextQ() {
    qi++;
    if (qi < blocks[bi].qs.length) return ask();
    if (!studied || blockMiss.size) compare(); else nextBlock();
  }
  function nextBlock() { if (bi === blocks.length - 1) end(); else { bi++; startBlock(); } }
  // after a group: all its words side by side, the root or the affixes in bold, the missed ones marked
  function compare() {
    const b = blocks[bi];
    stage.replaceChildren();
    stage.append(h('div', 'prompt', `<span class="kind">${head(b)}・整組對照</span>${b.kind === 'root' ? `<p>字根 <b class="en">${esc(b.rt[0])}</b> 是「${esc(b.rt[1])}」</p>` : ''}`));
    stage.append(h('div', null, groupTable(b, blockMiss)).firstChild);
    dockBtn(bi === blocks.length - 1 ? '看結果' : '下一組', nextBlock);
  }
  function end() {
    if (done) return; done = true; voice.stop(); keepAwake(false); S.inSession = false;
    sfx.finish();
    const e = h('div', 'end');
    e.innerHTML = `<p class="kind">同字根・同家族練習</p><div class="score">0</div><p class="muted">${answered} 題答對 ${score} 題</p>`;
    const uniq = [...new Set(misses)];
    const roots = [...new Map(rootMisses.map((rt) => [rt.join('|'), rt])).values()];
    if (uniq.length || roots.length) {
      e.append(h('div', 'card', `<b>答錯的</b>${roots.map((rt) => `<div class="list-row"><span>字根 <b class="en">${esc(rt[0])}</b></span><span class="small">${esc(rt[1])}</span></div>`).join('')}${uniq.map((id) => `<div class="list-row"><span class="en">${esc(S.cards[id].w)}</span><span class="small">${esc(zhLabel(S.cards[id]))}</span></div>`).join('')}`));
    }
    const more = h('button', 'btn ghost', blocks.length === 1 ? '再練這組' : '再練一輪'); more.addEventListener('click', () => { sfx.unlock(); const nb = again(); runDrill(nb, again); });
    const b = h('button', 'btn primary', '回首頁'); b.addEventListener('click', () => { location.hash = ''; route(); });
    e.append(more, b); stage.replaceChildren(e); topBar.remove();
    motion.finish(e, e.querySelector('.score'), score);
  }
  if (!blocks.length) return end();
  startBlock();
}

/* ---------- words marked 不會 in a reading test ----------
   S.meta.unk = { cards: {card id: {at, t: test id, due0?}}, words: {base form: {z: 中文, w: form seen, at, t}} }.
   A list word already learned is moved up to today's reviews (its old due date is kept in due0 and put back if the mark is
   taken off before the word is asked); a list word not learned yet comes first among the new words (buildQueue prio);
   any other word only goes into 生字本, the list of marked words. */
const unkStore = () => (S.meta.unk = S.meta.unk || { cards: {}, words: {} });
const prioIds = () => Object.keys((S.meta.unk && S.meta.unk.cards) || {}).map(Number).filter((id) => S.cards[id] && !isLearnedId(id));
const unkCount = () => { const u = S.meta.unk; return u ? Object.keys(u.cards).length + Object.keys(u.words).length : 0; };
async function putStateSafe(id) { try { await store.putState(id, S.states[id]); } catch { /* storage full or blocked */ } }
/** Is this looked-up word (lookupWord) marked 不會 now? */
function isUnk(e) {
  const u = S.meta.unk;
  if (!u || !e) return false;
  return e.kind === 'card' ? !!u.cards[e.id] : e.kind === 'gloss' ? !!u.words[e.base] : false;
}
/** Mark or unmark a looked-up word. Returns what happened, for the message. */
function setUnknown(e, on, testId, form) {
  if (!e || e.kind === 'name') return null;
  const u = unkStore(), now = new Date().toISOString();
  let what = null;
  if (e.kind === 'card') {
    const id = e.id, st = S.states[id];
    if (on && !u.cards[id]) {
      const rec = { at: now, t: testId };
      if (st && st.s && new Date(st.s.due) > new Date()) { rec.due0 = st.s.due; st.s = { ...st.s, due: now }; putStateSafe(id); }
      u.cards[id] = rec;
      what = st && st.s ? 'review' : 'new';
    } else if (!on && u.cards[id]) {
      const rec = u.cards[id];
      if (rec.due0 && st && st.s && (!st.s.last_review || st.s.last_review < rec.at)) { st.s = { ...st.s, due: rec.due0 }; putStateSafe(id); }
      delete u.cards[id];
      what = 'off';
    }
  } else if (on) { u.words[e.base] = { z: e.zh, w: form || e.base, at: now, t: testId }; what = 'book'; }
  else if (u.words[e.base]) { delete u.words[e.base]; what = 'off'; }
  saveMeta();
  return what;
}
const UNK_MSG = { review: '已排進今天的複習', new: '已排到新字的最前面', book: '已加進生字本', off: '已取消「不會」' };

/** A small panel at the bottom with a tapped word's meaning and a 不會 button. */
function wordSheet(test, key, onChange) {
  document.querySelector('.wsheet')?.remove();
  const e = lookupWord(test, key, S.gloss);
  const sheet = h('div', 'wsheet');
  sheet.setAttribute('role', 'dialog');
  const close = h('button', 'icon-btn', '✕'); close.setAttribute('aria-label', '關閉');
  close.addEventListener('click', () => sheet.remove());
  let head = '', sub = '';
  if (!e) { head = esc(key); sub = '這個字沒有收到意思'; }
  else if (e.kind === 'name') { head = esc(key); sub = '人名、地名或專有名詞，不用背'; }
  else if (e.kind === 'card') {
    const c = S.cards[e.id];
    head = `<b class="en">${esc(c.w)}</b>${c.w.toLowerCase() !== key ? `<span class="small muted">　文中是 ${esc(key)}</span>` : ''}<div>${esc(meaningLabel(c))}</div>`;
    sub = isLearned(c) ? '單字表的字・你學過了' : '單字表的字・還沒學到';
    if (voice.has(e.id)) voice.playWord(e.id);
  } else {
    head = `<b class="en">${esc(e.base)}</b>${e.base !== key ? `<span class="small muted">　文中是 ${esc(key)}</span>` : ''}<div>${esc(e.zh)}</div>`;
    sub = e.basic ? '大考 1–2 級基本字・列的是常用意思，不一定是文中的用法' : '單字表外的字・這份測驗的生字表';
  }
  sheet.append(h('div', 'ws-head', `<div>${head}<div class="small muted">${sub}</div></div>`), close);
  if (e && e.kind !== 'name') {
    const b = h('button', 'btn small', isUnk(e) ? '取消「不會」' : '這個字不會');
    b.addEventListener('click', () => {
      const what = setUnknown(e, !isUnk(e), test.id, key);
      b.textContent = isUnk(e) ? '取消「不會」' : '這個字不會';
      if (what) toast(UNK_MSG[what]);
      if (onChange) onChange();
    });
    sheet.append(b);
  }
  document.body.append(sheet);
  return sheet;
}

/* ---------- 生字本: every word marked 不會 in a reading test ---------- */
function vocabView() {
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '生字本')); wrap.append(top);
  const u = unkStore();
  const from = (id) => { const k = S.reading.findIndex((t) => t.id === id); return k >= 0 ? `閱讀測驗第 ${k + 1} 份` : '閱讀測驗'; };
  const byNew = (a, b) => (a[1].at < b[1].at ? 1 : -1);
  const intro = h('section', 'card');
  intro.append(h('p', null, '你在閱讀成果測驗裡標成「不會」的字都在這裡。'));
  intro.append(h('p', 'small muted', '單字表裡的字會自動排進秒認的練習：還沒學的排在新字最前面，學過的排進今天的複習。其他的字不在單字表裡，沒有排程，自己來這裡看幾次。點一下單字表的字可以聽發音。'));
  wrap.append(intro);
  const rerender = () => screen(vocabView());
  const removeBtn = (onRemove) => {
    const b = h('button', 'btn ghost small', '移除');
    b.addEventListener('click', (ev) => { ev.stopPropagation(); onRemove(); sfx.tap(); rerender(); });
    return b;
  };
  const cards = Object.entries(u.cards).filter(([id]) => S.cards[id]).sort(byNew);
  if (cards.length) {
    const sec = h('section', 'card');
    sec.append(h('h3', null, `單字表的字 <span class="small muted num">${cards.length}</span>`));
    const list = h('div', 'list');
    for (const [sid, rec] of cards) {
      const id = Number(sid), c = S.cards[id], st = S.states[id];
      const practiced = st && st.s && st.s.last_review && st.s.last_review >= rec.at;
      const status = !isLearned(c) ? '<span class="pill mark">新字優先</span>' : practiced ? '<span class="pill ok">標了之後練過</span>' : '<span class="pill">今天複習</span>';
      const r = h('div', 'list-row vb tap', `<span><span class="en"><b>${esc(c.w)}</b></span>　<span class="small">${esc(meaningLabel(c))}</span><br><span class="small muted">${from(rec.t)}</span>　${status}</span>`);
      r.addEventListener('click', () => { if (voice.has(id)) voice.playWord(id); });
      r.append(removeBtn(() => setUnknown({ kind: 'card', id }, false)));
      list.append(r);
    }
    sec.append(list);
    wrap.append(sec);
  }
  const words = Object.entries(u.words).sort(byNew);
  if (words.length) {
    const sec = h('section', 'card');
    sec.append(h('h3', null, `其他的字 <span class="small muted num">${words.length}</span>`));
    sec.append(h('p', 'small muted', '大考 1–2 級基本字列的是常用意思，不一定是文中的用法；遇到看不懂的句子，回到那份測驗看上下文。'));
    const list = h('div', 'list');
    for (const [base, rec] of words) {
      const seen = rec.w && rec.w !== base ? `　文中是 ${esc(rec.w)}` : '';
      const r = h('div', 'list-row vb', `<span><span class="en"><b>${esc(base)}</b></span>　<span class="small">${esc(rec.z || '')}</span><br><span class="small muted">${from(rec.t)}${seen}</span></span>`);
      r.append(removeBtn(() => setUnknown({ kind: 'gloss', base, zh: rec.z }, false)));
      list.append(r);
    }
    sec.append(list);
    wrap.append(sec);
  }
  if (!cards.length && !words.length) wrap.append(h('section', 'card', '<p class="muted">生字本是空的。做閱讀成果測驗時，看不懂的字點一下就會收進來。</p>'));
  return wrap;
}

/* ---------- reading tests: 統測-style mock tests, opened by how much of each the learner can read (practice only, does not change the schedule) ---------- */
// a result counts only for the version of the test it was taken on (tests were rewritten: cloze became reading)
const readingRec = (t) => { const r = S.meta.reading && S.meta.reading[t.id]; return r && r.rev === t.rev ? r : null; };
const readingDone = (t) => !!readingRec(t);
const PART_NAME = { cloze: '綜合測驗', reading: '閱讀測驗' };
const testWords = (t) => t.cov.n;
const testMinutes = (t) => Math.round(testWords(t) / 100 + questions(t).length * 1.2);

function readingView() {
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '閱讀成果測驗')); wrap.append(top);
  const st = readingStatus(S.reading, isLearnedId);
  const c1 = h('section', 'card');
  c1.append(h('p', null, '照統測真題難度出的模擬閱讀測驗：篇長、句長、單字表外生字的比例都對齊 111–115 年統測和 111–114 年模考的閱讀測驗。你學的字夠讀這一份了就會解鎖，做完會列出你還不會的字。'));
  c1.append(h('p', 'small muted', '<span class="pill mark">模擬題・非官方</span>　每份 3 篇閱讀、共 9 題，題型照統測閱讀測驗：主旨、細節、推論、從上下文猜字義、代名詞指什麼、排序。文章和題目由 AI 撰寫，人物與情境是虛構的。不會改變複習排程。'));
  const why = h('details', 'groups');
  why.append(h('summary', null, '<span>難度怎麼對標、什麼時候解鎖</span>'));
  why.append(h('div', 'small', '<p><b>對標方式</b>　分析 30 篇真題閱讀文章（111–115 年統測、111–114 年第一次聯合模擬考的閱讀測驗）。每篇 72–349 字（中位數 242），每句中位數約 15 字。就算 1693 字全部學會，真題每篇你認得的字中位數約 95%（30 篇有 14 篇超過 95%），約三分之一的篇不到 92%，最難一篇約 84%。差的部分是單字表外的字：中位數約 3.8% 是大考 3–6 級的字，約 1.3% 連大考詞彙表都沒有。</p>'
    + '<p>這裡 17 份、51 篇照同樣的尺出：每篇認得比例中位數約 94%，約三分之一的篇不到 92%，最難一篇約 89%，中間程度比真題難一點。不過真題最難那幾篇（84–89%）比這裡任何一篇都難；這裡的文章也比較短（中位數約 175 字，真題 242 字），長篇閱讀的耐力要靠每份的第三篇練。</p>'
    + '<p><b>為什麼沒有綜合測驗</b>　統測第三大題綜合測驗是克漏字，考點大多是文法：111–115 年統測和 111–114 年模考共 82 題，照選項逐題分類，約八成在考時態、詞形變化、關係代名詞、介係詞或連接詞，115 年〈試題特色〉也寫第 21–24 題「兩題考文意，另外兩題則測驗考生的語法概念」。秒認練的是字義，所以這裡只出閱讀測驗，綜合測驗的文法要另外準備。</p>'
    + '<p><b>為什麼用大考詞彙表</b>　統測沒有公布官方字表：技高英語文課綱只說教材生字盡量選常用 3,500 字，沒有指定是哪一份。所以借用大考中心《高中英文參考詞彙表》（111 學年度起適用，6 級約 6000 詞）當尺，只用來分「1–2 級基本字」和「比較難的字」。真題和這裡的題目用同一把尺量，就算這把尺跟統測出題用的字不完全一樣，偏差也會兩邊一起偏，比較結果仍然成立。</p>'
    + '<p><b>解鎖</b>　大考 1–2 級的基本字（國中程度，包括單字表裡的 plan、through 這類字）、人名地名、文中括號附中文的字，算你會；單字表裡 3 級以上的字，要在秒認學過才算會。一份測驗裡你還沒學過的單字表字只剩全文 2% 以內就解鎖，這時你認得的字比例，接近「1693 字全學完去考真題」的程度。研究上認得 95% 的字是勉強讀懂的門檻、98% 才算讀得順（Laufer & Ravenhorst-Kalovski 2010），真題閱讀約一半不到 95%，分數偏低是正常的。</p>'
    + '<p><b>限制</b>　這裡只對齊了「字」的難度。題目問法、選項的迷惑程度、句子結構沒辦法用數字對齊，是照真題題型自己出的。詞形（went 算 go）和人名是程式自動判斷，可能有少量誤判；基本字是假設你會，不一定真的會。題目逐題檢查過只有一個正確答案，但仍可能有疏漏。正式考卷還有字彙題、對話題、綜合測驗和非選擇題，這裡沒有，分數不能直接換算成統測分數。</p>'));
  c1.append(why);
  wrap.append(c1);
  const c2 = h('section', 'card');
  c2.append(h('div', 'top', `<b>已學 <span class="num">${learnedCount()}</span> 字</b><span class="small muted">${st.open.length} / ${S.reading.length} 份已解鎖</span>`));
  const list = h('div', 'list');
  S.reading.forEach((t, k) => {
    const rec = readingRec(t);
    const nq = questions(t).length;
    const cv = coverage(t, isLearnedId);
    const label = `<span><b>第 ${k + 1} 份</b>　<span class="small muted">${esc(t.topics || '')}</span></span>`;
    if (!cv.ok) {
      list.append(h('div', 'list-row locked', `${label}<span class="small muted num">認得 ${covPct(cv.pct)}・到 ${covPct(cv.need, true)} 解鎖</span>`));
    } else {
      list.append(tapLabel('list-row pick-group', `${label}<span class="small num">${rec ? `最佳 ${rec.best}/${nq} ›` : '<span class="pill mark">開始</span>'}</span>`, () => runReading(t), { haptic: controlHaptic(S.settings.haptics), once: false }));
    }
  });
  c2.append(list);
  if (st.next) c2.append(h('p', 'small muted', `最接近解鎖的是第 ${S.reading.indexOf(st.next) + 1} 份：它用到的單字表字還有 ${st.nextCov.left} 個你沒學過。照每天的新字繼續學，會陸續解鎖。`));
  wrap.append(c2);
  return wrap;
}

function runReading(test) {
  S.inSession = true; keepAwake(true);
  const qs = questions(test);
  const orders = qs.map((q) => optionOrder(q));
  const picks = qs.map(() => null);
  const t0 = Date.now();
  let done = false;
  const wrap = h('div', 'session reading');
  const topBar = h('div', 's-top');
  const close = h('button', 'icon-btn', '✕'); close.setAttribute('aria-label', '離開測驗');
  const mid = h('div', 'small', '<span class="pill mark">模擬題・非官方</span>');
  const clk = h('div', 'num small muted', '0:00');
  topBar.append(close, mid, clk);
  const stage = h('div', 'stage');
  wrap.append(topBar, stage); screen(wrap);
  const timer = setInterval(() => { clk.textContent = clock((Date.now() - t0) / 1000); }, 1000);
  const leave = () => { clearInterval(timer); S.inSession = false; keepAwake(false); voice.stop(); location.hash = '#reading'; route(); };
  close.addEventListener('click', () => {
    if (!done && picks.some((x) => x != null) && !confirm('離開的話，這次的作答不會留下。確定離開？')) return;
    leave();
  });

  const k = S.reading.indexOf(test) + 1;
  stage.append(h('div', 'prompt', `<span class="kind">閱讀成果測驗・第 ${k} 份</span><p class="small muted">共 ${qs.length} 題、約 ${testWords(test)} 字，建議 ${testMinutes(test)} 分鐘內做完。不懂的字先猜，做完會有解析和生字表。</p>`
    + '<p class="small r-tip">看不懂的字<b>點一下</b>標成「不會」（變黃色），再點一次取消。文章和題目的每個字都能點；交卷後會列出這些字的意思，單字表的字會排進複習。作答時不顯示意思，跟正式考試一樣。</p>'));
  // words the learner does not know, by form (lx key): kept only if the test is handed in
  const unk = new Set();
  const tap = (x) => markText(x, { tap: true, unk });
  stage.addEventListener('click', (ev) => {
    if (done) return;
    const w = ev.target.closest('.tw');
    if (!w) return;
    const key = w.dataset.w, on = !unk.has(key);
    if (on) unk.add(key); else unk.delete(key);
    stage.querySelectorAll('.tw').forEach((n) => { if (n.dataset.w === key) n.classList.toggle('unk', on); });
    sfx.tap();
    showCount();
    if (on && !S.meta.tipUnk) { S.meta.tipUnk = true; saveMeta(); toast('標成不會了，交卷後會列出意思'); }
  });
  const optEls = [];
  test.parts.forEach((part, pi) => {
    const sec = h('section', 'r-part');
    const first = qs.find((q) => q.pi === pi).n, last = first + part.qs.length - 1;
    sec.append(h('h3', null, `${PART_NAME[part.kind]}<span class="small muted">　第 ${first}–${last} 題</span>`));
    if (part.lead) sec.append(h('p', 'small muted', esc(part.lead)));
    sec.append(h('div', 'r-passage en', part.body.map((b) => blockHtml(b, tap)).join('')));
    qs.filter((q) => q.pi === pi).forEach((q) => {
      const box = h('div', 'r-q');
      box.append(h('div', 'r-stem en', `<span class="num">${q.n}.</span> ${q.q ? tap(q.q) : '<span class="muted">選出最適合填入空格的答案</span>'}`));
      const opts = h('div', 'opts');
      optEls[q.n - 1] = orders[q.n - 1].map((oi, j) => {
        const el = tapLabel(`opt${part.kind === 'cloze' ? ' en-opt' : ' en'}`, `<span class="bub">${'ABCD'[j]}</span><span>${markText(q.opts[oi])}</span>`, () => {
          if (done) return;
          picks[q.n - 1] = oi; sfx.tap();
          optEls[q.n - 1].forEach((e) => e.classList.toggle('sel', e === el));
          showCount();
        }, { haptic: controlHaptic(S.settings.haptics), once: false });
        opts.append(el);
        return el;
      });
      box.append(opts);
      sec.append(box);
    });
    stage.append(sec);
  });
  const dock = h('div', 'dock');
  const count = h('div', 'small muted r-count', `已作答 0 / ${qs.length}`);
  function showCount() { count.textContent = `已作答 ${picks.filter((x) => x != null).length} / ${qs.length}${unk.size ? `・標了 ${unk.size} 個不會的字` : ''}`; }
  dock.append(count, tapLabel('btn primary', '交卷', () => {
    if (done) return;
    const left = picks.filter((x) => x == null).length;
    if (left && !confirm(`還有 ${left} 題沒作答，確定交卷？`)) return;
    done = true; clearInterval(timer);
    result();
  }, { haptic: controlHaptic(S.settings.haptics), once: false }));
  stage.append(dock);

  function result() {
    const sec = Math.round((Date.now() - t0) / 1000);
    const sc = scoreTest(test, picks);
    const prev = readingRec(test);
    S.meta.reading = S.meta.reading || {};
    S.meta.reading[test.id] = { rev: test.rev, best: Math.max(sc.right, prev ? prev.best : 0), last: sc.right, n: (prev ? prev.n : 0) + 1, sec, at: new Date().toISOString() };
    saveMeta();
    keepAwake(false); S.inSession = false;
    sfx.finish();
    const isL = (id) => isLearned(S.cards[id]);
    const used = wordsUsed(test, isL);
    // the words marked during the test now count: list words go into practice, the others into 生字本
    const marked = [...unk].map((key) => ({ key, e: lookupWord(test, key, S.gloss) }));
    for (const { key, e } of marked) setUnknown(e, true, test.id, key);
    const unkKeys = () => new Set(Object.keys(test.lx || {}).filter((key) => isUnk(lookupWord(test, key, S.gloss))));
    const mt = (x, blank) => markText(x, { marks: test.marks, isLearnedId: isL, blank, tap: true, unk: shownUnk });
    let shownUnk = unkKeys();
    stage.replaceChildren();
    const e = h('div', 'end');
    e.innerHTML = `<p class="kind">閱讀成果測驗・第 ${k} 份</p><div class="score">0</div><p class="muted">${sc.total} 題答對 ${sc.right} 題・用時 ${clock(sec)}${prev ? `・上次 ${prev.last}/${sc.total}` : ''}</p>`;
    const cv = coverage(test, isL);
    e.append(h('div', 'card', `<p>這份文章你認得 <b class="num">${covPct(cv.pct)}</b> 的字（1693 字全學完是 <span class="num">${covPct(cv.ceil)}</span>，真題閱讀每篇中位數約 95%）。</p>`
      + `<p>用到單字表裡 <b class="num">${used.ids.length}</b> 個字，其中 <b class="num">${used.learned.length}</b> 個是你在秒認學過的。</p><p class="small muted">現在每個字都能點，會顯示意思，也可以再標成「不會」或取消。畫綠色底線的是學過的字，黃色是標成不會的字。生字表在最下面。</p>`));
    stage.append(e);
    test.parts.forEach((part, pi) => {
      const box = h('section', 'r-part');
      const pq = qs.filter((q) => q.pi === pi);
      box.append(h('h3', null, PART_NAME[part.kind]));
      const fill = (n) => { const q = qs[n - 1]; return `<span class="blank ${picks[n - 1] === q.ans ? 'ok' : 'bad'}">${n}　${esc(q.opts[q.ans])}</span>`; };
      box.append(h('div', 'r-passage en', part.body.map((b) => blockHtml(b, (x) => mt(x, fill))).join('')));
      pq.forEach((q) => {
        const qb = h('div', 'r-q');
        const ok = picks[q.n - 1] === q.ans;
        qb.append(h('div', 'r-stem en', `<span class="num">${q.n}.</span> ${q.q ? mt(q.q) : ''} <span class="pill ${ok ? 'ok' : 'mark'}">${ok ? '答對' : picks[q.n - 1] == null ? '沒作答' : '答錯'}</span>`));
        const opts = h('div', 'opts');
        orders[q.n - 1].forEach((oi, j) => {
          const cls = oi === q.ans ? ' right' : oi === picks[q.n - 1] ? ' wrong' : ' dim';
          opts.append(h('div', `opt r-opt${part.kind === 'cloze' ? ' en-opt' : ' en'}${cls}`, `<span class="bub">${'ABCD'[j]}</span><span>${mt(q.opts[oi])}</span>`));
        });
        qb.append(opts, h('p', 'why small', `<b>解析</b>　${esc(q.why)}`));
        box.append(qb);
      });
      stage.append(box);
    });
    // after the test every word can be tapped: its meaning, and 不會 on or off
    const refresh = () => {
      shownUnk = unkKeys();
      stage.querySelectorAll('.tw').forEach((n) => n.classList.toggle('unk', shownUnk.has(n.dataset.w)));
      stage.querySelectorAll('.tw-row.mk').forEach((n) => n.classList.toggle('off', !shownUnk.has(n.dataset.w)));
    };
    stage.addEventListener('click', (ev) => {
      const r = ev.target.closest('.lw-row');
      if (r) {
        const id = Number(r.dataset.id), c = S.cards[id];
        toast(`${c.w}　${meaningLabel(c)}`, 3000);
        if (voice.has(id)) voice.playWord(id);
        return;
      }
      const w = ev.target.closest('.tw, .tw-row');
      if (w) wordSheet(test, w.dataset.w, refresh);
    });
    const gl = h('section', 'card r-gloss');
    gl.append(h('h3', null, '這份你還不會的字'));
    const mine = marked.filter((x) => x.e);
    if (mine.length) {
      gl.append(h('p', 'small muted', `你作答時標成「不會」的 ${mine.length} 個字（點一下看意思，也可以取消；全部收在首頁的「生字本」）`));
      const box = h('div', 'list');
      mine.forEach(({ key, e }) => {
        let label = '', note = '';
        if (e.kind === 'card') { const c = S.cards[e.id]; label = c.w; note = `${esc(meaningLabel(c))}　<span class="muted">${isLearned(c) ? '已排進今天的複習' : '新字優先'}</span>`; }
        else if (e.kind === 'gloss') { label = e.base; note = `${esc(e.zh)}　<span class="muted">已加進生字本</span>`; }
        else { label = key; note = '<span class="muted">人名、地名或專有名詞</span>'; }
        const r = h('div', `list-row tw-row${e.kind === 'name' ? '' : ' mk'}`, `<span class="en">${esc(label)}</span><span class="small">${note}</span>`);
        r.dataset.w = key;
        box.append(r);
      });
      gl.append(box);
    }
    if (used.todo.length) {
      gl.append(h('p', 'small muted', '單字表裡還沒學的（之後會在每日新字出現，點一下聽發音）'));
      const box = h('div', 'list');
      used.todo.forEach((id) => { const c = S.cards[id]; const r = h('div', 'list-row lw-row', `<span class="en">${esc(c.w)}</span><span class="small">${esc(meaningLabel(c))}</span>`); r.dataset.id = id; box.append(r); });
      gl.append(box);
    }
    if (test.hard.length) {
      gl.append(h('p', 'small muted', '單字表外的字（真題也會出現這種字，考試時靠上下文猜）'));
      gl.append(h('div', 'list', test.hard.map(([w, zh]) => `<div class="list-row"><span class="en">${esc(w)}</span><span class="small">${esc(zh)}</span></div>`).join('')));
    }
    stage.append(gl);
    const d2 = h('div', 'end-actions');
    const again = h('button', 'btn ghost', '再做一次'); again.addEventListener('click', () => { sfx.unlock(); runReading(test); });
    const b = h('button', 'btn primary', '回測驗列表'); b.addEventListener('click', leave);
    d2.append(again, b);
    stage.append(d2);
    window.scrollTo(0, 0);
    motion.finish(e, e.querySelector('.score'), sc.right);
  }
}

/* ---------- settings ---------- */
function seg(name, value, choices, onPick) {
  const s = h('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', name);
  for (const [v, label] of choices) {
    const b = h('button', null, label); b.type = 'button'; b.setAttribute('aria-pressed', String(v === value));
    b.addEventListener('click', () => { s.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); onPick(v); });
    s.append(b);
  }
  return s;
}
function row(title, hint, control) {
  const r = h('div', 'set-row');
  r.append(h('div', null, `<div>${title}</div>${hint ? `<div class="small muted">${hint}</div>` : ''}`), control);
  return r;
}
function settingsView() {
  const st = S.settings;
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '設定')); wrap.append(top);
  const c1 = h('section', 'card');
  const step = h('div', 'stepper');
  const out = h('output', null, String(st.newPerDay));
  const minus = h('button', null, '−'), plus = h('button', null, '＋');
  minus.setAttribute('aria-label', '減少'); plus.setAttribute('aria-label', '增加');
  const setN = (n) => { st.newPerDay = Math.max(5, Math.min(60, n)); out.textContent = st.newPerDay; saveSettings(); };
  minus.addEventListener('click', () => setN(st.newPerDay - 5)); plus.addEventListener('click', () => setN(st.newPerDay + 5));
  step.append(minus, out, plus);
  c1.append(row('每天新字數', '25 個約 2/10 學完；複習太多時會自動少給新字', step));
  if (phraseCards().length) {
    const pstep = h('div', 'stepper');
    const pout = h('output', null, String(st.phrasePerDay));
    const pm = h('button', null, '−'), pp = h('button', null, '＋');
    pm.setAttribute('aria-label', '減少新片語'); pp.setAttribute('aria-label', '增加新片語');
    const setP = (n) => { st.phrasePerDay = Math.max(0, Math.min(20, n)); pout.textContent = st.phrasePerDay; saveSettings(); };
    pm.addEventListener('click', () => setP(st.phrasePerDay - 1)); pp.addEventListener('click', () => setP(st.phrasePerDay + 1));
    pstep.append(pm, pout, pp);
    c1.append(row('每天新片語數', `片語講義共 ${phraseCards().length} 張卡，在首頁「片語講義」裡練，跟單字分開；5 個約 2 個月學完，設成 0 就暫停`, pstep));
  }
  c1.append(row('作答方式', '先想再選：先在心裡說出意思再看選項', seg('作答方式', st.mode, [['think', '先想再選'], ['direct', '直接選']], (v) => { st.mode = v; saveSettings(); })));
  c1.append(row('答對自動下一題', '1 秒後自動跳；答錯一定停下來看', (() => { const i = h('input', 'switch-input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.checked = st.autoNext; i.addEventListener('change', () => { st.autoNext = i.checked; saveSettings(); }); return i; })()));
  wrap.append(c1);

  const c2 = h('section', 'card');
  c2.append(row('震動', 'iPhone 網頁只能在手指點下時「喀」一下', seg('震動', st.haptics, [['all', '全部'], ['wrong', '只在答錯'], ['off', '關']], (v) => { st.haptics = v; saveSettings(); })));
  const vol = h('input'); vol.type = 'range'; vol.min = 0; vol.max = 100; vol.value = Math.round(st.volume * 100); vol.setAttribute('aria-label', '音效音量');
  vol.addEventListener('change', () => { st.volume = vol.value / 100; saveSettings(); sfx.correct(); });
  c2.append(row('音效音量', null, vol));
  c2.append(row('靜音鍵下也出聲', '關：跟著手機側邊靜音鍵', (() => { const i = h('input', 'switch-input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.checked = st.playback; i.addEventListener('change', () => { st.playback = i.checked; saveSettings(); }); return i; })()));
  c2.append(row('自動播放發音', '新字和答錯時，唸完單字會接著唸例句；隨時點空白處可以重聽', seg('自動播放發音', st.speak, [['after', '答完後'], ['before', '出題時'], ['off', '不唸']], (v) => { st.speak = v; saveSettings(); })));
  wrap.append(c2);

  const c3 = h('section', 'card');
  const date = h('input'); date.type = 'date'; date.value = st.examDate; date.setAttribute('aria-label', '考試日期');
  date.addEventListener('change', () => { if (date.value) { st.examDate = date.value; saveSettings(); } });
  c3.append(row('考試日期', '考前 14 天會自動排「考前總複習」', date));
  c3.append(row('開場動畫', '打開 App 時單字炸開的動畫，點一下可跳過', (() => { const i = h('input', 'switch-input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.checked = st.intro !== false; i.addEventListener('change', () => { st.intro = i.checked; saveSettings(); try { localStorage.setItem('miaoren-intro', JSON.stringify(i.checked)); } catch { /* ignore */ } }); return i; })()));
  wrap.append(c3);

  const c4 = h('section', 'card');
  c4.append(h('p', 'small muted', '重設會刪掉這支手機上的全部學習紀錄。建議先到「備份」匯出一份。'));
  const reset = h('button', 'btn ghost', '重設全部進度');
  reset.addEventListener('click', () => {
    if (reset.dataset.armed) {
      (async () => { await store.importBackup(JSON.stringify({ app: 'miaoren', v: 1, settings: S.settings, meta: {}, states: {}, log: [] })); S.states = {}; S.meta = { rt: { recog: [], context: [], cloze: [] } }; toast('已重設'); location.hash = ''; route(); })();
    } else { reset.dataset.armed = '1'; reset.textContent = '確定要刪掉？再按一次'; reset.classList.add('mark'); }
  });
  c4.append(reset);
  wrap.append(c4);
  const nPh = phraseCards().length;
  wrap.append(h('p', 'small muted', `秒認 · ${S.cards.length - nPh} 張單字卡（原卡 1725 筆，重複字已合併）${nPh ? `＋ ${nPh} 張片語卡（片語講義 160 項、305 列，重複的片語已合併）` : ''} · ${S.persisted ? '已申請長期保存' : '未取得長期保存'}`));
  return wrap;
}

/* ---------- stats ---------- */
function statsView() {
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '統計')); wrap.append(top);
  const learned = S.cards.filter((c) => S.states[c.id] && S.states[c.id].s);
  const c1 = h('section', 'card');
  c1.innerHTML = `<div class="stats3"><div><b>${learned.length}</b><span class="small">已學</span></div><div><b>${streak()}</b><span class="small">連續天數</span></div><div><b>${S.meta.bestSprint || 0}</b><span class="small">60 秒最佳</span></div></div>`;
  wrap.append(c1);

  const c2 = h('section', 'card'); c2.append(h('h3', null, '未來 7 天要複習的字數'));
  const fc = h('div', 'forecast');
  const counts = Array.from({ length: 7 }, (_, i) => { const k = addDays(today(), i); return learned.filter((c) => { const dk = dayKey(new Date(S.states[c.id].s.due)); return i === 0 ? dk <= k : dk === k; }).length; });
  const mx = Math.max(1, ...counts);
  counts.forEach((n, i) => { const k = addDays(today(), i); fc.append(h('div', null, `<span class="num">${n}</span><i style="height:${(n / mx) * 80}%"></i><span>${i ? fmtDate(k) : '今天'}</span>`)); });
  c2.append(fc); wrap.append(c2);

  const slow = learned.map((c) => ({ c, r: median((S.states[c.id].m || {}).rts || []) })).filter((x) => x.r).sort((a, b) => b.r - a.r).slice(0, 20);
  const miss = learned.map((c) => ({ c, n: (S.states[c.id].m || {}).miss || 0 })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 20);
  const list = (title, arr, val) => { const s = h('section', 'card'); s.append(h('h3', null, title)); const l = h('div', 'list'); if (!arr.length) l.append(h('p', 'small muted', '還沒有資料')); arr.forEach((x) => l.append(h('div', 'list-row', `<span><b class="en">${headHtml(x.c)}</b> <span class="small muted">${esc(meaningLabel(x.c))}</span></span><span class="num small">${val(x)}</span>`))); s.append(l); return s; };
  wrap.append(list('反應最慢的 20 個字', slow, (x) => `${(x.r / 1000).toFixed(1)} 秒`));
  wrap.append(list('最常答錯的 20 個字', miss, (x) => `${x.n} 次`));

  const flags = (S.meta.flags || []).map((id) => S.cards[id]).filter(Boolean);
  const cf = h('section', 'card'); cf.append(h('h3', null, '你標記「怪怪的」卡片'));
  if (!flags.length) cf.append(h('p', 'small muted', '還沒有。作答後覺得發音、例句或中文怪怪的，按「這張卡怪怪的」。'));
  else {
    const l = h('div', 'list');
    flags.forEach((c) => l.append(h('div', 'list-row', `<span><b class="en">${headHtml(c)}</b> <span class="small muted">${esc(meaningLabel(c))}</span></span>`)));
    cf.append(l);
    const cp = h('button', 'btn ghost small', '複製清單');
    cp.addEventListener('click', () => {
      const text = '秒認回報：' + flags.map((c) => c.w).join(', ');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('已複製，貼給 Claude 就好'), () => toast(text, 5000));
      else toast(text, 5000);
    });
    cf.append(cp);
  }
  wrap.append(cf);

  // progress by the patterns new words are chosen by, not by textbook lesson
  const c5 = h('section', 'card'); c5.append(h('h3', null, '分類進度'));
  c5.append(h('p', 'small muted', '新字照單字的規律出，不照課數：同一家族的字一起學；同字根的字至少隔 3 天學、同一類的字一天最多學一個，免得搞混。點開看每一組，粗體是學過的字。'));
  const words = (cs, mark) => cs.map((c) => (isLearned(c) ? `<b class="en">${mark ? mark(c) : esc(c.w)}</b>` : `<span class="en muted">${esc(c.w)}</span>`)).join('・');
  const dg = drillGroups(S.cards, () => true);
  const drillable = new Map([...dg.roots, ...dg.fams].map((g) => [g.key, g]));
  const block = (title, note, groups, mark, keyOf) => {
    const all = [...new Set(groups.flatMap((g) => g.cs))], l = all.filter(isLearned).length;
    const d = h('details', 'groups');
    d.append(h('summary', null, `<span>${title}<span class="small muted">　${groups.length} 組</span></span><span class="num small">${l}/${all.length}</span>`));
    d.append(h('p', 'small muted', note));
    const list = h('div', 'list');
    groups.forEach((g) => {
      const r = h('div', 'list-row', `<span>${g.label ? `<span class="small muted">${g.label}</span>　` : ''}${words(g.cs, mark)}</span><span class="num small">${g.cs.filter(isLearned).length}/${g.cs.length}</span>`);
      const dk = keyOf && drillable.get(keyOf(g));      // practise this group alone (by meaning)
      if (dk) { r.classList.add('has-go'); r.append(tapLabel('btn ghost small drill-go', '練', () => startDrill(dk), { haptic: controlHaptic(S.settings.haptics) })); }
      list.append(r);
    });
    d.append(list);
    return d;
  };
  const pg = patternGroups(wordCards());
  c5.append(block('同一家族', '同一個字加上字首字尾變出來的（succeed、success），記住一個，其他的容易聯想，所以一起學。有「練」的組可以直接練意思。', pg.fams, null, (g) => 'f:' + g.cs[0].g));
  c5.append(block('同字根', '字根相同、字首不同（export、import），長得像容易混，所以至少隔 3 天學；學新字時會列出你學過的同字根字。只列查證過真的同源、而且看得出字根的字。', pg.roots, (c) => rootMark(c.w, c.rt[0]), (g) => 'r:' + g.cs[0].rt.join('|')));
  c5.append(block('同一類', '同一類的字（各種情緒、職業）一起學容易互相干擾，所以一天最多學一個。', pg.cats));
  const other = pg.other;
  c5.append(h('p', 'small muted', `另外 ${other} 個字找不到可靠的規律，打散出現。`));
  wrap.append(c5);
  const phs = phraseCards();
  if (phs.length) {
    const c6 = h('section', 'card'); c6.append(h('h3', null, '片語進度'));
    c6.append(h('p', 'small muted', '片語講義（統測片語總整理）160 項，重複的片語合併成一張卡。新片語三段混著出，易混淆片語同一個動詞一天最多出一個；選項只會是別的片語，易混淆片語優先拿同一個動詞的片語當選項。點開看每一段，粗體是學過的。'));
    for (const [k, name] of Object.entries(PH_SECTION)) {
      const cs = phs.filter((c) => c.ph === k), l = cs.filter(isLearned).length;
      const d = h('details', 'groups');
      d.append(h('summary', null, `<span>${name}</span><span class="num small">${l}/${cs.length}</span>`));
      const list = h('div', 'list');
      cs.forEach((c) => list.append(h('div', 'list-row', `<span>${isLearned(c) ? `<b class="en">${headHtml(c)}</b>` : `<span class="en muted">${headHtml(c)}</span>`}</span><span class="small">${esc(meaningLabel(c))}</span>`)));
      d.append(list); c6.append(d);
    }
    wrap.append(c6);
  }
  return wrap;
}

/* ---------- backup ---------- */
function backupView() {
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, '備份')); wrap.append(top);
  const c1 = h('section', 'card');
  c1.append(h('p', null, '進度只存在這支手機。每週匯出一次備份檔，存到「檔案」或傳到雲端，換手機或資料被清掉時可以救回來。'));
  if (S.meta.lastBackup) c1.append(h('p', 'small muted', `上次備份：${new Date(S.meta.lastBackup).toLocaleString('zh-TW')}`));
  const ex = h('button', 'btn primary', '匯出備份檔');
  ex.addEventListener('click', async () => {
    const text = await store.exportBackup();
    const name = `秒認備份-${today().replaceAll('-', '')}.json`;
    const file = new File([text], name, { type: 'application/json' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); }
      else { const a = h('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove(); }
      S.meta.lastBackup = new Date().toISOString(); saveMeta(); toast('已匯出');
    } catch (e) { if (e && e.name !== 'AbortError') toast('匯出失敗，請再試一次'); }
  });
  c1.append(ex); wrap.append(c1);

  const c2 = h('section', 'card');
  c2.append(h('p', null, '匯入會用備份檔<b>取代</b>這支手機目前的進度。'));
  const f = h('input'); f.type = 'file'; f.accept = 'application/json,.json'; f.id = 'imp';
  const lab = h('label', 'btn ghost', '選擇備份檔匯入'); lab.htmlFor = 'imp'; f.hidden = true;
  f.addEventListener('change', async () => {
    const file = f.files[0]; if (!file) return;
    try {
      const n = await store.importBackup(await file.text());
      S.states = await store.getStates(); S.settings = { ...DEFAULTS, ...(await store.getSettings()) };
      S.meta = (await store.getKV('meta')) || {}; S.meta.rt = S.meta.rt || { recog: [], context: [], cloze: [] };
      if (!S.meta.rt.type) S.meta.rt.type = [];
      if (!S.meta.rtWhole) { S.meta.rt.recog = []; S.meta.rtWhole = true; }
      applySettings(); toast(`已匯入 ${n} 個字的進度`); location.hash = ''; route();
    } catch (e) { toast(e.message || '匯入失敗'); }
  });
  c2.append(lab, f); wrap.append(c2);

  const c3 = h('section', 'card');
  const files = [...new Set(Object.values(S.audioMap || {}).flatMap((e) => Object.values(e)))];
  c3.append(h('p', null, `發音檔平常是第一次播放時才下載。想在沒有網路的地方也能聽，可以先全部下載（共 ${files.length} 個檔，約 ${Math.round(files.length * 13 / 1024)} MB，建議連 Wi-Fi）。`));
  const dl = h('button', 'btn ghost', S.meta.audioReady ? '重新下載全部發音' : '下載全部發音');
  dl.addEventListener('click', async () => {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) { toast('請從主畫面圖示打開後再試'); return; }
    dl.setAttribute('aria-disabled', 'true');
    let done = 0, failed = 0, i = 0;
    const worker = async () => { while (i < files.length) { const f = files[i++]; try { const r = await fetch(f); if (!r.ok) failed++; } catch { failed++; } done++; if (done % 20 === 0 || done === files.length) dl.textContent = `下載中… ${done} / ${files.length}`; } };
    await Promise.all(Array.from({ length: 6 }, worker));
    dl.removeAttribute('aria-disabled');
    if (failed) { dl.textContent = '有部分沒下載成功，再按一次'; toast(`${failed} 個檔案下載失敗`); }
    else { dl.textContent = '已全部下載'; S.meta.audioReady = true; saveMeta(); toast('發音已全部存到手機'); }
  });
  c3.append(dl); wrap.append(c3);
  return wrap;
}

// Unlock sound inside the user's own tap (iOS only allows audio to start from a gesture).
for (const ev of ['touchend', 'click']) document.addEventListener(ev, () => { sfx.unlock(); voice.unlock(); }, { capture: true, passive: true });

boot().catch((e) => { console.error(e); screen(errorView('發生錯誤：' + (e && e.message ? e.message : e))); });
