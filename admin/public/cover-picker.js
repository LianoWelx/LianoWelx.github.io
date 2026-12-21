(() => {
  'use strict';
  const covers = window.journalCovers;
  const ids = Object.keys(covers);
  const $ = id => document.getElementById(id);
  const MB = 1024 * 1024;
  const supported = ['image/jpeg', 'image/png', 'image/webp'];

  function dataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  // Resample locally. Re-encoding keeps the original file name and EXIF out
  // of both the draft and the eventual public copy.
  async function encode(file, current) {
    if (!supported.includes(file.type)) throw new Error('请选择 JPG、PNG 或 WebP 图片。');
    if (file.size > 20 * MB) throw new Error('图片超过 20 MB，请换一张较小的图片。');
    let source;
    const canvas = document.createElement('canvas');
    try {
      // Some phone browsers support ImageBitmap but reject particular photos.
      if (window.createImageBitmap) {
        try { source = await window.createImageBitmap(file); } catch { /* Try the image decoder. */ }
      }
      if (!current()) return;
      if (!source) {
        source = new Image();
        source.src = await dataURL(file);
        await source.decode();
        if (!current()) return;
      }
      const scale = Math.min(1, 1920 / Math.max(source.width, source.height));
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      // Release the full-size bitmap before encoding the smaller copy.
      source.close?.();
      source = null;
      for (const quality of [.88, .76, .62, .48, .36]) {
        const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (!current()) return;
        if (!result || result.type !== 'image/jpeg') break;
        if (result.size <= MB) return { jpeg: await dataURL(result) };
      }
    } catch {
      throw new Error('这张图片无法读取，请换一张 JPG、PNG 或 WebP 图片。');
    } finally {
      source?.close?.();
      canvas.width = canvas.height = 0;
    }
    throw new Error('图片压缩失败，请换一张较小的图片。');
  }

  function image(value) {
    if (!value) return '';
    return value.jpeg || covers[value.preset].src;
  }
  function display(img, src) {
    img.hidden = !src;
    if (!src) img.removeAttribute('src');
    else if (img.getAttribute('src') !== src) img.src = src;
  }

  window.createCoverPicker = onChange => {
    const dialog = $('coverDialog');
    const sample = $('coverSample');
    const file = $('coverFile');
    const stage = $('coverStage');
    const gallery = $('coverGallery');
    const note = $('coverNote');
    let chosen = null;
    let pending = null;
    let operation = 0;
    let remaining = [];
    let transition;
    const quiet = matchMedia('(prefers-reduced-motion: reduce)');

    sample.addEventListener('load', () => {
      if (!dialog.open || quiet.matches || !sample.animate) return;
      transition?.cancel();
      transition = sample.animate([
        { opacity: .72, transform: 'scale(1.026)' },
        { opacity: 1, transform: 'scale(1)' }
      ], { duration: 300, easing: 'cubic-bezier(.2,.78,.2,1)' });
    });

    function restore(value) {
      chosen = null;
      if (value && ids.includes(value.preset)) chosen = { preset: value.preset };
      else if (typeof value?.jpeg === 'string' && value.jpeg.startsWith('data:image/jpeg;base64,/9j/')) {
        chosen = { jpeg: value.jpeg };
      }
      display($('titleCover'), image(chosen));
      $('coverButton').classList.toggle('has-cover', !!chosen);
      $('coverButton').title = chosen ? '更换文章封面' : '文章封面';
    }

    function show(value, error) {
      operation++;
      pending = value;
      $('coverApply').disabled = false;
      stage.removeAttribute('aria-busy');
      $('coverPrompt').hidden = !!value;
      display(sample, image(value));
      $('coverName').textContent = value?.preset ? covers[value.preset].label : value ? '我的图片' : '无封面';
      for (const button of gallery.children) {
        button.setAttribute('aria-pressed', String(button.dataset.id === value?.preset));
      }
      note.classList.toggle('error', !!error);
      note.textContent = error || (value?.jpeg ? '已在本机压缩，确认发布时才会上传图片。'
        : value ? '封面会随文章保存，刷新页面不会换图。' : '可从图库挑选，也可以保留纯文字排版。');
    }

    async function chooseFile(photo) {
      if (!photo || !dialog.open) return;
      const ticket = ++operation;
      stage.setAttribute('aria-busy', 'true');
      $('coverApply').disabled = true;
      note.classList.remove('error');
      note.textContent = '正在本机处理图片…';
      try {
        const value = await encode(photo, () => dialog.open && ticket === operation);
        if (dialog.open && ticket === operation) show(value);
      } catch (err) {
        if (dialog.open && ticket === operation) show(pending, err.message);
      }
    }

    function buildGallery() {
      for (const id of ids) {
        const item = document.createElement('button');
        item.type = 'button';
        item.dataset.id = id;
        item.setAttribute('aria-label', covers[id].label);
        item.title = covers[id].label;
        const img = new Image();
        img.alt = '';
        img.src = covers[id].src;
        item.append(img);
        item.addEventListener('click', () => show({ preset: id }));
        gallery.append(item);
      }
    }

    $('coverButton').addEventListener('click', () => {
      $('content').blur();
      if (!gallery.children.length) buildGallery();
      show(chosen);
      dialog.showModal();
      dialog.querySelector('.cover-fields').scrollTop = 0;
    });
    $('coverShuffle').addEventListener('click', () => {
      // Draw without replacement, including across a close/reopen of the sheet.
      const different = id => id !== pending?.preset;
      if (!remaining.some(different)) remaining = ids.slice();
      const choices = remaining.filter(different);
      const preset = choices[Math.floor(Math.random() * choices.length)];
      remaining.splice(remaining.indexOf(preset), 1);
      show({ preset });
    });
    $('coverClear').addEventListener('click', () => show(null));
    $('coverApply').addEventListener('click', () => {
      const changed = chosen !== pending && image(chosen) !== image(pending);
      if (changed) restore(pending);
      dialog.close();
      if (changed) onChange();
    });
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      operation++;
      transition?.cancel();
      pending = null;
      display(sample, '');
      stage.classList.remove('dragover');
    });
    for (const button of [stage, $('coverUpload')]) {
      button.addEventListener('click', () => file.click());
    }
    file.addEventListener('input', e => e.stopPropagation());
    file.addEventListener('change', () => {
      const photo = file.files[0];
      file.value = '';
      chooseFile(photo);
    });
    stage.addEventListener('dragover', e => {
      e.preventDefault();
      stage.classList.add('dragover');
    });
    stage.addEventListener('dragleave', () => stage.classList.remove('dragover'));
    stage.addEventListener('drop', e => {
      e.preventDefault();
      stage.classList.remove('dragover');
      chooseFile(e.dataTransfer.files[0]);
    });

    return {
      get value() { return chosen; },
      restore,
      addTo(header, previous) {
        if (!chosen) return;
        const img = previous?.querySelector('.article-cover') || new Image();
        img.className = 'article-cover';
        img.alt = '';
        display(img, image(chosen));
        header.append(img);
      }
    };
  };
})();
