import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, nextBoundary, daysBetween } from '../js/day.js';
import { review } from '../js/fsrs-wrap.js';
import { grade, median } from '../js/grade.js';
import { buildQueue } from '../js/queue.js';
import { pickOptions, meaningLabel } from '../js/options.js';
import { encryptBundle, decryptBundle } from '../js/crypto.js';
import { createStore } from '../js/store.js';
import { createSession } from '../js/session.js';
import { variants, nextVariant, sentKey } from '../js/sent.js';
import { readingStatus, coverage, pct, ALLOW, optionOrder, questions, scoreTest, wordsUsed, markText, blockHtml, clock, lookupWord, wordKey } from '../js/reading.js';

const POS = ['n.', 'v.', 'adj.', 'adv.'];
function makeCards(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: i, w: 'word' + i, unit: 1 + Math.floor(i / 40),
    senses: [{ pos: POS[i % 4], zh: ['意思' + i] }], conf: [], fam: [],
  }));
}
function seeded(seed = 1) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const NOW = new Date(2026, 11, 10, 20, 0, 0);       // 2026-12-10 20:00 local
const TODAY = dayKey(NOW);
const base = { newPerDay: 25, examDate: '2027-04-24' };

test('study day changes at 04:00', () => {
  assert.equal(dayKey(new Date(2026, 11, 11, 3, 59)), '2026-12-10');
  assert.equal(dayKey(new Date(2026, 11, 11, 4, 0)), '2026-12-11');
  assert.deepEqual(nextBoundary(new Date(2026, 11, 10, 20, 0)), new Date(2026, 11, 11, 4, 0));
  assert.equal(daysBetween('2026-12-03', '2027-04-24'), 142);
});

test('new card and lapse come back next study day; good reviews grow', () => {
  const s1 = review(null, 3, NOW);
  assert.deepEqual(new Date(s1.due), new Date(2026, 11, 11, 4, 0));
  const later = new Date(2026, 11, 11, 19, 0);
  const s2 = review(s1, 3, later);
  assert.ok(new Date(s2.due) > nextBoundary(later));
  const s3 = review(s2, 1, new Date(s2.due));
  assert.deepEqual(new Date(s3.due), nextBoundary(new Date(s2.due)));
  assert.equal(s3.lapses, 1);
});

test('grade thresholds', () => {
  assert.equal(grade({ correct: false, rtMs: 500, medianMs: 2500, reps: 9 }), 1);
  assert.equal(grade({ correct: true, rtMs: 4001, medianMs: 2000, reps: 9 }), 2);
  assert.equal(grade({ correct: true, rtMs: 4000, medianMs: 2000, reps: 9 }), 3);
  assert.equal(grade({ correct: true, rtMs: 5000, medianMs: 4000, reps: 9 }), 3);   // 1.6 x 4000 = 6400
  assert.equal(grade({ correct: true, rtMs: 1400, medianMs: 2500, reps: 3 }), 4);
  assert.equal(grade({ correct: true, rtMs: 1400, medianMs: 2500, reps: 2 }), 3);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([]), null);
});

test('queue: fresh words in order up to the daily quota', () => {
  const q = buildQueue({ cards: makeCards(100), states: {}, now: NOW, settings: base });
  assert.deepEqual(q.fresh, Array.from({ length: 25 }, (_, i) => i));
  assert.equal(q.due.length, 0);
  assert.equal(q.retention, 0.9);
});

test('queue: look-alike words are not new on the same day, same-root ones may be', () => {
  const cards = makeCards(60);
  cards[0].conf = [1, 2]; cards[1].conf = [0]; cards[2].conf = [0];
  cards[0].fam = [2]; cards[2].fam = [0];
  const q = buildQueue({ cards, states: {}, now: NOW, settings: base });
  assert.ok(q.fresh.includes(0) && q.fresh.includes(2) && !q.fresh.includes(1));
  assert.equal(q.fresh.length, 25);
});

test('queue: words introduced today count against the quota; backlog caps new words', () => {
  const cards = makeCards(600);
  const states = {};
  for (let i = 0; i < 10; i++) states[i] = { s: review(null, 3, NOW), m: { first: TODAY } };
  assert.equal(buildQueue({ cards, states, now: NOW, settings: base }).fresh.length, 15);
  const past = new Date(2026, 10, 1, 20, 0);
  const st2 = {};
  for (let i = 0; i < 151; i++) st2[i] = { s: review(null, 3, past), m: { first: '2026-11-01' } };
  assert.equal(buildQueue({ cards, states: st2, now: NOW, settings: base }).fresh.length, 10);
  for (let i = 151; i < 301; i++) st2[i] = { s: review(null, 3, past), m: { first: '2026-11-01' } };
  const q3 = buildQueue({ cards, states: st2, now: NOW, settings: base });
  assert.equal(q3.fresh.length, 0);
  assert.equal(q3.due.length, 301);
});

test('queue: last 14 days sweep every card at least once', () => {
  const cards = makeCards(140);
  const states = {};
  const learned = new Date(2027, 2, 1, 20, 0);
  for (const c of cards) { const s = review(null, 3, learned); states[c.id] = { s: { ...s, due: new Date(2027, 5, 1).toISOString() }, m: { first: '2027-03-01', last: '2027-03-01' } }; }
  const now = new Date(2027, 3, 14, 20, 0);              // 10 days before 2027-04-24
  const q = buildQueue({ cards, states, now, settings: base });
  assert.equal(q.sweep.length, 14);                      // ceil(140 / 10)
  assert.equal(q.retention, 0.95);
  const early = buildQueue({ cards, states, now: new Date(2027, 2, 20, 20, 0), settings: base });
  assert.equal(early.sweep.length, 0);
});

test('options: four choices, answer once, no shared meaning', () => {
  const cards = makeCards(200);
  cards[5].senses = [{ pos: 'v.', zh: ['決定'] }];
  cards[9].senses = [{ pos: 'v.', zh: ['決定', '下決心'] }];
  const rng = seeded(7);
  for (let k = 0; k < 50; k++) {
    const opts = pickOptions(cards[5], 'recog', { cards, states: {}, rng });
    assert.equal(opts.length, 4);
    assert.equal(opts.filter((o) => o.id === 5).length, 1);
    assert.equal(new Set(opts.map((o) => o.id)).size, 4);
    assert.ok(!opts.some((o) => o.id === 9));
  }
  assert.equal(meaningLabel({ senses: [{ pos: 'v.', zh: ['甲', '乙'] }, { pos: 'n.', zh: ['丙'] }] }), 'v. 甲；乙　n. 丙');
  // a meaning merged away from the screen (zhAll) still keeps that word out of the choices
  cards[5].zhAll = ['決定', '判定'];
  cards[13].senses = [{ pos: 'v.', zh: ['判定'] }];
  for (let k = 0; k < 50; k++) {
    const opts = pickOptions(cards[5], 'recog', { cards, states: {}, rng });
    assert.ok(!opts.some((o) => o.id === 13));
  }
});

