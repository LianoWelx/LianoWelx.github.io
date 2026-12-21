// Loaded before the first paint, only on the first page of the public blog.
(() => {
  const root = document.documentElement;
  if (!location.hash) root.dataset.cover = 'open';

  window.addEventListener('DOMContentLoaded', () => {
    const cover = document.querySelector('.cover');
    const main = document.querySelector('main');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let animation;

    function stop() {
      if (!animation) return;
      animation.onfinish = null;
      animation.cancel();
      animation = null;
    }

    function done() {
      root.removeAttribute('data-cover');
      stop();
    }

    function sync() {
      if (!location.hash) {
        stop();
        root.dataset.cover = 'open';
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      if (!root.hasAttribute('data-cover')) return;
      if (animation) return done();
      root.dataset.cover = 'entering';
      main.focus({ preventScroll: true });
      if (motion.matches || !cover.animate || location.hash !== '#posts') return done();

      // Keep both paintings at their final scale. The page beneath is already interactive.
      animation = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 420, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards'
      });
      animation.onfinish = done;
    }

    window.addEventListener('hashchange', sync);
    window.addEventListener('pagehide', () => { if (animation) done(); });
    window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
    motion.addEventListener?.('change', () => { if (motion.matches && animation) done(); });
    if (location.hash && root.hasAttribute('data-cover')) sync();
  });
})();
