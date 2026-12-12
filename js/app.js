import { createStore } from './store.js?v=mxk6g2tw';
import { decryptBundle } from './crypto.js?v=mxk6g2tw';
import { buildQueue, estimateMinutes } from './queue.js?v=mxk6g2tw';
import { createSession } from './session.js?v=mxk6g2tw';
import { dayKey, daysBetween, addDays } from './day.js?v=mxk6g2tw';
import { sfx } from './sfx.js?v=mxk6g2tw';
import { voice } from './audio.js?v=mxk6g2tw';
import { tapLabel, optionHaptic, controlHaptic } from './haptics.js?v=mxk6g2tw';
import { meaningLabel, pickOptions } from './options.js?v=mxk6g2tw';
import { speedLabel, median, DEFAULT_MEDIAN } from './grade.js?v=mxk6g2tw';
import { motion } from './motion.js?v=mxk6g2tw';
import { playIntro } from './intro.js?v=mxk6g2tw';
import { variants, sentKey } from './sent.js?v=mxk6g2tw';
import { judgeTyped } from './typed.js?v=mxk6g2tw';
import { rootIndex, rootHtml, rootMark, patternGroups, drillGroups, buildDrill, question, zhLabel, meaningClusters } from './groups.js?v=mxk6g2tw';
import { readingStatus, coverage, pct as covPct, optionOrder, questions, scoreTest, wordsUsed, markText, blockHtml, clock } from './reading.js?v=mxk6g2tw';

const DEFAULTS = { newPerDay: 25, examDate: '2027-04-24', mode: 'think', haptics: 'all', volume: 1, playback: false, speak: 'after', autoNext: true, intro: true, drillScope: 'all' };
const BUNDLE_URL = 'data/bundle.bin';
const SPRINT_MS = 60000;

const root = document.getElementById('app');
const store = createStore();
const S = { settings: { ...DEFAULTS }, cards: [], sentences: {}, states: {}, meta: {}, persistent: true, standalone: false };

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
function screen(...nodes) { root.replaceChildren(...nodes); window.scrollTo(0, 0); }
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
function etyHtml(card) {
  const e = card.ety;
  if (!e) return '';
  const head = e.k === '拆' ? '詞根拆解' : e.k === '單' ? '詞根：無可靠詞根拆解' : '詞根：來源不明';
  // the parts of the English spelling in bold: <b>ex</b>（出）＋ <b>hibit</b>（拿、持）→ ...
  const x = e.k === '拆' ? esc(e.x).replace(/([A-Za-z]+)（/g, '<b>$1</b>（') : esc(e.x);
  const cog = e.c ? `<div class="ety-c"><span class="small muted">同根</span> ${esc(e.c)}</div>` : '';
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
  const rows = all.map((c) => `<div class="fam-row${c.id === card.id ? ' me' : ''}" data-fam="${c.id}"><span class="en">${affixHtml(c.w, base)}</span><span class="pos">${esc(c.senses[0].pos)}</span><span>${esc(c.senses[0].zh.join('；'))}</span></div>`).join('');
  return `<div class="family"><div class="small muted">同一家族（粗體是不同的字首字尾）</div>${rows}</div>`;
}
const isLearned = (c) => !!(S.states[c.id] && S.states[c.id].s);
const isLearnedId = (id) => isLearned(S.cards[id]);
let rootIdx = null;
const roots = () => rootIdx || (rootIdx = rootIndex(S.cards));

