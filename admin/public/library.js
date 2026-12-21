(() => {
  'use strict';

  // Keep only edits in per-post drafts. Never use a draft's version to replace
  // a newer copy fetched from the server without explicitly asking the author.
  window.createPostLibrary = function (login, select, expired) {
    const $ = id => document.getElementById(id);
    const prefix = 'liano-edits:' + login + ':';
    const drafts = new Map();
    let posts = new Map(), loaded = false, loading = null, filter = 'all';
    let discardId, scroll = 0, generation = 0;
    const key = id => prefix + encodeURIComponent(id);
    const coverUrl = cover => window.journalCoverImage(cover)?.src || '';

    function changes(base, current) {
      const patch = {};
      for (const field of ['title', 'description', 'content', 'categories', 'tags']) {
        const a = base[field], b = current[field];
        if (Array.isArray(a) ? JSON.stringify(a) !== JSON.stringify(b) : a !== b) patch[field] = b;
      }
      if (coverUrl(base.cover) !== coverUrl(current.cover)) patch.cover = current.cover;
      return patch;
    }

    function draft(id) {
      if (!drafts.has(id)) {
        try {
          const item = JSON.parse(sessionStorage.getItem(key(id)));
          if (item?.patch && item.sha) {
            if (item.photo) {
              const jpeg = sessionStorage.getItem(key(id) + ':photo');
              if (!jpeg) throw new Error('Missing photo');
              item.patch.cover = { jpeg };
            }
            drafts.set(id, item);
          }
        } catch { /* Storage may be blocked. Keep editing in memory. */ }
      }
      return drafts.get(id);
    }

    function discard(id) {
      drafts.delete(id);
      try {
        sessionStorage.removeItem(key(id));
        sessionStorage.removeItem(key(id) + ':photo');
      } catch {}
    }

    function remember(base, patch) {
      const { id, sha } = base;
      if (!Object.keys(patch).length) {
        discard(id);
        return true;
      }
      const previous = drafts.get(id);
      const item = { sha, patch };
      drafts.set(id, item);
      const jpeg = patch.cover?.jpeg;
      try {
        // A phone photo can be much larger than the whole article.
        const data = { ...patch };
        if (jpeg) {
          if (previous?.patch.cover?.jpeg !== jpeg || !previous.stored) sessionStorage.setItem(key(id) + ':photo', jpeg);
          delete data.cover;
        } else sessionStorage.removeItem(key(id) + ':photo');
        sessionStorage.setItem(key(id), JSON.stringify({ sha, patch: data, photo: !!jpeg }));
        item.stored = true;
        return true;
      } catch {
        try { sessionStorage.removeItem(key(id)); } catch {}
        return false;
      }
    }

    function storedKeys() {
      try { return Object.keys(sessionStorage).filter(name => name.startsWith(prefix)); }
      catch { return []; }
    }

    function entry(post) {
      const { id, title, cover } = post;
      const row = $('row').content.firstElementChild.cloneNode(true);
      const child = name => row.querySelector('.' + name);
      const go = action => () => {
        scroll = $('library').scrollTop;
        select(post, action);
      };
      const src = coverUrl(cover);
      if (src) {
        const img = row.querySelector('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = src;
        img.hidden = false;
        child('add-image').hidden = true;
        child('change-image').hidden = false;
        img.onerror = () => {
          img.hidden = true;
          child('change-image').hidden = true;
          child('add-image').hidden = false;
          child('add-image').textContent = '更换封面';
        };
      }
      child('thumb').setAttribute('aria-label', (src ? '更换封面' : '添加封面') + ' · ' + title);
      child('thumb').onclick = go('cover');
      child('post-title').textContent = title;
      child('post-title').onclick = go('edit');
      child('excerpt').textContent = post.description || post.content.slice(0, 220).replace(/[#*_>`~]/g, '').replace(/\s+/g, ' ').trim();
      row.querySelector('time').textContent = post.date.replaceAll('-', '.');
      child('category').textContent = post.categories.join('、') || '生活';
      const saved = draft(id);
      if (saved) {
        child('badge').hidden = false;
        child('badge').textContent = saved.sha === post.sha ? '有草稿' : '版本有变';
        child('restore-post').hidden = false;
        child('restore-post').setAttribute('aria-label', '丢弃草稿 · ' + title);
        child('restore-post').onclick = () => {
          discardId = id;
          $('restoreCopy').textContent = '将移除《' + title + '》在此标签页里的未保存修改，线上文章保持原样。';
          $('restoreDialog').showModal();
        };
      }
      child('read-post').onclick = go('preview');
      child('edit-post').onclick = go('edit');
      child('read-post').setAttribute('aria-label', '预览 · ' + title);
      child('edit-post').setAttribute('aria-label', '编辑 · ' + title);
      return row;
    }

    function render() {
      const all = [...posts.values()];
      const bare = all.filter(p => !p.cover).length;
      if (loaded) $('stats').textContent = '共 ' + all.length + ' 篇　·　' + (bare ? bare + ' 篇未配封面' : '全部已配封面');
      for (const button of document.querySelectorAll('[data-filter]')) {
        button.setAttribute('aria-pressed', String(filter === button.dataset.filter));
      }
      const q = $('query').value.trim().toLowerCase();
      const matches = all.filter(post => {
        if (filter === 'bare' && post.cover) return false;
        if (filter === 'changed' && !draft(post.id)) return false;
        if (!q) return true;
        const local = draft(post.id)?.patch;
        return [post.title, post.content, post.description, ...post.categories, ...post.tags, local?.title, local?.content]
          .some(s => s?.toLowerCase().includes(q));
      });
      $('rows').replaceChildren(...matches.map(entry));
      $('empty').hidden = !loaded || matches.length > 0;
      $('empty').querySelector('p').textContent = all.length ? '没有符合条件的文章' : '还没有发布文章';
      $('clearSearch').hidden = !all.length;
    }

    function hint(message = '') {
      $('listHint').textContent = message;
      $('listHint').hidden = !message;
    }

    async function fetchPosts() {
      const request = ++generation;
      $('refreshPosts').disabled = true;
      $('library').setAttribute('aria-busy', 'true');
      hint();
      $('stats').textContent = posts.size ? '正在刷新…' : '正在读取文章…';
      try {
        const all = [];
        let cursor;
        do {
          const url = '/api/posts' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
          const response = await fetch(url, { cache: 'no-store' });
          if (request !== generation) return;
          if (response.status === 401 || response.status === 403) {
            expired();
            throw new Error();
          }
          const data = await response.json();
          if (request !== generation) return;
          if (!response.ok || !Array.isArray(data.posts)) {
            hint(data.message || '无法读取文章，请点刷新按钮重试。');
            throw new Error();
          }
          all.push(...data.posts);
          cursor = data.next;
          if (cursor) $('stats').textContent = '已读取 ' + all.length + ' 篇…';
        } while (cursor);
        all.sort((a, b) => b.date.localeCompare(a.date));
        posts = new Map(all.map(post => [post.id, post]));
        loaded = true;
        render();
      } catch {
        if (request !== generation) return;
        $('stats').textContent = posts.size ? '正在显示上次读取的文章' : '暂时无法读取文章';
        if ($('listHint').hidden) hint('请检查网络或登录状态，点刷新按钮重试。');
      } finally {
        $('refreshPosts').disabled = false;
        $('library').removeAttribute('aria-busy');
        loading = null;
      }
    }

    function load(force = false) {
      if (loading) {
        if (posts.size) render();
        return loading;
      }
      if (!loaded || force) loading = fetchPosts();
      else render();
      return loading;
    }

    $('confirmRestore').addEventListener('click', () => {
      discard(discardId);
      $('restoreDialog').close();
      render();
    });
    $('query').addEventListener('input', render);
    $('query').addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) $('query').blur();
    });
    $('clearSearch').addEventListener('click', () => {
      filter = 'all';
      $('query').value = '';
      render();
    });
    $('refreshPosts').addEventListener('click', () => load(true));
    for (const button of document.querySelectorAll('[data-filter]')) {
      button.addEventListener('click', () => {
        filter = button.dataset.filter;
        $('query').blur();
        render();
      });
    }

    return {
      draft, remember, discard, changes, load,
      get: id => posts.get(id),
      restoreScroll() { $('library').scrollTop = scroll; },
      invalidate() { loaded = false; },
      saved(post) {
        generation++;
        loaded = true;
        discard(post.id);
        posts.set(post.id, post);
        filter = 'all';
        $('query').value = '';
        hint();
      },
      hasDrafts: () => drafts.size > 0 || storedKeys().length > 0,
      clear() {
        generation++;
        drafts.clear();
        posts.clear();
        try { for (const name of storedKeys()) sessionStorage.removeItem(name); } catch {}
      }
    };
  };
})();
