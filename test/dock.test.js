'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => readFileSync(join(__dirname,'../public',file),'utf8');
const script = read('js/dock.js');

function stage(t, path, options = {}) {
  const { window:win } = new JSDOM(read(path + 'index.html'), {
    url:'https://blog.example.org' + path, runScripts:'outside-only', pretendToBeVisual:true
  });
  t.after(() => win.close());
  const doc = win.document;
  const nav = doc.getElementById('site-nav');
  const items = [...nav.querySelectorAll('.dock-item')];
  const canvas = nav.querySelector('canvas');
  const media = new win.EventTarget();
  media.matches = !!options.reduced;
  win.matchMedia = () => media;
  win.devicePixelRatio = 3;
  const arcs = [];
  const ctx = {
    fills: 0,
    clearRect() { arcs.length = 0; this.fills = 0; },
    setTransform() {}, beginPath() {}, moveTo() {}, fill() { this.fills++; },
    arc(x,y,size) { arcs.push({ x,y,size }); }
  };
  canvas.getContext = t.mock.fn(() => options.noCanvas ? null : ctx);
  win.getComputedStyle = () => ({ color: '#f17e91' });
  nav.getBoundingClientRect = t.mock.fn(() => new win.DOMRect(20,600,300,60));
  items.forEach((item,i) => {
    item.getBoundingClientRect = t.mock.fn(() => new win.DOMRect(20+60*i,600,60,60));
  });
  const frames = new Map();
  let id = 0;
  win.requestAnimationFrame = fn => { frames.set(++id,fn); return id; };
  win.cancelAnimationFrame = key => frames.delete(key);
  function tick(time) {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const fn of callbacks) fn(time);
    return arcs.at(-1);
  }
  if (options.note) win.sessionStorage.setItem('jinghai-dock',options.note);
  if (options.private) Object.defineProperty(win,'sessionStorage',{get() { throw Error('blocked'); }});
  win.eval(script);
  return {win, doc, nav, items, canvas, frames, tick, arcs, media, ctx};
}

test('五个操作图标保留中文读屏名称、真实链接、搜索对话框和栏目状态', t => {
  for (const [i,path] of ['/', '/archives/', '/categories/', '/tags/'].entries()) {
    const { nav, items } = stage(t,path);
    assert.deepEqual(items.map(item=>item.getAttribute('aria-label')),['首页','归档','分类','标签','搜索文章']);
    assert.equal(items[0].getAttribute('href'),'/#posts');
    assert.equal(items[4].getAttribute('aria-controls'),'site-search');
    assert.ok(items.every(item=>item.querySelector('svg[aria-hidden=true][focusable=false]')));
    assert.equal(nav.querySelector('[aria-current]'),items[i]);
    assert.equal(nav.querySelectorAll('[aria-current]').length,1);
  }
});

test('光滴不拦截链接，后台打开不写状态，跨文档轨迹始于旧图标并在新图标收束', t => {
  const source = stage(t,'/');
  const {win,items} = source;
  const click = props => items[2].dispatchEvent(new win.MouseEvent('click',{bubbles:true,cancelable:true,...props}));
  let prevented;
  win.addEventListener('click',event=>{ prevented=event.defaultPrevented; event.preventDefault(); });
  click({ctrlKey:true});
  assert.equal(win.sessionStorage.length,0);
  click({});
  assert.equal(prevented,false);
  const note = win.sessionStorage.getItem('jinghai-dock');
  assert.equal(JSON.parse(note).source,0);
  const target = stage(t,'/categories/',{note});
  const {tick,nav,frames,canvas,arcs} = target;
  assert.equal(target.win.sessionStorage.length,0);
  assert.equal(tick(0).x,30);
  assert.ok(tick(215).y<65);
  const end=tick(425);
  assert.ok(end.x>145 && end.x<=150 && end.y>124);
  assert.equal(target.items[2].hasAttribute('data-off'),true);
  tick(510);
  assert.ok(arcs.length>16);
  assert.equal(target.items[2].hasAttribute('data-off'),false);
  tick(1000);
  assert.equal(frames.size,0);
  assert.equal(canvas.hidden,true);
  assert.equal(nav.getBoundingClientRect.mock.callCount(),1);
  assert.ok(canvas.width*canvas.height < 320000);
});

test('底栏涟漪保留密集光点，按亮度分组绘制，手机地址栏变化不会打断飞行', t => {
  const note = JSON.stringify({source:0,path:'/categories/',stamp:Date.now()});
  const {win,frames,canvas,arcs,ctx,tick} = stage(t,'/categories/',{note});
  tick(0);
  tick(600);
  assert.ok(arcs.length > 260);
  assert.ok(ctx.fills > 0 && ctx.fills <= 32, '冲击阶段每帧最多填充 32 组圆点');
  win.innerHeight -= 72;
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(frames.size,1);
  assert.ok(!canvas.hidden);
  win.innerWidth -= 180;
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(frames.size,0);
  assert.ok(canvas.hidden);
});

test('过期线索、减少动态、存储不可用和缺少画布均保持当前栏目可直接使用', t => {
  const note = JSON.stringify({source:1,path:'/tags/',stamp:Date.now()});
  for (const options of [{reduced:true,note},{private:true},{noCanvas:true,note},
    {note:JSON.stringify({source:1,path:'/tags/',stamp:Date.now()-8000})}]) {
    const {items,canvas,frames} = stage(t,'/tags/',options);
    assert.ok(canvas.hidden && !frames.size);
    assert.equal(items[3].getAttribute('aria-current'),'page');
    assert.ok(!items[3].hasAttribute('data-off'));
    if(options.reduced) assert.equal(canvas.getContext.mock.callCount(),0);
  }
});

test('快速切换搜索只保留一条时间线，系统中断和离页后无残留',t=>{
  const {win,doc,nav,items,canvas,frames,tick,media} = stage(t,'/archives/');
  const dialog=doc.getElementById('site-search');
  function show() {
    dialog.dispatchEvent(Object.assign(new win.Event('beforetoggle'),{newState:'open'}));
    dialog.open=true;
  }
  show();
  tick(100);
  dialog.open=false;
  dialog.dispatchEvent(new win.Event('close'));
  show();
  assert.equal(frames.size,1);
  media.matches=true;
  media.dispatchEvent(new win.Event('change'));
  assert.equal(frames.size,0);
  assert.ok(canvas.hidden && !nav.hasAttribute('data-flying'));
  assert.ok(items[4].hasAttribute('data-lit'));
  media.matches=false;
  dialog.open=false;
  dialog.dispatchEvent(new win.Event('close'));
  tick(0);
  win.dispatchEvent(new win.Event('pagehide'));
  assert.equal(frames.size,0);
  assert.ok(canvas.hidden && !items.some(el=>el.hasAttribute('data-off')||el.hasAttribute('data-lit')));
});
