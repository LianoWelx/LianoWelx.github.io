// Keep the original <details>, links, keyboard handling and URL fragments.
// Only move the control after the generated table has a matching heading.
(() => {
  const panel = document.querySelector('.toc-panel');
  const header = document.querySelector('.site-header');
  const body = document.querySelector('.post-body');
  const list = panel?.querySelector('ol.toc');
  if (!list || !header || !body) return;
  const menu = panel.querySelector('nav');
  const summary = panel.querySelector('summary');
  const chapters = [];
  for (const link of list.querySelectorAll('a[href^="#"]')) {
    let heading;
    try { heading = document.getElementById(decodeURIComponent(link.hash.slice(1))); }
    catch { continue; }
    if (body.contains(heading)) chapters.push({ link, heading });
  }
  if (!chapters.length) return;

  function guide(parent) {
    const rail = document.createElement('span');
    rail.className = 'chapter-rail';
    rail.setAttribute('aria-hidden', 'true');
    rail.innerHTML = '<span class="chapter-bend"><svg width="20" height="36" viewBox="0 0 20 36" fill="none">' +
      '<path d="M5 0C5 10 13 9 13 18S5 26 5 36" stroke="currentColor" stroke-width="1.6"/>' +
      '<circle cx="13" cy="18" r="6" fill="currentColor" opacity=".16"/>' +
      '<circle cx="13" cy="18" r="2.8" fill="currentColor"/></svg></span>';
    parent.append(rail);
    return rail;
  }
  const rail = guide(menu);
  const mini = guide(summary);
  const slots = Math.min(7, chapters.length);
  mini.style.setProperty('--rail-height', (slots * 24 + 12) + 'px');
  const ticks = Array.from({ length: slots }, (_, i) => {
    const tick = document.createElement('i');
    tick.style.top = (18 + i * 24) + 'px';
    mini.append(tick);
    return tick;
  });
  panel.dataset.chapters = '';
  header.insertBefore(panel, header.querySelector('.write-link'));

  let active = -1, stops = [], limit, pending, preview;
  function point(link) {
    const center = link.offsetTop + link.offsetHeight / 2;
    rail.style.setProperty('--chapter-y', center + 'px');
  }
  function align() {
    if (!panel.open || active < 0) return;
    const current = chapters[active].link;
    const height = list.offsetTop * 2 + list.offsetHeight;
    const y = current.offsetTop;
    const h = current.offsetHeight;
    const visible = menu.clientHeight;
    const scroll = menu.scrollTop;
    rail.style.setProperty('--rail-height', height + 'px');
    point(preview || current);
    // Scroll only the chapter list, never the reading column or the window.
    if (!preview && (y < scroll || y+h > scroll+visible)) {
      menu.scrollTop = Math.max(0, y + (h-visible)/2);
    }
  }
  function select(index) {
    if (active === index) return;
    chapters[active]?.link.removeAttribute('aria-current');
    active = index;
    const link = chapters[index].link;
    link.setAttribute('aria-current', 'location');
    const slot = Math.round(index * (slots-1) / Math.max(1, chapters.length-1));
    ticks.forEach((tick, i) => tick.toggleAttribute('data-active', i === slot));
    mini.style.setProperty('--chapter-y', (18 + slot * 24) + 'px');
    align();
  }

  // Cache geometry across scroll frames. On short posts the last heading
  // cannot reach the top, even when the footer is already in view.
  function measure() {
    limit = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    const line = Math.min(240, innerHeight * .34);
    stops = chapters.map(chapter => {
      chapter.top = chapter.heading.getBoundingClientRect().top + scrollY;
      return chapter.top - line;
    });
    let end = limit - Math.min(32, limit*.15);
    for (let i = stops.length - 1; i > 0; i--) {
      stops[i] = Math.max(1, Math.min(end, stops[i]));
      end = stops[i] - Math.min(52, limit / stops.length);
    }
    const previous = active;
    update();
    if (active === previous) align();
  }
  function update() {
    const y = Math.max(0, Math.min(limit, scrollY));
    // Multiple anchors may share a single bottom scroll position.
    if (location.hash && y >= limit-2) {
      const targeted = chapters.findIndex(({link}) => link.hash === location.hash);
      if (targeted !== -1 && chapters[targeted].top - y >= 58) {
        return select(targeted);
      }
    }
    let first = 0, last = stops.length;
    while (last - first > 1) {
      const mid = (first + last) >> 1;
      if (stops[mid] <= y + .5) first = mid;
      else last = mid;
    }
    select(first);
  }
  let dirty = false;
  function schedule(layout = false) {
    dirty ||= layout;
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (dirty) measure();
      else update();
      dirty = false;
    });
  }
  panel.addEventListener('toggle', () => { preview = null; align(); });
  function aim(link) {
    if (preview === link) return;
    preview = link;
    if (panel.open) point(link || chapters[active].link);
  }
  menu.addEventListener('pointerover', e => {
    if (e.pointerType !== 'touch') aim(e.target.closest('a'));
  });
  menu.addEventListener('pointerleave', () => aim(menu.querySelector('a:focus-visible')));
  menu.addEventListener('focusin', e => aim(e.target.closest('a')));
  menu.addEventListener('focusout', () => aim(null));
  window.addEventListener('scroll', () => schedule(), { passive: true });
  window.addEventListener('hashchange', () => schedule());
  window.addEventListener('resize', () => schedule(true));
  window.addEventListener('pageshow', () => schedule(true));
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => schedule(true));
    observer.observe(body);
    observer.observe(document.body);
  }
  measure();
})();
