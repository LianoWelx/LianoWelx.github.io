const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const script = readFileSync(join(__dirname, '../themes/jinghai/source/js/sky.js'), 'utf8');
const starfall = readFileSync(join(__dirname, '../themes/jinghai/source/js/starfall.js'), 'utf8');
const controls = readFileSync(join(__dirname, '../themes/jinghai/layout/_partial/sea-buttons.ejs'), 'utf8');
const day = { ring: 'M0 0H100', horizon:639, reflection:932 };
const night = { ring: 'M0 0H200', horizon:639, reflection:924 };

function scene(t) {
  const { window: win } = new JSDOM('<a class="cover" aria-label="进入博客"><canvas></canvas></a>' +
    '<div><canvas></canvas></div>' + controls,
    { runScripts: 'outside-only' });
  t.after(() => win.close());
  const doc = win.document;
  win.matchMedia = () => ({ matches:false });
  const [cover, header] = doc.querySelectorAll('canvas');
  const schedule = win.requestAnimationFrame = win.setTimeout = win.setInterval = t.mock.fn();
  // jsdom lacks SVG path measurements and the Web Animations API.
  win.SVGElement.prototype.getTotalLength = () => 100;
  const sample = win.SVGElement.prototype.getPointAtLength = t.mock.fn(x => ({ x, y: 0 }));
  const effects = [];
  win.Element.prototype.animate = function (frames, options) {
    const effect = {
      target:this, frames, options, playState: 'running',
      pause() { this.playState = 'paused'; },
      play() { this.playState = 'running'; },
      cancel() { this.playState = 'idle'; }
    };
    effects.push(effect);
    return effect;
  };
  const spray = [], heads = [];
  const brush = () => ({addColorStop() {}});
  win.HTMLCanvasElement.prototype.getContext = function () {
    return {
      createLinearGradient:brush, createRadialGradient:brush,
      setTransform() {}, save() {}, restore() {}, scale() {}, translate() {}, clearRect() {},
      beginPath() {}, moveTo() {}, quadraticCurveTo() {}, stroke() {}, fill() {},
      fillRect(x,y,w,h) { if (this.fillStyle === '#fffbd9') spray.push([x,y,w,h]); },
      arc(x,y) { heads.push([x,y]); }
    };
  };
  win.eval(starfall);
  win.eval(script);
  const draw = (canvas, plate, scale = 1) => win.jinghaiSky.draw(canvas, { plate, x: 4, y: 8, scale }, plate === night);
  return { win, doc, cover, header, effects, draw, pause: win.jinghaiSky.pause, schedule, sample, heads, spray };
}

test('晨鸟与夜星、流星互斥，切换时取消上一幅天空的动画', t => {
  const { win, doc, cover, draw, effects } = scene(t);
  let elapsed = 0;
  for (const plate of [day, night, day]) {
    const old = effects.slice();
    draw(cover, plate);
    assert.ok(old.every(effect => effect.playState === 'idle'));
    assert.equal(!!doc.querySelector('.sky-gull .wing'), plate === day);
    assert.equal(!!doc.querySelector('.sky-star'), plate === night);
    assert.equal(doc.querySelector('.sky-meteor, .tidal-ring'), null);
    doc.querySelector('.sky-field').getBoundingClientRect = () => ({left:0,top:0,width:1672});
    win.jinghaiSky.tick(elapsed += 2);
    assert.equal(!!doc.querySelector('.star-drop'), plate === night);
    assert.equal(doc.querySelectorAll('.arc-glint').length, 1);
  }
});

test('暂停、恢复和移除封面时复用同一天空及原有动画', t => {
  const { doc, cover, header, effects, draw, pause } = scene(t);
  draw(cover, day);
  const frame = doc.querySelector('.sky-window');
  const bird = frame.querySelector('.sky-gull');
  const count = effects.length;
  assert.ok(count > 0);
  pause();
  assert.ok(frame.hidden && effects.every(effect => effect.playState === 'paused'));
  draw(cover, day);
  assert.ok(!frame.hidden && effects.every(effect => effect.playState === 'running'));
  cover.parentElement.remove();
  draw(header, day, .5);
  assert.equal(header.parentElement.querySelector('.sky-window'), frame);
  assert.equal(frame.querySelector('.sky-gull'), bird);
  assert.equal(frame.querySelector('.sky-field').style.transform, 'translate(4px,8px) scale(0.5)');
  assert.equal(effects.length, count);
});

