// Word data is published encrypted: 'MRN1' | salt(16) | iv(12) | AES-GCM(gzip(JSON)). Key: PBKDF2-SHA256, 210000 rounds.
const MAGIC = [0x4d, 0x52, 0x4e, 0x31];
const ROUNDS = 210000;
const enc = new TextEncoder(), dec = new TextDecoder();

async function key(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function pipe(bytes, stream) {
  const s = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export async function encryptBundle(obj, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream('gzip'));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(password, salt), plain));
  const out = new Uint8Array(4 + 16 + 12 + ct.length);
  out.set(MAGIC, 0); out.set(salt, 4); out.set(iv, 20); out.set(ct, 32);
  return out.buffer;
}

export async function decryptBundle(buf, password) {
  const b = new Uint8Array(buf);
  if (b.length < 33 || MAGIC.some((x, i) => b[i] !== x)) throw new Error('資料檔案損壞或不完整，請重新整理再試一次。');
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(20, 32) }, await key(password, b.slice(4, 20)), b.slice(32));
  } catch {
    throw new Error('密碼不對，請再輸入一次。');
  }
  return JSON.parse(dec.decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip'))));
}
