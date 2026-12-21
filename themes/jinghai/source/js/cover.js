// Loaded before the first paint, only on the first page of the public blog.
(() => {
  const root = document.documentElement;
  if (!location.hash) root.dataset.cover = 'open';

  window.addEventListener('DOMContentLoaded', () => {
    const cover = document.querySelector('.cover');
    const main = document.querySelector('main');
    const art = cover.querySelector('.cover-art');
    const sea = document.querySelector('.seascape');
    const openSea = document.querySelector('.open-sea');
    const watch = document.querySelector('.watch-sea');
    const dock = document.getElementById('site-nav');
    const sky = window.jinghaiSky;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let animation;
    let width;
    let viewing = false;
    let returning = false;
    const layers = [];
    const rhythms = {
      silk:   { duration: 820, easing: 'cubic-bezier(.3,.07,.18,1)', lead: 0,    reveal: .32, lift: 16 },
      app:    { duration: 600, easing: 'cubic-bezier(.22,.78,.18,1)', lead: 0,    reveal: .24, lift: 12 },
      depth:  { duration: 760, easing: 'cubic-bezier(.28,.75,.18,1)', lead: .09,  reveal: .32, lift: 26 },
      cinema: { duration: 940, easing: 'cubic-bezier(.46,.04,.22,1)', lead: .025, reveal: .42, lift: 8 }
    };

    function stop() {
      root.removeAttribute('data-returning');
      root.style.removeProperty('--sea-gutter');
      if (!animation) return;
      animation.onfinish = null;
      animation.cancel();
      animation = null;
      for (const layer of layers.splice(0)) layer.cancel();
      cover.style.removeProperty('--flight');
      cover.style.removeProperty('--cover-height');
    }

    function done() {
      stop();
      if (root.dataset.cover === 'watching') {
        if (viewing) {
          root.dataset.cover = 'open';
          watch.focus({ preventScroll: true });
          return;
        }
        sky.watchMode(false);
        root.removeAttribute('data-cover');
        openSea.focus({ preventScroll: true });
        return;
      }
      root.removeAttribute('data-cover');
      document.dispatchEvent(new Event('jinghai:entered'));
    }

    // Use the same cover-fit geometry as the sea renderer. Match the actual
    // horizon and the two text baselines without stretching a page snapshot.
    function plate(element) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const scale = Math.max(box.width / 1672, box.height / 941);
      const x = box.left + (box.width - 1672 * scale) * Number(style.getPropertyValue('--sea-x') || .5);
      const y = box.top + (box.height - 941 * scale) * Number(style.getPropertyValue('--sea-y') || .5);
      return { x, y, scale, box };
    }

    // Sample before cancelling the initial rise. A quick click can land on
    // any frame, including before the subtitle or the chevron has appeared.
    function snapshot() {
      const start = new Map();
      for (const el of document.querySelectorAll('.cover-copy > *, .cover .brand, .cover-cue, .sea-toggle')) {
        start.set(el, { box: el.getBoundingClientRect(), opacity: getComputedStyle(el).opacity || '1' });
      }
      return start;
    }

    function settle(start, rhythm) {
      if (!art || !sea) return cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
      const from = plate(art);
      const to = plate(sea);
      const silk = rhythm === rhythms.silk;
      const { duration, easing, lead, reveal, lift } = rhythm;
      const timing = { duration, easing, fill: 'both' };
      const moves = [];
      const translate = (a, b) => 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px)';
      function queue(el, frames, delay = 0, finish = 1) {
        if (el) moves.push([el, frames, { ...timing, delay: delay * duration, duration: (finish - delay) * duration }]);
      }

      // In portrait the title starts above the ring and ends below it.
      // Move with the landscape instead of crossing it in the other direction.
      const title = start.get(cover.querySelector('h1'));
      const landing = main.querySelector('.hero h1');
      const portrait = silk && title && landing && landing.getBoundingClientRect().top > title.box.top + 40;
      if (portrait) queue(landing.parentElement, [
        { opacity: 0, transform: 'translateY(16px)' },
        { opacity: 1, transform: 'none' }
      ], .36);
      for (const [el, first] of start) {
        const box = el.getBoundingClientRect();
        const initial = { transform: translate(first.box, box), opacity: first.opacity };
        if (el.matches('.brand')) {
          const brand = document.querySelector('.site-header .brand');
          if (brand) queue(brand, [{ transform: translate(first.box, brand.getBoundingClientRect()) }, { transform: 'none' }]);
        } else if (el.matches('.cover-cue')) {
          queue(el, [initial, { transform: initial.transform + ' scale(.97)', opacity: 0 }], 0, .22);
        } else if (el.matches('.sea-toggle')) {
          // Move the pause control only while invisible, leaving room for the pen.
          queue(el, [initial, { transform: initial.transform, opacity: 0, offset: .24 },
            { transform: 'translateY(5px)', opacity: 0, offset: .78 }, { transform: 'none', opacity: 1 }]);
        } else if (portrait) {
          queue(el, [initial, { transform: initial.transform + ' translateY(-24px)', opacity: 0 }], 0, .36);
        } else {
          const end = main.querySelector('.hero ' + el.localName);
          if (!end) continue;
          const size = parseFloat(getComputedStyle(end).fontSize) / parseFloat(getComputedStyle(el).fontSize) || 1;
          const transform = translate(end.getBoundingClientRect(), box) + ' scale(' + size + ')';
          queue(el, [initial, { transform, opacity: 1, color: getComputedStyle(end).color }], lead * (el.matches('p') ? 1.5 : 1));
        }
      }
      if (dock) queue(dock, [
        { opacity: 0, translate: '0 24px', scale: '.92' },
        { opacity: 1, translate: '0 0', scale: '1' }
      ], reveal + .06, .93);
      for (const el of document.querySelectorAll('.site-header > :not(.brand), .section-bar, .post-item:first-of-type')) {
        if (getComputedStyle(el).visibility === 'hidden') continue;
        const nav = el.closest('.site-header');
        const delay = reveal + (el.matches('.post-item') ? .1 : 0);
        queue(el, [{ opacity: 0, translate: '0 ' + (nav ? -5 : lift) + 'px' },
          { opacity: 1, translate: '0 0' }], delay, nav ? .86 : 1);
      }
      for (const args of moves) layers.push(args[0].animate(args[1], args[2]));
      return fly(from, to, timing, silk);
    }

    function fly(from, to, timing, silk, expand = false, edge = to.box.bottom) {
      const ratio = to.scale / from.scale;
      const dx = to.x - from.box.left - (from.x - from.box.left) * ratio;
      const dy = to.y - from.box.top - (from.y - from.box.top) * ratio;
      // Keep the live plate opaque to the last pixel. An early dissolve would
      // show two different horizons and leave the water motionless at the end.
      const camera = [{ transform: 'none' }];
      if (silk) {
        // A 2% push towards the ring while the frame closes. Keep the same
        // optical centre at each point on the path. No per-frame layout.
        const cx = from.x - from.box.left + 1185 * from.scale;
        const cy = from.y - from.box.top + 390 * from.scale;
        for (let i = 1; i < 8; i++) {
          const offset = i / 8;
          const push = .02 * Math.sin(Math.PI * offset);
          const x = dx * offset - cx * push, y = dy * offset - cy * push;
          const zoom = 1 + (ratio - 1) * offset + push;
          camera.push({ offset, transform: 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')' });
        }
      }
      camera.push({ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + ratio + ')' });
      const bottom = Math.max(0, innerHeight - edge);
      const radius = getComputedStyle(sea.closest('.horizon') || sea).borderBottomLeftRadius || '0px';
      // Keep the end of the gradient at the bottom of the live photograph.
      // A growing feather avoids exposing its lower edge in portrait.
      const crop = [
        { '--shore-blend': '0', maskPosition: '0px 0px', clipPath: 'inset(0 0 0 0 round 0 0 0 0)' },
        { '--shore-blend': '1', maskPosition: '0px ' + (-bottom) + 'px',
          clipPath: 'inset(0 0 ' + bottom + 'px 0 round 0 0 ' + radius + ' ' + radius + ')' }
      ];
      if (expand) {
        reverseFrames(camera);
        crop.reverse();
      }
      layers.push(art.animate(camera, timing));
      return cover.animate(crop, timing);
    }

    function reverseFrames(frames) {
      frames.reverse();
      for (const frame of frames) if (frame.offset != null) frame.offset = 1 - frame.offset;
    }

    // The viewer borrows the existing cover and sea clock. Preserve the
    // journal scroll position, including any scroll-driven parallax.
    function view(on, instant = false) {
      returning = false;
      if (viewing === on) return;
      viewing = on;
      if (!on) sky.clearSplashes();
      if (animation && root.dataset.cover === 'watching' && animation.reverse && !instant) {
        for (const effect of [...layers, animation]) effect.reverse();
        return;
      }
      stop();
      if (on) sky.watchMode(true, leaveSea);
      const moving = !instant && !motion.matches && cover.animate;
      let to, edge, title, pause;
      if (moving) {
        // Measure the list before locking scroll and disabling its timeline.
        root.removeAttribute('data-cover');
        to = plate(sea);
        edge = sea.closest('.horizon').getBoundingClientRect().bottom;
        const copy = getComputedStyle(main.querySelector('.hero > div'));
        title = { opacity: copy.opacity || '1', transform: copy.transform || 'none' };
        pause = document.querySelector('.sea-toggle').getBoundingClientRect();
        root.style.setProperty('--sea-gutter', Math.max(0, innerWidth - root.clientWidth) + 'px');
      }
      root.dataset.cover = 'watching';
      root.toggleAttribute('data-returning', !on);
      if (!moving) return done();
      width = innerWidth;
      const { duration, easing } = rhythms[root.dataset.motion] || rhythms.silk;
      const timing = { duration, easing, fill: 'both' };
      cover.style.setProperty('--cover-height', innerHeight + 'px');
      cover.style.setProperty('--flight', duration + 'ms');
      const toggle = document.querySelector('.sea-toggle');
      const end = toggle.getBoundingClientRect();
      const delta = 'translate(' + (pause.left - end.left) + 'px,' + (pause.top - end.top) + 'px)';
      const from = plate(art);
      function move(el, frames) {
        if (!on) reverseFrames(frames);
        layers.push(el.animate(frames, timing));
      }
      move(document.querySelector('.site-header'), [
        { opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-7px)', offset: .34 }, { opacity: 0 }
      ]);
      if (dock) move(dock, [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(18px) scale(.94)', offset: .32 },
        { opacity: 0, transform: 'translateY(18px) scale(.94)' }
      ]);
      move(main.querySelector('.hero > div'), [
        title, { opacity: 0, transform: 'translateY(-12px)', offset: .32 }, { opacity: 0 }
      ]);
      move(toggle, [
        { opacity: 1, transform: delta }, { opacity: 0, transform: delta, offset: .2 },
        { opacity: 0, transform: 'none', offset: .68 }, { opacity: 1, transform: 'none' }
      ]);
      move(watch, [
        { opacity: 0 }, { opacity: 0, offset: .68 }, { opacity: 1 }
      ]);
      animation = fly(from, to, timing, true, on, edge);
      animation.onfinish = done;
    }

    function leaveSea() {
      if (!viewing || returning) return;
      if (!history.state?.jinghaiSea) return view(false);
      returning = true;
      history.back();
    }

    if (openSea && sky?.watchMode) {
      openSea.hidden = false;
      openSea.addEventListener('click', () => {
        if (root.hasAttribute('data-cover')) return;
        // Keep the public URL at #posts. Back dismisses the viewer, and
        // opening it again replaces the previous forward entry.
        try { history.pushState({ ...history.state, jinghaiSea: true }, ''); } catch {}
        view(true);
      });
      window.addEventListener('popstate', () => view(Boolean(history.state?.jinghaiSea)));
      if (history.state?.jinghaiSea) view(true, true);
    }

    function sync() {
      if (viewing) return;
      if (!location.hash) {
        stop();
        root.dataset.cover = 'open';
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      if (!root.hasAttribute('data-cover')) return;
      if (animation) return done();
      const moving = !motion.matches && cover.animate && location.hash === '#posts';
      const rhythm = rhythms[root.dataset.motion] || rhythms.silk;
      const start = moving && snapshot();
      if (moving) {
        width = innerWidth;
        cover.style.setProperty('--cover-height', innerHeight + 'px');
        cover.style.setProperty('--flight', rhythm.duration + 'ms');
      }
      root.dataset.cover = 'entering';
      main.focus({ preventScroll: true });
      if (!moving) return done();

      animation = settle(start, rhythm);
      animation.onfinish = done;
    }

    window.addEventListener('hashchange', sync);
    window.addEventListener('resize', () => {
      // Mobile toolbars change only the viewport height. The outgoing frame
      // keeps its measured height and scrolls together with the content.
      if (animation && width !== innerWidth) done();
    });
    window.addEventListener('pagehide', () => {
      if (animation) done();
      if (viewing) view(false, true);
    });
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      if (openSea && sky?.watchMode && history.state?.jinghaiSea) view(true, true);
      else sync();
    });
    motion.addEventListener?.('change', () => { if (motion.matches && animation) done(); });
    if (location.hash && root.hasAttribute('data-cover')) sync();
  });
})();