test('options: same part of speech preferred; cloze uses authored distractors; mature cards get a look-alike', () => {
  const cards = makeCards(200);
  const rng = seeded(3);
  const opts = pickOptions(cards[8], 'recog', { cards, states: {}, rng });
  assert.ok(opts.every((o) => cards[o.id].senses[0].pos === 'n.'));
  const sentences = { 8: { s: 'x', cd: ['word12', 'word16', 'word20'] } };
  const cl = pickOptions(cards[8], 'cloze', { cards, states: {}, rng, sentences });
  assert.deepEqual(cl.map((o) => o.id).sort((a, b) => a - b), [8, 12, 16, 20]);
  assert.ok(cl.every((o) => o.label === cards[o.id].w));
  cards[8].conf = [13]; cards[13].conf = [8];
  const states = { 8: { s: { stability: 30 } } };
  const m = pickOptions(cards[8], 'recog', { cards, states, rng });
  assert.ok(m.some((o) => o.id === 13));
});

test('bundle encryption round trip and wrong password', async () => {
  const obj = { cards: makeCards(3), note: '中文' };
  const buf = await encryptBundle(obj, 'correct horse');
  assert.deepEqual(await decryptBundle(buf, 'correct horse'), obj);
  await assert.rejects(decryptBundle(buf, 'wrong'), /密碼/);
  await assert.rejects(decryptBundle(new Uint8Array([1, 2, 3]).buffer, 'x'), /檔案/);
});

test('memory store: export and import round trip', async () => {
  const a = createStore({ memory: true });
  await a.putState(3, { s: { due: 'x' }, m: { first: TODAY } });
  await a.putSettings({ newPerDay: 30 });
  await a.logReview({ id: 3, ok: true, rt: 1200 });
  const dump = await a.exportBackup();
  const b = createStore({ memory: true });
  await b.importBackup(dump);
  assert.deepEqual(await b.getStates(), { 3: { s: { due: 'x' }, m: { first: TODAY } } });
  assert.equal((await b.getSettings()).newPerDay, 30);
  assert.equal((await b.getLog()).length, 1);
  await assert.rejects(b.importBackup('{"bad":1}'), /備份/);
});

test('session: a new word must be answered right once; a wrong answer comes back', () => {
  const cards = makeCards(40);
  const states = {};
  const s = createSession({ cards, states, queue: { due: [], fresh: [0, 1], sweep: [] }, settings: { ...base, mode: 'direct' }, now: NOW, rng: seeded(5) });
  const seen = [];
  let item, guard = 0;
  let missedOnce = false;
  while ((item = s.next()) && guard++ < 50) {
    seen.push(item.kind + ':' + item.id);
    if (item.kind === 'learn') { s.done(item); continue; }
    const correct = !(item.id === 1 && !missedOnce);
    if (!correct) missedOnce = true;
    const r = s.answer(item, { correct, rtMs: 1500, at: NOW });
    if (correct) assert.ok(r.state);
  }
  assert.equal(seen.filter((x) => x === 'learn:0').length, 1);
  assert.ok(seen.filter((x) => x.endsWith(':1') && !x.startsWith('learn')).length >= 2);
  assert.ok(states[0].s && states[1].s);
  assert.equal(states[0].m.first, TODAY);
});

test('session: double answer on one item is ignored', () => {
  const cards = makeCards(40);
  const states = { 0: { s: review(null, 3, new Date(2026, 11, 1, 20)), m: { first: '2026-12-01' } } };
  const s = createSession({ cards, states, queue: { due: [0], fresh: [], sweep: [] }, settings: { ...base, mode: 'direct' }, now: NOW, rng: seeded(2) });
  const item = s.next();
  const r1 = s.answer(item, { correct: true, rtMs: 1500, at: NOW });
  const r2 = s.answer(item, { correct: false, rtMs: 1500, at: NOW });
  assert.ok(r1 && !r2);
  assert.equal(s.next(), null);
});

test('session: mixed test asks each card once, wrong answers are not repeated, new words answered right count as known', () => {
  const cards = makeCards(60);
  const states = { 3: { s: review(null, 3, new Date(2026, 11, 1, 20)), m: { first: '2026-12-01' } } };
  const before = states[3].s.due;
  const s = createSession({ cards, states, queue: { due: [], fresh: [], sweep: [], test: [3, 10, 20] }, settings: { ...base, mode: 'direct' }, now: NOW, rng: seeded(9) });
  const seen = [];
  let item;
  while ((item = s.next())) {
    seen.push(item.id);
    assert.ok(['recog', 'cloze'].includes(item.kind));
    s.answer(item, { correct: item.id !== 20, rtMs: 1500, at: NOW });
  }
  assert.deepEqual(seen, [3, 10, 20]);
  assert.notEqual(states[3].s.due, before);
  assert.ok(states[10].s);
  assert.equal(states[10].m.first, TODAY);
  assert.ok(!states[20] || !states[20].s);
  assert.deepEqual(s.stats.wrongIds, [20]);
  assert.equal(s.stats.known, 1);
});

/* ---------- no cue other than the word itself ---------- */

test('options: the answer lands on A, B, C and D equally often, and independently each time', () => {
  const cards = makeCards(400);
  const rng = seeded(11);
  const at = [0, 0, 0, 0];
  let same = 0, prev = -1;
  const N = 8000;
  for (let k = 0; k < N; k++) {
    const opts = pickOptions(cards[17], 'recog', { cards, states: {}, rng });
    const i = opts.findIndex((o) => o.id === 17);
    at[i]++; if (i === prev) same++; prev = i;
  }
  const chi = at.reduce((a, x) => a + (x - N / 4) ** 2 / (N / 4), 0);
  assert.ok(chi < 16.27, 'position counts ' + at + ' chi2 ' + chi.toFixed(2));   // df 3, p = 0.001
  assert.ok(Math.abs(same / N - 0.25) < 0.03, 'same position as last time: ' + same / N);
});

test('options: the wrong choices change from one time to the next', () => {
  const cards = makeCards(400);
  const rng = seeded(4);
  const sets = new Set();
  for (let k = 0; k < 20; k++) sets.add(pickOptions(cards[30], 'recog', { cards, states: {}, rng }).map((o) => o.id).sort((a, b) => a - b).join());
  assert.ok(sets.size >= 18, 'distinct sets ' + sets.size);
});