test('调整尺寸不重复采样光弧，天空不额外申请逐帧回调或定时器', t => {
  const { cover, header, effects, draw, schedule, sample } = scene(t);
  draw(cover, night);
  const samples = sample.mock.callCount();
  assert.ok(samples > 0);
  draw(cover, night, .8);
  draw(header, night, .4);
  assert.equal(sample.mock.callCount(), samples);
  assert.ok(effects.length && effects.every(effect => effect.options.iterations === Infinity));
  assert.equal(schedule.mock.callCount(), 0);
});

test('看海模式独立响应天空和水面，溅起水珠前没有提前亮点，退出后恢复普通封面链接', t => {
  const { win, doc, cover, draw, spray, heads } = scene(t);
  draw(cover,night);
  const button = doc.querySelector('.watch-sea');
  const field = doc.querySelector('.sky-field');
  field.getBoundingClientRect = () => ({left:-520,top:30,width:1003.2});
  const tap = y => !cover.dispatchEvent(new win.MouseEvent('click', {
    clientX:270,clientY:y,detail:1,bubbles:true,cancelable:true
  }));
  assert.equal(button.hidden,false);
  assert.equal(tap(145),false);
  button.click();
  assert.equal(tap(145),true);
  assert.equal(doc.querySelectorAll('.spark').length,1);
  const tick = win.jinghaiSky.tick;
  const [drop] = tick(0);
  const duration = -drop.age;
  assert.ok(duration > 0);
  assert.equal(drop.radiance,0);
  tick(duration/2);
  const [dx,dy] = heads.at(-1);
  assert.ok(Math.abs(drop.mirrorX-drop.x-dx/.6)<1e-6);
  assert.ok(Math.abs(drop.mirrorY-drop.y+dy/.6)<1e-6);
  tick(duration-.08);
  assert.ok(drop.radiance > .5 && drop.mirrorY > drop.y);
  assert.equal(spray.length,0);
  tick(duration);
  assert.ok(heads.at(-1).every(v => v === 0));
  assert.equal(drop.mirrorX,drop.x);
  assert.equal(drop.mirrorY,drop.y);
  tick(duration+.12);
  assert.ok(spray.length > 0);
  assert.equal(tap(470),true);
  assert.equal(doc.querySelectorAll('.spark').length,1);
  const events = tick(duration+.12);
  assert.equal(events.length,2);
  assert.equal(events[1].age,0);
  assert.equal(doc.querySelector('.ripple'),null);
  for (let i=0; i<7; i++) tap(132);
  assert.equal(doc.querySelectorAll('.star-drop').length,3);
  assert.equal(tick(duration+.14).length,3);
  win.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(doc.querySelectorAll('.star-drop').length,0);
  assert.equal(cover.parentElement.getAttribute('aria-label'),'进入博客');
  assert.equal(tap(145),false);
});

test('竖屏在光环亮带之外的水上触水，连续时钟结束后不残留画布或额外回调', t => {
  const { win, doc, cover, draw, schedule } = scene(t);
  win.innerWidth = 390;
  win.innerHeight = 700;
  draw(cover,night);
  doc.querySelector('.sky-field').getBoundingClientRect = () => ({left:-445,top:189,width:908});
  doc.querySelector('.watch-sea').click();
  const tick = win.jinghaiSky.tick;
  tick(1.61);
  const [hit] = tick(1.62);
  assert.ok(hit.age < 0);
  assert.ok(Math.abs(hit.x-night.reflection) > 90);
  assert.ok(hit.y > 670 && hit.y < 900);
  const end = 1.62 - hit.age;
  tick(end+2.31);
  assert.equal(doc.querySelector('.star-drop'),null);
  assert.equal(tick(end+2.4),undefined);
  assert.equal(schedule.mock.callCount(),0);
  cover.click();
  assert.ok(doc.querySelector('.star-drop'));
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(doc.querySelector('.star-drop'),null);
});

