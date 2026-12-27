// 每栏只导航本栏视口中的一条回答，不存储标题，也不向 ChatGPT 正文添加锚点。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"][aria-level]';
  const {assistant:selector,prompt,nonBody,isStreaming,threadNodes,viewport,sideChats,rightPane,sideChat} = globalThis.RefinedChatGPTMessages;
  const outside = prompt + ',' + nonBody;
  const transcript = '[data-turn-transcript]';
  const candidates = selector + ',' + transcript;
  const ignore = outside + ',pre,[data-code-block],[data-markdown-copy="code-block"],' +
    '[data-chatgpt-mermaid-preview],button,nav,svg,script,style,[role="toolbar"],[role="button"],' +
    '[data-refined-chatgpt-copy],[hidden],[inert],[aria-hidden="true"],.sr-only,.hidden,.katex-html,annotation';

  function labelOf(heading) {
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    let text = '';
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement.closest(ignore)) text += node.data;
    }
    return text.replace(/\s+/g,' ').trim();
  }

  const actions = '[data-thread-floating-chat-actions]';
  const fallbackInset = 8, fallbackSize = 40;
  let refresh;
  globalThis.RefinedChatGPTAnswerOutline = Object.freeze({
    selector:[candidates,prompt,sideChat,actions].join(','),
    update() { refresh?.(); },
    connect,createOutline
  });

  function connect(helpers,createSide) {
    const main = createOutline(helpers);
    const sides = new Map();
    // 在首段正式正文挂载前，使用整轮的生成状态。搜索、委派等阶段可能完全没有正文节点。
    function replyRoots(nodes) {
      const roots = nodes.filter(node => !node.parentElement?.closest(selector) && !node.closest(outside));
      const answered = new Set(roots.filter(node => !node.matches(transcript)).map(node => node.closest(transcript)));
      return roots.filter(node => !node.matches(transcript) || (!answered.has(node) && isStreaming(node)));
    }
    const tabOf = chat => chat.closest('[data-tab-id]')?.dataset.tabId || '';
    refresh = () => {
      const chats = sideChats();
      let alignTo;
      for (const [chat,outline] of sides) {
        if (chats.has(chat) && outline.tab === tabOf(chat)) continue;
        outline.dispose();
        sides.delete(chat);
      }
      for (const chat of chats) {
        const pane = chat.closest('[data-app-shell-pane-content-viewport],[role="tabpanel"],'+rightPane) || chat;
        const group = pane.querySelector(actions+' [data-control-group]');
        // 侧聊即使没有小节标题，原生操作组仍然是同一行的视觉参照。
        if (!alignTo && !chat.closest('[hidden],[inert],[aria-hidden="true"]') && chat.getClientRects().length) {
          const native = group?.querySelector('button');
          alignTo = native?.getClientRects().length ? native : chat;
        }
        const replies = replyRoots([...chat.querySelectorAll(candidates)]);
        if (!sides.has(chat)) {
          if (!replies.length && !chat.querySelector(prompt)) continue;
          sides.set(chat,createSide(chat,tabOf(chat)));
        }
        sides.get(chat).update(replies,group);
      }
      main.update(replyRoots(threadNodes(candidates)),alignTo);
    };
    refresh();
    return main;
  }

  function createOutline({element,button,icon,scrollParent,inset,jumpHeading}, side = false) {
    const kimi = !side && globalThis.RefinedChatGPTPlatforms?.key === 'kimi';
    const gemini = !side && globalThis.RefinedChatGPTPlatforms?.key === 'gemini';
    const host = document.createElement('div');
    host.setAttribute(side ? 'data-refined-chatgpt-side-answer-outline' : 'data-refined-chatgpt-answer-outline','');
    const root = host.attachShadow({mode:'closed'});
    element('style',root).textContent = `
      :host{all:initial;position:fixed;z-index:40;direction:ltr;user-select:none;
        font:inherit;font-family:${globalThis.RefinedChatGPTPlatforms?.adapter?.uiFont || 'inherit'};
        font-size:.8125rem;line-height:1.45;color-scheme:light dark;
        --text:light-dark(#606671,#b4b7bf);--strong:light-dark(#363b44,#dde0e6);
        --blue:light-dark(#175edd,#8ab5ff);--line:light-dark(#181d2818,#ffffff21);
        --surface:light-dark(#fff,#262627);--hover:light-dark(#1018290a,#ffffff0e)}
      :host-context(html.light){color-scheme:light}
      :host-context(html.dark){color-scheme:dark}
      :host-context(html[data-refined-chatgpt-theme]){color-scheme:var(--refined-chatgpt-scheme)}
      *{box-sizing:border-box}
      [hidden]{display:none!important}
      nav{display:flex;flex-direction:column;max-height:var(--height);width:var(--width);color:var(--text)}
      header{display:flex;align-items:center;gap:8px;color:var(--strong);font-weight:600;
        padding:0 4px 0 10px;margin-bottom:8px;flex:none}
      svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;
        stroke-linecap:round;stroke-linejoin:round;flex:none}
      button{font:inherit;cursor:pointer;color:inherit;background:none;border:none;padding:0;border-radius:99px;
        display:flex;align-items:center;justify-content:center;touch-action:manipulation}
      button:not(.open):hover{background:var(--hover);color:var(--strong)}
      button:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
      .collapse{order:2;margin-left:auto;width:28px;height:28px;color:var(--text)}
      .list{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;list-style:none;
        scrollbar-color:transparent transparent;margin:0;padding:0 2px 0 0}
      nav[aria-busy=true] .list:empty::before{content:attr(data-waiting);display:block;font-size:12px;padding:2px 10px}
      .list:is(:hover,:focus-within){scrollbar-color:light-dark(#cccfd5,#63656a) transparent}
      .item{position:relative;display:block;width:100%;text-align:left;white-space:nowrap;
        overflow:hidden;text-overflow:ellipsis;padding:6px 8px 6px calc(11px + var(--depth)*min(14px,var(--step)));
        border-radius:8px;min-height:31px}
      [aria-level="1"] .item{font-weight:550;color:var(--strong)}
      .item[aria-current]{color:var(--blue);background:color-mix(in srgb,var(--blue) 7%,transparent);font-weight:550}
      .item[aria-current]::before{content:'';position:absolute;left:1px;top:7px;bottom:7px;
        width:3px;border-radius:4px;background:currentColor}
      .open{width:var(--size);height:var(--size);position:relative;flex:none;
        color:light-dark(#0d0d0d,#f3f3f3);background:var(--surface);
        box-shadow:0 0 0 1px light-dark(#0000000d,#ffffff24),0 4px 16px light-dark(#0000000d,#0003)}
      .open::before{content:'';position:absolute;inset:2px;border-radius:inherit}
      .open:is(:hover,[aria-expanded=true])::before{background:light-dark(#0000000d,#ffffff18)}
      .open:active::before{background:light-dark(#00000018,#ffffff26)}
      .open svg{width:20px;height:20px;max-width:80%;max-height:80%}
      :host([data-grouped]){position:static;display:flex;flex:none;pointer-events:auto;color:inherit}
      :host([data-grouped]) .open{color:inherit;background:transparent;box-shadow:none}
      :host([data-grouped]) .open::before{inset:0}
      .popup{position:absolute;top:0;left:0;padding:12px 8px;background:var(--surface);
        border:1px solid var(--line);border-radius:20px;box-shadow:0 5px 24px #0002}
      .popup.side{top:calc(100% + 8px);left:auto;right:var(--dock-gap);text-align:left}
      nav[aria-busy=true] header::after{content:'';order:1;width:5px;height:5px;border-radius:50%;background:var(--blue)}
      @keyframes appear{from{opacity:0}to{opacity:1}}
      @keyframes breathe{from{opacity:.3}to{opacity:1}}
      @media(prefers-reduced-motion:no-preference){
        nav[aria-busy=true] header::after{animation:breathe .85s ease-in-out infinite alternate}
        nav[aria-busy=true] .item{transition:background-color .22s,color .18s}
        nav[aria-busy=true] .item[aria-current]::before{animation:appear .24s ease-out}
        .enter{animation:appear var(--animation-duration-streaming-text,.7s) ease-in-out backwards;
          animation-delay:var(--delay,0ms)}
      }
      @media print{:host{display:none}}
    `;
    const open = button(root,'open',() => toggle(panel.hidden),'answerOutline');
    const panel = element('nav',root);
    panel.classList.toggle('side',side);
    panel.id = 'answer-outline';
    open.setAttribute('aria-controls',panel.id);
    const header = element('header',panel);
    icon(header,'answerOutline');
    const title = element('span',header);
    const collapse = button(header,'collapse',() => toggle(false),side ? 'closeOutline' : 'collapseAnswer');
    const list = element('ol',panel,'list');
    const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)');
    const words = new Intl.Segmenter(undefined,{granularity:'word'});
    let replies = [], group, reply, container, current, landed, frame, layout, dirty = true;
    // 首次由可用宽度决定，手动展开或收起后沿用用户的选择。
    let rows = [], folded = null, narrow = false;

    function localize() {
      title.textContent = t('answerOutline');
      list.dataset.waiting = t('waitingForHeadings');
      panel.setAttribute('aria-label',title.textContent);
      open.setAttribute('aria-label',open.title = t(panel.hidden ? 'showAnswerOutline' : 'hideAnswerOutline'));
      collapse.setAttribute('aria-label',collapse.title = t('hideAnswerOutline'));
    }
    function display() {
      panel.hidden = folded ?? narrow;
      panel.classList.toggle('popup',narrow);
      open.hidden = !side && !panel.hidden;
      open.setAttribute('aria-expanded',String(!panel.hidden));
      localize();
      if (!panel.hidden) reveal();
    }
    function toggle(show) {
      const focus = !!root.activeElement;
      folded = !show;
      display();
      if (focus) (show ? current?.button || collapse : open).focus({preventScroll:true});
    }
    root.addEventListener('keydown',e => {
      if (e.key === 'Escape' && !e.isComposing && !panel.hidden) {
        toggle(false);
        e.stopPropagation();
      }
    });
    list.addEventListener('keydown',e => {
      if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const i = rows.findIndex(row => row.button === e.target);
      const index = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length-1 : i + (e.key === 'ArrowUp' ? -1 : 1);
      rows[index]?.button.focus();
    });

    let motion;
    async function jump(node) {
      if (!container || !reply?.contains(node)) return;
      const target = reply;
      // 最初只有一行的回答可能刚刚撑开了内层滚动区。
      container = scrollParent(node);
      const scroller = container;
      if (side && scroller === document.scrollingElement) return;
      const job = side ? new AbortController() : null;
      let clearance = 0;
      if (job) {
        motion?.abort();
        motion = job;
        // 测量标题文字而非占满整行的标题块。只有会被目录挡住时才向下让位。
        const text = new Range();
        text.selectNodeContents(node);
        const menu = panel.getBoundingClientRect();
        if (text.getBoundingClientRect().right > menu.left-8) {
          clearance = menu.bottom - scroller.getBoundingClientRect().top + 12;
        }
        for (const type of ['wheel','touchstart','pointerdown','keydown']) {
          scroller.addEventListener(type,() => job.abort(),{capture:true,passive:true,signal:job.signal});
        }
      }
      const reached = await jumpHeading(node,scroller,job?.signal,clearance);
      job?.abort();
      if (job === motion) motion = null;
      if (reached && container === scroller && replies.includes(target) && target.contains(node)) {
        landed = {reply:target,node,top:scroller.scrollTop};
        schedule();
      }
    }

    // 保持已出现的文字及其动画，只有本帧新增的词渐现。一次到达的长标题也不排队等待。
    function writeLabel(item, label, animate) {
      const old = item.title;
      if (label === old) return;
      item.title = label;
      if (!animate || reducedMotion.matches || panel.hidden || !label.startsWith(old)) {
        item.textContent = label;
        return;
      }
      const suffix = label.slice(old.length);
      let delay = 0;
      for (const {segment,index} of words.segment(suffix)) {
        const span = element('span',item,'enter',delay >= 175 ? suffix.slice(index) : segment);
        span.style.setProperty('--delay',delay+'ms');
        if (delay >= 175) break;
        if (segment.trim()) delay += 35;
      }
    }
    function settleText(event) {
      const span = event.target;
      if (!span.matches('.enter')) return;
      const item = span.parentElement;
      span.replaceWith(span.textContent);
      if (!item.firstElementChild) item.normalize();
    }
    list.addEventListener('animationend',settleText);
    list.addEventListener('animationcancel',settleText);

    // 跳级的标题只多缩进一层。同一位置的标题被重新渲染时，更新落点，保留焦点和渐现进度。
    function rebuild(live, switching) {
      dirty = false;
      deferred?.reset();
      const stack = [], next = [];
      // 生成中可能分多段挂载，第一段正文并不一定包含新标题。
      const body = live ? reply : reply.querySelector('[data-response-body]') || reply;
      const nodes = reply.matches(transcript) ? [] : body.querySelectorAll(headings);
      // 旧版页面可能没有生成状态。只对已经挂载的回答中新追加的标题做渐现。
      const animate = switching ? live && nodes.length === 1 : live || !reply.closest('[data-talvt-turn-state]');
      for (const node of nodes) {
        if (node.closest(ignore + ',code') || deferred?.watch(node) || !node.checkVisibility({visibilityProperty:true})) continue;
        const label = labelOf(node);
        if (!label) continue;
        const rank = Number(node.ariaLevel || node.localName[1]);
        while (stack.length && stack.at(-1) >= rank) stack.pop();
        const depth = stack.length;
        stack.push(rank);
        let row = rows[next.length];
        if (!row) {
          row = {li:element('li',list)};
          row.button = button(row.li,'item',() => jump(row.node));
          row.button.tabIndex = -1;
        }
        row.node = node;
        if (row.depth !== depth) {
          row.depth = depth;
          row.li.style.setProperty('--depth',depth);
          row.li.setAttribute('aria-level',depth+1);
        }
        writeLabel(row.button,label,animate);
        next.push(row);
      }
      for (let i=next.length;i<rows.length;i++) rows[i].li.remove();
      if (current && !next.includes(current)) current = null;
      rows = next;
    }

    function reveal() {
      if (!current || panel.hidden) return;
      const bounds = list.getBoundingClientRect(), rect = current.button.getBoundingClientRect();
      if (rect.top < bounds.top) list.scrollTop -= bounds.top-rect.top;
      else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom-bounds.bottom;
    }

    function select(row) {
      if (current?.button === row.button) return;
      if (current) {
        current.button.removeAttribute('aria-current');
        current.button.tabIndex = -1;
      }
      current = row;
      row.button.setAttribute('aria-current','location');
      row.button.tabIndex = 0;
      reveal();
    }

    // 标题列表和逐轮跳转可以同时显示。为靠右的跳转按钮和摘记数量留出一列。
    function placeSide(bounds) {
      const {width,right,top,bottom} = bounds;
      const native = group?.querySelector('button')?.getBoundingClientRect();
      const grouped = !!native?.height && !!native.width;
      const anchor = grouped ? group.getBoundingClientRect() : null;
      const size = grouped ? native.height : fallbackSize;
      const available = bottom - (anchor?.bottom ?? top + fallbackInset + size) - 20;
      const height = Math.floor(Math.min(available,(bottom-top)/2));
      if (width < 180 || height < 96) return false;
      const parent = grouped ? group : document.body;
      const gap = Math.max(0,54 - (anchor ? right - anchor.right : 8));
      const key = [right,top,width,height,size,grouped,gap].join();
      if (layout !== key || host.parentNode !== parent) {
        layout = key;
        narrow = true;
        host.toggleAttribute('data-grouped',grouped);
        host.style.left = grouped ? '' : right-size-8+'px';
        host.style.top = grouped ? '' : top+fallbackInset+'px';
        host.style.setProperty('--size',size+'px');
        host.style.setProperty('--height',height+'px');
        const panelWidth = Math.min(302,width-16-gap);
        host.style.setProperty('--dock-gap',gap+'px');
        host.style.setProperty('--width',panelWidth+'px');
        host.style.setProperty('--step',Math.floor(panelWidth/16)+'px');
        if (host.parentNode !== parent) {
          if (grouped) parent.prepend(host);
          else parent.append(host);
        }
        display();
      }
      return true;
    }

    // 头像可能在正文之后才挂载或展开。Kimi 的左侧刻度和悬停列表也占用这段空间。
    const avatarSelector = gemini ? globalThis.RefinedChatGPTPlatforms.adapter.avatar :
      '.segment-avatar,.avatar-rive,.avatar-rive-canvas';
    const obstacles = new Set();
    const obstacleResize = (kimi || gemini) && new ResizeObserver(schedule);
    function leftSpace(bounds, edge) {
      const seen = new Set();
      let avatar, rail;
      for (const el of reply.querySelectorAll(avatarSelector)) {
        seen.add(el);
        const r = el.getBoundingClientRect();
        if (!r.width || r.width>112 || !r.height || r.left<bounds.left-64 || r.left>edge+16) continue;
        if (!avatar || r.left<avatar.left) avatar=r;
      }
      const mid = (bounds.top+bounds.bottom)/2;
      if (kimi) for (const dx of [24,42,12,64]) {
        for (const hit of document.elementsFromPoint(bounds.left+dx,mid)) {
          if (hit===host || hit.closest(selector+','+prompt+',[data-refined-chatgpt-outline]')) continue;
          for (let el=hit;el && el!==document.body && el!==bounds.region;el=el.parentElement) {
            const r=el.getBoundingClientRect();
            if (r.left<bounds.left-8 || r.left>bounds.left+80 || r.width>360 || r.width<6 || r.height<24 ||
                !['fixed','absolute','sticky'].includes(getComputedStyle(el).position)) continue;
            seen.add(el);
            rail=rail ? {top:Math.min(rail.top,r.top),bottom:Math.max(rail.bottom,r.bottom),
              left:Math.min(rail.left,r.left),right:Math.max(rail.right,r.right)} : r;
          }
          if (rail) break;
        }
        if (rail && rail.right>=bounds.left+80) break;
      }
      for (const el of obstacles) if (!seen.has(el)) {
        obstacleResize.unobserve(el);
        obstacles.delete(el);
      }
      for (const el of seen) if (!obstacles.has(el)) {
        obstacleResize.observe(el);
        obstacles.add(el);
      }
      return {avatar,rail};
    }

    // 从上往下找足够放下目录的空段。上下都放不下时，先保护原生控件。
    function freeSlot(top,bottom,preferred,blocks) {
      const inset=bottom-top<600 ? 8 : 12;
      let start=top+8;
      for (const rect of blocks.sort((a,b)=>a.top-b.top)) {
        const end=Math.min(bottom-8,rect.top-inset);
        if (end-start>=96) return [Math.max(start,Math.min(preferred,end-96)),end];
        start=Math.max(start,rect.bottom+inset);
      }
      const end=bottom-8;
      if (end-start>=96) return [Math.max(start,Math.min(preferred,end-96)),end];
    }

    // 根据原生侧栏与正文之间的空白选择布局，窄屏展开时覆盖在正文上方。
    function place(bounds, top, bottom, live) {
      if (side) return placeSide(bounds);
      let left = bounds.left;
      const text = reply.querySelector('[data-markdown-text-style],.markdown,.standard-markdown') || reply;
      let edge = Math.max(text.getBoundingClientRect().left,reply.getBoundingClientRect().left);
      // Gemini 宽布局中 model-response 和 Markdown 外壳都可能占满主栏，
      // 已识别的正文标题才在实际阅读列上。用它度量留白，避开隐藏的思考区。
      if (gemini && rows.length) {
        const heading=rows[0].node;
        const box=heading.getBoundingClientRect();
        const start=box.left+parseFloat(getComputedStyle(heading).paddingLeft);
        if (box.width && start<bounds.right-120) edge=Math.max(edge,start);
      }
      const space = (kimi || gemini) && leftSpace(bounds,edge);
      if (space) {
        // 头像迟到或用背景绘制时也给它留出一列。极窄栏改为上下错开。
        const limit = space.avatar?.left ?? (kimi ? edge-56 : edge);
        if (limit-left>=(gemini ? 196 : 44)) edge=Math.min(edge,limit);
        const rail=space.rail;
        if (rail && !freeSlot(top,bottom,top,[rail])) left=rail.right+10;
      }
      const gap = Math.max(kimi || gemini || folded !== null || live ? 16 : 0,Math.floor(edge-left));
      const atTop = gemini && gap < 36;
      const size = atTop ? 32 : Math.min(40,gap-2);
      const anchor = group?.getBoundingClientRect();
      const middle = anchor?.height && anchor.top + (group.matches('button') ?
        anchor.height / 2 : fallbackInset + fallbackSize / 2);
      let y = middle && middle >= top && middle <= bottom - 120 ?
        Math.max(top,middle - size / 2) : top + Math.min(84,(bottom-top)*.13);
      if (gap < 16 || bounds.right-left < 180) return false;
      const compact = gap < 196;
      const width = compact ? Math.min(302,bounds.right-left-24) : Math.min(320,gap-32);
      const x = atTop ? left+6 : compact ? left + Math.min(12,(gap-size)/2) : edge-width-20;
      if (atTop) y=Math.max(76,top+10);
      let end=bottom-24;
      if (space && (kimi || space.avatar)) {
        const blocks=[space.rail,space.avatar].filter(r=>r && x<r.right+8 && x+width+8>r.left);
        const slot=freeSlot(top,bottom,y,blocks);
        if (!slot) return false;
        [y,end]=slot;
      }
      const height = Math.floor(end-y);
      if (height < 96) return false;
      const key = [x,y,height,width,size,compact].join();
      if (layout !== key) {
        layout = key;
        narrow = compact;
        host.style.left = x+'px';
        host.style.top = y+'px';
        host.style.setProperty('--height',height+'px');
        host.style.setProperty('--width',width+'px');
        host.style.setProperty('--step',Math.floor(width/16)+'px');
        host.style.setProperty('--size',size+'px');
        display();
      }
      return true;
    }

    const watched = gemini ? headings+','+avatarSelector : headings;
    const changes = new MutationObserver(records => {
      if (records.some(record => {
        const node = record.target;
        if (node.parentElement?.closest(headings) || node.matches?.(watched)) return true;
        if (record.type === 'attributes') return node === reply || (gemini && obstacles.has(node)) ||
          node.matches('.markdown,[data-markdown-text-style]') || node.querySelector(watched);
        return [...record.addedNodes,...record.removedNodes].some(el =>
          el.nodeType === 1 && (el.matches(watched) || el.querySelector(watched)));
      })) {
        dirty = true;
        schedule();
      }
    });

    function changeReply(node) {
      if (node === reply) return;
      if (obstacleResize && !node) {
        obstacleResize.disconnect();
        obstacles.clear();
      }
      changes.disconnect();
      deferred?.reset();
      reply = node;
      current = null;
      rows = [];
      list.replaceChildren();
      list.scrollTop = 0;
      layout = null;
      dirty = true;
      if (reply) changes.observe(reply,{subtree:true,childList:true,characterData:true,
        attributeFilter:['hidden','aria-hidden','class','style','aria-level','role']});
    }

    function track() {
      frame = 0;
      if (!container) {
        changeReply(null);
        host.remove();
        return;
      }
      const bounds = viewport(container,replies[0]);
      const {top,bottom} = bounds;
      // 用同一条阅读线判定回答和小节，避免最后一节很短时提前切到下一轮。
      const line = top + inset(container) + 8;
      const remaining = container.scrollHeight - container.clientHeight - container.scrollTop;
      const bottomVisible = remaining <= 1;
      const atEnd = container.scrollTop > 0 && bottomVisible;
      if (landed && (landed.top !== container.scrollTop || !landed.reply.isConnected || landed.node?.isConnected === false)) landed = null;
      let active, previous;
      for (const node of replies) {
        // 生成时的外层可能是 display:contents，本身没有布局框。
        let box = node.getBoundingClientRect();
        if (!box.width) box = node.querySelector('[data-markdown-text-style],.markdown,.standard-markdown,[data-response-body]')?.getBoundingClientRect() || box;
        if (!box.width || box.bottom <= top || box.top >= bottom || box.left >= bounds.right || box.right <= bounds.left ||
            node.closest('[inert],[hidden],[aria-hidden="true"]')) continue;
        previous = node;
        if (!active && box.bottom >= line) active = node;
        if (active && !bottomVisible) break;
      }
      // 整段对话还未超出一屏时，生成结束也不要跳回上一轮。
      const follow = atEnd || (bottomVisible && previous && (previous === reply || isStreaming(previous)));
      const next = landed?.reply || (follow ? previous : active || previous);
      const switching = next !== reply;
      changeReply(next);
      const live = !!reply && isStreaming(reply);
      if (panel.ariaBusy !== String(live)) {
        panel.ariaBusy = String(live);
        dirty = true;
      }
      if (reply && dirty) rebuild(live,switching);
      if ((!rows.length && !live) || !place(bounds,top,bottom,live)) {
        host.remove();
        return;
      }
      if (!host.isConnected) {
        document.body.append(host);
        display();
      }
      if (!rows.length) return;
      let index = 0, end = rows.length;
      while (index + 1 < end) {
        const mid = (index + end) >> 1;
        if (rows[mid].node.getBoundingClientRect().top <= line) index = mid;
        else end = mid;
      }
      if (landed) index = landed.node ? Math.max(0,rows.findIndex(row => row.node === landed.node)) : 0;
      // 新的一行排版后，页面自动跟随可能晚几帧。只切换目录高亮，不干预正文滚动。
      else if (atEnd || (live && remaining <= inset(container))) index = rows.length-1;
      select(rows[index]);
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(track);
    }
    const resize = new ResizeObserver(() => {
      if (replies.length) container = scrollParent(replies[0]);
      schedule();
    });
    function update(nodes,actions) {
      const changed = nodes.length !== replies.length || nodes.some((node,i) => node !== replies[i]);
      replies = nodes;
      const next = replies.length ? scrollParent(replies[0]) : null;
      if (!changed && next === container && actions === group) return schedule();
      resize.disconnect();
      if (changed || next !== container) landed = null;
      group = actions;
      container = next;
      if (group) resize.observe(group);
      if (container) resize.observe(viewport(container,replies[0]).region);
      for (const node of replies) {
        resize.observe(node);
        // display:contents 自身不会发出尺寸变化，观察包含正文的布局框。
        if (!node.getClientRects().length && node.parentElement) resize.observe(node.parentElement);
      }
      schedule();
    }
    const listeners = new AbortController();
    const {signal} = listeners;
    const railChanges = kimi && new MutationObserver(records=>{
      if (!reply || frame) return;
      if (records.some(r=>r.target!==host && (obstacles.has(r.target) ||
          (r.type==='childList' && [...r.addedNodes,...r.removedNodes].some(el=>
            el.nodeType===1 && el!==host && (el.matches(avatarSelector) || !r.target.closest?.(selector+','+prompt))))))) schedule();
    });
    if (kimi) {
      railChanges.observe(document.body,{subtree:true,childList:true,attributeFilter:['class','style','hidden']});
      for (const type of ['pointerover','pointerout','transitionend','focusin','focusout']) {
        document.addEventListener(type,e=>{
          if ([...obstacles].some(el=>el.contains(e.target))) schedule();
        },{capture:true,passive:true,signal});
      }
    }
    const deferred = globalThis.RefinedChatGPTMessages.layoutRetry(() => {
      dirty = true;
      schedule();
    },signal);
    if (deferred) window.addEventListener('pageshow',() => {
      dirty = true;
      schedule();
    },{signal});
    window.addEventListener('scroll',e => {
      if (e.target === container || e.target === document) schedule();
    },{capture:true,passive:true,signal});
    window.addEventListener('resize',schedule,{signal});
    window.addEventListener('languagechange',localize,{signal});
    localize();
    // 末屏多条提问可能共享一个滚动位置，优先保留右侧明确跳转到的回答。
    function follow(prompt,nextPrompt) {
      const node = prompt && replies.find(node =>
        (prompt.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (!nextPrompt || (nextPrompt.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING)));
      landed = node && container ? {reply:node,top:container.scrollTop} : null;
      schedule();
    }
    function dispose() {
      motion?.abort();
      listeners.abort();
      if (obstacleResize) obstacleResize.disconnect();
      if (railChanges) railChanges.disconnect();
      resize.disconnect();
      changes.disconnect();
      cancelAnimationFrame(frame);
      host.remove();
    }
    return {update,follow,dispose};
  }
})();