test('options: no two choices share a meaning, so none can be ruled out as a pair', () => {
  const cards = makeCards(80);
  for (let i = 0; i < 80; i += 4) cards[i].senses = [{ pos: 'n.', zh: ['共同'] }];   // every n. word shares 共同 ...
  cards[0].senses = [{ pos: 'n.', zh: ['答案'] }];                                      // ... except the answer
  const rng = seeded(8);
  for (let k = 0; k < 100; k++) {
    const opts = pickOptions(cards[0], 'recog', { cards, states: {}, rng }).map((o) => cards[o.id]);
    const shared = opts.filter((c) => c.senses[0].zh.includes('共同')).length;
    assert.ok(shared <= 1, 'two options mean 共同');
  }
});

test('options: wrong choices are as familiar as the answer', () => {
  const cards = makeCards(400);
  const states = {};
  for (let i = 0; i < 400; i += 2) states[i] = { s: review(null, 3, NOW), m: { first: TODAY } };   // even ids learned
  const rng = seeded(21);
  for (let k = 0; k < 50; k++) {
    const known = pickOptions(cards[40], 'recog', { cards, states, rng });
    assert.ok(known.every((o) => states[o.id]), 'learned answer, unlearned distractor');
    const fresh = pickOptions(cards[41], 'recog', { cards, states, rng });
    assert.ok(fresh.every((o) => !states[o.id]), 'unlearned answer, learned distractor');
  }
  // a word met minutes ago gets distractors also met today
  const today = new Set([40, 44, 48, 52, 56]);
  const level = (id) => (today.has(id) ? 2 : states[id] ? 1 : 0);
  const recent = pickOptions(cards[40], 'recog', { cards, states, rng, level });
  assert.ok(recent.every((o) => today.has(o.id)), 'distractors not met today: ' + recent.map((o) => o.id));
});

test('options: look-alike and same-root words appear only on purpose', () => {
  const cards = makeCards(40);
  cards[0].conf = [4]; cards[0].fam = [8];
  const rng = seeded(6);
  for (let k = 0; k < 200; k++) {
    const ids = pickOptions(cards[0], 'recog', { cards, states: {}, rng }).map((o) => o.id);
    assert.ok(!ids.includes(4) && !ids.includes(8));
  }
});

test('session: a new random order every time; overdue days still come first', () => {
  const cards = makeCards(80);
  const states = {};
  const learned = new Date(2026, 11, 9, 20, 0);
  for (let i = 0; i < 30; i++) states[i] = { s: review(null, 3, learned), m: { first: '2026-12-09', last: '2026-12-09' } };
  for (let i = 30; i < 34; i++) states[i] = { s: { ...review(null, 3, learned), due: new Date(2026, 11, 8, 4, 0).toISOString() }, m: { first: '2026-12-07', last: '2026-12-07' } };
  const q = buildQueue({ cards, states, now: NOW, settings: base });
  const order = (seed) => {
    const s = createSession({ cards, states: structuredClone(states), queue: q, settings: base, now: NOW, rng: seeded(seed) });
    const ids = []; let it;
    while ((it = s.next()) && ids.length < 60) { ids.push(it.kind === 'learn' ? 'L' + it.id : it.id); if (it.kind === 'learn') s.done(it); else s.answer(it, { correct: true, rtMs: 1500, at: NOW }); }
    return ids;
  };
  const a = order(1), b = order(2);
  assert.notDeepEqual(a, b);
  const reviewsA = a.filter((x) => typeof x === 'number');
  assert.deepEqual(reviewsA.slice(0, 4).sort((x, y) => x - y), [30, 31, 32, 33]);   // the older due day first
  assert.notDeepEqual(reviewsA.slice(4, 34), Array.from({ length: 30 }, (_, i) => i));
  const newA = a.filter((x) => typeof x === 'string');
  assert.notDeepEqual(newA, [...newA].sort((x, y) => Number(x.slice(1)) - Number(y.slice(1))));
});

test('session: the first quiz on a new word offers other words met today', () => {
  const cards = makeCards(400);
  const states = {};
  const s = createSession({ cards, states, queue: { due: [], fresh: Array.from({ length: 25 }, (_, i) => i), sweep: [] }, settings: base, now: NOW, rng: seeded(3) });
  const met = new Set();
  let it, quizzes = 0, fromToday = 0, total = 0;
  while ((it = s.next())) {
    if (it.kind === 'learn') { met.add(it.id); s.done(it); continue; }
    quizzes++;
    for (const o of it.options) if (o.id !== it.id) { total++; if (met.has(o.id)) fromToday++; }
    s.answer(it, { correct: true, rtMs: 1500, at: NOW });
  }
  assert.equal(quizzes, 25);
  assert.ok(fromToday / total > 0.9, 'distractors from today: ' + fromToday + '/' + total);
});

test('sentences: each card shows its sentences in turn; old single-sentence bundles still work', () => {
  const sentences = { 3: [{ s: 'a' }, { s: 'b' }, { s: 'c' }], 4: { s: 'only' }, 5: [{ s: 'x' }, null] };
  assert.equal(variants(sentences, 3).length, 3);
  assert.deepEqual(variants(sentences, 4).map((v) => v.s), ['only']);
  assert.deepEqual(variants(sentences, 5).map((v) => v.s), ['x']);
  assert.equal(variants(sentences, 9).length, 0);
  const seq = [0, 1, 2, 3, 4].map((seen) => nextVariant(sentences, 3, { 3: { m: { seen } } }));
  assert.deepEqual(seq, [0, 1, 2, 0, 1]);
  assert.equal(nextVariant(sentences, 4, { 4: { m: { seen: 7 } } }), 0);
  assert.deepEqual([0, 1, 2].map(sentKey), ['s', 's2', 's3']);
});

test('options: a fill-in question uses the wrong words written for the sentence it shows', () => {
  const cards = makeCards(200);
  const sentences = { 8: [{ s: 'one', cd: ['word12', 'word16', 'word20'] }, { s: 'two', cd: ['word24', 'word28', 'word32'] }] };
  const ids = (variant) => pickOptions(cards[8], 'cloze', { cards, states: {}, rng: seeded(5), sentences, variant }).map((o) => o.id).sort((a, b) => a - b);
  assert.deepEqual(ids(0), [8, 12, 16, 20]);
  assert.deepEqual(ids(1), [8, 24, 28, 32]);
  assert.deepEqual(ids(5), [8, 12, 16, 20]);                 // no such sentence: the first one
});

