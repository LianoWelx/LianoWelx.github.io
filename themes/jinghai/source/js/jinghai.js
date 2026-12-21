(() => {
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  const toc = document.querySelector('.toc-panel');
  const isExpanded = () => toggle.getAttribute('aria-expanded') === 'true';
  const closeMenu = () => toggle.setAttribute('aria-expanded', 'false');

  toggle.addEventListener('click', () => toggle.setAttribute('aria-expanded', String(!isExpanded())));
  matchMedia('(max-width: 660px)').addEventListener('change', closeMenu);
  document.addEventListener('click', event => {
    if (!toggle.contains(event.target)) closeMenu();
    if (toc && (!toc.contains(event.target) || event.target.closest('a'))) toc.open = false;
  });
  document.addEventListener('focusin', event => {
    if (!toggle.contains(event.target) && !nav.contains(event.target)) closeMenu();
    if (toc && !toc.contains(event.target)) toc.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (toc?.open) {
      toc.open = false;
      toc.querySelector('summary').focus();
    } else if (isExpanded()) {
      closeMenu();
      toggle.focus();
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
  const nativeTransition = 'CSSViewTransitionRule' in window;
  window.addEventListener('pageswap', event => {
    if (event.activation?.navigationType === 'traverse' || reduced.matches) {
      event.viewTransition?.skipTransition();
    }
  });
  const marker = 'jinghai-title';
  function rememberArticle(event) {
    if (reduced.matches || event.defaultPrevented || event.button ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('.post-link');
    if (!link || link.origin !== location.origin || link.target || link.hasAttribute('download')) return;
    const title = link.querySelector('.post-title');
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
  let frame;
  function updateScroll() {
    frame = null;
    topLink.hidden = window.scrollY < 480;
    if (!progress) return;
    const height = document.documentElement.scrollHeight - window.innerHeight;
    const fraction = height > 0 ? Math.max(0, Math.min(window.scrollY / height, 1)) : 0;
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
