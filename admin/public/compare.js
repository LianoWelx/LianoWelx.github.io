(() => {
  'use strict';

  function element(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  // Unchanged sentences and lines anchor separate snippets even when an
  // earlier insertion shifted every following line. No full diff matrix.
  function passages(before, after) {
    const split = text => text.match(/[^。！？!?\n]+[。！？!?\n]?|[。！？!?\n]/gu) || [];
    const left = split(before), right = split(after);
    const positions = new Map();
    for (let i = right.length - 1; i >= 0; i--) {
      const line = right[i];
      if (!line.trim()) continue;
      if (!positions.has(line)) positions.set(line, []);
      positions.get(line).push(i);
    }
    const edits = [];
    let a = 0, b = 0;
    function cut(i, j) {
      const old = left.slice(a, i).join('');
      const next = right.slice(b, j).join('');
      if (old !== next) {
        // Paragraph separators adjacent to an unchanged sentence do not
        // belong in both excerpts. Keep a whitespace-only edit visible.
        const trimLines = value => {
          let first = 0, last = value.length;
          while (value[first] === '\n') first++;
          while (value[last - 1] === '\n') last--;
          return value.slice(first, last);
        };
        const x = trimLines(old), y = trimLines(next);
        edits.push(x === y ? [old,next] : [x,y]);
      }
      a = i + 1;
      b = j + 1;
    }
    for (let i = 0; i < left.length; i++) {
      const matches = positions.get(left[i]);
      if (!matches) continue;
      while (matches.length && matches[matches.length-1] < b) matches.pop();
      if (matches.length) cut(i, matches.pop());
    }
    cut(left.length, right.length);
    return edits;
  }

  const sides = ['修改前', '修改后'];
  function textPair(before, after, body) {
    const pair = element('div', 'change-pair');
    // Keep matching Unicode code points on either side of the edit. Avoid
    // cutting a surrogate pair when the only change is a single emoji.
    const a = Array.from(before), b = Array.from(after);
    const limit = Math.min(a.length, b.length);
    let start = 0, end = 0;
    while (start < limit && a[start] === b[start]) start++;
    while (end < limit - start && a[a.length-end-1] === b[b.length-end-1]) end++;
    const context = body ? 22 : 48;
    const left = (start > context ? '…' : '') + a.slice(Math.max(0,start-context), start).join('');
    const right = a.slice(a.length-end, a.length-end+context).join('') + (end > context ? '…' : '');
    [a, b].forEach((chars, side) => {
      const row = element('div', 'change-line');
      const copy = element('bdi', 'change-copy');
      const delta = chars.slice(start, chars.length-end);
      if (!chars.length) {
        copy.append(element('span', 'change-empty', body ? '无' : '未设置'));
      } else {
        copy.append(left);
        if (delta.length) {
          let sample = delta.length > 96
            ? delta.slice(0, 58).join('') + '…' + delta.slice(-32).join('') : delta.join('');
          if (!sample.trim()) sample = sample.replace(/ /g,'·').replace(/\t/g,'⇥').replace(/\n/g,'↵');
          copy.append(element(side ? 'ins' : 'del', '', sample));
        }
        copy.append(right);
      }
      row.append(element('span', 'change-label', sides[side]), copy);
      pair.append(row);
    });
    return pair;
  }

  window.buildPostChanges = function (before, after) {
    const list = element('div', 'changes');
    function section(key, title) {
      const block = element('section', 'change-field');
      block.dataset.field = key;
      block.append(element('h3', '', title));
      list.append(block);
      return block;
    }
    for (const [key, title] of Object.entries({
      title: '标题', date: '发布日期', description: '摘要', categories: '分类', tags: '标签'
    })) {
      const format = value => Array.isArray(value) ? value.join(' · ') : String(value ?? '');
      const prev = format(before[key]), next = format(after[key]);
      if (prev !== next) section(key, title).append(textPair(prev, next, false));
    }

    const old = window.journalCoverImage(before.cover), next = window.journalCoverImage(after.cover);
    if (old?.src !== next?.src) {
      const pair = element('div', 'change-photos');
      [old, next].forEach((item, side) => {
        const choice = element('figure');
        if (item) {
          const image = element('img');
          image.alt = item.label;
          image.loading = 'lazy';
          image.decoding = 'async';
          image.src = item.src;
          choice.append(image);
        } else {
          choice.append(element('span', 'change-empty', '无封面'));
        }
        choice.append(element('figcaption', 'change-label', sides[side]));
        pair.append(choice);
      });
      section('cover', '封面').append(pair);
    }

    const text = value => String(value ?? '').replace(/\r\n?/g, '\n');
    const from = text(before.content), to = text(after.content);
    if (from !== to) {
      const block = section('content', '正文');
      const edits = passages(from, to);
      for (const [oldText, newText] of edits.slice(0, 3)) {
        block.append(textPair(oldText, newText, true));
      }
      if (edits.length > 3) block.append(element('div', 'change-count', '另有 ' + (edits.length - 3) + ' 处改动'));
    }
    return list;
  };
})();