test('session: a card shows its next sentence each time it is asked', () => {
  const cards = makeCards(100);
  const sentences = {};
  for (const c of cards) sentences[c.id] = [{ s: 's0', t: 'x', cd: [] }, { s: 's1', t: 'x', cd: [] }, { s: 's2', t: 'x', cd: [] }];
  const states = {};
  for (let i = 0; i < 6; i++) states[i] = { s: { ...review(null, 3, new Date(2026, 10, 1)), due: new Date(2026, 11, 1).toISOString() }, m: { first: '2026-11-01', seen: i } };
  const s = createSession({ cards, states, queue: { due: [0, 1, 2, 3, 4, 5], fresh: [], sweep: [] }, settings: base, now: NOW, rng: seeded(2), sentences });
  const got = {};
  let it;
  while ((it = s.next())) { if (it.role === 'review') got[it.id] = it.sv; s.answer(it, { correct: true, rtMs: 1500, at: NOW }); }
  assert.deepEqual(got, { 0: 0, 1: 1, 2: 2, 3: 0, 4: 1, 5: 2 });
});

test('queue: new words come by word family; a family with a learned word goes first', () => {
  const cards = makeCards(60);
  cards.forEach((c, i) => { c.g = 59 - i; c.gi = 0; c.fam = []; c.apart = []; c.cat = []; });
  // family 100: cards 40 (base), 41, 42; card 40 already learned
  for (const [id, gi] of [[40, 0], [41, 1], [42, 2]]) { cards[id].g = 100; cards[id].gi = gi; cards[id].fam = [40, 41, 42].filter((x) => x !== id); }
  const states = { 40: { s: review(null, 3, new Date(2026, 10, 1)), m: { first: '2026-11-01' } } };
  const q = buildQueue({ cards, states, now: NOW, settings: { ...base, newPerDay: 5 } });
  assert.deepEqual(q.fresh.slice(0, 2), [41, 42]);            // the started family first, base order
  assert.deepEqual(q.fresh.slice(2), [59, 58, 57]);           // then by family order (g), not by lesson or id
});

test('queue: look-alikes, near-synonyms and antonyms wait 3 days; one word of a kind per day outside a family', () => {
  const cards = makeCards(40);
  cards.forEach((c, i) => { c.g = i; c.gi = 0; c.fam = []; c.apart = []; c.cat = []; });
  cards[0].apart = [1]; cards[1].apart = [0, 5]; cards[5].apart = [1];
  cards[2].cat = ['jobs']; cards[3].cat = ['jobs']; cards[4].cat = ['jobs'];
  cards[3].g = 2; cards[3].gi = 1; cards[2].fam = [3]; cards[3].fam = [2];   // 2 and 3: one family, may share the day
  const q = buildQueue({ cards, states: {}, now: NOW, settings: base });
  assert.ok(q.fresh.includes(0) && !q.fresh.includes(1) && q.fresh.includes(5));
  assert.ok(q.fresh.includes(2) && q.fresh.includes(3) && !q.fresh.includes(4));
  // card 0 learned two days ago: card 1 still waits; four days ago: card 1 may come
  const learnedOn = (d) => ({ 0: { s: review(null, 3, NOW), m: { first: d } } });
  assert.ok(!buildQueue({ cards, states: learnedOn('2026-12-08'), now: NOW, settings: base }).fresh.includes(1));
  assert.ok(buildQueue({ cards, states: learnedOn('2026-12-06'), now: NOW, settings: base }).fresh.includes(1));
});

test('session: new words of one family come base word first', () => {
  const cards = makeCards(40);
  cards.forEach((c, i) => { c.g = i; c.gi = 0; });
  for (const [id, gi] of [[7, 2], [8, 0], [9, 1]]) { cards[id].g = 50; cards[id].gi = gi; }
  for (let seed = 1; seed <= 5; seed++) {
    const s = createSession({ cards, states: {}, queue: { due: [], fresh: [7, 8, 9, 1, 2, 3], sweep: [] }, settings: base, now: NOW, rng: seeded(seed) });
    const learn = [];
    let it;
    while ((it = s.next())) { if (it.kind === 'learn') { learn.push(it.id); s.done(it); } else s.answer(it, { correct: true, rtMs: 1500, at: NOW }); }
    const fam = learn.filter((x) => [7, 8, 9].includes(x));
    assert.deepEqual(fam, [8, 9, 7]);
  }
});

import { rootIndex, rootMark, rootHtml, patternGroups, drillGroups, groupQuestions, buildDrill, sameMeaning, meaningOverlap, meaningClusters, zhLabel, differ } from '../js/groups.js';

test('groups: a learn card names the root and lists only the words of that root already learned', () => {
  const sense = (zh) => [{ pos: 'v.', zh: [zh] }];
  const cards = [
    { id: 0, w: 'export', rt: ['port', '搬運'], senses: sense('出口'), fam: [], cat: [] },
    { id: 1, w: 'import', rt: ['port', '搬運'], senses: sense('進口'), fam: [], cat: [] },
    { id: 2, w: 'support', rt: ['port', '搬運'], senses: sense('支持'), fam: [], cat: [] },
    { id: 3, w: 'expect', rt: ['spect', '看'], senses: sense('期待'), fam: [], cat: [] },
    { id: 4, w: 'fame', senses: sense('名聲'), fam: [], cat: [] },
  ];
  const idx = rootIndex(cards);
  const learned = new Set([1]);
  const html = rootHtml(cards[0], idx, (c) => learned.has(c.id));
  assert.match(html, /字根 <b class="en">port<\/b> 是「搬運」/);
  assert.match(html, /im<b>port<\/b>/);                     // the learned one is listed, root in bold
  assert.doesNotMatch(html, /support/);                       // the unlearned one is only counted
  assert.match(html, /還有 1 個同字根的字/);
  assert.equal(rootHtml(cards[4], idx, () => true), '');
  assert.equal(rootMark('expect', 'spect'), 'ex<b>pect</b>');  // ex(s)pect
  assert.equal(rootMark('conduct', 'duce / duct'), 'con<b>duct</b>');
});

