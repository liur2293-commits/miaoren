// Feedback motion with GSAP (loaded as js/vendor/gsap.min.js, global `gsap`).
// Chrome and navigation stay quiet (taste-skill tokens: ease cubic-bezier(.2,.8,.2,1), transform/opacity only);
// the answer moments are allowed a little bounce, because strong feedback is the point of this app.
// Under prefers-reduced-motion everything rests: no tweens run and nothing is left hidden.
const g = () => window.gsap;
const calm = () => !g() || matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'power3.out';

export const motion = {
  /** A new card arrives: the prompt settles, then the choices follow one after another. */
  enter(prompt, items = []) {
    if (calm()) return;
    const tl = g().timeline({ defaults: { ease: EASE } });
    if (prompt) tl.from(prompt, { y: 14, autoAlpha: 0, duration: 0.28, clearProps: 'all' });
    if (items.length) tl.from(items, { y: 10, autoAlpha: 0, duration: 0.22, stagger: 0.045, clearProps: 'all' }, prompt ? '-=0.12' : 0);
  },
  choices(items) {
    if (calm() || !items.length) return;
    g().from(items, { y: 10, autoAlpha: 0, duration: 0.22, stagger: 0.045, ease: EASE, clearProps: 'all' });
  },
  /** Right answer: the chosen row pops, the card nods. */
  correct(stage, row) {
    if (calm()) return;
    const tl = g().timeline();
    if (row) tl.fromTo(row, { scale: 1 }, { scale: 1.045, duration: 0.12, ease: 'power2.out', yoyo: true, repeat: 1 }, 0);
    if (row) tl.fromTo(row.querySelector('.bub'), { scale: 0.6 }, { scale: 1, duration: 0.45, ease: 'back.out(3)' }, 0);
    tl.fromTo(stage, { y: 0 }, { y: -4, duration: 0.1, ease: 'power2.out', yoyo: true, repeat: 1, clearProps: 'transform' }, 0);
  },
  /** Wrong answer: the card shakes, the right row is pointed out. */
  wrong(stage, rightRow) {
    if (calm()) return;
    g().to(stage, { keyframes: { x: [0, -9, 8, -5, 3, 0] }, duration: 0.42, ease: 'none', clearProps: 'transform' });
    if (rightRow) g().fromTo(rightRow, { scale: 0.97 }, { scale: 1, duration: 0.5, delay: 0.25, ease: 'back.out(2.2)', clearProps: 'transform' });
  },
  /** "想不起來": no shake, the right row is pointed out. */
  show(rightRow) {
    if (calm() || !rightRow) return;
    g().fromTo(rightRow, { scale: 0.97 }, { scale: 1, duration: 0.5, delay: 0.15, ease: 'back.out(2.2)', clearProps: 'transform' });
  },
  combo(el) {
    if (calm() || !el.textContent) return;
    g().fromTo(el, { scale: 1.5 }, { scale: 1, duration: 0.45, ease: 'back.out(3)', overwrite: 'auto' });
  },
  /** Progress bars are scaled, never resized (no layout work). */
  bar(el, fraction) {
    const f = Math.max(0, Math.min(1, fraction));
    if (calm()) { el.style.transform = `scaleX(${f})`; return; }
    g().to(el, { scaleX: f, duration: 0.35, ease: EASE, overwrite: 'auto' });
  },
  feedback(panel) {
    if (calm() || !panel) return;
    g().from(panel, { y: 10, autoAlpha: 0, duration: 0.26, ease: EASE, clearProps: 'all' });
  },
  /** End screen: the score counts up, the three numbers follow. */
  finish(root, scoreEl, value, suffix = '') {
    if (calm()) { scoreEl.textContent = value + suffix; return; }
    const o = { v: 0 };
    const tl = g().timeline({ defaults: { ease: EASE } });
    tl.from(root.children, { y: 16, autoAlpha: 0, duration: 0.32, stagger: 0.06, clearProps: 'all' });
    tl.to(o, { v: value, duration: 0.9, ease: 'power2.out', onUpdate: () => { scoreEl.textContent = Math.round(o.v) + suffix; } }, 0.1);
    tl.fromTo(scoreEl, { scale: 0.8 }, { scale: 1, duration: 0.6, ease: 'back.out(2.5)' }, 0.1);
  },
};
