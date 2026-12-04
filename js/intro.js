// Opening animation: English words burst out from the centre while the name settles, about 1.5 s.
// Tap anywhere to skip. Skipped entirely under prefers-reduced-motion, without GSAP, or when turned off.
const WORDS = ['remember', 'focus', 'learn', 'speed', 'memory', 'review', 'recall', 'master', 'fluent', 'sharp',
  'quick', 'brain', 'practice', 'goal', 'daily', 'exam', 'read', 'word', 'win', 'progress', 'instant', 'clear',
  'repeat', 'confident', 'strong', 'ready', 'notice', 'achieve'];

export function playIntro({ enabled = true } = {}) {
  const g = window.gsap;
  if (!enabled || !g || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  return new Promise((resolve) => {
    const layer = document.createElement('div');
    layer.className = 'intro';
    layer.setAttribute('aria-hidden', 'true');
    const brand = document.createElement('div');
    brand.className = 'intro-brand';
    brand.innerHTML = '<span class="timing"></span>秒認';
    const words = WORDS.map((w, i) => {
      const s = document.createElement('span');
      s.className = 'intro-word' + (i % 3 === 0 ? ' mark' : '');
      s.textContent = w;
      layer.append(s);
      return s;
    });
    layer.append(brand);
    document.body.append(layer);

    const W = innerWidth, H = innerHeight;
    const rand = (a, b) => a + Math.random() * (b - a);
    // scatter outward from the centre, keeping a clear ring around the name
    const pos = words.map(() => { const a = rand(0, Math.PI * 2), r = rand(0.22, 0.62); return { x: Math.cos(a) * r * W, y: Math.sin(a) * r * H * 0.85 }; });
    let finished = false;
    const done = () => { if (finished) return; finished = true; tl.kill(); layer.remove(); resolve(); };
    const tl = g.timeline({ onComplete: done, defaults: { ease: 'power3.out' } });
    tl.set(words, { xPercent: -50, yPercent: -50, left: '50%', top: '50%' })
      .fromTo(words, { x: 0, y: 0, scale: 0.2, autoAlpha: 0, rotation: 0 }, {
        x: (i) => pos[i].x, y: (i) => pos[i].y,
        rotation: () => rand(-35, 35), scale: () => rand(0.8, 1.7), autoAlpha: 1,
        duration: 0.75, ease: 'expo.out', stagger: { amount: 0.22, from: 'random' },
      }, 0.05)
      .fromTo(brand, { scale: 0.5, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.45, ease: 'back.out(2.2)' }, 0.25)
      .to(words, { autoAlpha: 0, scale: '+=0.3', duration: 0.35, ease: 'power1.in', stagger: { amount: 0.1, from: 'random' } }, 0.95)
      .to(layer, { autoAlpha: 0, duration: 0.3 }, 1.25);
    layer.addEventListener('pointerdown', done, { once: true });
    setTimeout(done, 2600);              // never block the app, even if animation frames are throttled
  });
}