test('groups: the stats page lists families, roots and kinds, and counts the words in none', () => {
  const s = [{ pos: 'n.', zh: ['x'] }];
  const cards = [
    { id: 0, w: 'succeed', g: 5, gi: 0, fam: [1], cat: [], senses: s },
    { id: 1, w: 'success', g: 5, gi: 1, fam: [0], cat: [], senses: s },
    { id: 2, w: 'export', g: 6, gi: 0, fam: [], cat: [], rt: ['port', '搬運'], senses: s },
    { id: 3, w: 'import', g: 7, gi: 0, fam: [], cat: [], rt: ['port', '搬運'], senses: s },
    { id: 4, w: 'clerk', g: 8, gi: 0, fam: [], cat: ['jobs'], senses: s },
    { id: 5, w: 'fame', g: 9, gi: 0, fam: [], cat: [], senses: s },
  ];
  const pg = patternGroups(cards);
  assert.deepEqual(pg.fams.map((f) => f.cs.map((c) => c.w)), [['succeed', 'success']]);
  assert.deepEqual(pg.roots.map((r) => r.cs.map((c) => c.w)), [['export', 'import']]);
  assert.equal(pg.cats[0].label, '職業');
  assert.equal(pg.other, 1);
});

test('drill: meaning only; a word that differs only in part of speech is never a wrong choice', () => {
  const s = (pos, zh) => [{ pos, zh }];
  const care = { id: 0, w: 'care', senses: [{ pos: 'v.', zh: ['關心', '在意'] }, { pos: 'n.', zh: ['照料', '小心'] }] };
  const careful = { id: 1, w: 'careful', senses: s('adj.', ['小心的']) };
  const careless = { id: 2, w: 'careless', senses: s('adj.', ['粗心的']) };
  const carelessly = { id: 3, w: 'carelessly', senses: s('adv.', ['粗心地']) };
  assert.equal(meaningOverlap(care, careful), true);          // 小心 / 小心的: the exam does not test the difference
  assert.equal(meaningOverlap(careless, carelessly), true);
  assert.equal(meaningOverlap(care, careless), false);
  assert.equal(meaningOverlap({ senses: s('v.', ['注意到']) }, { senses: s('v.', ['注意']) }), true);
  assert.equal(meaningOverlap({ senses: s('adj.', ['（口語）非常好的']) }, { senses: s('adj.', ['非常好']) }), true);
  assert.equal(meaningOverlap({ senses: s('n.', ['會議、大會']) }, { senses: s('n.', ['大會']) }), true);
  // shorter meanings on screen: the merged-away near-synonyms (zhAll) still count
  assert.equal(meaningOverlap({ senses: s('adj.', ['粗魯的']), zhAll: ['粗魯的', '粗暴的'] }, { senses: s('adj.', ['粗暴的']) }), true);
  assert.deepEqual(meaningClusters([care, careful, careless, carelessly]).map((cl) => cl.map((c) => c.w)), [['care', 'careful'], ['careless', 'carelessly']]);
  assert.equal(zhLabel(care), '關心；在意；照料；小心');
  assert.equal(zhLabel({ senses: [{ pos: 'v.', zh: ['支持'] }, { pos: 'n.', zh: ['支持', '撫養'] }] }), '支持；撫養');
  // inside a family, different Chinese is not enough: only the same part of speech or a negation counts as another meaning
  const f = (w, pos, zh) => ({ w, g: 7, senses: s(pos, [zh]) });
  assert.equal(differ(f('accurate', 'adj.', '精確的'), f('accuracy', 'n.', '正確性')), false);
  assert.equal(differ(f('employer', 'n.', '雇主'), f('employee', 'n.', '員工')), true);
  assert.equal(differ(f('careful', 'adj.', '小心的'), f('careless', 'adj.', '粗心的')), true);
  assert.equal(differ(f('patient', 'adj.', '有耐心的'), f('impatient', 'adj.', '沒耐心的')), true);
  assert.equal(differ(f('value', 'v.', '重視'), f('invaluable', 'adj.', '無價的')), true);
  assert.equal(differ(f('accurate', 'adj.', '精確的'), { w: 'accuracy', g: 8, senses: s('n.', ['正確性']) }), true);   // two families
  assert.equal(sameMeaning('做、推動', '做'), true);
});

test('drill: groups with two or more meanings, every word asked, wrong choices of the same part of speech from outside too', () => {
  const s = (pos, zh) => [{ pos, zh }];
  const cards = [
    { id: 0, w: 'export', rt: ['port', '搬運'], senses: s('v.', ['出口']), fam: [], g: 10 },
    { id: 1, w: 'import', rt: ['port', '搬運'], senses: s('v.', ['進口']), fam: [], g: 11 },
    { id: 2, w: 'support', rt: ['port', '搬運'], senses: s('v.', ['支持']), fam: [], g: 12, conf: [3] },
    { id: 3, w: 'transport', rt: ['port', '搬運'], senses: s('v.', ['運輸']), fam: [], g: 13 },
    { id: 4, w: 'transfer', rt: ['fer', '帶、運'], senses: s('v.', ['轉移']), fam: [], g: 14 },
    { id: 5, w: 'expect', rt: ['spect', '看'], senses: s('v.', ['期待']), fam: [], g: 15 },
    { id: 6, w: 'advise', rt: ['vis / view', '看'], senses: s('v.', ['勸告']), fam: [], g: 16 },
    { id: 7, w: 'accept', rt: ['cept', '拿'], senses: s('v.', ['接受']), fam: [], g: 17 },
    { id: 8, w: 'reject', rt: ['ject', '丟、投'], senses: s('v.', ['拒絕']), fam: [], g: 18 },
    { id: 9, w: 'succeed', senses: s('v.', ['成功']), fam: [10, 11], g: 20, gi: 0 },
    { id: 10, w: 'success', senses: s('n.', ['成功']), fam: [9, 11], g: 20, gi: 1 },
    { id: 11, w: 'successful', senses: s('adj.', ['成功的']), fam: [9, 10], g: 20, gi: 2 },
    { id: 12, w: 'careful', senses: s('adj.', ['小心的']), fam: [13], g: 21, gi: 0 },
    { id: 13, w: 'careless', senses: s('adj.', ['粗心的']), fam: [12], g: 21, gi: 1 },
    { id: 14, w: 'carry', senses: s('v.', ['搬運']), fam: [], g: 22 },
    { id: 15, w: 'deliver', senses: s('v.', ['遞送']), fam: [], g: 23 },
    { id: 16, w: 'happy', senses: s('adj.', ['快樂的']), fam: [], g: 24 },
  ];
  const all = () => true;
  const learned = new Set([0, 1, 9, 10, 12]);
  const isL = (c) => learned.has(c.id);
  const A = drillGroups(cards, all);
  assert.deepEqual(A.roots.map((g) => g.cs.map((c) => c.w)), [['export', 'import', 'support', 'transport']]);   // other roots have one word
  assert.deepEqual(A.fams.map((g) => g.cs.map((c) => c.w)), [['careful', 'careless']]);   // succeed/success/successful all mean 成功: nothing to ask
  assert.equal(A.roots[0].key, 'r:port|搬運');
  const L = drillGroups(cards, isL);
  assert.deepEqual(L.roots.map((g) => g.cs.map((c) => c.w)), [['export', 'import']]);
  assert.equal(L.fams.length, 0);

  const meanings = [...new Set(cards.filter((c) => c.rt).map((c) => c.rt[1]))].concat(['破裂', '建造', '關閉', '握住']);
  for (let k = 0; k < 30; k++) {
    let r = k + 1; const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const qs = groupQuestions(A.roots[0], cards, meanings, rng);
    const root = qs.filter((q) => q.type === 'root'), words = qs.filter((q) => q.type !== 'root');
    assert.equal(root.length, 1);
    assert.equal(root[0].options.length, 4);
    assert.ok(root[0].options.includes('搬運'));
    for (const a of root[0].options) for (const b of root[0].options) if (a !== b) assert.equal(sameMeaning(a, b), false);
    assert.deepEqual(words.map((q) => q.id).sort((a, b) => a - b), [0, 1, 2, 3]);   // every word, once
    assert.ok(words.some((q) => q.type === 'pick') && words.some((q) => q.type === 'mean'));
    for (const q of words) {
      assert.equal(q.options.length, 4);
      assert.equal(new Set(q.options).size, 4);
      assert.ok(q.options.includes(q.id));
      const t = cards[q.id];
      for (const o of q.options) if (o !== q.id) {
        assert.equal(meaningOverlap(t, cards[o]), false);   // one right answer, by meaning
        assert.equal(cards[o].senses[0].pos, 'v.');         // same part of speech, as in the exam
      }
    }
    for (const q of groupQuestions(L.roots[0], cards, meanings, rng).filter((x) => x.type !== 'root')) {   // two words: the rest from outside
      assert.equal(q.options.length, 4);
      assert.ok(q.options.includes(q.id === 0 ? 1 : 0));
      for (const o of q.options) assert.equal(cards[o].senses[0].pos, 'v.');
    }
    const fq = groupQuestions(A.fams[0], cards, meanings, rng);
    assert.equal(fq.length, 2);
    for (const q of fq) assert.ok(q.options.includes(q.id === 12 ? 13 : 12));   // the family word is always a choice
  }
  const blocks = buildDrill(cards, all, Math.random, { want: 20 });
  assert.deepEqual(blocks.map((b) => b.kind), ['root', 'fam']);
  const one = buildDrill(cards, all, Math.random, { only: A.fams[0] });
  assert.equal(one.length, 1);
  assert.equal(one[0].qs.length, 2);
});

