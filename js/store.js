// Progress lives on this device: IndexedDB when available, otherwise memory (the app warns that nothing is saved).
const DB = 'miaoren', VER = 1;

function memoryBackend() {
  const kv = new Map(), states = new Map(), log = [];
  return {
    persistent: false,
    async get(store, key) { return store === 'kv' ? kv.get(key) : states.get(String(key)); },
    async put(store, key, val) { (store === 'kv' ? kv : states).set(store === 'kv' ? key : String(key), structuredClone(val)); },
    async all(store) {
      if (store === 'log') return log.slice();
      if (store === 'states') return Object.fromEntries(states);
      return Object.fromEntries(kv);
    },
    async add(store, val) { log.push(structuredClone(val)); },
    async clear(store) { if (store === 'log') log.length = 0; else (store === 'kv' ? kv : states).clear(); },
  };
}

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

function idbBackend() {
  const open = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('states')) db.createObjectStore('states');
      if (!db.objectStoreNames.contains('log')) db.createObjectStore('log', { autoIncrement: true });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = async (store, mode) => (await open).transaction(store, mode).objectStore(store);
  return {
    persistent: true,
    async get(store, key) { return req((await tx(store, 'readonly')).get(store === 'kv' ? key : String(key))); },
    async put(store, key, val) { return req((await tx(store, 'readwrite')).put(val, store === 'kv' ? key : String(key))); },
    async all(store) {
      const os = await tx(store, 'readonly');
      if (store === 'log') return req(os.getAll());
      const [keys, vals] = await Promise.all([req(os.getAllKeys()), req(os.getAll())]);
      return Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
    },
    async add(store, val) { return req((await tx(store, 'readwrite')).add(val)); },
    async clear(store) { return req((await tx(store, 'readwrite')).clear()); },
  };
}

export function createStore({ memory = false } = {}) {
  let be;
  try { be = memory || typeof indexedDB === 'undefined' ? memoryBackend() : idbBackend(); }
  catch { be = memoryBackend(); }
  const store = {
    get persistent() { return be.persistent; },
    async ready() {
      if (!be.persistent) return false;
      try { await be.all('kv'); return true; }
      catch { be = memoryBackend(); return false; }
    },
    getStates: () => be.all('states'),
    putState: (id, v) => be.put('states', id, v),
    async getSettings() { return (await be.get('kv', 'settings')) || {}; },
    putSettings: (s) => be.put('kv', 'settings', s),
    getKV: (k) => be.get('kv', k),
    putKV: (k, v) => be.put('kv', k, v),
    logReview: (e) => be.add('log', e),
    getLog: () => be.all('log'),
    async exportBackup() {
      return JSON.stringify({
        app: 'miaoren', v: 1, exportedAt: new Date().toISOString(),
        settings: await store.getSettings(), meta: (await be.get('kv', 'meta')) || {},
        states: await be.all('states'), log: await be.all('log'),
      });
    },
    async importBackup(text) {
      let d;
      try { d = JSON.parse(text); } catch { throw new Error('這不是秒認的備份檔。'); }
      if (!d || d.app !== 'miaoren' || typeof d.states !== 'object') throw new Error('這不是秒認的備份檔。');
      await be.clear('states'); await be.clear('log');
      for (const [k, v] of Object.entries(d.states)) await be.put('states', k, v);
      for (const e of d.log || []) await be.add('log', e);
      await be.put('kv', 'settings', d.settings || {});
      await be.put('kv', 'meta', d.meta || {});
      return Object.keys(d.states).length;
    },
  };
  return store;
}
