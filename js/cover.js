// Loaded before the first paint, only on the first page of the public blog.
(() => {
  const root = document.documentElement;
  if (!location.hash) root.dataset.cover = 'open';

  window.addEventListener('DOMContentLoaded', () => {
    const cover = document.querySelector('.cover');
    const copy = cover.querySelector('.cover-copy');
    const target = document.querySelector('.hero');
    const main = document.querySelector('main');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let animation;

    function sync() {
      animation?.cancel();
      if (!location.hash) {
        root.dataset.cover = 'open';
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      if (!root.hasAttribute('data-cover')) return;
      const from = copy.getBoundingClientRect();
      root.dataset.cover = 'entering';
      main.focus({ preventScroll: true });
      const done = () => root.removeAttribute('data-cover');
      if (motion.matches || !cover.animate || location.hash !== '#posts') return done();

      const rect = target.getBoundingClientRect();
      const end = target.querySelector('div').getBoundingClientRect();
      const timing = { duration: 560, easing: 'cubic-bezier(.22,.74,.19,1)' };
      const inset = [rect.top, innerWidth - rect.right, innerHeight - rect.bottom, rect.left];
      const move = 'translate(' + (end.left - from.left) + 'px,' + (end.top - from.top) + 'px)';
      copy.animate([{ transform: 'none' }, { transform: move + ' scale(' + end.width / from.width + ')' }], timing);
      animation = cover.animate([
        { clipPath: 'inset(0px round 0px)', opacity: 1 },
        { opacity: 1, offset: .45 },
        { clipPath: 'inset(' + inset.join('px ') + 'px round 10px)', opacity: 0 }
      ], timing);
      animation.onfinish = done;
    }

    window.addEventListener('hashchange', sync);
    window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
    if (location.hash && root.hasAttribute('data-cover')) sync();
  });
})();