// ---------- reading tests ----------
const RT = {
  id: 'r01', unlock: 100, marks: [['attended', 3], ['rapid', 5], ["teacher's", 7]],
  cov: { n: 100, fixed: 90, cards: [[3, 2], [5, 3], [7, 1]] }, hard: [['orchid', '蘭花']],
  parts: [
    { kind: 'cloze', body: [{ p: 'People [[1]] the show & left [[2]].' }], qs: [{ opts: ['a', 'b', 'c', 'd'], ans: 2, why: 'x' }, { opts: ['a', 'b', 'c', 'd'], ans: 0, why: 'x' }] },
    { kind: 'reading', body: [{ table: { head: ['Day', 'Hours'], rows: [['Mon.', '9:00']] } }], qs: [{ q: 'Which?', opts: ['a', 'b', 'c', 'd'], ans: 1, why: 'x', fixed: true }] },
  ],
};
test('a reading test opens when the unlearned list words are at most 2% of its words', () => {
  assert.equal(ALLOW, 0.02);
  // 100 words: 90 always known, list words 3 (x2), 5 (x3), 7 (x1); 4 tokens unknown off the list
  const none = coverage(RT, () => false);
  assert.deepEqual([none.pct, none.ceil, none.missing, none.left, none.ok], [0.9, 0.96, 6, 3, false]);
  assert.ok(Math.abs(none.need - 0.94) < 1e-9);
  const some = coverage(RT, (id) => id === 5);                 // 3 unlearned tokens left > 2
  assert.equal(some.ok, false);
  const most = coverage(RT, (id) => id !== 7);                 // 1 unlearned token left <= 2
  assert.deepEqual([most.pct, most.ok, most.left], [0.95, true, 1]);
  const t2 = { ...RT, id: 'r02', cov: { n: 100, fixed: 80, cards: [[3, 10], [9, 6]] } };
  const st = readingStatus([RT, t2], (id) => id === 3 || id === 5);
  assert.deepEqual(st.open.map((t) => t.id), ['r01']);
  assert.equal(st.next.id, 'r02');
  assert.equal(st.nextCov.left, 1);
  assert.equal(readingStatus([RT], () => true).next, null);
  assert.equal(pct(0.91999), '91.9%');
  assert.equal(pct(0.91901, true), '92%');
  assert.equal(pct(0.9, true), '90%');
});
test('reading questions are numbered across parts and scored', () => {
  const qs = questions(RT);
  assert.deepEqual(qs.map((q) => [q.n, q.pi]), [[1, 0], [2, 0], [3, 1]]);
  assert.deepEqual(scoreTest(RT, [2, 1, 1]), { right: 2, total: 3, wrong: [2] });
  assert.deepEqual(scoreTest(RT, [null, null, null]).right, 0);
});
test('option order is a shuffle, except fixed questions', () => {
  const rng = seeded(7);
  for (let k = 0; k < 20; k++) assert.deepEqual([...optionOrder(RT.parts[0].qs[0], rng)].sort(), [0, 1, 2, 3]);
  const seen = new Set(Array.from({ length: 30 }, () => optionOrder(RT.parts[0].qs[0], rng).join('')));
  assert.ok(seen.size > 3);
  assert.deepEqual(optionOrder(RT.parts[1].qs[0], rng), [0, 1, 2, 3]);
});
test('markText escapes, draws blanks and underlines only learned list words', () => {
  const learned = (id) => id === 3 || id === 7;
  assert.equal(markText('People [[1]] the show & left.'), 'People <span class="blank">1</span> the show &amp; left.');
  const html = markText('Attended a rapid class at the teacher’s home.', { marks: RT.marks, isLearnedId: learned });
  assert.match(html, /<b class="lw" data-id="3">Attended<\/b>/);
  assert.match(html, /<b class="lw" data-id="7">teacher’s<\/b>/);
  assert.doesNotMatch(html, /data-id="5"/);
  assert.equal(markText('[[2]]', { blank: (n) => `<i>${n}</i>` }), '<i>2</i>');
  assert.deepEqual(wordsUsed(RT, learned), { ids: [3, 5, 7], learned: [3, 7], todo: [5] });
});
test('reading blocks render tables and lists', () => {
  const id = (x) => x;
  assert.equal(blockHtml({ table: { head: ['A'], rows: [['b', 'c']] } }, id), '<div class="r-table"><table><thead><tr><th>A</th></tr></thead><tbody><tr><td>b</td><td>c</td></tr></tbody></table></div>');
  assert.equal(blockHtml({ ul: ['x', 'y'] }, id), '<ul><li>x</li><li>y</li></ul>');
  assert.equal(blockHtml({ chat: [['Amy', 'Hi']] }, id), '<div class="r-chat"><p><b>Amy:</b> Hi</p></div>');
  assert.equal(clock(65), '1:05');
});

