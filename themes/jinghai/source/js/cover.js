// Loaded before the first paint, only on the first page of the public blog.
(() => {
  const root = document.documentElement;
  if (!location.hash) root.dataset.cover = 'open';

  window.addEventListener('DOMContentLoaded', () => {
    const cover = document.querySelector('.cover');
    const main = document.querySelector('main');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let animation;

    function done() {
      root.removeAttribute('data-cover');
      animation?.cancel();
      animation = null;
    }

    function sync() {
      if (!location.hash) {
        animation?.cancel();
        animation = null;
        root.dataset.cover = 'open';
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      if (!root.hasAttribute('data-cover')) return;
      if (animation) return done();
      root.dataset.cover = 'entering';
      main.focus({ preventScroll: true });
      if (motion.matches || !cover.animate || location.hash !== '#posts') return done();

      // One composited surface, independent of the hero's size and font metrics.
      animation = cover.animate([
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'scale(1.025)' }
      ], { duration: 520, easing: 'cubic-bezier(.37,0,.2,1)', fill: 'forwards' });
      animation.onfinish = done;
    }

    window.addEventListener('hashchange', sync);
    window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
    motion.addEventListener?.('change', () => { if (motion.matches && animation) done(); });
    if (location.hash && root.hasAttribute('data-cover')) sync();
  });
})();
