// Build the encrypted word bundle the app downloads.
//   MIAOREN_PW=... node tools/encrypt.mjs            (run from app/)
// Reads ../private/build/cards.json, ../private/build/groups.json (word families, from tools/build_groups.py),
// ../private/sentences/*.json (first sentence of each word), ../private/sentences-extra/*.json (sentences 2 and 3, field v = 1 or 2)
// ../private/build/audio-map.json and ../private/build/reading.json (if present).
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
const cards = JSON.parse(readFileSync(join(priv, 'build', 'cards.json'), 'utf8')).map(({ src, ...c }) => ({ ...c, ...(groups[c.id] || {}) }));
if (Object.keys(groups).length && Object.keys(groups).length !== cards.length) throw new Error('groups.json does not match cards.json: run tools/build_groups.py');
// sentences[id] = [first, second, third]: the app shows them in turn
const sentences = {};
const read = (dir) => (existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith('.json')).sort() : []).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const put = (e, v) => { (sentences[e.id] = sentences[e.id] || [])[v] = { s: e.s, t: e.t, zh: e.zh, cd: e.cd }; };
for (const e of read(join(priv, 'sentences'))) put(e, 0);
for (const e of read(join(priv, 'sentences-extra'))) { if (e.v === 1 || e.v === 2) put(e, e.v); }
for (const id of Object.keys(sentences)) sentences[id] = sentences[id].filter(Boolean);
const amap = join(priv, 'build', 'audio-map.json');
const audio = existsSync(amap) ? JSON.parse(readFileSync(amap, 'utf8')) : {};
// mock reading tests (tools/build_reading.py), opened by learned-word count
const rpath = join(priv, 'build', 'reading.json');
const reading = existsSync(rpath) ? JSON.parse(readFileSync(rpath, 'utf8')) : [];
const bundle = { v: 1, builtAt: new Date().toISOString(), cards, sentences, audio, reading };
const buf = await encryptBundle(bundle, pw);
const back = await decryptBundle(buf, pw);
if (back.cards.length !== cards.length) throw new Error('round trip failed');
mkdirSync(join(here, '..', 'data'), { recursive: true });
writeFileSync(join(here, '..', 'data', 'bundle.bin'), Buffer.from(buf));
const nSent = Object.values(sentences).reduce((n, a) => n + a.length, 0);
console.log(`bundle: ${cards.length} cards (${Object.keys(groups).length ? 'with' : 'without'} word families), ${nSent} sentences for ${Object.keys(sentences).length} cards, ${Object.keys(audio).length} audio entries, ${reading.length} reading tests, ${(buf.byteLength / 1024).toFixed(0)} KB`);
