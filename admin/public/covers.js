// The writer, publishing API and Hexo theme use the same set of local covers.
(() => {
  'use strict';
  const covers = Object.freeze({
    'jinghai-sunrise': { src: '/images/jinghai-sunrise.webp', label: '静海晨光' },
    'paper-sail':      { src: '/images/paper-sail.svg',       label: '落日归帆' },
    'jinghai-aurora':  { src: '/images/jinghai-aurora.webp',  label: '极光之夜' },
    'after-rain':      { src: '/images/after-rain.svg',       label: '雨后青山' },
    'first-diary':     { src: '/images/first-diary.webp',     label: '窗边手记' },
    'orbit-night':     { src: '/images/orbit-night.svg',      label: '星际漫游' }
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = covers;
  else window.journalCovers = covers;
})();
