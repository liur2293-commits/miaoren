// Build the encrypted word bundle the app downloads.
//   MIAOREN_PW=... node tools/encrypt.mjs            (run from app/)
// Reads ../private/build/cards.json, ../private/build/groups.json (word families, from tools/build_groups.py),
// ../private/sentences/*.json (first sentence of each word), ../private/sentences-extra/*.json (sentences 2 and 3, field v = 1 or 2)
// ../private/build/audio-map.json, ../private/build/reading.json and ../private/build/phrases.json (tools/build_phrases.py; if present).
// Writes data/bundle.bin. Plain data never enters this (public) folder.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptBundle, decryptBundle } from '../js/crypto.js';

const here = dirname(fileURLToPath(import.meta.url));
const priv = join(here, '..', '..', 'private');
const pw = process.env.MIAOREN_PW;
if (!pw) { console.error('Set MIAOREN_PW to the password.'); process.exit(2); }

const gpath = join(priv, 'build', 'groups.json');
const groups = existsSync(gpath) ? JSON.parse(readFileSync(gpath, 'utf8')) : {};
// families replace the old automatic same-root list (fam); g/gi order new words, apart/cat keep interfering words on different days
// ety[card id] = { k: '拆'|'單'|'不明', x: English-spelling split, c?: same-root words, o?: source forms } from ../private/build/etym.json (Wiktionary-checked)
const epath = join(priv, 'build', 'etym.json');
const ety = existsSync(epath) ? JSON.parse(readFileSync(epath, 'utf8')) : {};
const cards = JSON.parse(readFileSync(join(priv, 'build', 'cards.json'), 'utf8')).map(({ src, ...c }) => ({ ...c, ...(groups[c.id] || {}), ...(ety[c.id] ? { ety: ety[c.id] } : {}) }));
if (Object.keys(groups).length && Object.keys(groups).length !== cards.length) throw new Error('groups.json does not match cards.json: run tools/build_groups.py');
// phrase cards (統測片語總整理) come after the words, ids continuing from the last word
const ppath = join(priv, 'build', 'phrases.json');
const phrases = existsSync(ppath) ? JSON.parse(readFileSync(ppath, 'utf8')) : [];
phrases.forEach((p, i) => { if (p.id !== cards.length + i) throw new Error(`phrase ${p.w}: id ${p.id}, expected ${cards.length + i}`); });
const xpath = join(priv, 'build', 'phrase-ex.json');     // tools/phrase_ex_check.py: one example sentence per phrase card
const pex = existsSync(xpath) ? JSON.parse(readFileSync(xpath, 'utf8')) : {};
const okpath = join(priv, 'build', 'phrase-zh-ok.json'); // tools/phrase_zh_check.py: near-synonyms 看英文打中文 also accepts
const pok = existsSync(okpath) ? JSON.parse(readFileSync(okpath, 'utf8')) : {};
cards.push(...phrases.map(({ say, ...p }) => ({ ...p, ...(pex[p.id] ? { ex: pex[p.id] } : {}), ...(pok[p.id] ? { zhOk: pok[p.id] } : {}) })));        // say: what the recording reads (tools/tts_gen.py)
// sentences[id] = [first, second, third]: the app shows them in turn
const sentences = {};
const read = (dir) => (existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json')).sort() : []).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
// sn = which sense of the card this sentence uses ('*' prefix: a sense the card does not list), from ../private/build/sense-labels.json
const spath = join(priv, 'build', 'sense-labels.json');
const senses = existsSync(spath) ? JSON.parse(readFileSync(spath, 'utf8')) : {};
const put = (e, v) => { const sn = senses[`${e.id}|${v}`]; (sentences[e.id] = sentences[e.id] || [])[v] = { s: e.s, t: e.t, zh: e.zh, cd: e.cd, ...(sn ? { sn } : {}) }; };
for (const e of read(join(priv, 'sentences'))) put(e, 0);
for (const e of read(join(priv, 'sentences-extra'))) { if (e.v === 1 || e.v === 2) put(e, e.v); }
for (const id of Object.keys(sentences)) sentences[id] = sentences[id].filter(Boolean);
const amap = join(priv, 'build', 'audio-map.json');
const audio = existsSync(amap) ? JSON.parse(readFileSync(amap, 'utf8')) : {};
// mock reading tests (tools/build_reading.py), opened by learned-word count
const rpath = join(priv, 'build', 'reading.json');
const reading = existsSync(rpath) ? JSON.parse(readFileSync(rpath, 'utf8')) : [];
// meanings of the basic words in the reading tests (tests point to them from lx: "b <word>")
const gpath2 = join(priv, 'reading', 'gloss-basic.json');
const gloss = existsSync(gpath2) ? JSON.parse(readFileSync(gpath2, 'utf8')) : {};
// the 同根 words (ety.c) that are not cards, split into parts the same way (private/tools/cognate_check.py, Wiktionary-checked)
const cpath = join(priv, 'build', 'cognates.json');
const cog = existsSync(cpath) ? JSON.parse(readFileSync(cpath, 'utf8')) : {};
const bundle = { v: 1, builtAt: new Date().toISOString(), cards, sentences, audio, reading, gloss, cog };
const buf = await encryptBundle(bundle, pw);
const back = await decryptBundle(buf, pw);
if (back.cards.length !== cards.length) throw new Error('round trip failed');
mkdirSync(join(here, '..', 'data'), { recursive: true });
writeFileSync(join(here, '..', 'data', 'bundle.bin'), Buffer.from(buf));
const nSent = Object.values(sentences).reduce((n, a) => n + a.length, 0);
console.log(`bundle: ${cards.length} cards (${phrases.length} phrases, ${Object.keys(pex).length} phrase examples, ${Object.keys(pok).length} with near-synonyms, ${Object.keys(groups).length ? 'with' : 'without'} word families), ${nSent} sentences for ${Object.keys(sentences).length} cards, ${Object.keys(audio).length} audio entries, ${reading.length} reading tests, ${Object.keys(cog).length} 同根 words, ${(buf.byteLength / 1024).toFixed(0)} KB`);
