// Word and sentence recordings. One shared <audio> element; it must first play inside a tap on iOS.
let el = null;
let base = './';
let map = {};

// An empty clip: playing it inside the first tap lets iOS play later clips without a tap of their own
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let unlocked = false;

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
  /** which: 'w' word, 'w2' second pronunciation (stress shifts with part of speech), 's' sentence */
  play(id, which = 'w') {
    const f = map[id] && map[id][which];
    if (!f) return Promise.resolve(false);
    if (!el) { el = new Audio(); el.preload = 'auto'; }
    try { el.pause(); } catch { /* ignore */ }
    el.src = base + f;
    return el.play().then(() => true, () => false);
  },
  async playWord(id) {
    const ok = await voice.play(id, 'w');
    if (ok && map[id] && map[id].w2) {
      await new Promise((r) => { el.onended = r; setTimeout(r, 2500); });
      el.onended = null;
      return voice.play(id, 'w2');
    }
    return ok;
  },
  stop() { if (el) try { el.pause(); } catch { /* ignore */ } },
};
