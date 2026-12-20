(() => {
  const dialog = document.getElementById('site-search');
  const input = dialog.querySelector('#search-query');
  const status = dialog.querySelector('[role="status"]');
  const results = dialog.querySelector('#search-results');
  const retry = dialog.querySelector('[data-search-retry]');
  let posts;
  let loading = false;
  let opener;

  const normalize = text => text.normalize('NFKC').toLowerCase();

  function prepare(post) {
    if (!post?.title || typeof post.url !== 'string' || !/^\/[^/\\\s]/.test(post.url)) return;
    const url = new URL(post.url, location.origin);
    if (url.origin !== location.origin) return;

    // searchdb omits publication dates. Hexo's permalink is /year/month/day/title/.
    const date = url.pathname.match(/\/(\d{4})\/(\d\d)\/(\d\d)\//);
    const iso = date ? date.slice(1).join('-') : '';
    const chinese = date ? `${date[1]}年${Number(date[2])}月${Number(date[3])}日` : '';
    const summary = String(post.description || '');
    const body = String(post.content || '').replace(/\s+/g, ' ').trim();
    const text = normalize([post.title, summary, body, post.categories, post.tags,
      iso, chinese, iso.replaceAll('-', '/'), iso.replaceAll('-', '.')].join(' '));
    return { title: post.title, href: url.href, iso, summary, body, text };
  }

  function result(post, words) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = post.href;
    link.dataset.postLink = '';
    const title = document.createElement('span');
    title.className = 'post-title';
    title.textContent = post.title;
    const description = document.createElement('p');
    const body = normalize(post.body);
    const word = words.find(term => body.includes(term));
    const source = word ? post.body : post.summary || post.body;
    const start = word ? Math.max(0, body.indexOf(word) - 20) : 0;
    const end = start + 78;
    const snippet = (start ? '…' : '') + source.slice(start, end) + (source.length > end ? '…' : '');
    description.textContent = [post.iso, snippet].filter(Boolean).join(' · ');
    link.append(title, description);
    item.append(link);
    return item;
  }

  function render() {
    if (!posts) return;
    results.replaceChildren();
    const query = normalize(input.value).trim();
    if (!query || !posts.length) {
      status.textContent = posts.length ? '也可以搜索分类和标签' : '还没有文章';
      return;
    }
    const words = query.split(/\s+/);
    const hits = posts.filter(post => words.every(word => post.text.includes(word)));
    status.textContent = hits.length ? `找到 ${hits.length} 篇文章` : '没有找到相关文章';
    results.append(...hits.map(post => result(post, words)));
    results.scrollTop = 0;
  }

  async function load() {
    if (posts) return render();
    if (loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = '正在加载文章索引…';
    try {
      const response = await fetch(dialog.dataset.index);
      if (!response.ok) throw new Error('Search index unavailable');
      const data = await response.json();
      posts = data.map(prepare).filter(Boolean);
      render();
    } catch {
      status.textContent = '无法加载文章索引';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  function open(trigger) {
    if (!dialog.open) {
      opener = trigger;
      dialog.showModal();
    }
    input.focus();
    input.select();
    load();
  }

  document.querySelectorAll('[data-search-open]').forEach(button => {
    button.addEventListener('click', () => open(button));
  });
  document.addEventListener('keydown', event => {
    if (document.documentElement.hasAttribute('data-cover')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.isComposing) {
      event.preventDefault();
      open(document.activeElement);
    }
  });
  input.addEventListener('input', render);
  dialog.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    } else if (event.target === input && event.key === 'Enter') {
      event.preventDefault();
      // Let the keyboard event finish before the browser captures the page.
      const first = results.querySelector('a');
      if (first && !event.repeat) requestAnimationFrame(() => {
        if (dialog.open && first.isConnected) first.click();
      });
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const choices = [input, ...results.querySelectorAll('a')];
      const index = choices.indexOf(event.target);
      const next = choices[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (index !== -1 && next) {
        event.preventDefault();
        next.focus();
      }
    }
  });
  retry.addEventListener('click', () => {
    input.focus();
    load();
  });
  dialog.querySelector('[data-search-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    // Keep the search open when the result is opened in a separate tab.
    const follow = event.target.closest('a[data-post-link]') &&
      !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    if (event.target === dialog || follow) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) opener?.focus({ preventScroll: true });
  });
})();
