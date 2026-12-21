(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('postForm');
  const title = $('title');
  const content = $('content');
  const preview = $('preview');
  const writing = form.querySelector('.writing');
  const small = matchMedia('(max-width: 760px)');
  const fields = ['title', 'content', 'description', 'categories', 'tags', 'slug'];
  let draftKey, base = null, library, newDraft = null;
  let dirty = false;
  let publishing = false;
  let published = false;
  let timer;
  let previewDirty = true;
  let markdownDirty = true;
  let countPending = false;
  let resumeWriting = false;
  let composing = false;
  let savedCover = null;
  const cover = window.createCoverPicker(() => {
    changed({ target: $('coverButton') });
    saveDraft();
    if (form.dataset.mode !== 'edit') updatePreview();
  });

  function status(message = '', kind = 'info') {
    $('notice').hidden = !message;
    $('notice').dataset.kind = kind;
    $('status').textContent = message;
    $('commit').hidden = $('newPost').hidden = $('loginAgain').hidden = true;
  }

  function editingPost() {
    const { title, content, description, categories, tags } = payload(false);
    if (base.categories.length && !categories.length) categories.push('生活');
    if (base.tags.length && !tags.length) tags.push('生活');
    const { id, sha, date } = base;
    return { id, sha, date, title, content, description, categories, tags, cover: cover.value };
  }

  function expireSession() {
    status('登录已过期，请在此标签页重新登录。', 'error');
    $('loginAgain').hidden = false;
  }

  function showPane(name) {
    $('account').open = false;
    $('goBack').hidden = name !== 'edit';
    $('openLibrary').hidden = name !== 'write';
    $('composePost').hidden = $('library').hidden = name !== 'list';
    $('editorShell').hidden = name === 'list';
    document.querySelector('.brand').hidden = name === 'edit';
    $('slugField').hidden = name === 'edit';
    $('postDate').hidden = name !== 'edit';
    $('composePost').querySelector('span').textContent = newDraft ? '继续写' : '写文章';
    document.title = (name === 'edit' ? base.title : name === 'list' ? '已发布文章' : '写作台') + ' · Life of Liano';
    status();
  }

  function leaveEditor() {
    clearTimeout(timer);
    if (!$('editorShell').hidden && dirty && !published) saveDraft();
    for (const dialog of dialogs) if (dialog.open) dialog.close();
    base = null;
    composing = published = dirty = resumeWriting = false;
    previewDirty = markdownDirty = true;
    form.reset();
    mode('edit');
    preview.scrollTop = content.scrollTop = 0;
  }

  function showWrite() {
    leaveEditor();
    showPane('write');
    $('publishButton').innerHTML = '<i class="send"></i>发布';
    $('publishButton').disabled = false;
    $('draft').textContent = '新建文章';
    if (newDraft) {
      for (const key of fields) form.elements.namedItem(key).value = newDraft.data[key];
      cover.restore(newDraft.cover);
      savedCover = cover.value;
      dirty = true;
      $('draft').textContent = '已恢复草稿';
    }
    resizeTitle();
    count();
  }

  function showList() {
    leaveEditor();
    showPane('list');
    const request = library.load();
    library.restoreScroll();
    return request;
  }

  function startEdit(post, action, saved) {
    leaveEditor();
    base = post;
    showPane('edit');
    const data = { ...post, ...saved?.patch };
    for (const key of fields) {
      if (key === 'slug') continue;
      form.elements.namedItem(key).value = Array.isArray(data[key]) ? data[key].join('，') : data[key];
    }
    cover.restore(data.cover);
    $('postDate').textContent = post.date.replaceAll('-', '.');
    $('draft').textContent = saved ? '已恢复草稿' : '未修改';
    $('publishButton').innerHTML = '<span>保存</span><span class="wide-text">修改</span>';
    dirty = !!saved;
    $('publishButton').disabled = !dirty;
    count();
    resizeTitle();
    if (action === 'preview') mode('preview');
    if (action === 'cover') {
      $('coverButton').focus({ preventScroll: true });
      $('coverButton').click();
    }
    if (saved && saved.sha !== base.sha) {
      saveDraft();
      status('已取回草稿。保存前请逐项核对与最新版的差异。');
    }
  }

  function selectPost(post, action, push = true) {
    const saved = library.draft(post.id);
    const open = () => {
      // Reuse the previous editor slot when the in-app back button returned
      // to the list, so repeated edits don't grow the mobile history stack.
      if (push) {
        const target = '#post/' + encodeURIComponent(post.id);
        if (history.state?.editorSlot) history.replaceState(null, '', target);
        else history.pushState(null, '', target);
      }
      startEdit(post, action, saved);
    };
    if (!saved || saved.sha === post.sha) return open();
    // Never silently rebase an old edit after a second device has saved.
    $('staleDialog').showModal();
    $('mergeDraft').onclick = () => {
      $('staleDialog').close();
      open();
    };
    $('viewLatest').onclick = () => {
      $('staleDialog').close();
      history.replaceState(null, '', '#posts');
    };
  }

  function route() {
    if (publishing) {
      history.replaceState(null, '', base ? '#post/' + encodeURIComponent(base.id) : location.pathname);
      return;
    }
    const hash = location.hash;
    if (hash === '#posts') return showList();
    if (!hash.startsWith('#post/')) return showWrite();
    const request = showList();
    let id;
    try { id = decodeURIComponent(hash.slice(6)); } catch { return; }
    const open = () => {
      if (location.hash !== hash || $('library').hidden) return;
      const post = library.get(id);
      if (post) selectPost(post, 'edit', false);
    };
    if (request) request.then(open);
    else open();
  }

  $('openLibrary').addEventListener('click', () => {
    if (publishing) return;
    history.pushState(null, '', '#posts');
    showList();
  });
  $('goBack').addEventListener('click', () => {
    if (publishing) return;
    history.replaceState({ editorSlot: true }, '', '#posts');
    showList();
  });
  $('composePost').addEventListener('click', () => {
    history.pushState(null, '', location.pathname);
    showWrite();
  });

  function values() {
    return Object.fromEntries(new FormData(form));
  }

  function split(value) {
    return value.split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
  }

  function payload(includeCover = true) {
    const data = values();
    if (includeCover && cover.value) data.cover = cover.value;
    return { ...data, tags: split(data.tags), categories: split(data.categories) };
  }

  function renderHeader(post, previous) {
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
    cover.addTo(header, previous);
    return header;
  }

  function updatePreview() {
    if (!previewDirty || composing || publishing) return;
    const scroll = preview.scrollTop;
    const post = payload();
    const header = renderHeader(post, preview.firstChild);
    // A title or tag edit should not parse, sanitize and lay out the entire
    // article again. Keep the existing body and its selection in place.
    if (!markdownDirty) preview.firstChild.replaceWith(header);
    else if (post.content.trim()) preview.replaceChildren(header, window.renderMarkdown(post.content));
    else {
      const hint = document.createElement('p');
      hint.className = 'empty';
      hint.textContent = '写下正文后，就可以在这里预览。';
      preview.replaceChildren(header, hint);
    }
    if (scroll) preview.scrollTop = scroll;
    previewDirty = markdownDirty = false;
  }

  function mode(name) {
    if (small.matches && name === 'split') name = 'edit';
    const from = form.dataset.mode;
    if (from === name) return;
    if (name === 'preview') {
      resumeWriting = document.activeElement === content;
      content.blur();
    }
    writing.toggleAttribute('inert', name === 'preview');
    preview.toggleAttribute('inert', name === 'edit');
    form.dataset.mode = name;
    for (const button of form.querySelectorAll('.modes button')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === name));
    }
    if (name !== 'edit') updatePreview();
    if (from === 'preview' && resumeWriting) {
      resumeWriting = false;
      content.focus({ preventScroll: true });
    }
  }

  function resizeTitle() {
    title.style.height = 'auto';
    title.style.height = title.scrollHeight + 'px';
  }

  function count(text = content.value) {
    // Iterate code points without allocating a character array for long posts.
    let total = 0;
    const whitespace = /\s/;
    for (const char of text) if (!whitespace.test(char)) total++;
    $('count').textContent = total.toLocaleString('zh-CN') + ' 字';
    countPending = false;
  }

  // Isolate drafts by account and tab. No draft content is sent to a server.
  function saveDraft() {
    if (!draftKey || published || publishing) return;
    if (base) {
      const update = editingPost();
      if (countPending) count(update.content);
      const patch = library.changes(base, update);
      dirty = Object.keys(patch).length > 0;
      const stored = library.remember(base, patch);
      $('draft').textContent = !dirty ? '未修改' : stored ? '草稿已暂存' : '刷新会丢失草稿';
      $('publishButton').disabled = !dirty;
      return;
    }
    const data = values();
    if (countPending) count(data.content);
    dirty = !!cover.value || fields.some(key => data[key]);
    newDraft = dirty ? { data, cover: cover.value } : null;
    try {
      if (dirty) sessionStorage.setItem(draftKey, JSON.stringify(data));
      else sessionStorage.removeItem(draftKey);
      // Keep large image data out of the per-keystroke draft write.
      if (savedCover !== cover.value) {
        if (cover.value) sessionStorage.setItem(draftKey + ':cover', JSON.stringify(cover.value));
        else sessionStorage.removeItem(draftKey + ':cover');
        savedCover = cover.value;
      }
      $('draft').textContent = dirty ? '已暂存到当前标签页' : '新建文章';
    } catch {
      if (savedCover !== cover.value) {
        try { sessionStorage.removeItem(draftKey + ':cover'); } catch { /* Storage blocked. */ }
        savedCover = null;
      }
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
        cover.restore(JSON.parse(sessionStorage.getItem(draftKey + ':cover')));
        savedCover = cover.value;
        newDraft = { data: values(), cover: cover.value };
        dirty = true;
        $('draft').textContent = '已恢复草稿';
      }
    } catch { $('draft').textContent = '暂存不可用'; }
    resizeTitle();
    count();
  }

  function clearDraft() {
    newDraft = null;
    clearTimeout(timer);
    try {
      sessionStorage.removeItem(draftKey);
      sessionStorage.removeItem(draftKey + ':cover');
    } catch { /* Storage may be blocked. */ }
    savedCover = null;
    dirty = false;
  }

  function changed(event) {
    if (base) $('publishButton').disabled = false;
    if (published) {
      published = false;
      $('publishButton').disabled = false;
      status();
    }
    dirty = true;
    previewDirty = true;
    if (event.target === content) markdownDirty = countPending = true;
    if (event.target === title) resizeTitle();
    clearTimeout(timer);
    if (composing || event.isComposing) return;
    if (countPending && content.textLength < 8000) count();
    timer = setTimeout(() => {
      saveDraft();
      if (form.dataset.mode !== 'edit') updatePreview();
    }, 160);
  }

  function format(action) {
    if (composing) return;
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
    if (composing || !draftKey || publishing || published || $('publishDialog').open || $('settings').open || $('coverDialog').open) return;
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
    const post = payload(false);
    if (post.tags.length > 12 || post.categories.length > 12) {
      status('分类和标签各最多 12 个，请在文章设置中调整。', 'error');
      return;
    }
    if (new Blob([JSON.stringify(post)]).size > 256 * 1024) {
      status('文章超过 256 KB，请精简内容后发布。', 'error');
      return;
    }
    saveDraft();
    if (base && !dirty) return;
    $('publishHeading').textContent = base ? '确认修改' : '确认发布文章？';
    $('confirmPublish').textContent = base ? '确认保存' : '确认发布';
    $('saveNote').textContent = base ? '将更新这篇文章，原链接和发布日期不变。' :
      '将提交到 GitHub，构建完成后所有人都能在博客上阅读。';
    $('review').replaceChildren(base ? window.buildPostChanges(base, editingPost()) : renderHeader(post));
    $('publishDialog').showModal();
    $('review').scrollTop = 0;
  }

  async function submitEdit(post) {
    let result;
    try {
      const response = await fetch('/api/posts', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(post)
      });
      if (response.status === 401 || response.status === 403) return expireSession();
      if (response.status === 409) {
        library.invalidate();
        status('线上版本有变化，草稿已保留。请返回已发布文章，刷新后重新打开核对。', 'error');
        return;
      }
      result = await response.json();
      if (!response.ok || !result.ok || result.post?.id !== post.id || !result.post.sha) {
        status(result.message || '未能保存修改，草稿已保留。', 'error');
        return;
      }
    } catch {
      library.invalidate();
      status('暂未收到保存结果，草稿已保留。请返回列表刷新后确认。', 'error');
      return;
    }
    library.saved(result.post);
    dirty = false;
    history.replaceState({ editorSlot: true }, '', '#posts');
    showList();
    status('《' + result.post.title + '》修改已提交，博客正在构建。', 'success');
    showCommit(result.commitUrl);
  }

  function showCommit(url) {
    if (/^https:\/\/github\.com\//i.test(url)) {
      $('commit').href = url;
      $('commit').hidden = false;
    }
  }

  async function publish() {
    if (!$('publishDialog').open || publishing || published) return;
    // Disabled controls are excluded from FormData. Take one snapshot before
    // locking the editor to prevent duplicate submissions.
    const post = base ? editingPost() : payload();
    $('publishDialog').close();
    clearTimeout(timer);
    publishing = true;
    $('confirmPublish').disabled = $('logoutButton').disabled = true;
    for (const field of form.elements) field.disabled = true;
    $('goBack').disabled = $('openLibrary').disabled = true;
    status(base ? '正在保存修改…' : '正在提交文章…');
    try {
      if (base) return await submitEdit(post);
      const response = await fetch('/api/publish', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(post)
      });
      const result = await response.json();
      if (response.status === 401) {
        status('登录已过期，请在此标签页重新登录。', 'error');
        $('loginAgain').hidden = false;
        return;
      }
      if (!response.ok || !result.ok) throw new Error(result.message || '提交失败，请稍后重试。');
      library.invalidate();
      published = true;
      clearDraft();
      $('draft').textContent = '已提交';
      status('文章已提交，博客正在构建。', 'success');
      $('newPost').hidden = false;
      showCommit(result.commitUrl);
    } catch (err) {
      status(err instanceof TypeError || err instanceof SyntaxError
        ? '暂未收到提交结果。请先查看博客，避免重复发布。' : err.message, 'error');
    } finally {
      publishing = false;
      $('goBack').disabled = $('openLibrary').disabled = false;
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
      library.clear();
      form.reset();
      location.reload();
    } catch {
      status('退出登录失败，请稍后再试。', 'error');
      $('logoutButton').disabled = false;
    }
  }

  // Android may resize the layout itself. iOS may only pan/shrink the visual viewport.
  const viewport = window.visualViewport;
  const dialogs = [...document.querySelectorAll('dialog')];
  let fullHeight = innerHeight;
  let lastWidth = innerWidth;
  function viewportLength(name, value) {
    const style = document.body.style;
    if (style.getPropertyValue(name) === value) return;
    if (value) style.setProperty(name, value);
    else style.removeProperty(name);
  }
  function fitViewport() {
    const body = document.body;
    const active = document.activeElement;
    const field = active?.matches('textarea, input');
    const unzoomed = !viewport || viewport.scale === 1;
    const height = Math.round(viewport?.height || innerHeight);
    if (innerWidth !== lastWidth) fullHeight = innerHeight;
    else fullHeight = Math.max(fullHeight, innerHeight);
    lastWidth = innerWidth;
    const compact = field && unzoomed && (height < 510 ||
      height < innerHeight - 120 || (small.matches && height < fullHeight - 120));
    body.classList.toggle('typing', !!compact && active === content);
    body.classList.toggle('titling', !!compact && active === title);
    const fit = unzoomed && (compact || dialogs.some(dialog => dialog.open));
    viewportLength('--visible-height', fit ? height + 'px' : '');
    viewportLength('--viewport-top', fit ? Math.round(viewport?.offsetTop || 0) + 'px' : '');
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
        library = window.createPostLibrary(user.login, selectPost, expireSession);
        restoreDraft(user.login);
        showPane('write');
        window.addEventListener('popstate', route);
        if (location.hash) route();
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
  form.addEventListener('reset', () => {
    cover.restore(null);
    preview.replaceChildren();
    $('review').replaceChildren();
  });
  form.addEventListener('compositionstart', () => {
    composing = true;
    clearTimeout(timer);
  });
  form.addEventListener('compositionend', event => {
    composing = false;
    changed(event);
  });
  form.addEventListener('submit', review);
  $('confirmPublish').addEventListener('click', publish);
  $('newPost').addEventListener('click', () => {
    if (!published) return;
    form.reset();
    published = false;
    resumeWriting = false;
    previewDirty = markdownDirty = true;
    preview.scrollTop = content.scrollTop = 0;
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
  $('settingsButton').addEventListener('click', () => {
    content.blur();
    $('settings').showModal();
  });
  $('finishTyping').addEventListener('mousedown', event => event.preventDefault());
  $('finishTyping').addEventListener('click', () => content.blur());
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
    if (dirty || newDraft || library.hasDrafts()) $('logoutDialog').showModal();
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
  document.addEventListener('focusin', fitViewport);
  document.addEventListener('focusout', fitViewport);
  viewport?.addEventListener('resize', fitViewport);
  viewport?.addEventListener('scroll', fitViewport);
  window.addEventListener('resize', () => {
    const widthChanged = lastWidth !== innerWidth;
    fitViewport();
    if (draftKey && widthChanged && !('ResizeObserver' in window)) resizeTitle();
  });
  if ('ResizeObserver' in window) {
    let width;
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width && width !== entry.contentRect.width) {
        width = entry.contentRect.width;
        resizeTitle();
      }
    }).observe(title);
    // On a keyboard resize the focused field can otherwise disappear under
    // the bottom of the sheet, even when the page itself hasn't scrolled.
    const settingsFields = form.querySelector('.settings-fields');
    new ResizeObserver(() => {
      const field = document.activeElement;
      if (settingsFields.contains(field)) field.scrollIntoView({ block: 'nearest' });
    }).observe(settingsFields);
  }
  function flushDraft() {
    if (dirty && !$('editorShell').hidden && !publishing) {
      clearTimeout(timer);
      saveDraft();
    }
  }
  window.addEventListener('pagehide', flushDraft);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushDraft(); });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' &&
        !$('editorShell').hidden && !dialogs.some(dialog => dialog.open)) review(event);
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  init();
})();
