'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const scripts = name => readFileSync(join(__dirname, '../themes/jinghai/source/js/', name + '.js'), 'utf8');

function reader(t, { tops = [410, 530], limit = 210, hash = '', empty = false } = {}) {
  const markup = '<header class="site-header"><a class="write-link"></a></header>' +
    '<nav id="site-nav"></nav><a class="back-top"></a><main><div class="post-tools">' +
    '<details class="toc-panel"><summary aria-label="目录"></summary><nav><ol class="toc">' +
    '<li><a href="#%E6%B5%B7">海</a></li><li><a href="#second">第二节</a></li>' +
    '</ol></nav></details></div><div class="post-body">' + (empty ? '' :
      '<h2 id="海">海</h2><h2 id="second">第二节</h2>') + '</div></main>';
  const {window: win} = new JSDOM(markup,{
    url:'https://blog.example.org/diary/' + hash, runScripts:'outside-only'
  });
  t.after(() => win.close());
  const doc = win.document;
  const panel = doc.querySelector('details');
  const links = [...panel.querySelectorAll('a')];
  const headings = [...doc.querySelectorAll('h2')];
  win.innerHeight = 800;
  Object.defineProperty(doc.documentElement, 'scrollHeight', {get: () => limit + win.innerHeight});
  const measurements = headings.map((heading,i) =>
    heading.getBoundingClientRect = t.mock.fn(() => ({ top: tops[i] - win.scrollY })));
  links.forEach((a,i) => Object.defineProperties(a,{
    offsetTop: {value: 10 + i * 44}, offsetHeight: {value:44}
  }));
  const frames = [];
  win.requestAnimationFrame = fn => frames.push(fn);
  win.matchMedia = () => ({ matches: false, addEventListener() {} });
  function scroll(y) {
    win.scrollY = y;
    win.dispatchEvent(new win.Event('scroll'));
  }
  function paint() {
    for (const fn of frames.splice(0)) fn();
  }
  const selected = () => links.findIndex(link=>link.getAttribute('aria-current')==='location');
  win.eval(scripts('chapters'));
  return {win,doc,panel,links,measurements,frames,scroll,paint,selected};
}

test('阅读目录复用原生按钮和中文锚点，保留 Escape 关闭、焦点归位和原文跳转',t=>{
  const {doc,win,panel,links,selected} = reader(t);
  win.eval(scripts('jinghai'));
  const trigger = panel.querySelector('summary');
  assert.equal(doc.querySelectorAll('summary').length,1);
  assert.equal(doc.querySelector('.site-header .toc-panel + .write-link')?.previousElementSibling,panel);
  assert.equal(links[0].hash,'#%E6%B5%B7');
  assert.equal(selected(),0);
  trigger.click();
  assert.ok(panel.open);
  links[1].focus();
  assert.equal(selected(),0);
  links[1].dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.ok(!panel.open);
  assert.equal(doc.activeElement,trigger);
  trigger.click();
  links[0].click();
  assert.ok(!panel.open);
});

test('短文滚到底能标记最后一节，向上回读保留首节，直达中文锚点优先',t=>{
  const {panel,scroll,paint,selected} = reader(t);
  scroll(196);
  paint();
  assert.equal(selected(),1);
  assert.equal(panel.querySelectorAll('a[aria-current]').length,1);
  assert.equal(panel.querySelector('summary .chapter-rail').style.getPropertyValue('--chapter-y'),'42px');
  scroll(0);
  paint();
  assert.equal(selected(),0);
  const anchored = reader(t,{hash:'#%E6%B5%B7'});
  anchored.scroll(210);
  anchored.paint();
  assert.equal(anchored.selected(),0);
  assert.equal(reader(t,{hash:'#second',limit:0}).selected(),1);
});

test('滚动事件合并成单帧并复用标题坐标，缩放后重新计算，跟读不被悬停改写', t=>{
  const tops = [410,1010];
  const {win,panel,links,scroll,paint,frames,measurements,selected} = reader(t,{tops,limit:2000});
  scroll(400); scroll(510); scroll(780);
  assert.equal(frames.length,1);
  paint();
  assert.equal(selected(),1);
  assert.ok(measurements.every(fn=>fn.mock.callCount()===1));
  tops[1] = 1200;
  win.dispatchEvent(new win.Event('resize'));
  paint();
  assert.equal(selected(),0);
  assert.ok(measurements.every(fn=>fn.mock.callCount()===2));
  panel.open = true;
  panel.dispatchEvent(new win.Event('toggle'));
  const rail=panel.querySelector('nav .chapter-rail');
  const y=()=>rail.style.getPropertyValue('--chapter-y');
  assert.equal(y(),'32px');
  links[1].dispatchEvent(Object.assign(new win.Event('pointerover',{bubbles:true}),{pointerType:'mouse'}));
  assert.equal(y(),'76px');
  assert.equal(selected(),0);
  panel.querySelector('nav').dispatchEvent(new win.Event('pointerleave'));
  assert.equal(y(),'32px');
});

test('目录找不到对应标题时保留未增强的原生详情', t=>{
  const {panel,frames} = reader(t,{empty:true});
  assert.equal(panel.parentElement.className,'post-tools');
  assert.equal(panel.querySelector('.chapter-rail'),null);
  assert.equal(frames.length,0);
  panel.querySelector('summary').click();
  assert.ok(panel.open);
});
