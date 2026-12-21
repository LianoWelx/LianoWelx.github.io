'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const covers = require('../../../admin/public/covers.js');

// Keep updated markup from using an older cached theme script or stylesheet.
const versions = new Map();
hexo.extend.filter.register('before_generate', () => { versions.clear(); });
hexo.extend.helper.register('theme_asset', function (file) {
  if (!versions.has(file)) {
    const source = readFileSync(join(hexo.theme_dir, 'source', file));
    versions.set(file, createHash('sha256').update(source).digest('hex').slice(0, 12));
  }
  return this.url_for(file) + '?v=' + versions.get(file);
});

// Only the bundled gallery may reach theme_asset's filesystem lookup. Uploads
// are static site resources whose filenames already contain the content hash.
const gallery = new Set(Object.values(covers).map(item => item.src));
hexo.extend.helper.register('post_cover', function (cover) {
  if (typeof cover !== 'string') return;
  if (gallery.has(cover)) return this.theme_asset(cover.slice(1));
  const upload = /^\/images\/uploads\/([a-f0-9]{64})\.jpg$/.exec(cover);
  if (upload) return this.url_for(cover.slice(1)) + '?v=' + upload[1].slice(0, 12);
});
