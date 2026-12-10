// Word and sentence recordings. One shared <audio> element; it must first play inside a tap on iOS.
let el = null;
let base = './';
let map = {};

// An empty clip: playing it inside the first tap lets iOS play later clips without a tap of their own
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let unlocked = false;
let seq = 0;
const fetched = new Set();           // clips already asked for in this visit                          // bumps on every new sequence so an older one stops

export const voice = {
  /** Call synchronously inside a tap. */
  unlock() {
    if (unlocked) return;
    if (!el) { el = new Audio(); el.preload = 'auto'; }
    el.src = SILENT;
    const p = el.play();
    if (p && p.then) p.then(() => { unlocked = true; }, () => {});
  },
  setMap(m, root = './') { map = m || {}; base = root; },
  has(id, which = 'w') { return !!(map[id] && map[id][which]); },
  /** which: 'w' word, 'w2' second pronunciation (stress shifts with part of speech), 's' / 's2' / 's3' the card's sentences */
  play(id, which = 'w') {
    const f = map[id] && map[id][which];
    if (!f) return Promise.resolve(false);
    if (!el) { el = new Audio(); el.preload = 'auto'; }
    try { el.pause(); } catch { /* ignore */ }
    el.src = base + f;
    return el.play().then(() => true, () => false);
  },
  /** Play several recordings of one card in a row ('w', 'w2', 's'...); a later call or stop() cancels the rest. */
  async playSeq(id, keys) {
    const my = ++seq;
    let played = false;
    for (const k of keys) {
      if (my !== seq) return played;
      if (!(map[id] && map[id][k])) continue;
      if (played) await new Promise((r) => setTimeout(r, k[0] === 's' ? 350 : 150));
      if (my !== seq) return played;
      const ok = await voice.play(id, k);
      if (!ok) return played;
      played = true;
      await new Promise((r) => { const t = setTimeout(r, 9000); el.onended = () => { clearTimeout(t); r(); }; });
      el.onended = null;
    }
    return played;
  },
  playWord(id) { return voice.playSeq(id, ['w', 'w2']); },
  /** key: which of the card's sentences ('s', 's2', 's3'; see sent.js sentKey) */
  playSentence(id, key = 's') { return voice.playSeq(id, [key]); },
  playAll(id, key = 's') { return voice.playSeq(id, ['w', 'w2', key]); },
  /** Fetch a card's recordings ahead of time, so the first play does not wait on the network
   *  (an uncached clip took 0.5–14 s to start; a cached one about 20 ms). The service worker keeps them. */
  prefetch(ids, keys = ['w', 'w2', 's', 's2', 's3']) {
    for (const id of ids) for (const k of keys) {
      const f = map[id] && map[id][k];
      if (!f || fetched.has(f)) continue;
      fetched.add(f);
      fetch(base + f).catch(() => fetched.delete(f));
    }
  },
  stop() { seq++; if (el) try { el.pause(); } catch { /* ignore */ } },
};