import { judgeTyped } from '../js/typed.js';
test('typed answers: the loose check takes a shared meaningful piece, not fillers or unrelated words', () => {
  const rough = { senses: [{ pos: 'adj.', zh: ['粗糙的', '粗暴的', '難受的', '粗略的'] }] };
  const label = { senses: [{ pos: 'n.', zh: ['標籤'] }, { pos: 'v.', zh: ['貼標籤於', '把⋯⋯列為'] }] };
  const poison = { senses: [{ pos: 'v.', zh: ['下毒'] }, { pos: 'n.', zh: ['毒'] }] };
  assert.equal(judgeTyped(rough, '粗略').hit, '粗略的');
  assert.equal(judgeTyped(rough, '很粗糙的').ok, true);
  assert.equal(judgeTyped(rough, '大概，粗暴').hit, '粗暴的');
  assert.equal(judgeTyped(rough, '的').ok, false);
  assert.equal(judgeTyped(rough, '漂亮的').ok, false);
  assert.equal(judgeTyped(rough, '').ok, false);
  assert.equal(judgeTyped(label, '列為').ok, true);
  assert.equal(judgeTyped(poison, '毒藥').ok, true);
  assert.equal(judgeTyped(poison, '醫生').ok, false);
});

test('typed answers: a phrase meaning with a gap (使…失望, 因為…) matches its words', () => {
  const letDown = { ph: 'syn', senses: [{ pos: '', zh: ['使…失望'] }] };
  const because = { ph: 'syn', senses: [{ pos: '', zh: ['因為…', '由於…'] }] };
  const turnDown = { ph: 'syn', senses: [{ pos: '', zh: ['拒絕'] }] };
  assert.equal(judgeTyped(letDown, '讓人失望').ok, true);
  assert.equal(judgeTyped(because, '由於').hit, '由於…');
  assert.equal(judgeTyped(turnDown, '拒絕，不要').ok, true);
  assert.equal(judgeTyped(turnDown, '接受').ok, false);
});

test('typed answers: near-synonyms (zhOk) count only as whole words, never the opposite', () => {
  const obtain = { ph: 'syn', senses: [{ pos: '', zh: ['獲得'] }], zhOk: ['得到', '取得', '跟…聯絡', '找'] };
  assert.equal(judgeTyped(obtain, '得到').ok, true);                 // 得 is a filler, so 得到 never shared a pair with 獲得
  assert.equal(judgeTyped(obtain, '得到').near, true);
  assert.equal(judgeTyped(obtain, '獲得').near, undefined);          // the card's own meaning comes first
  assert.equal(judgeTyped(obtain, '取得了').hit, '取得');
  assert.equal(judgeTyped(obtain, '到').ok, false);                  // a piece of a listed word is not enough
  assert.equal(judgeTyped(obtain, '跟老師聯絡').hit, '跟…聯絡');
  assert.equal(judgeTyped(obtain, '聯絡').ok, false);
  assert.equal(judgeTyped(obtain, '找').ok, true);
  assert.equal(judgeTyped(obtain, '找到').ok, false);                // one-character words only on their own
  assert.equal(judgeTyped(obtain, '沒得到').ok, false);
  const turnDown = { ph: 'syn', senses: [{ pos: '', zh: ['拒絕'] }], zhOk: ['不接受'] };
  assert.equal(judgeTyped(turnDown, '不接受').ok, true);
  assert.equal(judgeTyped(turnDown, '接受').ok, false);
});

test('typed answers: an answer that adds or drops 不/沒/無 is the opposite', () => {
  const legal = { senses: [{ pos: 'adj.', zh: ['合法的'] }] };
  const illegal = { senses: [{ pos: 'adj.', zh: ['不合法的'] }] };
  const possible = { senses: [{ pos: 'adj.', zh: ['可能的'] }] };
  const perfect = { senses: [{ pos: 'adj.', zh: ['完美的'] }] };
  const whatever = { senses: [{ pos: 'pron.', zh: ['無論什麼'] }] };
  assert.equal(judgeTyped(legal, '不合法').ok, false);
  assert.equal(judgeTyped(illegal, '合法的').ok, false);
  assert.equal(judgeTyped(illegal, '違法，不合法').hit, '不合法的');
  assert.equal(judgeTyped(possible, '不可能').ok, false);
  assert.equal(judgeTyped(possible, '有可能').ok, true);
  assert.equal(judgeTyped(perfect, '完美無瑕').ok, true);            // 無瑕, 非常, 無論 do not turn the meaning round
  assert.equal(judgeTyped(whatever, '不論什麼').ok, true);
});

test('session: typing the meaning is its own mode; daily and mixed sessions never ask it', () => {
  const cards = makeCards(60);
  const t = createSession({ cards, states: {}, queue: { due: [], fresh: [], sweep: [], test: [1, 2, 3, 4], kind: 'type' }, settings: base, now: NOW, rng: seeded(3) });
  let item, n = 0;
  while ((item = t.next())) { assert.equal(item.kind, 'type'); assert.ok(!item.options); t.answer(item, { correct: true, rtMs: 4000, at: NOW }); n++; }
  assert.equal(n, 4);
  const states = {};
  for (let i = 0; i < 30; i++) states[i] = { s: { ...review(null, 3, new Date(2026, 9, 1)), stability: 30 }, m: { first: '2026-10-01' } };
  const d = createSession({ cards, states, queue: { due: [...Array(30).keys()], fresh: [], sweep: [], test: [40, 41, 42] }, settings: base, now: NOW, rng: seeded(5) });
  while ((item = d.next())) { assert.notEqual(item.kind, 'type'); d.answer(item, { correct: true, rtMs: 2000, at: NOW }); }
});

