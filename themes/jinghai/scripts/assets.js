'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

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
