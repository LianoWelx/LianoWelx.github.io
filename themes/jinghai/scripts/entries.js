'use strict';

// Keep display copy separate from Hexo's source documents and permalink keys.
function entry(post) {
  const override = post.jinghai_managed === true ? null : hexo.theme.config.entries?.[post.slug];
  return {
    title: override?.title || post.title || '未命名文章',
    description: override?.description || post.description || ''
  };
}

hexo.extend.helper.register('entry_info', entry);

// searchdb indexes original titles only. Match by URL rather than post order.
const search = hexo.extend.generator.get('json');
if (search && hexo.config.search?.path.endsWith('.json')) {
  hexo.extend.generator.register('json', async function (locals) {
    const index = await search.call(this, locals);
    const byUrl = new Map();
    locals.posts.forEach(post => byUrl.set(encodeURI(this.config.root + post.path), entry(post)));
    const records = JSON.parse(index.data);
    for (const record of records) Object.assign(record, byUrl.get(record.url));
    return { ...index, data: JSON.stringify(records) };
  });
}