test('session: upcoming lists the next cards still to answer, each once', () => {
  const cards = makeCards(20);
  const s = createSession({ cards, states: {}, queue: { due: [], fresh: [], sweep: [], test: [5, 6, 7, 8, 9] }, settings: base, now: NOW, rng: seeded(2) });
  const first = s.next();
  assert.deepEqual(s.upcoming(3), [5, 6, 7]);
  s.answer(first, { correct: true, rtMs: 1500, at: NOW });
  s.next();
  assert.deepEqual(s.upcoming(10), [6, 7, 8, 9]);
});

/* ---------- phrases (片語講義) and words marked 不會 in reading tests ---------- */
function withPhrases(nWords, nPhrases, pg) {
  const cards = makeCards(nWords);
  for (let i = 0; i < nPhrases; i++) {
    cards.push({ id: nWords + i, w: 'phrase ' + i, eq: 'eq' + i, unit: 0, ph: pg ? 'mix' : 'syn', pg: pg ? pg(i) : undefined, pk: String(i + 1),
      senses: [{ pos: '', zh: ['片語意思' + i] }], conf: [], fam: [], cat: [], g: 100000 + i, gi: 0 });
  }
  return cards;
}

test('queue: phrases have their own daily quota and do not use up the new-word quota', () => {
  const cards = withPhrases(100, 30);
  const q = buildQueue({ cards, states: {}, now: NOW, settings: { ...base, phrasePerDay: 5 } });
  assert.equal(q.fresh.filter((id) => id < 100).length, 25);
  assert.deepEqual(q.fresh.filter((id) => id >= 100), [100, 101, 102, 103, 104]);
  assert.equal(q.freshPhrases, 5);
  const states = { 100: { s: review(null, 3, NOW), m: { first: TODAY } }, 101: { s: review(null, 3, NOW), m: { first: TODAY } } };
  const q2 = buildQueue({ cards, states, now: NOW, settings: { ...base, phrasePerDay: 5 } });
  assert.equal(q2.freshPhrases, 3);
  assert.equal(q2.fresh.filter((id) => id < 100).length, 25);
  assert.equal(buildQueue({ cards, states: {}, now: NOW, settings: { ...base, phrasePerDay: 0 } }).freshPhrases, 0);
});

test('queue: words and phrases run as two separate modes (home = words, phrase page = phrases)', () => {
  const cards = withPhrases(100, 30);
  const due = new Date(NOW.getTime() - 86400000);
  const st = (id) => ({ s: { ...review(null, 3, due), due: due.toISOString() }, m: { first: '2000-01-01' } });
  const states = { 5: st(5), 110: st(110) };
  const words = buildQueue({ cards: cards.filter((c) => !c.ph), states, now: NOW, settings: { ...base, phrasePerDay: 5 } });
  assert.ok(words.due.includes(5) && !words.due.includes(110), 'a due phrase is not in the word practice');
  assert.ok(words.fresh.every((id) => id < 100));
  const phr = buildQueue({ cards: cards.filter((c) => c.ph), states, now: NOW, settings: { ...base, phrasePerDay: 5 } });
  assert.deepEqual(phr.due, [110]);
  assert.equal(phr.fresh.length, 5);
  assert.ok(phr.fresh.every((id) => id >= 100));
});

test('queue: words marked 不會 come first among new words', () => {
  const cards = makeCards(100);
  const q = buildQueue({ cards, states: {}, now: NOW, settings: base, prio: [80, 90] });
  assert.deepEqual(q.fresh.slice(0, 2), [80, 90]);
  assert.equal(q.fresh.length, 25);
});

test('options: a phrase is asked among phrases, a verb-group phrase among its own group first', () => {
  const cards = withPhrases(200, 40, (i) => (i < 8 ? 'look' : 'take'));
  const rng = seeded(11);
  for (let k = 0; k < 30; k++) {
    const opts = pickOptions(cards[200], 'recog', { cards, states: {}, rng });
    assert.equal(opts.length, 4);
    for (const o of opts) { assert.ok(cards[o.id].ph, 'only phrases'); assert.equal(cards[o.id].pg, 'look'); }
  }
  const w = pickOptions(cards[5], 'recog', { cards, states: {}, rng });
  assert.ok(w.every((o) => !cards[o.id].ph), 'a word never gets phrase choices');
  assert.equal(meaningLabel(cards[200]), '片語意思0');
});

test('reading: tap mode wraps every word, marks 不會 words, and looks words up', () => {
  const html = markText('Attended a rapid class.', { marks: RT.marks, isLearnedId: (id) => id === 3, tap: true, unk: new Set(['rapid']) });
  assert.match(html, /<b class="lw tw" data-w="attended" data-id="3">Attended<\/b>/);
  assert.match(html, /<span class="tw unk" data-w="rapid">rapid<\/span>/);
  assert.match(html, /<span class="tw" data-w="a">a<\/span>/);
  assert.equal(wordKey('Teacher’s'), "teacher's");
  const t = { lx: { attended: 3, apron: 'g apron', plans: 'b plan', maria: 'n', zzz: 'b nothing' }, glossary: { apron: '圍裙' } };
  assert.deepEqual(lookupWord(t, 'attended'), { kind: 'card', id: 3 });
  assert.deepEqual(lookupWord(t, 'apron'), { kind: 'gloss', base: 'apron', zh: '圍裙', basic: false });
  assert.deepEqual(lookupWord(t, 'plans', { plan: '計畫' }), { kind: 'gloss', base: 'plan', zh: '計畫', basic: true });
  assert.deepEqual(lookupWord(t, 'maria'), { kind: 'name' });
  assert.equal(lookupWord(t, 'zzz', {}), null);
  assert.equal(lookupWord(t, 'missing'), null);
});

test('groups: the same-root box can show every part of each word', () => {
  const cards = [
    { id: 0, w: 'subject', senses: [{ pos: 'n.', zh: ['科目'] }], rt: ['ject', '丟'] },
    { id: 1, w: 'reject', senses: [{ pos: 'v.', zh: ['拒絕'] }], rt: ['ject', '丟'] },
  ];
  const idx = rootIndex(cards);
  const html = rootHtml(cards[0], idx, () => true, (c) => `<i>${c.w === 'reject' ? 're（回）' : 'sub（在下）'}</i>`);
  assert.match(html, /<b>ject<\/b>/);
  assert.match(html, /sub（在下）/);
  assert.match(html, /re（回）/);
  assert.doesNotMatch(rootHtml(cards[0], idx, () => true), /<i>/, 'without the function nothing is added');
});
