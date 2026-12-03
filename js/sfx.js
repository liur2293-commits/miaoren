// Feedback sounds, synthesized on the fly (no sample files). iPhone speakers lose most energy below ~400 Hz,
// so the sounds sit at 500 Hz–4 kHz with harmonic-rich waves, through a tanh saturator for loudness.
let ctx = null, master = null, outG = null, volume = 1;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 2.2;
    const shaper = ctx.createWaveShaper();
    const n = 2048, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); }
    shaper.curve = curve; shaper.oversample = '2x';
    outG = ctx.createGain(); outG.gain.value = volume;
    master.connect(shaper); shaper.connect(outG); outG.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function note(f, t0, dur, type, peak, slideTo, filt) {
  const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  let node = o;
  if (filt) { const bq = c.createBiquadFilter(); bq.type = 'lowpass'; bq.frequency.value = filt; o.connect(bq); node = bq; }
  node.connect(g); g.connect(master);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
const now = () => { const c = ac(); return c ? c.currentTime + 0.01 : null; };

export const sfx = {
  setVolume(v) { volume = Math.max(0, Math.min(1, v)); if (outG) outG.gain.value = volume; },
  setSilentSwitchOverride(on) {
    try { if ('audioSession' in navigator) navigator.audioSession.type = on ? 'playback' : 'ambient'; } catch { /* not supported */ }
  },
  unlock() { ac(); },
  correct() { const t = now(); if (t === null || !volume) return;
    note(1046.5, t, 0.12, 'square', 0.32, null, 5000); note(1046.5, t, 0.12, 'triangle', 0.5);
    note(1568, t + 0.09, 0.34, 'square', 0.34, null, 5200); note(1568, t + 0.09, 0.34, 'triangle', 0.55);
    note(3136, t + 0.09, 0.26, 'sine', 0.18); },
  wrong() { const t = now(); if (t === null || !volume) return;
    note(415, t, 0.38, 'sawtooth', 0.5, 262, 2600); note(421, t, 0.38, 'sawtooth', 0.42, 266, 2600);
    note(830, t, 0.2, 'square', 0.22, 524, 1800); },
  combo(n) { const t = now(); if (t === null || !volume) return;
    const b = 784 * Math.pow(2, Math.min(n, 12) / 12);
    [1, 1.26, 1.5, 2].forEach((m, i) => {
      const d = i === 3 ? 0.3 : 0.1;
      note(b * m, t + i * 0.055, d, 'square', 0.36, null, 6000); note(b * m, t + i * 0.055, d, 'triangle', 0.4);
    }); },
  finish() { const t = now(); if (t === null || !volume) return;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => { note(f, t + i * 0.1, 0.24, 'square', 0.32, null, 6000); note(f, t + i * 0.1, 0.24, 'triangle', 0.45); });
    [1046.5, 1318.5, 1568].forEach((f) => { note(f, t + 0.42, 0.9, 'triangle', 0.35); note(f * 2, t + 0.42, 0.7, 'sine', 0.12); }); },
  tap() { const t = now(); if (t === null || !volume) return; note(2200, t, 0.04, 'square', 0.2, null, 6000); },
};
