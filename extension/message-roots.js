// 目录和摘记共用消息边界。生成中的 Markdown 和完成后的正文可能没有旧版角色标记。
(() => {
  'use strict';
  const sites = globalThis.RefinedChatGPTPlatforms;
  const {adapter} = sites;
  const prompt = adapter?.prompt || '[data-message-author-role="user"],[data-turn="user"],[data-chatgpt-user-message],[class~="group/user-message"],.user-message-bubble-color';
  const assistant = adapter?.assistant || '[data-turn-response="answer"],[data-turn-response=""],[data-final-response],' +
    '[data-chatgpt-assistant-response],[data-turn="assistant"],[data-message-author-role="assistant"],' +
    '[data-turn-transcript] [data-response-body],[data-turn-transcript] [data-markdown-text-style="assistant-message"],' +
    'main [data-markdown-animated],main .result-streaming';
  // 搜索前的可见说明写完一段就会移除动画标记，稍后整段移入折叠历史。
  // 只有用户选中的说明文字参与摘记。工具状态、来源列表和思考标题不进入回答目录。
  const thought = adapter ? ':not(*)' : '[data-transcript-key^="chatgpt-reasoning-group-"],[data-history-section^="recap"],' +
    '[data-turn-section^="recap"],[data-turn-recap],[data-turn-response="reasoning"],[data-turn-response="analysis"]';
  const thoughtText = ':is(' + thought + ') :is([data-markdown-text-style="assistant-message"],' +
    '[data-selected-text-overlay-target],[data-markdown-animated],.markdown)';
  const excluded = (adapter ? adapter.exclude + ',form,[role="dialog"],[role="menu"],' :
    '[data-turn-section="disclosure"],[data-turn-response="tool"],[data-turn-response="delegated"],') +
    '[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
  const nonBody = thought + ',' + excluded;
  const streaming = '[data-markdown-animated]:not([data-markdown-animated="false"]),.result-streaming,' +
    '[data-is-streaming="true"],[data-streaming="true"]';
  const live = adapter && '[data-is-streaming="true"],[data-streaming="true"],[aria-busy="true"]:not([data-refined-chatgpt-figure]),'+adapter.streaming;
  const busyControls = excluded + ',button,[role="button"],[role="toolbar"],[hidden],[inert],[aria-hidden="true"]';
  function isStreaming(node) {
    if (adapter) {
      if (node.closest(live)) return true;
      if (sites.key !== 'claude' && sites.key !== 'gemini') return !!node.querySelector(live);
      // 操作按钮自己可能还在忙，不能据此判定整条回答仍在生成。
      return [...node.querySelectorAll(live)].some(el => !el.closest(busyControls));
    }
    const state = node.closest('[data-talvt-turn-state]')?.dataset.talvtTurnState;
    if (state === 'complete' || state === 'cancelled' || state === 'error') return false;
    return /^(streaming|generating|in[-_]progress|running)$/.test(state) ||
      !!(node.closest(streaming) || node.querySelector(streaming));
  }
  // 侧边聊天也有完整的提问、回答和虚拟轮次，有时甚至和主聊天共用 main。
  // 主栏排除辅助面板。侧聊的两种目录、选区和图表只查找本栏时间线。
  const timeline = '[data-mcp-app-scroll-host],[data-app-action-timeline-scroll],.thread-scroll-container';
  const sideChat = '[data-work-side-chat]';
  const rightPane = '[data-app-shell-right-panel],aside[data-app-shell-focus-area="right-panel"]';
  const auxiliary = 'aside,nav,dialog,[role="complementary"],' + rightPane + ',' + sideChat;
  const message = ':is(' + prompt + ',' + assistant + ',[data-virtualized-turn]):not(:is(' + auxiliary + ') *)';
  const activePage = () => document.querySelector('[data-app-shell-active-page="true"]') || document;
  const visibleRegion = node => !node.closest(auxiliary+',[hidden],[inert],[aria-hidden="true"]') &&
    (node.checkVisibility({visibilityProperty:true}) || getComputedStyle(node).display === 'contents');
  const geminiEdges = sites.key==='gemini' &&
    'side-navigation-content,mat-sidenav,bard-sidenav,immersive-panel,canvas-panel,.conversation-navigation,.turn-navigation,[data-test-id="canvas-panel"]';
  function primaryThread() {
    if (adapter) {
      // Gemini 侧栏也有 infinite-scroller。限于对话历史，不能把历史导航或 Canvas 当作正文。
      if (geminiEdges) {
        const chat=[...document.querySelectorAll('chat-window')].find(visibleRegion);
        const history=[...(chat || document).querySelectorAll('infinite-scroller.chat-history,.chat-history')]
          .find(node=>visibleRegion(node) && !node.closest(excluded));
        if (history || chat) return history || chat;
      }
      const mains = [...document.querySelectorAll('main,[role="main"]')].filter(visibleRegion);
      const main = mains.find(node=>node.querySelector(prompt+','+assistant)) || mains[0] || document.body;
      // 某些站点的历史列表也用虚拟滚动，只有带本平台消息的区域才可当作正文栏。
      for (const region of main.querySelectorAll(adapter.thread)) {
        if (visibleRegion(region) && region.querySelector(prompt+','+assistant)) return region;
      }
      return main;
    }
    const page = activePage();
    const main = page.querySelector('[data-app-shell-main-pane]') || page.querySelector('main') || page;
    if (main.matches?.(timeline)) return main;
    const thread = [...main.querySelectorAll(timeline)].find(node => !node.closest(auxiliary));
    if (thread) return thread;
    // 旧版没有专用标记。以同一条消息确定两种目录的范围，避免各自选中不同的栏。
    const first = main.querySelector(message);
    const container = first && scrollParent(first);
    return container && main.contains(container) ? container : main;
  }

  // 宿主可能只切换两个现有容器的 display，或在挂载后才补齐行标记。
  const attributes = sites.privacyAttributes.concat(['data-conversation-id','data-chat-id'],geminiEdges ? ['data-test-id','data-is-temporary'] : [],adapter ? ['class','style','data-role','data-index','data-rs-index','data-perf-row-streaming',
    'data-test-render-count','data-is-streaming','data-streaming',
    'data-virtual-list-item-key','data-message-uuid','data-segment-id','data-autoscroll-container',
    'contenteditable','aria-busy','hidden','aria-hidden','inert'] : []);
  // Claude 可能先挂载不可见的节点，再由样式表、祖先属性或滚动使其可见。
  // 只观察本次扫描中未展开的布局框。回调不信任旧节点，唤醒调用方重查会话及正文。
  const visibleBox = node => node.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true}) ||
    getComputedStyle(node).display === 'contents';
  // 一次成功定位也是正文已显示的信号。只通知仍有待显示节点的观察者，
  // 各自重新核对当前会话、可见性和归属，不重置其他节点的补查期限。
  const pendingLayouts = new Set();
  function layoutFound() {
    for (const check of pendingLayouts) check();
  }
  function layoutRetry(refresh,signal) {
    if (sites.key !== 'claude') return;
    const pending = new Set();
    const sizes = new ResizeObserver(check);
    const attrs = new MutationObserver(records => {
      // 同一任务中移走再接回，下一帧的 isConnected 已看不出卸载。
      // 只查等待中的节点。相同身份的连续移动不延长还在运行的窗口。
      let restart = false;
      for (const record of records) {
        if (record.type === 'attributes' && !['data-message-id','data-message-uuid','data-segment-id'].includes(record.attributeName)) continue;
        for (const node of pending) {
          const prior = windows.get(node);
          if (!prior) continue;
          if (prior.id !== identity(node).id || (!prior.due.length &&
              [...record.removedNodes].some(branch => branch.contains(node)))) {
            windows.delete(node);
            restart = true;
          }
        }
      }
      if (restart && path === sites.session()) {
        reset();
        refresh();
      } else check();
    });
    let windows = new WeakMap();
    let events,frame,path;
    const probes = new Map();
    function reset() {
      pendingLayouts.delete(check);
      // 虚拟列表可能缓存节点再挂回。只有确实离开文档才结束本次挂载，
      // 普通属性变化、邻轮重绘和早先已耗尽的窗口仍沿用原期限。
      for (const node of pending) if (!node.isConnected) windows.delete(node);
      for (const timer of probes.values()) clearTimeout(timer);
      probes.clear();
      events?.abort();
      events = null;
      sizes.disconnect();
      attrs.disconnect();
      pending.clear();
      cancelAnimationFrame(frame);
      frame = 0;
    }
    function check() {
      if (!frame && pending.size) frame = requestAnimationFrame(() => {
        frame = 0;
        if (path !== sites.session()) return reset();
        for (const node of pending) {
          if (!node.isConnected || !visibleBox(node)) continue;
          reset();
          refresh();
          break;
        }
      });
    }
    // CSSOM 改写 visibility 不触发 DOM 或尺寸通知。每个有布局框的隐藏节点
    // 有独立的两个期限，同时最多挂一个定时器。重扫沿用未消费的期限。
    function probe(node) {
      if (probes.has(node)) return;
      const now = performance.now();
      const prior = windows.get(node), id = identity(node).id;
      if (prior?.path !== path || prior.id !== id) windows.set(node,{path,id,due:[now+850,now+2100]});
      const {due} = windows.get(node);
      while (due.length && due[0] <= now) due.shift();
      if (!due.length) return;
      probes.set(node,setTimeout(() => {
        probes.delete(node);
        due.shift();
        if (path !== sites.session()) return reset();
        if (!node.isConnected) return;
        if (!visibleBox(node)) return probe(node);
        reset();
        refresh();
      },due[0]-now));
    }
    function watch(node) {
      if (visibleBox(node)) {
        windows.delete(node);
        return false;
      }
      if (!events) {
        path = sites.session();
        pendingLayouts.add(check);
        events = new AbortController();
        const options = {capture:true,passive:true,signal:events.signal};
        for (const type of ['scrollend','contentvisibilityautostatechange','transitionend']) {
          window.addEventListener(type,check,options);
        }
        window.addEventListener('pagehide',() => {
          windows = new WeakMap();
          reset();
        },options);
      }
      pending.add(node);
      if (node.getClientRects().length && getComputedStyle(node).visibility==='hidden') probe(node);
      sizes.observe(node);
      // 普通行内 span 没有 ResizeObserver 可报告的尺寸，改由外面的段落唤醒。
      let box=node;
      while (box.parentElement && /^(inline|contents)$/.test(getComputedStyle(box).display)) box=box.parentElement;
      if (box!==node) sizes.observe(box);
      for (let el=node;el;el=el.parentElement) attrs.observe(el,{attributes:true,childList:true});
      return true;
    }
    signal?.addEventListener('abort',reset,{once:true});
    return {reset,watch};
  }
  function identity(node) {
    const owner = node.closest('[data-message-id],[data-message-uuid],[data-segment-id]');
    const id = owner?.dataset.messageId || owner?.dataset.messageUuid || owner?.dataset.segmentId;
    const row = node.closest('[data-virtual-list-item-key],[data-rs-index],[data-testid="transcript-row"]');
    const hint = row?.dataset.virtualListItemKey || row?.dataset.rsIndex || row?.dataset.index;
    // 行号只作定位提示。不能把可复用的虚拟列表槽号当成消息 ID。
    const token = value => /^[\w-]{1,128}$/.test(value || '') ? value : undefined;
    return {id:token(id),hint:token(hint)};
  }
  // 仅作同一会话内的文本定位提示，不是消息 ID。摘记不另存提问正文。
  function fingerprint(text) {
    let a=0, b=0;
    for (let i=0;i<text.length;i++) {
      const code=text.charCodeAt(i);
      a=Math.imul(a,31)+code | 0;
      b=Math.imul(b,131)+code | 0;
    }
    return text.length+'.'+(a>>>0).toString(36)+'.'+(b>>>0).toString(36);
  }
  function sameOwner(row,target) {
    if (row.id) return row.id === target.id;
    if (row.chapter?.id) return row.chapter.id === target.chapter?.id;
    const a=row.chapter, b=target.chapter;
    if (!a?.anchor || a.anchor !== b?.anchor) return false;
    // 同一个槽位的两层节点可能一起复用。选区、表格没变也要核对回答其余内容。
    if (a.instance && a.instance === b.instance) return true;
    if (a.reply && a.reply !== b.reply) return false;
    // 跨重绘需要可区分的上下文。旧的无实例记录仍可按明确的唯一提问定位。
    return !!b.rebind && (a.instance ? !!a.rebind : !b.repeated);
  }
  const decoration = 'button,[role="status"],[role="timer"],[role="toolbar"],time,.sr-only,'+
    '[data-refined-chatgpt-copy],[data-refined-chatgpt-figure],[hidden],[aria-hidden="true"]'+
    (adapter ? ','+adapter.exclude : '');
  function bodyText(root,omitTables=false,parts,omit='') {
    const skip=decoration+(omitTables?',table':'')+(omit?','+omit:'');
    if (!parts && !root.querySelector(skip)) return root.textContent;
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    let text='';
    while (walker.nextNode()) {
      const part=walker.currentNode;
      if (part.parentElement.closest(skip)) continue;
      text+=part.data;
      if (parts && part.data.trim()) parts.add(fingerprint(part.data.trim()));
    }
    return text;
  }
  const bodyStamp=(root,omitTables,parts)=>fingerprint(bodyText(root,omitTables,parts));
  // 无独立消息 ID 时，异步转换仍应允许同轮续写。仅在本次点击期间保留
  // 原提问和各文本片段，核对原片段仍按顺序留在原容器，且没有被改写。
  function copyGuard(root) {
    function question() {
      const thread=root.closest(sideChat+','+rightPane)||primaryThread();
      return [...thread.querySelectorAll(prompt)].findLast(node=>
        node.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING);
    }
    function* fragments() {
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node=walker.currentNode;
        if (node.data && !node.parentElement.closest(decoration)) yield node;
      }
    }
    const owner=question(), id=owner && identity(owner).id, title=owner && bodyStamp(owner);
    const before=[...fragments()].map(node=>({parent:node.parentElement,text:node.data}));
    const original=before.map(part=>part.text).join('');
    const outsideChart=()=>bodyText(root,false,undefined,
      '[data-chatgpt-mermaid-preview],[data-code-block][data-language="mermaid" i]');
    const prose=!adapter && root.querySelector('[data-chatgpt-mermaid-preview]') ? outsideChart() : null;
    return restoreFailed=>{
      if (question()!==owner || (owner && (identity(owner).id!==id || bodyStamp(owner)!==title))) return false;
      const now=bodyText(root);
      if (now===original) return true;
      // 仅原生预览恢复失败时，允许扩展自己的图表源码切换，图外正文仍须完全一致。
      if (restoreFailed && prose!==null && prose===outsideChart()) return true;
      if (!before.length || now.length<=original.length) return false;
      let i=0;
      for (const node of fragments()) {
        if (before[i].parent===node.parentElement && node.data.startsWith(before[i].text)) i++;
        if (i===before.length) return true;
      }
      return false;
    };
  }
  // 先换 URL 后卸载旧消息时，所有入口（含选区、内容块、复制）都必须避开旧节点。
  const owners = new WeakMap(), stale = new WeakSet();
  const pending = new Set();
  // 若页面先换掉整批提问，暂不把新节点绑定到地址栏中的旧会话。
  let staged = new WeakSet(), boundAnswers = new WeakMap();
  function stage(displaced) {
    const nodes = threadNodes(prompt+','+assistant+',[data-response-body]');
    staged = new WeakSet();
    if (!displaced) boundAnswers = new WeakMap();
    for (const node of nodes) {
      if (displaced) staged.add(node);
      else if (!node.matches(prompt)) boundAnswers.set(node,owners.get(node) ||
        {id:identity(node).id,stamp:bodyStamp(node)});
    }
  }
  function hasAnswer(thread,after) {
    const id=sites.chatId(location);
    return [...thread.querySelectorAll(assistant)].some(node=>!pending.has(node) &&
      visibleRegion(node) && !node.closest(nonBody) &&
      (!id || declaredOwner(node,id)!==false) &&
      (!after || (after.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)));
  }
  // true 表示显式归属，false 表示冲突，undefined 表示宿主没有提供证据。
  function declaredOwner(node,id) {
    if (geminiEdges) id=id.replace(/^u\d+\./,'');
    const selector='[data-conversation-id],[data-chat-id]';
    const conflicts=el=>[el.dataset.conversationId,el.dataset.chatId].some(value=>
      value!==undefined && value!==id && !(geminiEdges && value==='c_'+id));
    let declared;
    for (let el=node.closest(selector); el; el=el.parentElement?.closest(selector)) {
      if (conflicts(el)) return false;
      declared=true;
    }
    // 同一轮可能同时匹配外层气泡与内层正文。内层的冲突也禁止读取整个气泡，
    // 但单个子块的归属不足以为整条消息背书。
    for (const el of node.querySelectorAll(selector)) if (conflicts(el)) return false;
    return declared;
  }
  function unconfirmed() {
    for (const node of pending) {
      if (!node.isConnected || !visibleRegion(node) || !unchanged(node,owners.get(node))) pending.delete(node);
    }
    if (!pending.size) return false;
    const key=sites.keyFor(location);
    if (!key) return true;
    // 原节点仍在时，只有每个待确认的消息所在容器都明确指向当前 ID，才接受这批消息。
    const id=key.split(':').at(-1);
    const evidence=[...pending].map(node=>declaredOwner(node,id));
    if (evidence.includes(false)) return true;
    const declared=evidence.every(Boolean);
    // 首页只挂载了首个提问，取得 ID 后，回答才在它后面首次挂载。
    // 已有回答的首页没有这项证据，不能靠超时把旧内容归给目标。
    const users=[...pending].filter(node=>node.matches(prompt) && !node.parentElement.closest(prompt));
    if (!declared) {
      if (users.length!==1 || owners.get(users[0]).hadAnswer) return true;
      const thread=primaryThread();
      const prompts=[...thread.querySelectorAll(prompt)].filter(n=>!n.parentElement.closest(prompt) && visibleRegion(n));
      if (prompts.length!==1 || prompts[0]!==users[0] || !hasAnswer(thread,users[0])) return true;
    }
    for (const node of pending) {
      owners.delete(node);
      stale.delete(node);
    }
    pending.clear();
    return false;
  }
  function unchanged(root,saved) {
    const {id} = identity(root);
    return saved.id === id && saved.stamp === bodyStamp(root);
  }
  // 复用容器中某一个段落先到，余下的文字还属于旧会话。不能立即开放整条回复。
  function hasResidual(root,saved,id) {
    if (!saved.parts) return false;
    // 主栏可能早已切到 B。仅采信回答本身的明确归属，或已知消息 ID 的更换，
    // 且要求正文确实更新，避免仅改属性就恢复整段旧内容。
    const next=identity(root).id;
    const owner=root.closest('[data-conversation-id],[data-chat-id]');
    const declared=id && owner && !owner.querySelector(prompt) &&
      (owner.dataset.conversationId===id || owner.dataset.chatId===id);
    if ((declared || (saved.id && next && saved.id!==next)) && saved.stamp!==bodyStamp(root)) return false;
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const part=walker.currentNode;
      // innerHTML 重绘会换掉所有 Text 对象。逐段核对原文指纹，不能只看节点引用。
      if (saved.parts.has(fingerprint(part.data.trim())) && !part.parentElement.closest(decoration)) return true;
    }
    return false;
  }
  function currentMessage(root,session=sites.session()) {
    // 克隆或重建的消息没有原节点的历史记录。每次读取都先核对当前会话，
    // 消息或其外层容器的显式冲突不能由新节点、新提问或首答启发式覆盖。
    const id=sites.chatId(location);
    if (id && declaredOwner(root,id)===false) {
      stale.add(root);
      return false;
    }
    const page = sites.key === 'chatgpt' ? session.match(/\/c\/[\w-]+(?:#temporary)?$/)?.[0] || session : session;
    const saved = owners.get(root);
    // 提问可能先到，回答在 URL 改变后才更新。不能把仍属旧话题的回答一并放行。
    const prior = staged.has(root) ? boundAnswers.get(root) : saved;
    if (saved && saved.page !== page && prior && (unchanged(root,prior) || hasResidual(root,prior,id))) {
      stale.add(root);
      // 新建页取得 ID 与跳到历史会话的过渡帧可能完全相同。保留临时界面，
      // 旧节点仍在时不读写目标会话。临时聊天在离开时直接隐藏。
      if (sites.home(saved.page) && !saved.page.endsWith('#temporary')) {
        pending.add(root);
        return true;
      }
      return false;
    }
    stale.delete(root);
    pending.delete(root);
    if (saved?.page !== page) staged.delete(root);
    const hadAnswer=sites.key && sites.home(page) && root.matches(prompt) && hasAnswer(primaryThread());
    const parts=sites.key && !root.matches(prompt) ? new Set() : undefined;
    owners.set(root,{page,id:identity(root).id,stamp:bodyStamp(root,false,parts),parts,hadAnswer});
    return true;
  }
  function waiting(node) {
    const el=node.nodeType===1 ? node : node.parentElement;
    return stale.has(el?.closest(prompt+','+assistant));
  }
  function inThread(node,thread = primaryThread(),session=sites.session(),checked) {
    if (!thread.contains(node) || node.closest(auxiliary)) return false;
    if (adapter && ((!checked && !sites.active()) || node.closest(nonBody+',[hidden],[inert],[aria-hidden="true"]'))) return false;
    const root = node.closest(prompt+','+assistant);
    if (!root) return !adapter;
    if (checked?.has(root)) return checked.get(root);
    const valid = currentMessage(root,session);
    checked?.set(root,valid);
    return valid;
  }

  function threadNodes(selector) {
    if (adapter && !sites.active()) return [];
    const thread = primaryThread(), session = sites.session(), checked = new Map();
    return [...thread.querySelectorAll(selector)].filter(node => inThread(node,thread,session,checked));
  }

  // 原生按钮组与侧聊的滚动区同属一个面板，通常不在滚动区内。
  function sideChats() {
    if (adapter) return new Set();
    const page = activePage();
    const chats = new Set(page.querySelectorAll(sideChat));
    for (const pane of page.querySelectorAll(rightPane)) {
      if (!pane.querySelector(sideChat+','+rightPane) && pane.querySelector(timeline)) chats.add(pane);
    }
    return chats;
  }

  function sideThread(chat) {
    const thread = () => chat.querySelector(timeline) || chat;
    return {
      inThread:node => thread().contains(node),
      threadNodes:selector => [...thread().querySelectorAll(selector)],
      scrollParent(node) {
        const parent = scrollParent(node);
        // 侧聊尚未撑出滚动条时，绝不能回退到整页或主栏。
        return chat.contains(parent) ? parent : thread();
      }
    };
  }

  // 短回答还没撑出滚动条时也要保留分栏的边界。普通居中排版的 main 仍可用整页留白。
  function scrollParent(node) {
    if (geminiEdges) {
      const history=node.closest('infinite-scroller.chat-history,.chat-history');
      if (history && /auto|scroll|overlay/.test(getComputedStyle(history).overflowY)) return history;
    }
    let short;
    for (let el = node.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.matches(timeline)) return el;
      if (!/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
      if (el.scrollHeight > el.clientHeight) return el;
      short = el;
    }
    const page = document.scrollingElement;
    return short && page.scrollHeight <= page.clientHeight ? short : page;
  }

  function viewport(container,node) {
    const page = container === document.scrollingElement;
    // 旧版也可能由整页负责纵向滚动，横向边界仍取所在栏。居中的正文保留两侧留白。
    const region = page && node?.closest('main,aside,[role="complementary"],[data-app-shell-main-pane]') || container;
    const box = region.getBoundingClientRect();
    const start = box.left + region.clientLeft;
    let left = Math.max(0,start), right = Math.min(innerWidth,start + region.clientWidth);
    if (!geminiEdges && page && region.matches('main') && Math.abs(left+right-container.clientWidth)<2) {
      left = 0;
      right = container.clientWidth;
    }
    if (geminiEdges) {
      const chat=node?.closest('chat-window')?.getBoundingClientRect();
      if (chat?.width) {
        // 窄滚动区在聊天窗口居中时，外侧留白仍能容纳目录。
        const centered=region.matches('.chat-history') && box.width<chat.width-32 &&
          Math.abs(box.left+box.right-chat.left-chat.right)<24;
        left=Math.max(centered ? 0 : left,chat.left);
        right=Math.min(centered ? document.documentElement.clientWidth : right,chat.right);
      }
      // 有的布局挤压聊天栏，有的浮在上面。只扣实际遮住的区域，收起后不留占位。
      for (const panel of document.querySelectorAll(geminiEdges)) {
        if (panel.contains(node) || panel.closest('[hidden],[inert],[aria-hidden=true]') ||
            !panel.checkVisibility({visibilityProperty:true,opacityProperty:true})) continue;
        const r=panel.getBoundingClientRect();
        if (!r.width || r.height<32 || r.bottom<box.top || r.top>box.bottom ||
            r.right<=left || r.left>=right) continue;
        if (r.left<=left+64) left=Math.min(right,r.right);
        else if (r.right>=right-64) right=Math.max(left,r.left);
      }
    }
    return {region,left,right,width:Math.max(0,right-left),
      top:page ? 0 : Math.max(0,box.top),bottom:page ? innerHeight : Math.min(innerHeight,box.bottom)};
  }
  globalThis.RefinedChatGPTMessages = Object.freeze({
    prompt,assistant,thought,thoughtText,excluded,nonBody,isStreaming,threadNodes,inThread,scrollParent,viewport,sideChats,rightPane,sideChat,sideThread,
    attributes,identity,currentMessage,waiting,unconfirmed,fingerprint,sameOwner,bodyStamp,bodyText,copyGuard,stage,declaredOwner,
    live,layoutRetry,layoutFound,visibleBox,geminiEdges
  });
})();