test('高密度手机连续落星只绘制尾迹附近，触水时画布归位，途中切到看海不截断轨迹', t => {
  const { win, doc, cover, draw, heads, schedule } = scene(t);
  win.devicePixelRatio = 3;
  win.innerWidth = 390;
  win.innerHeight = 844;
  draw(cover,night);
  doc.querySelector('.sky-field').getBoundingClientRect = () => ({left:-445,top:333,width:908});
  const tick = win.jinghaiSky.tick;
  const first = tick(1.62)[0];
  const spark = doc.querySelector('.spark');
  assert.ok(spark.width * spark.height < 185000, '单颗星画布像素 ' + spark.width * spark.height);
  const path = spark.style.transform;
  doc.querySelector('.watch-sea').click();
  const end = 1.62 - first.age;
  assert.equal(tick(1.72)[0],first);
  assert.notEqual(spark.style.transform,path);
  tick(end+.005);
  assert.equal(spark.style.transform, 'translate3d(0px,0px,0)');
  tick(end+.74);
  assert.ok(spark.hidden, '水花消失后不再参与合成');
  for (const x of [42, 204, 360]) {
    cover.dispatchEvent(new win.MouseEvent('click', {clientX:x, clientY:90, detail:1,bubbles:true,cancelable:true}));
  }
  assert.equal(tick(end+.75).length,3);
  const px = Array.from(doc.querySelectorAll('.spark'), c=>c.width*c.height);
  assert.equal(px.length,3);
  assert.ok(px.reduce((a,b)=>a+b,0) < 580000, '三个同时触发的星迹 ' + px);
  assert.ok(heads.length && schedule.mock.callCount() === 0);
});

test('暂停会清除落星和水波，静止时点按不产生动画，恢复后可继续', t => {
  const { doc, cover, draw, pause } = scene(t);
  draw(cover,day);
  doc.querySelector('.sky-field').getBoundingClientRect = () => ({left:0,top:0,width:1672});
  doc.querySelector('.watch-sea').click();
  cover.click();
  assert.ok(doc.querySelector('.star-drop'));
  pause();
  cover.click();
  assert.equal(doc.querySelector('.star-drop'),null);
  draw(cover,day);
  cover.click();
  assert.ok(doc.querySelector('.star-drop'));
});

test('海景图标按钮保留中文名称，切换时同步提示与状态，图形本身不抢焦点', t => {
  const { win, doc, schedule } = scene(t);
  const pause = doc.querySelector('.sea-toggle');
  const watch = doc.querySelector('.watch-sea');
  assert.equal(pause.nextElementSibling, watch);
  for (const button of [pause, watch]) {
    assert.ok(button.querySelector('svg[aria-hidden="true"][focusable="false"]'));
    assert.equal(button.title, button.getAttribute('aria-label'));
  }
  assert.equal(pause.title, '暂停海景动效');
  assert.equal(watch.title, '看海');
  assert.equal(watch.getAttribute('aria-pressed'), 'false');
  assert.ok(watch.querySelector('span').hidden);
  watch.click();
  assert.equal(watch.title, '返回封面');
  assert.equal(watch.getAttribute('aria-pressed'), 'true');
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(doc.activeElement, watch);
  assert.equal(watch.title, '看海');
  assert.equal(watch.getAttribute('aria-pressed'), 'false');
  assert.equal(schedule.mock.callCount(), 0);
});

test('从文章页头看海时返回键和 Esc 都交还列表，退出后封面的看海仍独立可用', t => {
  const { win, doc } = scene(t);
  const watch = doc.querySelector('.watch-sea');
  const back = t.mock.fn(() => win.jinghaiSky.watchMode(false));
  for (const action of ['click', 'Escape']) {
    win.jinghaiSky.watchMode(true, back);
    assert.equal(watch.getAttribute('aria-label'), '返回文章列表');
    assert.equal(watch.title, '返回文章列表');
    if (action === 'click') watch.click();
    else win.dispatchEvent(new win.KeyboardEvent('keydown', { key: action }));
    assert.equal(doc.documentElement.hasAttribute('data-watch'), false);
  }
  watch.click();
  assert.equal(watch.getAttribute('aria-label'), '返回封面');
  watch.click();
  assert.equal(watch.getAttribute('aria-label'), '看海');
  assert.equal(back.mock.callCount(), 2);
});

