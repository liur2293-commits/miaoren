// Build the encrypted word bundle the app downloads.
//   MIAOREN_PW=... node tools/encrypt.mjs            (run from app/)
// Reads ../private/build/cards.json, ../private/sentences/*.json and ../private/build/audio-map.json (if present).
// Writes data/bundle.bin. Plain data never enters this (public) folder.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptBundle, decryptBundle } from '../js/crypto.js';

const here = dirname(fileURLToPath(import.meta.url));
const priv = join(here, '..', '..', 'private');
const pw = process.env.MIAOREN_PW;
if (!pw) { console.error('Set MIAOREN_PW to the password.'); process.exit(2); }

const cards = JSON.parse(readFileSync(join(priv, 'build', 'cards.json'), 'utf8')).map(({ src, ...c }) => c);
const sentences = {};
const sdir = join(priv, 'sentences');
for (const f of existsSync(sdir) ? readdirSync(sdir).filter((x) => x.endsWith('.json')).sort() : []) {
  for (const e of JSON.parse(readFileSync(join(sdir, f), 'utf8'))) sentences[e.id] = { s: e.s, t: e.t, zh: e.zh, cd: e.cd };
}
const amap = join(priv, 'build', 'audio-map.json');
const audio = existsSync(amap) ? JSON.parse(readFileSync(amap, 'utf8')) : {};
const bundle = { v: 1, builtAt: new Date().toISOString(), cards, sentences, audio };
const buf = await encryptBundle(bundle, pw);
const back = await decryptBundle(buf, pw);
if (back.cards.length !== cards.length) throw new Error('round trip failed');
mkdirSync(join(here, '..', 'data'), { recursive: true });
writeFileSync(join(here, '..', 'data', 'bundle.bin'), Buffer.from(buf));
console.log(`bundle: ${cards.length} cards, ${Object.keys(sentences).length} sentences, ${Object.keys(audio).length} audio entries, ${(buf.byteLength / 1024).toFixed(0)} KB`);
