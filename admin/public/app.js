const statusEl = document.querySelector('#status');
const loginCard = document.querySelector('#loginCard');
const editorShell = document.querySelector('#editorShell');
const postForm = document.querySelector('#postForm');
const previewEl = document.querySelector('#preview');
const previewButton = document.querySelector('#previewButton');
const publishButton = document.querySelector('#publishButton');
const logoutButton = document.querySelector('#logoutButton');
const avatar = document.querySelector('#avatar');
const userName = document.querySelector('#userName');

function setStatus(message, kind = 'info') {
  statusEl.textContent = message;
  statusEl.dataset.kind = kind;
}

function splitList(value) {
  return String(value || '')
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderMarkdown(value) {
  const escaped = escapeHtml(value || '');
  return escaped
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>')
    .replace(/^- (.*)$/gm, '<li>$1</li>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .split(/\n{2,}/)
    .map((block) => {
      if (/^\s*<(h1|h2|h3|blockquote|li|pre|ul|ol)/.test(block)) return block;
      return `<p>${block.replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}

function getFormPayload() {
  const data = new FormData(postForm);
  return {
    title: data.get('title'),
    description: data.get('description'),
    categories: splitList(data.get('categories')),
    tags: splitList(data.get('tags')),
    slug: data.get('slug'),
    content: data.get('content')
  };
}

function updatePreview() {
  const payload = getFormPayload();
  previewEl.innerHTML = `
    <h1>${escapeHtml(payload.title || '未命名文章')}</h1>
    ${payload.description ? `<p class="description">${escapeHtml(payload.description)}</p>` : ''}
    <div class="meta">
      <span>分类：${escapeHtml(payload.categories.join('、') || '生活')}</span>
      <span>标签：${escapeHtml(payload.tags.join('、') || '生活')}</span>
    </div>
    ${renderMarkdown(payload.content || '')}
  `;
}

async function loadMe() {
  const response = await fetch('/api/me');
  if (!response.ok) throw new Error('无法检查登录状态');
  return response.json();
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  if (error) {
    setStatus(`登录失败：${error}`, 'error');
  }

  try {
    const me = await loadMe();
    if (!me.authenticated) {
      loginCard.hidden = false;
      editorShell.hidden = true;
      if (!error) setStatus('请先用 GitHub 登录。');
      return;
    }

    loginCard.hidden = true;
    editorShell.hidden = false;
    avatar.src = me.user.avatar_url || '';
    avatar.hidden = !me.user.avatar_url;
    userName.textContent = me.user.name || me.user.login;
    setStatus('已登录，可以发布文章。', 'success');
  } catch (err) {
    loginCard.hidden = false;
    editorShell.hidden = true;
    setStatus(err.message || '初始化失败', 'error');
  }
}

previewButton.addEventListener('click', updatePreview);
postForm.addEventListener('input', () => {
  window.clearTimeout(window.__previewTimer);
  window.__previewTimer = window.setTimeout(updatePreview, 180);
});

postForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  updatePreview();

  const payload = getFormPayload();
  if (!payload.title || !payload.content) {
    setStatus('标题和正文不能为空。', 'error');
    return;
  }

  const confirmed = window.confirm('确认发布这篇文章吗？发布后会提交到 GitHub 并触发自动构建。');
  if (!confirmed) return;

  publishButton.disabled = true;
  setStatus('正在发布到 GitHub…');

  try {
    const response = await fetch('/api/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || '发布失败');

    setStatus(`发布成功：${body.path}`, 'success');
    if (body.commitUrl) {
      previewEl.insertAdjacentHTML(
        'afterbegin',
        `<p class="success-link"><a href="${body.commitUrl}" target="_blank" rel="noreferrer">查看 GitHub 提交</a></p>`
      );
    }
  } catch (err) {
    setStatus(err.message || '发布失败', 'error');
  } finally {
    publishButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  window.location.reload();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

init();
