// iPhone Safari plays its system "tick" when a real tap toggles <input type="checkbox" switch>.
// WebKit ignores programmatic clicks for this, so every tappable control is a <label> wrapping a hidden switch:
// the user's own tap lands on the label and toggles the switch. One tick per tap; no strength or pattern control.

/**
 * Build a tappable label. `onActivate` runs once (double taps are ignored) and slightly after the tap,
 * so the label is still in the page when the browser forwards the tap to its switch.
 * @param {string} cls
 * @param {string} html
 * @param {() => void} onActivate
 * @param {{haptic?: boolean, once?: boolean}} [opts]
 */
export function tapLabel(cls, html, onActivate, { haptic = true, once = true } = {}) {
  const l = document.createElement('label');
  l.className = cls;
  l.innerHTML = html;
  l.tabIndex = 0;
  l.setAttribute('role', 'button');
  if (haptic) {
    const i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', '');
    i.className = 'hap'; i.tabIndex = -1; i.setAttribute('aria-hidden', 'true');
    l.prepend(i);
  }
  let busy = false;
  const fire = () => {
    if (busy) return;
    if (once) busy = true;
    onActivate();
  };
  l.addEventListener('click', (e) => { if (e.target.tagName === 'INPUT') return; setTimeout(fire, 30); });
  l.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); } });
  return l;
}

/** Whether an answer option should tick, given the setting 'all' | 'wrong' | 'off'. */
export function optionHaptic(mode, isAnswer) {
  if (mode === 'off') return false;
  if (mode === 'wrong') return !isAnswer;
  return true;
}

/** Whether other controls (next, reveal, start) should tick. */
export const controlHaptic = (mode) => mode === 'all';