function sensesHtml(card) {
  return `<div class="senses">${card.senses.map((s) => `<div class="sense"><span class="pos">${esc(s.pos)}</span><span>${esc(s.zh.join('；'))}</span></div>`).join('')}</div>`;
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
function noteActivity() {
  const d = today();
  S.meta.days = S.meta.days || [];
  if (!S.meta.days.includes(d)) { S.meta.days.push(d); S.meta.days = S.meta.days.slice(-500); }
  if (!S.meta.today || S.meta.today.key !== d) S.meta.today = { key: d, answered: 0 };
  S.meta.today.answered++;
}
const learnedCount = () => S.cards.reduce((n, c) => n + (S.states[c.id] && S.states[c.id].s ? 1 : 0), 0);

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
  S.cards = data.cards; S.sentences = data.sentences || {}; S.audioMap = data.audio || {}; S.reading = data.reading || [];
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
  const q = buildQueue({ cards: S.cards, states: S.states, now: new Date(), settings: S.settings });
  const left = q.due.length + q.sweep.length + q.fresh.length;
  // fetch the recordings of the first cards today's practice is likely to start with, while the home screen is up
  voice.prefetch([...q.due.slice(0, 6), ...q.fresh.slice(0, 6)]);
  const done = S.meta.today && S.meta.today.key === today() ? S.meta.today.answered : 0;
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
  if (S.reading.length) {
    const fresh = readingStatus(S.reading, isLearnedId).open.filter((t) => !readingDone(t)).length;
    card.append(tapLabel('btn ghost', `閱讀成果測驗${fresh ? ` <span class="pill mark">${fresh} 份新解鎖</span>` : ''}`, () => { location.hash = '#reading'; }, { haptic: controlHaptic(S.settings.haptics) }));
  }
  frag.append(card);

  const prog = h('section', 'card');
  const remain = S.cards.length - learned;
  const finish = remain ? addDays(today(), Math.ceil(remain / Math.max(1, S.settings.newPerDay)) - 1) : null;
  prog.innerHTML = `<div class="top"><b>已學 <span class="num">${learned}</span> / <span class="num">${S.cards.length}</span></b><span class="small muted">離統測 <span class="num">${examLeft}</span> 天</span></div>`
    + `<div class="progress"><i style="width:${(learned / Math.max(1, S.cards.length)) * 100}%"></i></div>`
    + `<p class="small muted">${finish ? `照每天 ${S.settings.newPerDay} 個新字，預計 ${fmtDate(finish)} 學完全部新字。` : '新字全部學完了，現在專心複習與加速。'}</p>`;
  const rs = S.reading.length ? readingStatus(S.reading, isLearnedId) : null;
  if (rs && rs.next) prog.append(h('p', 'small muted', `閱讀成果測驗第 ${S.reading.indexOf(rs.next) + 1} 份最接近解鎖：你認得 <span class="num">${covPct(rs.nextCov.pct)}</span> 的字，到 <span class="num">${covPct(rs.nextCov.need, true)}</span> 就開。`));
  frag.append(prog);

  const nav = h('nav', 'nav');
  for (const [href, label] of [['#stats', '統計'], ['#settings', '設定'], ['#backup', '備份']]) { const a = h('a', 'btn ghost', label); a.href = href; nav.append(a); }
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
  const close = h('button', 'icon-btn', '✕'); close.setAttribute('aria-label', '結束，回首頁');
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
  const sayHint = () => h('p', 'small muted say-hint', '點空白處聽單字・點例句聽例句');

  function leave() { S.inSession = false; voice.stop(); keepAwake(false); saveMeta(); location.hash = ''; route(); }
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
    const p = h('div', 'prompt', `<span class="kind">新字</span><div class="word">${esc(card.w)}</div>`);
    if (voice.has(item.id)) p.append(sayHint());
    stage.append(p, h('div', 'card', sensesHtml(card)));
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
    const eHtml = etyHtml(card);
    if (eHtml) stage.append(h('div', null, eHtml).firstChild);
    const famHtml = familyHtml(card);
    if (famHtml) stage.append(h('div', null, famHtml).firstChild);
    const rtHtml = rootHtml(card, roots(), isLearned);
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
    const prompt = h('div', 'prompt', `<span class="kind">打出這個字的中文意思（意思相近就算，可以打多個，用逗號隔開）</span><div class="word">${esc(card.w)}</div>`);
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
    Object.assign(input, { type: 'text', autocomplete: 'off', placeholder: '例如：粗略的', enterKeyHint: 'done' });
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
      if (j.ok) return commit(true, false, rtMs, text, j.hit);
      // judged wrong: show the meanings and let the learner overrule before it is saved
      const box = h('div', 'fb bad');
      box.append(h('div', 'fb-head', '<b>看起來不太對</b><span class="small muted">比對的是卡片上的中文，同義的說法可能比對不到</span>'));
      box.append(h('div', null, `你打的：${esc(text)}`));
      box.append(h('div', null, `<b class="en">${esc(card.w)}</b>　${esc(meaningLabel(card))}`));
      const row = h('div', 'row');
      row.append(
        tapLabel('btn', '我其實答對了', () => { box.remove(); commit(true, false, rtMs, text, null, true); }, { haptic: controlHaptic(S.settings.haptics) }),
        tapLabel('btn primary', '算錯，繼續', () => { box.remove(); commit(false, false, rtMs, text); }, { haptic: controlHaptic(S.settings.haptics) }),
      );
      box.append(row);
      stage.append(box);
      motion.feedback(box);
    }

    function commit(correct, unsure, rtMs, text, hit = null, overruled = false) {
      const res = session.answer(item, { correct, rtMs, at: new Date(), unsure });
      if (!res) return;
      res.unsure = unsure;
      if (text) res.log.typed = text;
      if (overruled) res.log.over = true;
      answeredCount++; setProgress(); noteActivity();
      persist(item.id, res.log);
      if (correct) { if (res.combo >= 3) sfx.combo(res.combo); else sfx.correct(); motion.correct(stage, input); }
      else if (unsure) sfx.tap();
      else { sfx.wrong(); motion.wrong(stage, input); }
      setCombo(res.combo);
      if (S.settings.speak === 'after') { if (correct && S.settings.autoNext) voice.playWord(item.id); else voice.playAll(item.id, sk); }
      item.typed = text ? { text, hit, overruled } : null;
      feedback(item, res, null, rtMs, null);
    }
  }

  function showQuestion(item) {
    const card = S.cards[item.id], sen = sentOf(item), sk = skOf(item);
    stage.replaceChildren();
    const think = S.settings.mode === 'think' && item.kind === 'recog';
    let prompt;
    if (item.kind === 'recog') prompt = h('div', 'prompt', `<span class="kind">這個字是什麼意思？</span><div class="word">${esc(card.w)}</div>`);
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
      answeredCount++; setProgress(); noteActivity();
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
    if (item.kind !== 'recog') fb.append(h('div', null, `<b class="en" data-say="w">${esc(card.w)}</b>　${esc(meaningLabel(card))}`));
    if (item.typed) fb.append(h('div', 'small', `你打的：${esc(item.typed.text)}${item.typed.hit ? `　（對到「${esc(item.typed.hit)}」）` : item.typed.overruled ? '　（你判定為答對）' : ''}`));
    if (sen) fb.append(h('div', 'en', markSentence(sen.s, sen.t)));
    if (sen) fb.append(h('div', 'small muted', esc(sen.zh) + senseTag(sen)));
    fb.querySelectorAll(':scope > .en, :scope > .small.muted').forEach((n) => { n.dataset.say = 's'; });
    const eHtml = etyHtml(card);
    if (eHtml) fb.append(h('div', null, eHtml).firstChild);
    if (!res.correct && chosen) {
      const other = S.cards[chosen.id];
      const look = card.conf.includes(chosen.id);
      fb.append(h('div', 'vs', `<div><b class="en">${esc(card.w)}</b><br><span class="small">${esc(meaningLabel(card))}</span></div><div><span class="pill ${look ? 'mark' : ''}">${look ? '易混字' : '你選的'}</span><br><b class="en">${esc(other.w)}</b><br><span class="small">${esc(meaningLabel(other))}</span></div>`));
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
    if (voice.has(item.id)) tools.append(sayHint());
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
    end.innerHTML = `<p class="kind">今天這輪完成</p><div class="score">0%</div><p class="muted">答對率</p>`
      + `<div class="stats3"><div><b>${st.learned}</b><span class="small">新學會</span></div><div><b>${st.reviewed}</b><span class="small">複習</span></div><div><b>${st.best}</b><span class="small">最高連對</span></div></div>`
      + `<p class="small muted">花了約 ${mins} 分鐘。連續 ${streak()} 天。</p>`;
    const home = h('button', 'btn primary', '回首頁'); home.addEventListener('click', () => { location.hash = ''; route(); });
    end.append(home);
    stage.replaceChildren(end); topBar.remove();
    motion.finish(end, end.querySelector('.score'), acc, '%');
    saveMeta();
  }

  function finishTest(st, acc, mins, end) {
    const n = st.correct + st.wrong;
    const typed = q.kind === 'type';
    S.meta[typed ? 'lastType' : 'lastMix'] = { at: new Date().toISOString(), n, acc };
    end.innerHTML = `<p class="kind">${typed ? '看英文打中文結果' : '全部混考結果'}</p><div class="score">0%</div><p class="muted">答對 ${st.correct} / ${n} 題，花了約 ${mins} 分鐘</p>`
      + `<div class="stats3"><div><b>${st.wrong}</b><span class="small">答錯</span></div><div><b>${st.known}</b><span class="small">新字已會</span></div><div><b>${st.best}</b><span class="small">最高連對</span></div></div>`;
    const wrong = [...new Set(st.wrongIds)].map((id) => S.cards[id]);
    if (wrong.length) {
      const box = h('div', 'card');
      box.style.textAlign = 'left';
      box.append(h('b', null, '答錯的字（已學過的會提早再複習）'));
      wrong.forEach((c) => box.append(h('div', 'list-row', `<span class="en"><b>${esc(c.w)}</b></span><span class="small">${esc(meaningLabel(c))}</span>`)));
      end.append(box);
    }
    const again = h('button', 'btn ghost', '再考一次'); again.addEventListener('click', () => { location.hash = typed ? '#type' : '#mix'; route(); });
    const home = h('button', 'btn primary', '回首頁'); home.addEventListener('click', () => { location.hash = ''; route(); });
    end.append(again, home);
    stage.replaceChildren(end); topBar.remove();
    motion.finish(end, end.querySelector('.score'), acc, '%');
    saveMeta();
  }

  next();
}