test('极光每帧保持全部光束和精确投影，合并画布变换，不在逐束循环中压栈', t => {
  const { win, cover, draw, pause } = scene(t);
  const rays = [];
  const stack = [];
  let matrix = [1,0,0,1,0,0], changes = 0;
  const ctx = {
    canvas:{width:457,height:226},
    createLinearGradient: () => ({ addColorStop() {} }),
    clearRect() {},
    setTransform(...m) { changes++; matrix = m; },
    transform(a,b,c,d,e,f) {
      const [u,v,w,z,x,y] = matrix;
      this.setTransform(u*a+w*b, v*a+z*b, u*c+w*d, v*c+z*d, x+u*e+w*f, y+v*e+z*f);
    },
    scale(x,y) { this.transform(x,0,0,y,0,0); },
    translate(x,y) { this.transform(1,0,0,1,x,y); },
    save() { changes++; stack.push(matrix); },
    restore() { changes++; matrix = stack.pop(); },
    fillRect() { rays.push({ matrix, alpha:this.globalAlpha }); }
  };
  win.CanvasRenderingContext2D = class {};
  win.HTMLCanvasElement.prototype.getContext = function () {
    return this.className === 'polar-light' ? ctx : null;
  };
  draw(cover,night);
  const sin = t.mock.method(win.Math,'sin');
  const cos = t.mock.method(win.Math,'cos');
  for (const time of [0, 1/120, 1/60, 148.5]) {
    changes = rays.length = 0;
    sin.mock.resetCalls();
    cos.mock.resetCalls();
    win.jinghaiSky.tick(time);
    assert.equal(rays.length,225);
    assert.ok(sin.mock.callCount() + cos.mock.callCount() <= 2*225+4, '每帧共享两组不随光束变化的相位');
    assert.ok(changes <= 226, '每帧变换及栈操作次数 ' + changes);
    for (const i of [0, 73, 110, 201, 224]) {
      const x = i*3.55;
      const drift = Math.sin(.014*x + time*.61);
      const fold = Math.sin(.027*x + time*.87 + drift*1.7);
      const y = 416-.25*x + 26*drift + 12*fold + 24*Math.cos(.008*x+time*.49);
      const h = .76+.2*drift+.14*fold;
      const [a,b,c,d,e,f] = rays[i].matrix;
      assert.ok(Math.abs(e - (202+x*.89-.48*y)/2) < 1e-8);
      assert.ok(Math.abs(f-y/2) < 1e-8);
      assert.ok(Math.abs(c+.24*h) < 1e-8 && Math.abs(d-.5*h) < 1e-8);
      assert.equal(a,.5);
      assert.equal(b,0);
      const alpha = Math.sin(Math.PI*i/224)**1.5 * (.65+.35*Math.cos(13.57*i));
      assert.ok(Math.abs(rays[i].alpha-alpha*(.46+.24*Math.cos(.05*x+fold+1.1*time))) < 1e-8);
    }
  }
  pause();
  win.jinghaiSky.tick(149);
  assert.equal(rays.length,225);
});

test('围巾两边复用波形，完整保留双层轮廓并跟随 120 Hz 的每帧时间', t => {
  const { win, cover, draw } = scene(t);
  let points = [];
  const ctx = {
    createLinearGradient: () => ({ addColorStop() {} }),
    scale() {}, clearRect() {}, beginPath() {}, closePath() {}, fill() {},
    lineTo(x,y) { points.push([x,y]); }
  };
  win.CanvasRenderingContext2D = class {};
  win.HTMLCanvasElement.prototype.getContext = () => ctx;
  draw(cover,day);
  const sin = t.mock.method(win.Math,'sin');
  const tips = new Set();
  for (let i=0; i<4; i++) {
    points = [];
    sin.mock.resetCalls();
    win.jinghaiSky.tick(i/120);
    assert.equal(points.length,82);
    assert.ok(sin.mock.callCount() <= 1+2*21*2);
    for (const start of [0,41]) {
      for (let j=0; j<20; j++) {
        const top = points[start+j], bottom = points[start+40-j];
        assert.equal(top[0],bottom[0]);
        assert.ok(top[1] < bottom[1]);
      }
    }
    tips.add(points[20][1]);
  }
  assert.equal(tips.size,4);
});
