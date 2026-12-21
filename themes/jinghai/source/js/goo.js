// Keep the real grid slot so the original navigation's five measured targets stay put.
(() => {
  const nav = document.querySelector('#site-nav');
  const sources = ['archive','grid','tag'].map(icon => nav?.querySelector('.dock-item[data-icon="'+icon+'"]'));
  if (!sources.every(Boolean) || nav.querySelector('#tide-fan')) return;
  const trigger = sources[1];
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const menu = document.createElement('div');
  menu.id = 'tide-fan';
  menu.hidden = true;
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','浏览文章');
  menu.innerHTML = '<svg class="fan-water" viewBox="-120 -160 240 198" aria-hidden="true" focusable="false"></svg>';
  const svg = menu.firstElementChild;
  const writer = document.querySelector('.write-link[href]');
  const labels = ['看海','分类',writer ? '写文章' : '标签'];
  const scrim=document.createElement('div');
  scrim.className='fan-shade';
  scrim.setAttribute('aria-hidden','true');
  nav.before(scrim);
  const parts = sources.map((link,i) => {
    const drop = document.createElement('a');
    drop.className = 'fan-drop';
    drop.href = link.href;
    drop.setAttribute('aria-label',labels[i]);
    if (link.hasAttribute('aria-current')) drop.setAttribute('aria-current','page');
    const label = document.createElement('span');
    label.className = 'fan-caption';
    label.setAttribute('aria-hidden','true');
    label.textContent = labels[i];
    drop.append(link.querySelector('svg').cloneNode(true),label);
    if(i===0 || (i===2 && writer)){
      drop.removeAttribute('aria-current');
      drop.firstChild.innerHTML = i===0?
        '<path d="M2 14q2.5-2.4 5 0t5 0 5 0 5 0M2 19q2.5-2.4 5 0t5 0 5 0 5 0M6 10a6 6 0 0 1 12 0"/>':
        '<path d="M11 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-5M19 2.7a2 2 0 0 1 2.6 2.8l-10 10-4.1 1 1.2-4zM16 5.6l2.9 2.8"/>';
      if(i===0){
        drop.href=new URL('../',sources[0].href);
        drop.addEventListener('click',e=>{
          const sea=document.querySelector('.open-sea:not([hidden])');
          if(!sea||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
          e.preventDefault();
          toggle(false,true);
          window.scrollTo({top:0,behavior:'instant'});
          requestAnimationFrame(()=>sea.click());
        });
      }else {
        drop.href=writer.href;
        drop.target='_blank';
        drop.rel='noopener noreferrer';
      }
    }
    menu.append(drop);
    const path = document.createElementNS('http://www.w3.org/2000/svg','path');
    svg.append(path);
    return {drop, path, n:i-1, p:0};
  });
  trigger.after(menu);
  trigger.classList.add('fan-trigger');
  trigger.setAttribute('role','button');
  trigger.setAttribute('aria-controls',menu.id);
  trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-label','展开快捷导航');
  trigger.innerHTML = '<span class="fan-button"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12h16M12 4v16"/></svg></span>';

  const unit = v => Math.max(0, Math.min(1,v));
  const smooth = v => { const x = unit(v); return x*x*(3-2*x); };
  // Draw a small liquid neck and its moving tip in the same coordinate
  // system. The control points converge as the tip breaks free.
  function paint(part,p) {
    part.p = p;
    const {n,drop,path} = part;
    const x = n*73*p*(.76+.24*p);
    const y = -(n ? 77 : 118)*p - 9*Math.sin(Math.PI*p);
    const d = Math.hypot(x,y);
    const glass = smooth((d-44)/41);
    const k = .7 + .3*p + .075*Math.sin(Math.PI*glass);
    drop.style.transform = 'translate3d('+x+'px,'+y+'px,0) scale('+k+')';
    drop.style.opacity = glass;
    if (!p || glass === 1) {
      path.removeAttribute('d');
      return;
    }
    const R=22, r=24*k, f=smooth((d-32)/50);
    const angle = 1.27 - .92*f;
    const a=R*Math.cos(angle), b=R*Math.sin(angle);
    const c=d-r*Math.cos(angle), e=r*Math.sin(angle);
    const j=(c-a)*.34;
    const pinch=.75-1.07*f;
    const neck = d < 27 ? '' :
      'M'+a+' '+(-b)+' C'+(a+j)+' '+(-b*pinch)+' '+(c-j)+' '+(-e*pinch)+' '+c+' '+(-e)+
      ' V'+e+' C'+(c-j)+' '+(e*pinch)+' '+(a+j)+' '+(b*pinch)+' '+a+' '+b+'Z';
    path.setAttribute('transform','rotate('+Math.atan2(y,x)*180/Math.PI+')');
    path.setAttribute('d',neck+'M'+(d-r)+' 0 a'+r+' '+r+' 0 1 1 '+(2*r)+' 0 a'+r+' '+r+' 0 1 1 '+(-2*r)+' 0Z');
    path.style.opacity = 1-smooth((d-69)/16);
  }

  let open=false, pending;
  function finish() {
    cancelAnimationFrame(pending);
    parts.forEach(part => paint(part,Number(open)));
    svg.style.display='none';
    menu.hidden = !open;
  }
  function toggle(force,instant=false) {
    const next = typeof force==='boolean' ? force : !open;
    if (next && (root.hasAttribute('data-cover') || nav.hasAttribute('data-tucked') || document.querySelector('dialog[open]'))) return false;
    if (open===next) {
      if (instant) finish();
      return open;
    }
    open=next;
    scrim.classList.toggle('visible',open);
    nav.toggleAttribute('data-fan',open);
    trigger.setAttribute('aria-expanded',String(open));
    trigger.setAttribute('aria-label',open?'收起快捷导航':'展开快捷导航');
    menu.inert=!open;
    menu.setAttribute('aria-hidden',String(!open));
    if (instant || reduce.matches) { finish(); return open; }
    cancelAnimationFrame(pending);
    menu.hidden=false;
    svg.style.display='';
    const start=parts.map(part=>part.p);
    let epoch;
    function step(t) {
      epoch ??= t;
      let end=true;
      parts.forEach((part,i) => {
        const delay=(open ? [43,0,77] : [28,58,0])[i];
        const u=unit((t-epoch-delay)/(open?570:385));
        if (u<1) end=false;
        const spring=open ? 1.053*smooth(u/.685)-.053*smooth((u-.685)/.315)
          : 1-smooth(u)+.067*Math.sin(Math.PI*2*u)*(1-u);
        paint(part,open ? start[i]+(1-start[i])*spring : start[i]*spring);
      });
      if (end) finish();
      else pending=requestAnimationFrame(step);
    }
    pending=requestAnimationFrame(step);
    return open;
  }
  const inside = node => trigger.contains(node) || menu.contains(node);
  trigger.addEventListener('click',event=>{
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    toggle();
  });
  trigger.addEventListener('keydown',event=>{
    if (event.key===' ') { event.preventDefault(); if (!event.repeat) toggle(); }
  });
  nav.addEventListener('keydown',event=>{
    if (!inside(event.target)) return;
    if (event.key==='Escape' && open) {
      event.preventDefault();
      trigger.focus({preventScroll:true});
      toggle(false);
    } else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
      event.preventDefault();
      if (!toggle(true)) return;
      const old=parts.findIndex(p=>p.drop===event.target);
      const dir=['ArrowLeft','ArrowUp'].includes(event.key)?-1:1;
      const index=old<0?1:(old+dir+3)%3;
      parts[index].drop.focus({preventScroll:true});
    }
  });
  const outside=e=>{ if (open && !inside(e.target)) toggle(false); };
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside);
  document.addEventListener('click',outside);
  menu.addEventListener('click',()=>toggle(false));
  const dismiss=()=>toggle(false,true);
  const observer=new MutationObserver(()=>{
    if (!menu.hidden && (root.hasAttribute('data-cover') || nav.hasAttribute('data-tucked'))) dismiss();
  });
  observer.observe(root,{attributeFilter:['data-cover']});
  observer.observe(nav,{attributeFilter:['data-tucked']});
  window.addEventListener('pagehide',dismiss);
  window.addEventListener('scroll',()=>{if(open)toggle(false);},{passive:true});
  reduce.addEventListener?.('change',finish);
})();