/* ---------- mixed test across all lessons ---------- */
function mixView(kind) {
  const typed = kind === 'type';
  const title = typed ? '看英文打中文' : '全部混考';
  const wrap = h('div', 'set');
  const top = h('div', 'top'); const back = h('a', 'btn ghost small', '‹ 首頁'); back.href = '#'; top.append(back, h('h2', null, title)); wrap.append(top);
  const learnedIds = S.cards.filter((c) => S.states[c.id] && S.states[c.id].s).map((c) => c.id);
  const opt = { scope: learnedIds.length >= 20 ? 'learned' : 'all', n: 20 };
  const c1 = h('section', 'card');
  c1.append(h('p', null, typed
    ? '只給英文單字，你自己打出中文意思。意思相近就算對，可以用逗號打好幾個；系統判錯時可以按「我其實答對了」。每題只考一次。'
    : '從全部單字隨機抽題，題型混合「看字選意思」與「例句填空」，每題只考一次。'));
  c1.append(row('出題範圍', learnedIds.length < 20 ? '學過 20 個字以上才能只考學過的' : null, seg('出題範圍', opt.scope,
    [['all', `全部 ${S.cards.length} 字`], ...(learnedIds.length >= 20 ? [['learned', `學過的 ${learnedIds.length} 字`]] : [])], (v) => { opt.scope = v; })));
  c1.append(row('題數', null, seg('題數', opt.n, [[20, '20'], [50, '50'], [100, '100']], (v) => { opt.n = v; })));
  c1.append(h('p', 'small muted', '計分方式：學過的字照常算進複習排程，答錯會提早再考；還沒學的字答對，就當作你已經會了，不用再從頭學；答錯的新字之後照正常進度學。'));
  wrap.append(c1);
  wrap.append(tapLabel('btn primary big-start', typed ? '開始' : '開始混考', () => {
    sfx.unlock();
    const pool = (opt.scope === 'learned' ? learnedIds : S.cards.map((c) => c.id)).slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const all = S.cards.every((c) => S.states[c.id] && S.states[c.id].s);
    runSession({ due: [], fresh: [], sweep: [], test: pool.slice(0, opt.n), retention: all ? 0.95 : 0.9, ...(typed ? { kind: 'type' } : {}) }, 'test');
  }, { haptic: controlHaptic(S.settings.haptics) }));
  const last = S.meta[typed ? 'lastType' : 'lastMix'];
  if (last) wrap.append(h('p', 'small muted', `上次：${new Date(last.at).toLocaleDateString('zh-TW')}，${last.n} 題答對 ${last.acc}%`));
  return wrap;
}

