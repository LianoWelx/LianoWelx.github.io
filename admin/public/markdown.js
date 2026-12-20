(() => {
  'use strict';

  function preview(source) {
    const renderer = new marked.Renderer();
    // Keep author HTML literal. Never turn an unpublished image URL into a request.
    renderer.html = ({ text }) => renderer.text({ text });
    renderer.image = ({ text }) =>
      `<span class="preview-image">图片 · ${renderer.text({ text: text || '预览时不加载' })}</span>`;
    renderer.checkbox = ({ checked }) => checked ? '☑' : '☐';

    // Parse in an inert template before allowing any node into the editor.
    const template = document.createElement('template');
    template.innerHTML = marked.parse(source, { renderer, gfm: true, breaks: true });
    const fragment = DOMPurify.sanitize(template.content, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'strong', 'em', 'del',
        'ol', 'ul', 'li', 'blockquote', 'code', 'pre', 'table', 'thead', 'tbody',
        'tr', 'th', 'td', 'a', 'span'
      ],
      ALLOWED_ATTR: ['href', 'title', 'start', 'align', 'class'],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false
    });

    // Relative links would point to this private editor instead of the blog.
    for (const link of fragment.querySelectorAll('a')) {
      if (!/^https?:\/\//i.test(link.getAttribute('href'))) {
        link.replaceWith(...link.childNodes);
        continue;
      }
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    return fragment;
  }

  window.renderMarkdown = value => {
    const source = String(value ?? '');
    try {
      if (window.marked && window.DOMPurify?.isSupported) return preview(source);
    } catch {
      // A parsing failure must not break writing or publishing.
    }
    const fragment = document.createDocumentFragment();
    const pre = document.createElement('pre');
    pre.textContent = source;
    fragment.append(pre);
    return fragment;
  };
})();
