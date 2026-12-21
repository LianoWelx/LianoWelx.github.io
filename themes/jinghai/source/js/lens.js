// Keep native text and links usable independently of the optical effects.
(() => {
  const root=document.documentElement;
  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  const nightTheme=matchMedia('(prefers-color-scheme: dark)');
  const paused=()=>quiet.matches || document.hidden;
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(v,b));
  const journal=document.querySelector('.journal');
  const post=document.querySelector('.post-item');
  const search=document.querySelector('#site-search');
  const input=document.querySelector('#search-query');

  // Use the real letter outlines and a softened copy as a tiny height map.
  // The reflection bends near each ridge instead of sliding across a rectangle.
  const metals=[];
  function fitMetal(title) {
    const tail=title.lastChild;
    if(tail?.nodeType!==3||!tail.textContent.endsWith('Liano'))return;
    const word=document.createElement('span'), c=document.createElement('canvas');
    const ctx=c.getContext('2d',{willReadFrequently:true});
    if(!ctx)return;
    const baseline=document.createElement('span');
    tail.textContent=tail.textContent.slice(0,-5);
    word.className='chromium';
    word.textContent='Liano';
    baseline.className='metal-baseline';
    c.setAttribute('aria-hidden','true');
    word.append(baseline,c);
    title.append(word);
    let active=[],out,lastFrame=0,target=.46,position=.46,anim=0;
    const silver=['a9c0d1','e1f6ff','ffffff','bcd5ed','72869c','eaf7ff','ffd396','ff9eaa','65cefd','ffffff','ccdeee','9caec1','d1e4f3'];
    const graphite=['172535','30506a','7594af','344c63','0a1829','243d52','8d5b38','47608b','217c96','bacfd8','4a7083','203044','12253b'];
    const knots=[0,.15,.275,.355,.392,.436,.472,.503,.547,.583,.67,.8,1];
    const palette=[silver,graphite].map(colors=>Array.from({length:256},(_,k)=>{
      const s=k/255,j=Math.max(1,knots.findIndex(n=>n>=s));
      const t=clamp((s-knots[j-1])/(knots[j]-knots[j-1]));
      return [0,2,4].map(offset=>Math.round(parseInt(colors[j-1].slice(offset,offset+2),16)*(1-t)+parseInt(colors[j].slice(offset,offset+2),16)*t));
    }));
    function render(p) {
      if(!out||paused())return;
      const dark=nightTheme.matches || (title.id==='site-title'&&innerWidth<=660);
      const table=palette[dark?0:1];
      const data=out.data;
      for(const [i,x,y,nx,ny] of active) {
        const dx=x-p;
        const edge=.15*Math.sin(4.6*x+p*5.2)+.074*Math.cos(x*10.2+p*6.4);
        const k=y+edge+.32*dx*dx-.055+.125*ny+.045*nx +.09*Math.sin(7*dx+3*y);
        let u=Math.abs((k+2)%2-1);
        const color=table[Math.round(u*255)];
        data[i]=color[0];data[i+1]=color[1];data[i+2]=color[2];
      }
      ctx.putImageData(out,0,0);
      word.dataset.ready='';
    }
    function shape(){
      if(paused())return;
      const r=word.getBoundingClientRect(), style=getComputedStyle(word);
      if(!r.width||!r.height)return;
      const d=clamp(devicePixelRatio,2,3), pad=5;
      const w=c.width=Math.ceil((r.width+pad*2)*d),h=c.height=Math.ceil((r.height+pad*2)*d);
      c.style.width=w/d+'px';c.style.height=h/d+'px';c.style.top=c.style.left=-pad+'px';
      const sz=parseFloat(style.fontSize);
      ctx.scale(d,d);
      ctx.font=style.fontStyle+' '+style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      ctx.letterSpacing=style.letterSpacing;
      ctx.fillStyle='white';
      const y=baseline.getBoundingClientRect().top-r.top;
      ctx.fillText('Liano',pad,pad+y);
      out=ctx.getImageData(0,0,w,h);
      const soft=document.createElement('canvas');soft.width=w;soft.height=h;
      const blur=soft.getContext('2d',{willReadFrequently:true});
      blur.filter='blur('+d*1.1+'px)';blur.drawImage(c,0,0);
      const m=blur.getImageData(0,0,w,h).data;
      active=[];
      for(let j=1;j<h-1;j++)for(let k=1;k<w-1;k++) {
        const idx=(j*w+k)*4;
        if(out.data[idx+3]<2)continue;
        active.push([idx,k/w,(j/d-pad-y+sz*.75)/sz,(m[idx+7]-m[idx-1])/128,(m[idx+3+4*w]-m[idx+3-4*w])/128]);
      }
      if(active.length>0)render(position);
    }
    function move(t){
      cancelAnimationFrame(anim);
      if(!word.hasAttribute('data-ready'))shape();
      target=t;
      function ease(now){
        const diff=Math.min(60,now-(lastFrame||now-16));
        lastFrame=now;
        position+=(target-position)*(1-Math.exp(-diff/115));
        render(position);
        if(Math.abs(target-position)>.002&&!paused())anim=requestAnimationFrame(ease);
      }
      anim=requestAnimationFrame(ease);
    }
    function play() {
      if(paused()||!word.offsetWidth)return;
      shape();
      cancelAnimationFrame(anim);
      const start=performance.now();
      function sweep(now){
        const x=clamp((now-start)/1950);
        position=.46-.48*Math.sin(x*Math.PI*2)*Math.sin(x*Math.PI);
        render(position);
        if(x<1&&!paused())anim=requestAnimationFrame(sweep);
      }
      anim=requestAnimationFrame(sweep);
    }
    window.addEventListener('resize',shape);
    nightTheme.addEventListener?.('change',shape);
    quiet.addEventListener?.('change',shape);
    document.fonts?.ready.then(shape);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)shape()});
    metals.push({title,word,move,play});
  }
  if(journal) {
    document.querySelectorAll('.hero h1,.cover-title').forEach(fitMetal);
    let job,client;
    document.addEventListener('pointermove',e=>{
      if(paused()||root.hasAttribute('data-watch')||!e.target.closest('.open-sea,.cover,.hero'))return;
      client=e.clientX;
      if(!job)job=requestAnimationFrame(()=>{
        job=0;
        const m=metals.find(item=>!!item.title.id!==root.hasAttribute('data-cover'));
        if(m){const r=m.word.getBoundingClientRect();m.move(clamp(.5+(client-r.left-r.width/2)/Math.max(r.width*2,innerWidth*.46),0,1))}
      });
    },{passive:true});
  }
  function metal(){for(const m of metals)if(!!m.title.id!==root.hasAttribute('data-cover'))m.play()}
  // A signed normal map bends the real card contents. The outer arc and the
  // residual edge light travel on the same timeline, including hue separation.
  const pending=new Map();
  function beam(el=post){
    if(!el||paused())return;
    let pair=el.querySelectorAll(':scope > .prism-frame');
    if(!pair.length) {
      for(const extra of ['',' prism-haze']){
        const edge=document.createElement('span');
        edge.className='prism-frame'+extra;edge.setAttribute('aria-hidden','true');
        el.append(edge);
      }
      pair=el.querySelectorAll(':scope > .prism-frame');
    }
    pair.forEach(p=>{
      p.classList.add('on');
      p.getAnimations?.().forEach(a=>{a.currentTime=0;a.play()});
      p.onanimationend=()=>p.classList.remove('on');
    });
  }
  let field;
  function normalMap() {
    if(field)return field;
    const m=document.createElement('canvas'),n=m.width=m.height=192;
    const g=m.getContext('2d');
    if(!g)return;
    const pixels=g.createImageData(n,n);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++) {
      const u=(x+.5)/n*2-1,v=(y+.5)/n*2-1,d=Math.hypot(u,v);
      const a=(d-.75)*14;
      const energy=-Math.exp(-a*a*.5)*Math.cos(a*1.7)*116/Math.max(.01,d);
      const j=4*(x+n*y);
      pixels.data[j]=127.5+energy*u; pixels.data[j+1]=127.5+energy*v;
      pixels.data[j+3]=255;
    }
    g.putImageData(pixels,0,0);
    field=m.toDataURL();
    return field;
  }
  let count=0;
  function wave(el=post,point){
    if(!el||paused())return;
    pending.get(el)?.();
    const rect=el.getBoundingClientRect(),w=rect.width,h=rect.height;
    if(w<40||h<24)return;
    const x=point?clamp(point.clientX-rect.left,0,w):w*.54;
    const y=point?clamp(point.clientY-rect.top,0,h):h*.97;
    const maxR=Math.hypot(Math.max(x,w-x),Math.max(y,h-y));
    const c=document.createElement('canvas'),k=c.getContext('2d'),dpr=Math.min(1.65,devicePixelRatio);
    if(!k||!normalMap())return;
    c.className='prism-surge';c.setAttribute('aria-hidden','true');
    c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);
    k.scale(dpr,dpr);el.append(c);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const id='tide-lens-'+ ++count;
    svg.setAttribute('width',0);svg.setAttribute('height',0);
    svg.style.cssText='position:absolute;left:0;top:0;pointer-events:none';
    svg.setAttribute('aria-hidden','true');
    // Neutral displacement outside the moving square. Restrict filtering to
    // the active panel; the live sea and all other controls remain untouched.
    svg.innerHTML='<defs><filter id="'+id+'" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">'+
      '<feFlood flood-color="#808000" result="neutral"/><feImage href="'+normalMap()+'" preserveAspectRatio="none" result="normals"/>'+
      '<feMerge result="map"><feMergeNode in="neutral"/><feMergeNode in="normals"/></feMerge>'+
      '<feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" scale="0"/></filter></defs>';
    document.body.append(svg);
    const tex=svg.querySelector('feImage'),warp=svg.querySelector('feDisplacementMap');
    const target=el===search?search.querySelector('.search-panel'):el;
    const prev=target.style.filter;
    target.style.filter='url(#'+id+')';
    const start=performance.now();
    let raf;
    function clear(){
      cancelAnimationFrame(raf);
      target.style.filter=prev;
      c.remove();svg.remove();pending.delete(el);
    }
    pending.set(el,clear);
    const night=nightTheme.matches;
    const palette=night?['#f7a3dc','#897cff','#5bedff','#ddf5ff','#ffe7b4','#eea8fb','#71d9fa']:['#d457a1','#5368fb','#13b0e7','#fff5ce','#ffaa5d','#e583c6','#4ba9eb'];
    const tint=k.createLinearGradient(0,0,w,0);
    palette.forEach((color,i)=>tint.addColorStop(i/(palette.length-1),color));
    const dust=Array.from({length:Math.min(200,Math.round(w*.43))},(_,i)=>[w*Math.random(),h*Math.random(),Math.random()*.94+.23]);
    function draw(now){
      const t=clamp((now-start)/1390);
      if(t>=1||paused()||!el.isConnected||(el===search&&!search.open))return clear();
      const eased=(1-(1-t)**1.78);
      const r=(.06+1.11*eased)*maxR;
      const reach=r/.75;
      const strength=clamp(t/.115)*clamp((1-t)/.51);
      tex.setAttribute('x',x-reach);tex.setAttribute('y',y-reach);
      tex.setAttribute('width',2*reach);tex.setAttribute('height',2*reach);
      warp.setAttribute('scale',strength*Math.min(24,h*.082));
      k.clearRect(0,0,w,h);
      k.save();
      // The spectral response is a smooth radial opacity profile. Intersect
      // it with the hue strip once rather than layering a stack of strokes.
      const b=Math.min(132,Math.max(62,h*.48))*Math.min(1,r/84);
      const radius=r+1.35*b;
      const alpha=k.createRadialGradient(x,y,0,x,y,radius);
      for(const [offset,density] of [[-1.4,0],[-.87,.055],[-.52,.14],[-.25,.28],[-.11,.52],[-.04,.66],[.024,.59],[.15,.4],[.35,.21],[.69,.08],[1.05,.02],[1.35,0]]){
        const t=clamp((r+b*offset)/radius);
        alpha.addColorStop(t,'rgba(255,255,255,'+density+')');
      }
      k.fillStyle=tint;k.fillRect(0,0,w,h);
      k.globalCompositeOperation='destination-in';
      k.fillStyle=alpha;k.globalAlpha=strength*(night?1:.86);
      k.fillRect(0,0,w,h);
      k.globalCompositeOperation='lighter';
      k.globalAlpha=.13*strength;
      k.strokeStyle=tint;k.lineWidth=clamp(b*.024,1.35,3);
      k.beginPath();k.arc(x,y,r,0,Math.PI*2);k.stroke();
      k.fillStyle=night?'#defbff':'#ffffed';
      for(const [u,v,s] of dust){
        const delta=r-Math.hypot(u-x,v-y);
        if(delta<0||delta>b*1.6)continue;
        k.globalAlpha=.8*strength*(1-delta/(b*1.6));
        k.fillRect(u,v-8*delta/b,s,s);
      }
      k.restore();
      raf=requestAnimationFrame(draw);
    }
    beam(el);raf=requestAnimationFrame(draw);
  }
  let showTimer,listenTimer,lit;
  function listen(ms=2500){
    if(!search.open||paused())return;
    if(!lit){
      lit=document.createElement('div');lit.className='prism-lights';lit.setAttribute('aria-hidden','true');
      for(let i=0;i<6;i++){
        const child=document.createElement('i');child.style.setProperty('--delay',(-i*.68)+'s');lit.append(child);
      }
      search.querySelector('.search-sheet').after(lit);
    }
    lit.classList.add('on');clearTimeout(listenTimer);
    listenTimer=setTimeout(()=>lit.classList.remove('on'),ms);
  }
  if(search&&input){
    const watchSearch=new MutationObserver(()=>{
      clearTimeout(showTimer);
      if(search.open&&!search.hasAttribute('data-closing')){
        showTimer=setTimeout(()=>{wave(search);listen(1950)},380);
      }else {
        clearTimeout(listenTimer);
        pending.get(search)?.();
        lit?.classList.remove('on');
      }
    });
    watchSearch.observe(search,{attributeFilter:['open','data-closing']});
    input.addEventListener('input',()=>{listen(3100);if(!search.querySelector('.prism-frame.on'))beam(search)});
  }
  for(const item of document.querySelectorAll('.post-item,.term')){
    item.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'&&!item.querySelector('.prism-frame.on'))beam(item)});
    item.addEventListener('focusin',()=>beam(item));
    item.addEventListener('pointerdown',e=>{
      if(e.isPrimary&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)wave(item,e);
    },{passive:true});
    item.addEventListener('pointercancel',()=>pending.get(item)?.());
  }
  function stop(){clearTimeout(showTimer);clearTimeout(listenTimer);lit?.classList.remove('on');pending.forEach(clean=>clean())}
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageswap',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  let priorWidth=innerWidth;
  window.addEventListener('resize',()=>{
    if(priorWidth===innerWidth)return;
    priorWidth=innerWidth;pending.forEach(clean=>clean());
  });
  quiet.addEventListener?.('change',stop);
  if(journal){
    const enter=()=>{metal();beam()};
    document.addEventListener('jinghai:entered',enter);
    if(!root.hasAttribute('data-cover'))requestAnimationFrame(enter);
  }
})();
