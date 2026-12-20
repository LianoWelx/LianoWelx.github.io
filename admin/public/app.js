(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('postForm');
  const title = $('title');
  const content = $('content');
  const preview = $('preview');
  const small = matchMedia('(max-width: 760px)');
  const fields = ['title', 'content', 'description', 'categories', 'tags', 'slug'];
  let draftKey;
  let dirty = false;
  let publishing = false;
  let published = false;
  let timer;

  function status(message = '', kind = 'info') {
    $('notice').hidden = !message;
    $('notice').dataset.kind = kind;
    $('status').textContent = message;
    $('commit').hidden = $('newPost').hidden = $('loginAgain').hidden = true;
  }

  function values() {
    return Object.fromEntries(new FormData(form));
  }

  function split(value) {
    return value.split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
  }

  function payload() {
    const data = values();
    return { ...data, tags: split(data.tags), categories: split(data.categories) };
  }

  function renderHeader(post) {
    const header = document.createElement('header');
    const name = document.createElement('h1');
    name.textContent = post.title.trim() || '未命名文章';
    header.append(name);
    if (post.description) {
      const summary = document.createElement('p');
      summary.textContent = post.description;
      header.append(summary);
    }
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = '分类  ' + (post.categories.join('、') || '生活') +
      '　·　标签  ' + (post.tags.join('、') || '生活');
    header.append(meta);
    return header;
  }

  function updatePreview() {
    const post = payload();
    preview.replaceChildren(renderHeader(post));
    if (post.content.trim()) preview.append(window.renderMarkdown(post.content));
    else {
      const hint = document.createElement('p');
      hint.className = 'empty';
      hint.textContent = '写下正文后，就可以在这里预览。';
      preview.append(hint);
    }
  }

  function mode(name) {
    if (small.matches && name === 'split') name = 'edit';
    if (name === 'preview') content.blur();
    form.dataset.mode = name;
    for (const button of form.querySelectorAll('.modes button')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === name));
    }
    if (name !== 'edit') updatePreview();
  }

  function resizeTitle() {
    title.style.height = 'auto';
    title.style.height = title.scrollHeight + 'px';
  }

  function count() {
    $('count').textContent = Array.from(content.value.replace(/\s/g, '')).length.toLocaleString('zh-CN') + ' 字';
  }

  // Isolate drafts by account and tab. No draft content is sent to a server.
  function saveDraft() {
    if (!draftKey || published) return;
    const data = values();
    dirty = fields.some(key => data[key]);
    try {
      if (dirty) sessionStorage.setItem(draftKey, JSON.stringify(data));
      else sessionStorage.removeItem(draftKey);
      $('draft').textContent = dirty ? '已暂存到当前标签页' : '新建文章';
    } catch {
      $('draft').textContent = '暂存不可用';
    }
  }

  function restoreDraft(login) {
    draftKey = 'liano-writing:' + login;
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey));
      if (saved) {
        for (const key of fields) {
          if (typeof saved[key] === 'string') form.elements.namedItem(key).value = saved[key];
        }
        dirty = true;
        $('draft').textContent = '已恢复草稿';
      }
    } catch { $('draft').textContent = '暂存不可用'; }
    resizeTitle();
    count();
  }

  function clearDraft() {
    clearTimeout(timer);
    try { sessionStorage.removeItem(draftKey); } catch { /* Storage may be blocked. */ }
    dirty = false;
  }

  function changed(event) {
    if (published) {
      published = false;
      $('publishButton').disabled = false;
      status();
    }
    dirty = true;
    if (event.target === title) resizeTitle();
    if (event.target === content) count();
    clearTimeout(timer);
    timer = setTimeout(() => {
      saveDraft();
      if (form.dataset.mode !== 'edit') updatePreview();
    }, 160);
  }

  function format(action) {
    const from = content.selectionStart;
    const to = content.selectionEnd;
    const selected = content.value.slice(from, to);
    const prefixes = { heading: '## ', list: '- ', quote: '> ' };
    const prefix = prefixes[action];
    let start = from;
    let replacement;
    let selectStart;
    let selectEnd;
    if (prefix) {
      start = content.value.slice(0, from).lastIndexOf('\n') + 1;
      const lines = content.value.slice(start, to).split('\n');
      const undo = lines.every(line => line.startsWith(prefix));
      replacement = lines.map(line => undo ? line.slice(prefix.length) : prefix + line).join('\n');
      selectStart = start + replacement.length;
      selectEnd = selectStart;
    } else {
      const mark = action === 'bold' ? '**' : action === 'italic' ? '*' :
        action === 'link' ? '[' : selected.includes('\n') ? '```\n' : '`';
      const end = action === 'link' ? '](https://)' : mark === '```\n' ? '\n```' : mark;
      replacement = mark + selected + end;
      selectStart = from + mark.length;
      selectEnd = selectStart + selected.length;
      if (action === 'link' && selected) {
        selectStart = selectEnd + 2;
        selectEnd = selectStart + 8;
      }
    }
    content.focus({ preventScroll: true });
    content.setRangeText(replacement, start, to, 'end');
    content.setSelectionRange(selectStart, selectEnd);
    content.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function review(event) {
    event.preventDefault();
    if (!draftKey || publishing || published || $('publishDialog').open || $('settings').open) return;
    content.blur();
    for (const field of [title, content]) {
      if (!field.value.trim() || field.value.length > field.maxLength) {
        const name = field === title ? '标题' : '正文';
        status(name + '不能为空，最多 ' + field.maxLength + ' 个字符。', 'error');
        mode('edit');
        field.focus();
        return;
      }
    }
    const post = payload();
    if (post.tags.length > 12 || post.categories.length > 12) {
      status('分类和标签各最多 12 个，请在文章设置中调整。', 'error');
      return;
    }
    if (new Blob([JSON.stringify(post)]).size > 256 * 1024) {
      status('文章超过 256 KB，请精简内容后发布。', 'error');
      return;
    }
    saveDraft();
    $('review').replaceChildren(renderHeader(post));
    $('publishDialog').showModal();
  }

  async function publish() {
    if (!$('publishDialog').open || publishing || published) return;
    const body = JSON.stringify(payload());
    $('publishDialog').close();
    publishing = true;
    $('confirmPublish').disabled = $('logoutButton').disabled = true;
    for (const field of form.elements) field.disabled = true;
    status('正在提交文章…');
    try {
      const response = await fetch('/api/publish', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body
      });
      const result = await response.json();
      if (response.status === 401) {
        status('登录已过期，请在此标签页重新登录。', 'error');
        $('loginAgain').hidden = false;
        return;
      }
      if (!response.ok || !result.ok) throw new Error(result.message || '提交失败，请稍后重试。');
      published = true;
      clearDraft();
      $('draft').textContent = '已提交';
      status('文章已提交，博客正在构建。', 'success');
      $('newPost').hidden = false;
      if (/^https:\/\/github\.com\//i.test(result.commitUrl)) {
        $('commit').href = result.commitUrl;
        $('commit').hidden = false;
      }
    } catch (err) {
      status(err instanceof TypeError || err instanceof SyntaxError
        ? '暂未收到提交结果。请先查看博客，避免重复发布。' : err.message, 'error');
    } finally {
      publishing = false;
      for (const field of form.elements) field.disabled = false;
      $('confirmPublish').disabled = $('logoutButton').disabled = false;
      $('publishButton').disabled = published;
    }
  }

  async function logout() {
    $('logoutButton').disabled = true;
    try {
      const response = await fetch('/api/logout', { method: 'POST' });
      if (!response.ok) throw new Error();
      clearDraft();
      form.reset();
      location.reload();
    } catch {
      status('退出登录失败，请稍后再试。', 'error');
      $('logoutButton').disabled = false;
    }
  }

  // Reclaim vertical space when the virtual keyboard covers the page.
  const viewport = window.visualViewport;
  function fitViewport() {
    const height = viewport?.height || innerHeight;
    const compact = document.activeElement === content &&
      (height < 510 || height < innerHeight - 120) && (viewport?.scale || 1) === 1;
    document.body.classList.toggle('typing', compact);
    if (compact) document.body.style.setProperty('--keyboard-height', height + 'px');
  }

  async function init() {
    try {
      const response = await fetch('/api/me', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const me = await response.json();
      if (me.authenticated) {
        const user = me.user;
        $('account').hidden = $('editorShell').hidden = false;
        $('userName').textContent = user.name || user.login;
        $('initial').textContent = (user.name || user.login).slice(0, 1).toUpperCase();
        if (user.avatar_url) {
          $('avatar').src = user.avatar_url;
          $('avatar').hidden = false;
          $('initial').hidden = true;
        }
        status();
        restoreDraft(user.login);
        return;
      }
      const error = new URLSearchParams(location.search).get('error');
      status(error === 'forbidden' ? '此账号没有写作权限。' : error ? '登录未完成，请重新登录。' : '', 'error');
    } catch {
      status('暂时无法检查登录状态，请检查网络后重试。', 'error');
    }
    $('loginCard').hidden = false;
  }

  form.addEventListener('input', changed);
  form.addEventListener('submit', review);
  $('confirmPublish').addEventListener('click', publish);
  $('newPost').addEventListener('click', () => {
    if (!published) return;
    form.reset();
    published = false;
    status();
    $('draft').textContent = '新建文章';
    $('publishButton').disabled = false;
    mode('edit');
    count();
    resizeTitle();
    title.focus();
  });
  for (const button of document.querySelectorAll('[data-dismiss]')) {
    button.addEventListener('click', () => button.closest('dialog').close());
  }
  $('settingsButton').addEventListener('click', () => $('settings').showModal());
  // Let the button receive its click before a blur restores the full header.
  form.querySelector('.bar').addEventListener('mousedown', event => {
    if (document.activeElement === content && event.target.closest('button')) event.preventDefault();
  });
  for (const button of form.querySelectorAll('.modes button')) {
    button.addEventListener('click', () => mode(button.dataset.mode));
  }
  for (const button of form.querySelectorAll('[data-format]')) {
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => format(button.dataset.format));
  }
  content.addEventListener('keydown', event => {
    if (event.isComposing || !(event.ctrlKey || event.metaKey)) return;
    const action = { b: 'bold', i: 'italic', k: 'link' }[event.key.toLowerCase()];
    if (action) {
      event.preventDefault();
      format(action);
    }
  });
  title.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      mode('edit');
      content.focus();
    }
  });
  title.addEventListener('paste', event => {
    const text = event.clipboardData?.getData('text/plain');
    if (text && /[\r\n]/.test(text)) {
      event.preventDefault();
      title.setRangeText(text.replace(/[\r\n]+/g, ' '), title.selectionStart, title.selectionEnd, 'end');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  $('logoutButton').addEventListener('click', () => {
    $('account').open = false;
    if (dirty) $('logoutDialog').showModal();
    else logout();
  });
  $('confirmLogout').addEventListener('click', () => {
    $('logoutDialog').close();
    logout();
  });
  document.addEventListener('click', event => {
    if (!$('account').contains(event.target)) $('account').open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('account').open) {
      $('account').open = false;
      $('account').querySelector('summary').focus();
    }
  });
  small.addEventListener('change', () => { if (small.matches && form.dataset.mode === 'split') mode('edit'); });
  content.addEventListener('focus', fitViewport);
  content.addEventListener('blur', fitViewport);
  viewport?.addEventListener('resize', fitViewport);
  window.addEventListener('resize', () => {
    fitViewport();
    if (draftKey) resizeTitle();
  });
  window.addEventListener('pagehide', () => { if (dirty) saveDraft(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  init();
})();
