(() => {
  const art = document.querySelector('.reader .post-art');
  const source = art?.querySelector('img');
  if (!source || !window.HTMLDialogElement?.prototype.showModal) return;
  if (source.complete) enable();
  else source.addEventListener('load', enable, { once: true });

  function enable() {
    if (!source.naturalWidth) return;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'photo-open';
    open.setAttribute('aria-haspopup', 'dialog');
    open.setAttribute('aria-label', '放大查看文章配图');
    art.removeAttribute('aria-hidden');
    art.append(open);

    const viewer = document.createElement('dialog');
    viewer.className = 'photo-viewer';
    viewer.setAttribute('aria-label', '文章配图');
    viewer.innerHTML = '<span class="photo-shade"></span><div class="photo-stage"><img draggable="false"></div>' +
      '<button type="button" class="icon-button" autofocus aria-label="关闭大图">' +
      '<span class="icon icon-close" aria-hidden="true"></span></button>' +
      '<button type="button" class="photo-zoom" aria-label="放大至两倍">2×</button>';
    const photo = viewer.querySelector('img');
    const stage = viewer.querySelector('.photo-stage');
    const zoom = viewer.querySelector('.photo-zoom');
    photo.alt = source.alt || '文章配图';
    photo.src = source.currentSrc || source.src;
    document.body.append(viewer);

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let effects = [];
    let closing = false;
    let zooming;
    let width;
    let grip, dragged = false;

    function magnify(double, smooth) {
      zooming?.cancel();
      const before = photo.getBoundingClientRect();
      stage.classList.toggle('magnified', double);
      photo.style.width = double ? before.width * 2 + 'px' : '';
      photo.style.height = double ? before.height * 2 + 'px' : '';
      if (source.dataset.fullSrc) {
        photo.src = double ? source.dataset.fullSrc : source.currentSrc || source.src;
      }
      zoom.textContent = double ? '1×' : '2×';
      zoom.setAttribute('aria-label', double ? '还原大小' : '放大至两倍');
      if (double) {
        stage.tabIndex = 0;
        stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
        stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
      } else stage.removeAttribute('tabindex');
      if (!smooth || reduced.matches || !photo.animate) return;
      const after = photo.getBoundingClientRect();
      if (!after.width) return;
      const start = 'translate(' + (before.left - after.left) + 'px,' + (before.top - after.top) +
        'px) scale(' + (before.width / after.width) + ')';
      zooming = photo.animate([{ transform: start }, { transform: 'none' }],
        { duration: 320, easing: 'cubic-bezier(.22,.82,.2,1)' });
    }
    zoom.addEventListener('click', event => {
      event.stopPropagation();
      if (closing) return;
      settle();
      magnify(!stage.classList.contains('magnified'), true);
    });
    photo.addEventListener('error', () => {
      if (stage.classList.contains('magnified')) magnify(false, false);
    });

    // Let touch screens pan natively. A mouse can grab the enlarged photo.
    stage.addEventListener('pointerdown', event => {
      dragged = false;
      if (event.pointerType !== 'mouse' || event.button || !stage.classList.contains('magnified')) return;
      grip = { id: event.pointerId, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    });
    stage.addEventListener('pointermove', event => {
      if (!grip || grip.id !== event.pointerId) return;
      if (!event.buttons) { grip = null; return; }
      const dx = event.clientX - grip.x, dy = event.clientY - grip.y;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      if (!dragged) stage.setPointerCapture(event.pointerId);
      dragged = true;
      stage.scrollLeft = grip.left - dx;
      stage.scrollTop = grip.top - dy;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      stage.addEventListener(type, () => { grip = null; });
    }
    stage.addEventListener('click', event => {
      if (dragged) event.stopPropagation();
      dragged = false;
    });

    function settle() {
      for (const effect of effects) {
        effect.onfinish = null;
        effect.cancel();
      }
      effects = [];
      if (closing && viewer.open) {
        viewer.close();
        if (stage.classList.contains('magnified')) magnify(false, false);
        open.focus({ preventScroll: true });
      }
    }

    function animate() {
      if (reduced.matches || !photo.animate || art.style.viewTransitionName) return settle();
      const a = source.getBoundingClientRect();
      const b = photo.getBoundingClientRect();
      if (!a.width || !a.height || !b.width || !b.height) return settle();

      // Reproduce the thumbnail's cover crop without stretching the full picture.
      const scale = Math.max(a.width / b.width, a.height / b.height);
      const [px, py] = (getComputedStyle(source).objectPosition || '50% 50%').split(' ').map(parseFloat);
      const extraX = Math.max(0, b.width - a.width / scale);
      const extraY = Math.max(0, b.height - a.height / scale);
      const left = extraX * (px / 100);
      const top = extraY * (py / 100);
      const radius = (parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0) / scale;
      const crop = {
        transform: `translate(${a.left - b.left - left * scale}px, ${a.top - b.top - top * scale}px) scale(${scale})`,
        clipPath: `inset(${top}px ${extraX - left}px ${extraY - top}px ${left}px round ${radius}px)`
      };
      const full = { transform: 'none', clipPath: 'inset(0px round 0px)' };
      const timing = { duration: closing ? 280 : 380, easing: 'cubic-bezier(.23,.81,.23,1)', fill: 'both' };
      effects = [
        photo.animate(closing ? [full, crop] : [crop, full], timing),
        ...Array.from(viewer.querySelectorAll('.photo-shade, button'), element =>
          element.animate({ opacity: closing ? [1, 0] : [0, 1] }, timing))
      ];
      effects[0].onfinish = settle;
    }

    function dismiss(event) {
      event.preventDefault();
      if (closing) return;
      zooming?.cancel();
      if (event.target === photo && stage.classList.contains('magnified')) {
        magnify(false, true);
        return;
      }
      closing = true;
      if (effects.length) effects.forEach(effect => effect.reverse());
      else animate();
    }
    open.addEventListener('click', () => {
      if (viewer.open) return;
      closing = false;
      width = innerWidth;
      document.body.style.setProperty('--photo-gutter', Math.max(0, innerWidth - document.documentElement.clientWidth) + 'px');
      viewer.showModal();
      animate();
    });
    viewer.addEventListener('click', dismiss);
    viewer.addEventListener('cancel', dismiss);
    viewer.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        event.stopPropagation();
      }
    });
    function reset() {
      settle();
      if (stage.classList.contains('magnified')) magnify(false, false);
    }
    window.addEventListener('resize', () => {
      // Vertical space can change as browser controls retract while panning.
      if (!viewer.open || innerWidth === width) return;
      width = innerWidth;
      reset();
    });
    reduced.addEventListener?.('change', reset);
    window.addEventListener('pagehide', () => { closing = true; settle(); });
  }
})();
