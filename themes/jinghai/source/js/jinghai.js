(() => {
  const nav = document.getElementById('site-nav');
  const header = document.querySelector('.site-header');
  const toc = document.querySelector('.toc-panel');

  // A single highlight moves between equal-width slots without measuring the header.
  const items = Array.from(nav.querySelectorAll('a'));
  const controls = [...items, ...nav.querySelectorAll('button')];
  function aimAt(link) {
    const index = controls.indexOf(link);
    if (index < 0) nav.style.removeProperty('--over');
    else nav.style.setProperty('--over', index);
    nav.toggleAttribute('data-preview', index >= 0);
  }
  nav.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') aimAt(event.target.closest('a, button'));
  });
  nav.addEventListener('pointerleave', () => aimAt(nav.querySelector(':focus-visible')));
  nav.addEventListener('focusin', event => aimAt(event.target));
  nav.addEventListener('focusout', event => aimAt(event.relatedTarget));
  window.addEventListener('pagehide', () => aimAt(null));

  document.addEventListener('click', event => {
    if (toc && (!toc.contains(event.target) || event.target.closest('a'))) toc.open = false;
  });
  document.addEventListener('focusin', event => {
    if (toc && !toc.contains(event.target)) toc.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (toc?.open) {
      toc.open = false;
      toc.querySelector('summary').focus();
    }
  });

  const back = document.querySelector('.return');
  if (back && document.referrer) {
    const from = new URL(document.referrer);
    if (from.origin === location.origin && from.pathname !== location.pathname) {
      const home = new URL(back.href);
      if (from.pathname === home.pathname || from.pathname === home.pathname + 'index.html') {
        home.search = from.search;
        back.href = home.href;
      } else {
        back.href = from.href;
      }
    }
  }

  // Keep the reading column still when a modal hides a classic desktop scrollbar.
  document.getElementById('site-search')?.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const gutter = Math.max(0, innerWidth - document.documentElement.clientWidth);
    document.body.style.setProperty('--search-gutter', gutter + 'px');
  });

  // Cross-document transitions need no click interception. Leave history gestures
  // to the browser and use a small content animation only on older engines.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  // Only update the card under the pointer, at most once per painted frame.
  document.querySelectorAll('.post-item, .term').forEach(card => {
    let pending;
    let x, y;
    card.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch' || !fine.matches || reduced.matches) return;
      x = event.clientX;
      y = event.clientY;
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = null;
        if (reduced.matches || !fine.matches) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--x', Math.round(x - rect.left) + 'px');
        card.style.setProperty('--y', Math.round(y - rect.top) + 'px');
      });
    }, { passive: true });
  });

  const nativeTransition = 'CSSViewTransitionRule' in window;
  const root = document.documentElement;
  const continuous = () => !root.dataset.motion || root.dataset.motion === 'silk';
  const cardKey = 'jinghai-origin';
  const loadOrigin = () => {
    try { return JSON.parse(sessionStorage.getItem(cardKey)); } catch { return null; }
  };
  const saveOrigin = note => {
    try { sessionStorage.setItem(cardKey, JSON.stringify(note)); } catch { /* Native links work without storage. */ }
  };
  function cardBounds(card) {
    if (!card) return;
    const rect = card.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= innerHeight || !rect.width) return;
    const radius = getComputedStyle(card).borderTopLeftRadius || '22px';
    const inset = [rect.top, innerWidth - rect.right, innerHeight - rect.bottom, rect.left];
    return 'inset(' + inset.map(n => Math.round(n) + 'px').join(' ') + ' round ' + radius + ')';
  }
  const findPost = path => Array.from(document.querySelectorAll('.post-link')).find(link => link.pathname === path);
  const source = back && loadOrigin();
  // Some browsers omit the referring page. Recover only a recent click
  // from this site's archive; never follow arbitrary stored URLs.
  if (back && !document.referrer && source?.kind === 'open' && source.post === location.pathname &&
      typeof source.list === 'string' && Date.now() - source.time < 5000) {
    const archive = nav.querySelector('a[data-icon="archive"]');
    if (archive && source.list.startsWith(archive.pathname)) {
      const from = new URL(source.list, location.origin);
      if (from.origin === location.origin && from.pathname.startsWith(archive.pathname)) back.href = from.pathname;
    }
  }
  const isReaderFromList = source?.post === location.pathname && source?.list === back?.pathname;
  // Keep the exact list offset for the in-article return link. Home, search,
  // new tabs and browser history retain their own native scroll behaviour.
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey) return;
    const link = event.target.closest('a');
    if (!link || link.target || link.hasAttribute('download') || link.origin !== location.origin) return;
    if (link.matches('.post-link') && link.closest('.post-item')) {
      const bounds = continuous() ? undefined : cardBounds(link.closest('.post-item'));
      saveOrigin({ list: location.pathname, post: link.pathname, y: window.scrollY,
        w: innerWidth, h: innerHeight, bounds, kind: 'open', time: Date.now() });
    } else if (link === back && isReaderFromList) {
      saveOrigin({ ...source, kind: 'close', time: Date.now() });
    } else if (link.pathname !== location.pathname) {
      saveOrigin(null);
    }
  });
  const note = loadOrigin();
  const fresh = note && Date.now() - note.time < 5000;
  const returning = fresh && note.kind === 'close' && note.list === location.pathname && findPost(note.post);
  function restoreOffset() {
    if (!returning) return;
    if (note.w === innerWidth && Number.isFinite(note.y)) {
      window.scrollTo({ top: note.y, behavior: 'instant' });
    } else returning.scrollIntoView({ block: 'center', behavior: 'instant' });
    header?.classList.toggle('scrolled', window.scrollY > 22);
  }
  if (returning) {
    saveOrigin(null);
    if (!nativeTransition) restoreOffset();
  }

  function sectionDirection(path) {
    const before = items.findIndex(item => item.pathname === path);
    const after = items.findIndex(item => item.hasAttribute('aria-current'));
    if (before < 0 || after < 0 || before === after) return 'page';
    return after > before ? 'next' : 'previous';
  }

  // The photograph moves independently of the typography and the glass bar.
  function matchPicture(transition, otherPage, entering) {
    if (!transition || !otherPage || reduced.matches) return;
    const path = new URL(otherPage).pathname;
    if (path === location.pathname) return;
    const link = findPost(path);
    const record = loadOrigin();
    const fromList = entering ? fresh && note.kind === 'open' && note.post === location.pathname && note.list === path
      : isReaderFromList && record?.kind === 'close' && record.list === path;
    const silk = continuous();
    if (entering) {
      // The mobile browser bar can change height during navigation. Silk
      // uses live rectangles; only the old aperture needs an exact height.
      const opening = fromList && note.w === innerWidth && (silk || note.h === innerHeight);
      const closing = returning && returning === link;
      let direction = opening ? 'open' : closing ? 'close' : 'page';
      if (silk) {
        if (direction === 'page') direction = sectionDirection(path);
      } else {
        const aperture = opening ? note.bounds : closing && cardBounds(link.closest('.post-item'));
        if (aperture) root.style.setProperty('--card-window', aperture);
        else direction = 'page';
      }
      root.dataset.trip = direction;
    }
    const art = fromList ? document.querySelector('.reader .post-art') : link?.querySelector('.post-art');
    const rect = art?.getBoundingClientRect();
    const visible = rect && rect.bottom > 0 && rect.top < innerHeight;
    if (silk && header) header.style.viewTransitionName = 'site-bar';
    if (visible && root.dataset.motion !== 'cinema') {
      art.style.viewTransitionName = 'entry-art';
      // Both pages use the same file, cropped differently. Fill the moving
      // frame with one decoded source instead of blending the two crops.
      if (entering && silk && ['open', 'close'].includes(root.dataset.trip)) {
        const image = art.querySelector('img');
        if (image?.naturalWidth && image.currentSrc) {
          root.style.setProperty('--artwork', 'url(' + JSON.stringify(image.currentSrc) + ')');
          root.dataset.artwork = '';
        }
      }
    }
    const clear = () => {
      if (art) art.style.viewTransitionName = '';
      if (silk && header) header.style.viewTransitionName = '';
      if (entering) {
        delete root.dataset.trip;
        delete root.dataset.artwork;
        root.style.removeProperty('--artwork');
        root.style.removeProperty('--card-window');
      }
    };
    transition.finished.then(clear, clear);
  }
  function skip(transition) {
    if (!transition) return;
    // Skipping a pending capture intentionally rejects its ready promise.
    transition.ready?.catch(() => {});
    transition.skipTransition();
  }
  window.addEventListener('pageswap', event => {
    if (event.activation?.navigationType === 'traverse' || reduced.matches) {
      skip(event.viewTransition);
    } else matchPicture(event.viewTransition, event.activation?.entry?.url, false);
  });
  window.addEventListener('pagereveal', event => {
    const activation = window.navigation?.activation;
    if (activation?.navigationType === 'traverse') return;
    // Replaying the cover already has its own entrance. Never layer a
    // document transition on top when a preview restarts from the reader.
    if (root.hasAttribute('data-cover')) {
      skip(event.viewTransition);
      return;
    }
    if (returning && nativeTransition && !event.persisted) restoreOffset();
    matchPicture(event.viewTransition, activation?.from?.url, true);
  });
  const marker = 'jinghai-title';
  function rememberArticle(event) {
    if (reduced.matches || event.defaultPrevented || event.button ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('.post-link');
    if (!link || link.origin !== location.origin || link.target || link.hasAttribute('download')) return;
    const title = link.querySelector('.post-title');
    if (!title) return;
    const { top, bottom } = title.getBoundingClientRect();
    if (bottom <= 0 || top >= innerHeight) return;
    try {
      sessionStorage.setItem(marker, JSON.stringify({ path: link.pathname, top, time: Date.now() }));
    } catch { /* Storage is optional in private browsing. */ }
  }

  function enterArticle() {
    let start;
    try {
      const value = sessionStorage.getItem(marker);
      if (!value) return;
      sessionStorage.removeItem(marker);
      start = JSON.parse(value);
    } catch { return; }
    const title = document.querySelector('.reader .post-head .post-title');
    if (!title?.animate || reduced.matches || start?.path !== location.pathname ||
        Date.now() - start.time > 1800 || location.hash) return;
    // Keep the direction of travel without flying across the reader.
    const dy = Math.round(Math.max(-10, Math.min(10, start.top - title.getBoundingClientRect().top)));
    return title.animate([
      { opacity: .65, transform: 'translateY(' + dy + 'px)' },
      { opacity: 1, transform: 'none' }
    ], { duration: 260, easing: 'cubic-bezier(.22, .78, .18, 1)' });
  }
  if (!nativeTransition) {
    document.addEventListener('click', rememberArticle);
    const navigation = performance.getEntriesByType?.('navigation')[0];
    if (!navigation || navigation.type === 'navigate') {
      let arrival = enterArticle();
      if (!arrival && !location.hash && !reduced.matches && !document.documentElement.hasAttribute('data-cover')) {
        const main = document.querySelector('main:not(.reader)');
        arrival = main?.animate?.([{ opacity: .7 }, { opacity: 1 }], { duration: 190, easing: 'ease-out' });
      }
      if (arrival) {
        const stop = () => arrival.cancel();
        window.addEventListener('pagehide', stop, { once: true });
        reduced.addEventListener?.('change', stop, { once: true });
      }
    }
  }

  // Prefetch only on intent, without delaying any click.
  const requested = new Set();
  function prefetch(event) {
    const link = event.target.closest('a[data-post-link], #site-nav a, .site-header .brand, .return');
    if (!link || navigator.connection?.saveData || requested.has(link.href)) return;
    if (link.origin !== location.origin || link.pathname === location.pathname) return;
    requested.add(link.href);
    const hint = document.createElement('link');
    hint.rel = 'prefetch';
    hint.href = link.href;
    document.head.append(hint);
  }
  document.addEventListener('pointerover', prefetch);
  document.addEventListener('focusin', prefetch);

  const topLink = document.querySelector('.back-top');
  const progress = document.querySelector('.read-progress');
  let lastScroll = 0;
  let frame;
  function updateScroll() {
    frame = null;
    // Finish geometry reads before changing the sticky controls.
    const offset = window.scrollY;
    const height = progress ? document.documentElement.scrollHeight - window.innerHeight : 0;
    const hideLink = offset < 480;
    if (topLink.hidden !== hideLink) topLink.hidden = hideLink;
    header?.classList.toggle('scrolled', offset > 22);
    if (!progress) return;
    // Hide only after a deliberate downward scroll in the reader. Keep the
    // end of the article and keyboard navigation accessible, even after bounce.
    const y = Math.max(0, Math.min(offset, height));
    if (y < 60 || height-y < 24 || y < lastScroll-6) nav.toggleAttribute('data-tucked',false);
    else if (y > lastScroll+12 && !nav.contains(document.activeElement)) nav.toggleAttribute('data-tucked',true);
    if (Math.abs(y-lastScroll) > 12) lastScroll = y;
    const fraction = height > 0 ? y / height : 0;
    progress.style.transform = 'scaleX(' + fraction + ')';
  }
  function scheduleScroll() {
    if (!frame) frame = requestAnimationFrame(updateScroll);
  }
  window.addEventListener('scroll', scheduleScroll, { passive: true });
  window.addEventListener('resize', scheduleScroll);
  window.addEventListener('pageshow', scheduleScroll);
  if (progress && 'ResizeObserver' in window) new ResizeObserver(scheduleScroll).observe(document.body);

  document.querySelectorAll('.post-body pre').forEach(pre => {
    const block = pre.closest('figure.highlight') || pre;
    if (block !== pre && !pre.closest('.code')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-wrap';
    const button = document.createElement('button');
    button.className = 'copy-code';
    button.type = 'button';
    button.textContent = '复制代码';
    button.setAttribute('aria-live', 'polite');
    block.before(wrap);
    wrap.append(button, block);
    let timer;
    button.addEventListener('click', async () => {
      const lines = pre.querySelectorAll('.line');
      const code = lines.length ? Array.from(lines, line => line.textContent).join('\n') : pre.textContent;
      try {
        await navigator.clipboard.writeText(code);
        button.textContent = '已复制';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(pre);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = '已选中，请手动复制';
      }
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = '复制代码'; }, 1800);
    });
  });
})();