/* ---------- 60-second sprint (practice only, does not change the schedule) ---------- */
function runSprint() {
  S.inSession = true; keepAwake(true);
  const learned = S.cards.filter((c) => S.states[c.id] && S.states[c.id].s);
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
    stage.replaceChildren(h('div', 'prompt', `<span class="kind">快！</span><div class="word">${esc(c.w)}</div>`));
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
    if (uniq.length) e.append(h('div', 'card', `<b>答錯的字</b>${uniq.map((id) => `<div class="list-row"><span class="en">${esc(S.cards[id].w)}</span><span class="small">${esc(meaningLabel(S.cards[id]))}</span></div>`).join('')}`));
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
  const rowOf = (c) => `<div class="fam-row${missed && missed.has(c.id) ? ' miss' : ''}" data-fam="${c.id}"><span class="en">${word(c)}</span><span>${esc(zhLabel(c))}</span></div>`;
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
      if (q.type === 'root') fb.append(h('div', null, `字根 <b class="en">${esc(b.rt[0])}</b> 是「${esc(q.answer)}」`));
      else {
        fb.append(h('div', null, `<b class="en">${esc(card.w)}</b>　${esc(zhLabel(card))}`));
        if (!ok) { const other = S.cards[o]; fb.append(h('div', 'small', `你選的 <b class="en">${esc(other.w)}</b> 是 ${esc(zhLabel(other))}`)); }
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
  stage.append(h('div', 'prompt', `<span class="kind">閱讀成果測驗・第 ${k} 份</span><p class="small muted">共 ${qs.length} 題、約 ${testWords(test)} 字，建議 ${testMinutes(test)} 分鐘內做完。不懂的字先猜，做完會有解析和生字表。</p>`));
  const optEls = [];
  test.parts.forEach((part, pi) => {
    const sec = h('section', 'r-part');
    const first = qs.find((q) => q.pi === pi).n, last = first + part.qs.length - 1;
    sec.append(h('h3', null, `${PART_NAME[part.kind]}<span class="small muted">　第 ${first}–${last} 題</span>`));
    if (part.lead) sec.append(h('p', 'small muted', esc(part.lead)));
    sec.append(h('div', 'r-passage en', part.body.map((b) => blockHtml(b, (x) => markText(x))).join('')));
    qs.filter((q) => q.pi === pi).forEach((q) => {
      const box = h('div', 'r-q');
      box.append(h('div', 'r-stem en', `<span class="num">${q.n}.</span> ${q.q ? markText(q.q) : '<span class="muted">選出最適合填入空格的答案</span>'}`));
      const opts = h('div', 'opts');
      optEls[q.n - 1] = orders[q.n - 1].map((oi, j) => {
        const el = tapLabel(`opt${part.kind === 'cloze' ? ' en-opt' : ' en'}`, `<span class="bub">${'ABCD'[j]}</span><span>${markText(q.opts[oi])}</span>`, () => {
          if (done) return;
          picks[q.n - 1] = oi; sfx.tap();
          optEls[q.n - 1].forEach((e) => e.classList.toggle('sel', e === el));
          count.textContent = `已作答 ${picks.filter((x) => x != null).length} / ${qs.length}`;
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
    const mt = (x, blank) => markText(x, { marks: test.marks, isLearnedId: isL, blank });
    stage.replaceChildren();
    const e = h('div', 'end');
    e.innerHTML = `<p class="kind">閱讀成果測驗・第 ${k} 份</p><div class="score">0</div><p class="muted">${sc.total} 題答對 ${sc.right} 題・用時 ${clock(sec)}${prev ? `・上次 ${prev.last}/${sc.total}` : ''}</p>`;
    const cv = coverage(test, isL);
    e.append(h('div', 'card', `<p>這份文章你認得 <b class="num">${covPct(cv.pct)}</b> 的字（1693 字全學完是 <span class="num">${covPct(cv.ceil)}</span>，真題閱讀每篇中位數約 95%）。</p>`
      + `<p>用到單字表裡 <b class="num">${used.ids.length}</b> 個字，其中 <b class="num">${used.learned.length}</b> 個是你在秒認學過的。</p><p class="small muted">文章裡畫底線的是學過的字，點一下看意思。生字表在最下面。</p>`));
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
          opts.append(h('div', `opt${part.kind === 'cloze' ? ' en-opt' : ' en'}${cls}`, `<span class="bub">${'ABCD'[j]}</span><span>${mt(q.opts[oi])}</span>`));
        });
        qb.append(opts, h('p', 'why small', `<b>解析</b>　${esc(q.why)}`));
        box.append(qb);
      });
      stage.append(box);
    });
    stage.addEventListener('click', (ev) => {
      const w = ev.target.closest('.lw, .lw-row');
      if (!w) return;
      const id = Number(w.dataset.id), c = S.cards[id];
      toast(`${c.w}　${meaningLabel(c)}`, 3000);
      if (voice.has(id)) voice.playWord(id);
    });
    const gl = h('section', 'card r-gloss');
    gl.append(h('h3', null, '這份你還不會的字'));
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
  wrap.append(h('p', 'small muted', `秒認 · 1693 張卡（原卡 1725 筆，重複字已合併）· ${S.persisted ? '已申請長期保存' : '未取得長期保存'}`));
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
  const list = (title, arr, val) => { const s = h('section', 'card'); s.append(h('h3', null, title)); const l = h('div', 'list'); if (!arr.length) l.append(h('p', 'small muted', '還沒有資料')); arr.forEach((x) => l.append(h('div', 'list-row', `<span><b class="en">${esc(x.c.w)}</b> <span class="small muted">${esc(meaningLabel(x.c))}</span></span><span class="num small">${val(x)}</span>`))); s.append(l); return s; };
  wrap.append(list('反應最慢的 20 個字', slow, (x) => `${(x.r / 1000).toFixed(1)} 秒`));
  wrap.append(list('最常答錯的 20 個字', miss, (x) => `${x.n} 次`));

  const flags = (S.meta.flags || []).map((id) => S.cards[id]).filter(Boolean);
  const cf = h('section', 'card'); cf.append(h('h3', null, '你標記「怪怪的」卡片'));
  if (!flags.length) cf.append(h('p', 'small muted', '還沒有。作答後覺得發音、例句或中文怪怪的，按「這張卡怪怪的」。'));
  else {
    const l = h('div', 'list');
    flags.forEach((c) => l.append(h('div', 'list-row', `<span><b class="en">${esc(c.w)}</b> <span class="small muted">${esc(meaningLabel(c))}</span></span>`)));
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
  const pg = patternGroups(S.cards);
  c5.append(block('同一家族', '同一個字加上字首字尾變出來的（succeed、success），記住一個，其他的容易聯想，所以一起學。有「練」的組可以直接練意思。', pg.fams, null, (g) => 'f:' + g.cs[0].g));
  c5.append(block('同字根', '字根相同、字首不同（export、import），長得像容易混，所以至少隔 3 天學；學新字時會列出你學過的同字根字。只列查證過真的同源、而且看得出字根的字。', pg.roots, (c) => rootMark(c.w, c.rt[0]), (g) => 'r:' + g.cs[0].rt.join('|')));
  c5.append(block('同一類', '同一類的字（各種情緒、職業）一起學容易互相干擾，所以一天最多學一個。', pg.cats));
  const other = pg.other;
  c5.append(h('p', 'small muted', `另外 ${other} 個字找不到可靠的規律，打散出現。`));
  wrap.append(c5);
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
