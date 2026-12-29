// 笔记只跟随已匹配到原文的摘记。浮签放在消息树之外，不参与选区、复制或下次定位。
(() => {
  'use strict';
  const {viewport} = globalThis.RefinedChatGPTMessages;
  const {text} = globalThis.RefinedChatGPTNotes;
  const i18n = globalThis.RefinedChatGPTI18n;
  const ink = globalThis.RefinedChatGPTExcerptStyle;
  const height = 26;
  const css = `
    :host{all:initial;position:fixed;inset:0;z-index:9;pointer-events:none;user-select:none;
      direction:ltr;color-scheme:var(--refined-chatgpt-scheme,light dark);
      font:13px/1.5 ${globalThis.RefinedChatGPTPlatforms.adapter?.uiFont || 'system-ui,sans-serif'}}
    :host-context(html.dark){color-scheme:var(--refined-chatgpt-scheme,dark)}
    :host-context(html.light){color-scheme:var(--refined-chatgpt-scheme,light)}
    @media print{:host{display:none}}
    button{pointer-events:auto;position:absolute;display:flex;align-items:center;width:max-content;max-width:264px;
      height:${height}px;border:none;background:none;margin:0;padding:0;cursor:pointer;
      font:inherit;text-align:start;color:light-dark(#262829,#f5f5f5)}
    button[hidden]{display:none}
    .paper{display:flex;align-items:start;gap:6px;box-sizing:border-box;max-width:100%;
      --line:color-mix(in srgb,var(--accent) 37%,light-dark(#d7dbdf,#54565a));
      border:1px solid var(--line);border-radius:9px;padding:2px 9px 2px 7px;
      background:color-mix(in srgb,var(--accent) 15%,light-dark(#fff,#202123));
      box-shadow:0 1px 2px #0000000a,0 2px 7px #0000000c}
    svg{flex:none;width:16px;height:16px;margin-top:2px;fill:none;
      stroke:color-mix(in srgb,var(--accent) 50%,light-dark(#171a1f,white));
      stroke-width:1.9;stroke-linejoin:round;stroke-linecap:round}
    span{line-height:20px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
    [data-small] .paper{width:100%;padding:3px 0;justify-content:center;border-radius:7px}
    [data-small] svg{margin:0;max-width:100%}
    [data-small] span{display:none}
    button:hover .paper,[data-active] .paper{border-color:color-mix(in srgb,var(--accent) 76%,currentColor)}
    button:focus-visible{outline:0}
    button:focus-visible .paper{outline:2px solid currentColor;outline-offset:2px}
    [data-open]{z-index:1}
    [data-open] .paper{position:absolute;top:0;left:0;width:max-content;max-width:var(--width);padding:6px 10px;
      box-shadow:0 2px 5px #0001,0 6px 20px #0001}
    [data-open] svg{margin-top:2px}
    [data-open] span{display:block;white-space:pre-wrap;overflow-wrap:anywhere;
      max-height:var(--height);overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
    [data-open][data-right] .paper{left:auto;right:0}
    [data-open][data-up] .paper{top:auto;bottom:0}
    [data-open][data-float] .paper{top:100%}
    [data-open][data-float][data-up] .paper{top:auto;bottom:100%}
  `;

  // 句中摘记要让出同一行的后半段。表格和代码等整块保留自己的滚动区和操作按钮。
  function anchor({node,range,root},pane) {
    if (node) {
      const r=node.getBoundingClientRect();
      if (!r.width || !r.height) return;
      return {left:r.left,right:r.right,y:r.top+Math.min(r.height/2,18),block:node};
    }
    const rects=[...range.getClientRects()].filter(r=>r.width && r.height);
    const end=rects.at(-1);
    if (!end || end.bottom<pane.top || end.top>pane.bottom || end.right<pane.left || end.left>pane.right) return;
    const y=(end.top+end.bottom)/2;
    const parent=range.endContainer.nodeType===1 ? range.endContainer : range.endContainer.parentElement;
    const block=parent.closest('table,pre') || parent.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,div');
    const line=document.createRange();
    line.selectNodeContents(block && root.contains(block) ? block : root);
    let {left,right}=end;
    for (const r of line.getClientRects()) {
      if (!r.width || r.top>=y+height/2 || r.bottom<=y-height/2) continue;
      left=Math.min(left,r.left);
      right=Math.max(right,r.right);
    }
    return {left,right,y,rects,block};
  }

  // 优先放在行尾；空间不足时借用段前留白，最后才在页边收成图标。
  function position(box,pane,width,occupied) {
    const left=pane.left+4, right=pane.right-4;
    const top=Math.max(pane.top+3,Math.min(box.y-height/2,pane.bottom-height-3));
    let start=box.right, end=box.left;
    for (const r of occupied) {
      if (r.bottom+2<=top || r.top>=top+height+2) continue;
      if (r.left>=box.right) start=Math.max(start,r.right);
      if (r.right<=box.left) end=Math.min(end,r.left);
    }
    const before=right-start<Math.min(width,108)+8 && end-left>right-start;
    const space=before ? end-left : right-start;
    const room=space-8;
    if (room<Math.min(width,120) && box.block) {
      const above=box.block.getBoundingClientRect().top-height-5;
      const previous=box.block.previousElementSibling?.getBoundingClientRect();
      if (previous?.height && above>=Math.max(previous.bottom,pane.top)+3 && top-above<52 &&
          !occupied.some(r=>r.bottom+2>above && r.top<above+height+2)) {
        const x=Math.max(left,Math.min(right-width,box.rects?.at(-1).left ?? box.left));
        return {x,top:above,width:Math.min(width,right-left),inGap:true};
      }
    }
    const small=room<Math.min(width,72);
    const size=small ? Math.min(height,Math.max(14,space+2)) : Math.min(width,room);
    const gap=small ? Math.min(5,space+4-size) : 8;
    const x=before ? end-gap-size : start+gap;
    return {x,top,width:size,small};
  }

  globalThis.RefinedChatGPTNotePreviews = function({icon,scrollParent,editNote,signal}) {
    const cards=new Map();
    const host=document.createElement('div');
    host.setAttribute('data-refined-chatgpt-note-previews','');
    const shadow=host.attachShadow({mode:'closed'});
    const style=document.createElement('style');
    style.textContent=css;
    shadow.append(style);
    let frame,expanded;
    function expand(card) {
      if (card===expanded) return;
      expanded?.button.removeAttribute('data-active');
      expanded?.button.removeAttribute('data-open');
      expanded=card;
      if (!card) return;
      const {button,label}=card;
      button.setAttribute('data-active','');
      if (button.hasAttribute('data-small') || label.scrollWidth>label.clientWidth || label.textContent.includes('\n')) {
        button.setAttribute('data-open','');
        label.scrollTop=0;
      }
    }
    function create(row) {
      const button=document.createElement('button');
      button.type='button';
      button.style.visibility='hidden';
      button.setAttribute('aria-haspopup','dialog');
      button.style.setProperty('--accent',ink.colors[ink.styleOf(row).color]);
      const paper=document.createElement('div');
      paper.className='paper';
      icon(paper,'writeNote');
      const label=document.createElement('span');
      label.dir='auto';
      label.textContent=text(row);
      paper.append(label);
      button.append(paper);
      shadow.append(button);
      const card={button,label};
      button.onpointerenter=e=>{if (!e.buttons && e.pointerType!=='touch') expand(card);};
      button.onpointerleave=()=>{if (!button.matches(':focus-visible')) expand();};
      button.onfocus=()=>{if (button.matches(':focus-visible')) expand(card);};
      button.onblur=()=>expand();
      button.onkeydown=e=>{
        if (!button.hasAttribute('data-open') || label.scrollHeight<=label.clientHeight ||
            e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const delta={ArrowDown:20,ArrowUp:-20,PageDown:label.clientHeight,PageUp:-label.clientHeight}[e.key];
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        label.scrollTop+=delta;
      };
      button.onclick=e=>{
        e.stopPropagation();
        if (!e.isTrusted) return;
        expand();
        const {range,node,root}=card.match;
        editNote(row,{anchor:range || node,source:root});
      };
      return card;
    }
    function layout() {
      frame=null;
      const occupied=[];
      const visible=[];
      for (const card of cards.values()) {
        const {match,button}=card;
        const {root}=match;
        card.width ??= Math.ceil(button.getBoundingClientRect().width);
        const pane=viewport(card.container,root);
        const box=root.isConnected && anchor(match,pane);
        card.rects=null;
        card.visible=false;
        if (!box || box.right<pane.left || box.left>pane.right || box.y<pane.top || box.y>pane.bottom ||
            pane.width<80 || pane.bottom-pane.top<height+6) continue;
        const pos=position(box,pane,card.width,occupied);
        occupied.push({left:pos.x,right:pos.x+pos.width,top:pos.top,bottom:pos.top+height});
        card.visible=true;
        card.rects=box.rects;
        visible.push({button,pane,pos});
      }
      // 先读完所有位置，再集中写入。滚动时不逐个浮签强制浏览器重新排版。
      for (const card of cards.values()) {
        if (!card.visible && expanded===card) expand();
        card.button.hidden=!card.visible;
      }
      for (const {button,pane,pos} of visible) {
        const {x,top,width,small}=pos;
        const above=top-pane.top, below=pane.bottom-top-height;
        const up=above>Math.min(pos.inGap ? 48 : 150,below);
        const left=x+width-pane.left-4, right=pane.right-x-4;
        const alignRight=right<220 && left>right;
        const float=small || alignRight;
        button.style.visibility='';
        button.toggleAttribute('data-small',!!small);
        button.toggleAttribute('data-right',alignRight);
        button.toggleAttribute('data-up',up);
        button.toggleAttribute('data-float',float);
        button.style.width=width+'px';
        button.style.left=x+'px';
        button.style.top=top+'px';
        button.style.setProperty('--width',Math.min(338,alignRight ? left : right)+'px');
        button.style.setProperty('--height',Math.max(20,Math.min(220,(up ? above : below)+(float ? 0 : height)-20))+'px');
      }
    }
    function schedule() {
      if (cards.size && !frame) frame=requestAnimationFrame(layout);
    }
    const resize=new ResizeObserver(schedule);
    // 前一轮图片加载会平移后面的消息，消息和滚动区本身都可能没有变宽或变高。
    const shifts=new PerformanceObserver(schedule);
    function sync(matches,blocks) {
      for (const [row,card] of cards) {
        if (!!row.kind!==blocks || matches.has(row)) continue;
        if (expanded===card) expand();
        card.button.remove();
        cards.delete(row);
      }
      for (const [row,match] of matches) {
        if (!text(row).trim()) continue;
        const card=cards.get(row) || create(row);
        card.match=match;
        cards.set(row,card);
      }
      resize.disconnect();
      if (!cards.size) {
        shifts.disconnect();
        host.remove();
        return;
      }
      host.lang=i18n.locale;
      if (!host.isConnected) {
        document.body.append(host);
        shifts.observe({type:'layout-shift'});
      }
      for (const [row,card] of cards) {
        const {button,match}=card;
        button.ariaLabel=i18n.t('editNote')+' · '+text(row);
        card.container=match.container || scrollParent(match.root);
        resize.observe(match.root);
        resize.observe(card.container);
      }
      schedule();
    }
    // 只命中实际高亮的行，不能把跨段选区中间的空白当成触发区。
    document.addEventListener('pointermove',e=>{
      if (!cards.size || e.target===host || e.buttons || e.pointerType==='touch' || shadow.activeElement) return;
      for (const card of cards.values()) {
        if (card.rects && card.match.root.contains(e.target) && card.rects.some(r=>
          e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom)) return expand(card);
      }
      expand();
    },{passive:true,signal});
    document.addEventListener('keydown',e=>{if (e.key==='Escape') expand();},{signal});
    document.addEventListener('pointerdown',e=>{if (e.target!==host) expand();},{capture:true,signal});
    window.addEventListener('scroll',schedule,{capture:true,passive:true,signal});
    window.addEventListener('resize',schedule,{signal});
    signal.addEventListener('abort',()=>{
      shifts.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frame);
      host.remove();
      cards.clear();
    });
    return {passages:matches=>sync(matches,false),blocks:matches=>sync(matches,true)};
  };
})();
