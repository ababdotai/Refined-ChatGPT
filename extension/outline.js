// 目录在当前话题内累计已见提问。页面卸载轮次时只保留文字、标识和滚动位置。
(function createOutline(sideRoot,tab,previous) {
  'use strict';
  if (!document.body) return globalThis.RefinedChatGPTContext.whenBody(createOutline);
  const sites = globalThis.RefinedChatGPTPlatforms;
  const i18n = globalThis.RefinedChatGPTI18n;
  const cacheAPI = globalThis.RefinedChatGPTOutlineCache;
  const {t} = i18n;
  const ink = globalThis.RefinedChatGPTExcerptStyle;
  const notes = globalThis.RefinedChatGPTNotes;
  const library = globalThis.RefinedChatGPTLibrary;
  const messages = globalThis.RefinedChatGPTMessages;
  const {prompt,viewport,sideChat,rightPane} = messages;
  const {threadNodes,inThread,scrollParent} = sideRoot ? messages.sideThread(sideRoot) : messages;
  const lifetime = new AbortController();
  const {signal} = lifetime;
  const outlineLabel = sideRoot ? 'sideOutline' : 'outline';
  const virtual = sites.adapter ? ':not(*)' : '[data-virtualized-turn]';
  const marker = prompt + ',' + virtual;
  const exclude = '[hidden],[aria-hidden="true"],[inert],nav,dialog,[data-turn="assistant"],[data-turn-response],[data-message-author-role="assistant"],[data-chatgpt-assistant-response]';
  const ignore = 'button,svg,script,style,textarea,[role="button"],[role="toolbar"],[contenteditable="true"],.sr-only,.hidden,' +
    (sites.adapter ? messages.excluded+',' : '') + exclude;

  // 同一提问可能同时有两代标记、两层 group/user-message。按最外层去重，
  // 用文本节点生成标题，排除操作行、隐藏的朗读标题及尚未提交的编辑内容。
  function promptText(node) {
    const text = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const part = walker.currentNode;
      if (!part.parentElement.closest(ignore)) text.push(part.data);
    }
    return text.join(' ').replace(/\s+/g, ' ').trim() || t('noPromptText');
  }

  function turnInfo(node) {
    if (sites.adapter) {
      const text = node.matches(prompt) ? promptText(node) : null;
      return {node,...messages.identity(node),text,anchor:text ? messages.fingerprint(text) : undefined};
    }
    const slot = node.closest(virtual);
    const key = (node.closest('[data-turn-key]') || node.querySelector('[data-turn-key]'))?.dataset.turnKey;
    const message = (node.closest('[data-message-id]') || node.querySelector('[data-message-id]'))?.dataset.messageId;
    const turn = node.closest('[data-turn-id]')?.dataset.turnId;
    const testId = node.closest('[data-testid^="conversation-turn-"]')?.dataset.testid;
    const order = testId?.match(/^conversation-turn-(\d+)$/)?.[1];
    const slotId = slot?.dataset.virtualizedTurn;
    const id = message || turn;
    const hint = key || testId || (slotId && !/^(true|false)$/.test(slotId) ? slotId : undefined);
    return {node, slot, id, hint, order, text:node.matches(prompt) ? promptText(node) : null};
  }

  // 页面地址或侧聊标签可能先变，旧消息稍后才卸载。不要把过渡帧写进新话题。
  const outgoing = previous || new WeakMap();
  function rememberMounted() {
    for (const {node,id,hint,text} of mounted) {
      if (node.isConnected) outgoing.set(node, {page,tab,id,hint,text});
    }
  }
  const promptLayout = messages.layoutRetry(schedule,signal);
  function collect() {
    promptLayout?.reset();
    const rows = [];
    for (const node of threadNodes(marker)) {
      if (node.parentElement.closest(prompt) || node.closest(exclude) || promptLayout?.watch(node) || !node.getClientRects().length) continue;
      if (sites.adapter && (node.closest(messages.assistant) || node.querySelector('textarea,[contenteditable="true"]') ||
          !node.checkVisibility({visibilityProperty:true}))) continue;
      if (!node.matches(prompt) && (node.querySelector(marker + ',[data-turn-transcript],[data-message-author-role],[data-chatgpt-assistant-response]') ||
          node.textContent.trim() || !node.offsetHeight)) continue;
      const row = turnInfo(node);
      const old = outgoing.get(node);
      if (old && (tab ? old.tab !== tab : old.page !== page) &&
          old.id === row.id && old.hint === row.hint && old.text === row.text) continue;
      outgoing.delete(node);
      rows.push(row);
    }
    // 一些版本把同一个状态值写到所有虚拟容器上，不能拿它当唯一标识。
    const seen = new Set(), repeated = new Set();
    for (const {hint} of rows) {
      if (hint && seen.has(hint)) repeated.add(hint);
      seen.add(hint);
    }
    for (const row of rows) if (repeated.has(row.hint)) row.hint = undefined;
    return rows;
  }

  // 优先使用消息标识，其次是轮次键。没有稳定标识时结合位置和原文，
  // 避免把不同轮次的相同短句合并，也不能把复用的 DOM 节点当成同一轮。
  const sameText = (item, text) => item.text === text || (item.clipped && text?.startsWith(item.text));
  const growing = (old,row) => sites.adapter && old?.text && row.text?.startsWith(old.text) &&
    old.id === row.id && old.hint === row.hint && [...row.text.slice(old.text.length)].length<=1;
  function merge(rows) {
    const ids = new Map(), hints = new Map(), nodes = new Map(), anchors = new Map();
    for (const item of items) {
      if (item.anchor) anchors.set(item.anchor,anchors.has(item.anchor) ? null : item);
      if (item.id) ids.set(item.id, item);
      if (item.hint) hints.set(item.hint, item);
      if (item.node) nodes.set(item.node, item);
      if (item.slot) nodes.set(item.slot, item);
      item.node = item.slot = null;
    }
    const offset = scroller.scrollTop - origin(scroller);
    const added = [];
    // 新挂载的同文提问跨过了仍在原位的邻轮，不能沿用另一侧那条提问。
    const persistent = sites.adapter ? rows.map(row=>nodes.get(row.node))
      .filter((item,i)=>item && item.anchor===rows[i].anchor) : [];
    function crossed(item,row) {
      if (!sites.adapter || row.id || nodes.get(row.node)===item) return false;
      return persistent.some(other=>other!==item &&
        ((other.index<item.index)!==!!other.node));
    }
    let shift;
    mounted = rows.map(row => {
      const top = row.node.getBoundingClientRect().top + offset;
      const previous = nodes.get(row.node) || nodes.get(row.slot);
      const continued = growing(previous,row) ? previous : undefined;
      const usable = item => item && !item.node && !crossed(item,row) && !(row.id && item.id && row.id !== item.id) &&
        (!row.anchor || !item.anchor || item.anchor===row.anchor || (row.id && row.id===item.id) || continued===item);
      const nearby = candidate => Math.abs(candidate.top + (shift || 0) - top) < 4;
      // 键也可能只是可复用的槽号。位置和内容同时改变时不能仅凭它覆盖旧提问。
      const hinted = hints.get(row.hint);
      let item = ids.get(row.id) || continued;
      if (!item && row.anchor) item = anchors.get(row.anchor);
      if (!item && hinted && (!row.text || !hinted.text || sameText(hinted, row.text) || nearby(hinted))) item = hinted;
      if (!usable(item)) {
        if (previous?.placeholder && !row.text && nearby(previous) && previous.hint && row.hint && previous.hint !== row.hint) {
          // 同一个空槽被页面改派给了另一轮，不能把之前的标题带过去。
          previous.text = previous.id = null;
          item = previous;
        } else if (usable(previous) && (!previous.hint || !row.hint || previous.hint === row.hint) &&
                   (sameText(previous, row.text) || nearby(previous))) {
          item = previous;
        } else {
          item = items.find(old => usable(old) && nearby(old) &&
            (old.text && row.text ? sameText(old, row.text) : !old.hint || !row.hint || old.hint === row.hint));
        }
      }
      if (!item) {
        item = {};
        added.push(item);
      } else if (shift === undefined) {
        // 加载更早内容可能把整个已知窗口向下推。
        shift = top - item.top;
      }
      Object.assign(item, row, {top, placeholder:!row.text, id:row.id || item.id, hint:row.hint || item.hint,
        text:row.text || item.text, clipped:!row.text && item.clipped});
      return item;
    });
    if (shift) for (const item of items) if (!item.node) item.top += shift;
    const all = items.filter(item => item.node || item.text).concat(added);
    all.sort((a,b) => a.order && b.order ? Number(a.order) - Number(b.order) : a.top - b.top);
    return all;
  }

  const dockLine = .48;
  const host = document.createElement('div');
  host.setAttribute(sideRoot ? 'data-refined-chatgpt-side-outline' : 'data-refined-chatgpt-outline', '');
  host.dir = 'ltr';
  const root = host.attachShadow({mode:'closed'});
  function element(tag, parent, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  element('style', root).textContent = `
    :host{all:initial;position:fixed;--edge:18px;right:calc(var(--offset) + var(--edge));top:${dockLine * 100}%;transform:translateY(-50%);z-index:50;
      user-select:none;direction:ltr;color-scheme:light dark;
      font-family:${sites.adapter?.uiFont || 'inherit'};font-size:.8125rem;line-height:1.5;
      --bg:light-dark(#fff,#242424);--ink:light-dark(#1a1b1e,#f4f4f4);--muted:light-dark(#66686c,#b6b6b8);
      --line:light-dark(#e7e7e8,#424242);--hover:light-dark(#f6f6f7,#303030);
      --active:light-dark(#ededee,#3c3c3c);--pressed:light-dark(#e5e5e6,#464646);
      --ring:light-dark(#606166,#bebec0);--target:32px}
    :host-context(html.dark){color-scheme:dark}
    :host-context(html.light){color-scheme:light}
    :host-context(html[data-refined-chatgpt-theme]){color-scheme:var(--refined-chatgpt-scheme)}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    .dock,.panel{display:flex;flex-direction:column;color:var(--ink)}
    button,input{font:inherit;border:0;color:inherit;background:none;padding:0}
    button{display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:999px;
      min-height:var(--target);min-width:var(--target);gap:6px;touch-action:manipulation}
    .dock button,header button,footer button{background:var(--bg);border:1px solid var(--line);
      box-shadow:0 1px 2px #00000006}
    button:enabled:hover{background:var(--hover);color:var(--ink)}
    button:enabled:active{background:var(--pressed)}
    button:disabled{color:color-mix(in srgb,var(--ink) 25%,transparent);cursor:default}
    button:focus-visible{outline:2px solid var(--ring);outline-offset:-2px}
    @media(prefers-reduced-motion:no-preference){
      button,.search{transition:background-color .14s,border-color .14s,box-shadow .14s}
    }
    svg{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .dock{align-items:center;gap:6px}
    .dock button{width:36px;box-shadow:0 1px 3px #00000006,0 4px 14px #0000000a}
    .dock button:not(.open){aspect-ratio:1}
    .open{flex-direction:column;gap:3px;padding:10px 2px;container-type:inline-size}
    .dock button[aria-expanded=true],.pin[aria-pressed=true]{background:var(--active);border-color:var(--line)}
    .excerpts{position:relative}
    .excerpts span{position:absolute;right:-5px;top:-4px;width:17px;height:17px;border-radius:50%;
      display:flex;align-items:center;justify-content:center;color:var(--bg);background:var(--ink);
      font-size:min(11px,calc(20px / var(--chars,1)));font-weight:600;font-variant-numeric:tabular-nums;
      line-height:1;white-space:nowrap;letter-spacing:normal}
    .open svg{height:20px;width:20px}
    .progress,.number,.count{font-size:12px;font-variant-numeric:tabular-nums;font-weight:500}
    /* 按按钮内宽和字符数分配字号，固定行高避免跨位数时整列按钮移动。 */
    .progress{font-size:min(var(--progress-size,12px),calc(160cqi / var(--chars,3)));
      line-height:18px;white-space:nowrap;letter-spacing:normal}
    .panel{position:relative;--outline-width:initial;width:var(--outline-width,324px);max-width:calc(var(--pane) - var(--edge) - 16px);
      max-height:min(620px,76dvh);border-radius:24px;
      background:var(--bg);border:1px solid var(--line);box-shadow:0 2px 6px #00000005,0 12px 36px #00000012;
      container-type:inline-size}
    /* 只改变底色。浅色和深色模式都保留原文的锐度，菜单和控件仍用实色。 */
    .panel[data-translucent]{background-color:color-mix(in srgb,var(--bg) var(--panel-fill),transparent)}
    .panel[data-translucent] :is(.list,.excerpts-list){
      --hover:light-dark(#1018290a,#ffffff0e);--active:light-dark(#10182914,#ffffff1c)}
    .panel[data-translucent] :is(strong,.item,.chapter-title,.quote,.note-preview,.empty,.library,.excerpt-filters){
      text-shadow:0 0 2px var(--bg),0 0 3px var(--bg)}
    .panel[data-translucent] .ink-tools{background:var(--bg)}
    /* 悬停时保留入口，防止点击原位置时误选刚出现的提问。 */
    .dock:not([hidden]) + .panel{position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);
      width:var(--outline-width,292px);max-width:calc(var(--pane) - 100% - var(--edge) - 24px)}
    .dock:has(+ .panel:not([hidden]))::before{content:"";position:absolute;right:100%;top:0;height:100%;width:8px}
    /* 窄栏把入口放在原生刻度上端，避免向正文中央挪。预览仍在刻度左边。 */
    :host([data-above-rail]:not([data-panel-only])){
      top:calc(${dockLine * 100}% - var(--rise));transform:translateY(-100%);
      right:calc(var(--offset) + var(--edge) - var(--shift))}
    :host([data-above-rail]) .dock:not([hidden]) + .panel{
      top:calc(100% + var(--rise));right:calc(100% + 8px + var(--shift))}
    :host([data-above-rail]) .dock:has(+ .panel:not([hidden]))::before{width:calc(8px + var(--shift))}
    .resize{position:absolute;inset:20px auto 20px -7px;width:12px;cursor:ew-resize;touch-action:none;
      display:grid;place-items:center;outline:none;z-index:1}
    .resize::before{content:"";height:min(48px,80%);width:4px;border-radius:4px;background:var(--ring);opacity:0}
    .resize:is(:hover,:focus-visible,[data-dragging])::before{opacity:1}
    .resize[data-dragging]::before{background:var(--ink)}
    header,footer,.search{display:flex;align-items:center;flex:none}
    header{position:relative;gap:5px;padding:12px 12px 10px 18px}
    strong{font-size:.875rem;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .count{margin:0 auto 0 2px;color:var(--muted);background:var(--hover);padding:0 6px;
      min-width:21px;line-height:21px;text-align:center;border-radius:999px}
    .number,.empty,.cache[data-state=off] .cache-icon{color:var(--muted)}
    .settings[aria-expanded=true]{background:var(--active)}
    .preview-setting{display:flex;align-items:center;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;
      border-top:1px solid var(--line);padding:8px 9px;font-weight:600}
    .transparency-setting{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 6px;
      border-top:1px solid var(--line);padding:7px 9px 5px;font-weight:600;overflow-wrap:anywhere}
    .transparency-value{min-width:calc(3ch + 1em);text-align:end;font-size:12px;font-weight:500;
      font-variant-numeric:tabular-nums;color:var(--muted)}
    .panel-transparency{grid-column:1/-1;min-width:0;width:100%;height:22px;margin:0;cursor:pointer;
      accent-color:light-dark(#178353,#7bddaa)}
    .panel-transparency:focus-visible{outline:2px solid var(--ring);outline-offset:1px;border-radius:6px}
    .excerpt-limit,.excerpt-order{font:inherit;font-size:12px;font-weight:500;color:inherit;background:var(--hover);
      border:1px solid var(--line);border-radius:999px;padding:4px 8px;cursor:pointer}
    .excerpt-limit:focus-visible,.excerpt-order:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
    .cache{border-top:1px solid var(--line);padding-top:5px}
    .cache-icon{position:relative;display:grid;place-items:center;flex:none;width:20px;height:20px}
    .cache[data-state=off] .cache-icon::after{content:"";position:absolute;width:21px;height:1.5px;
      transform:rotate(45deg);background:currentColor;box-shadow:0 0 0 1.5px var(--bg);border-radius:2px}
    .cache-badge{position:absolute;bottom:-2px;right:-3px;display:grid;place-items:center;width:11px;height:11px;
      border-radius:50%;color:white;background:light-dark(#178353,#16704b);box-shadow:0 0 0 1.5px var(--bg)}
    .cache-badge svg{width:11px;height:11px;stroke-width:3}
    .cache.failed .cache-status{color:light-dark(#ad4000,#ffae7a);padding-top:6px}
    .settings-menu{position:absolute;z-index:2;top:calc(100% - 4px);right:8px;width:min(248px,100% - 16px);
      max-height:calc(52dvh - 36px);overflow:auto;overscroll-behavior:contain;padding:6px;background:var(--bg);
      border:1px solid var(--line);border-radius:18px;box-shadow:0 2px 6px #00000009,0 8px 26px #00000016}
    .settings-menu button{border:0;box-shadow:none;background:none}
    .cache button{padding:5px 9px;border-radius:12px;text-align:start}
    .cache-switch{width:100%;font-weight:600;gap:8px}
    .cache-switch .cache-track{margin-left:auto}
    .cache-track{flex:none;width:30px;border-radius:20px;padding:2px;background:var(--muted)}
    .cache-track::before{content:"";display:block;width:14px;height:14px;border-radius:50%;background:white}
    .cache-switch[aria-checked=true] .cache-track{background:light-dark(#178353,#168653)}
    .cache-switch[aria-checked=true] .cache-track::before{margin-left:auto}
    .cache-status{padding:0 9px 6px;font-size:12px;color:var(--muted)}
    .cache-actions{border-top:1px solid var(--line);padding-top:5px;display:flex;align-items:center;flex-wrap:wrap}
    .cache-actions button{flex:auto}
    .cache-clear,.cache-confirm{color:light-dark(#b32626,#ff9d95)}
    .cache-clear{justify-content:flex-start}
    .cache-actions :is(.cache-clear,.cache-confirm):enabled:hover{color:light-dark(#a31818,#ffb1aa);
      background:light-dark(#fff1f0,#482d2c)}
    .search{margin:0 12px 9px;gap:9px;border-radius:999px;background:var(--hover);padding:0 4px 0 13px;
      border:1px solid var(--line);box-shadow:0 2px 5px #00000003}
    .search:focus-within{border-color:var(--ring);box-shadow:0 0 0 2px var(--active)}
    .search label{display:flex;align-items:center;flex:1;min-width:0;gap:9px}
    .search label:has(+ .clear:not([hidden]))::after{content:"";height:16px;border-right:1px solid var(--line)}
    .jump-title{font-weight:600;margin:6px 9px 8px}
    .jump-options{margin:0 6px}
    .jump-hint{font-size:12px;color:var(--muted);margin:7px 9px 9px}
    .search input{outline:none;color:var(--ink);width:100%;min-width:0;height:39px;font-size:13px;text-overflow:ellipsis}
    input::-webkit-search-cancel-button{display:none}
    input::placeholder{color:var(--muted)}
    .clear:enabled:hover{background:var(--active)}
    .show-excerpts .search{gap:4px}
    .filter-toggle{position:relative;min-width:30px;min-height:30px;flex:none}
    .filter-toggle:enabled:hover,.filter-toggle[aria-expanded=true]{background:var(--active)}
    .filter-toggle[data-active]::after{content:"";position:absolute;right:2px;top:2px;width:7px;height:7px;
      border-radius:50%;background:light-dark(#177448,#7bddaa);box-shadow:0 0 0 1.5px var(--hover)}
    .excerpt-filters{margin:0 10px 6px;padding:0 2px 5px;border-bottom:1px solid var(--line);
      flex:none;font-size:12px;max-height:35dvh;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
    .sort-row,.filter-palette,.filter-palette>div{display:flex;align-items:center}
    .sort-row{gap:6px;margin-bottom:4px;color:var(--muted)}
    .excerpt-order{flex:1;min-width:0;color:var(--ink);padding:4px 6px;text-overflow:ellipsis}
    .reset-filters{min-height:28px;padding:0 6px;font-weight:500}
    .reset-filters svg{display:none}
    .filter-palette{justify-content:center;flex-wrap:wrap;gap:4px 10px;--accent:light-dark(#9faac0,#c3cee1)}
    .filter-line{gap:2px}
    .filter-palette button{min-width:0;min-height:0;width:clamp(24px,9cqw,32px);aspect-ratio:1}
    .filter-color button::before{content:"";width:62%;aspect-ratio:1;border-radius:50%;background:var(--dot)}
    .filter-color [aria-pressed=true]::before{box-shadow:0 0 0 1.5px var(--bg),0 0 0 3px var(--ink)}
    .filter-line button[aria-pressed=true]{background:var(--active);box-shadow:inset 0 0 0 1px var(--ring)}
    .filter-line svg{width:18px;height:18px}
    .list{padding:0 8px;flex:auto;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scroll-padding-block:4px}
    .item{width:100%;min-height:max(36px,var(--target));gap:9px;justify-content:start;padding:8px 12px;
      align-items:baseline;text-align:start;margin:2px 0;border-radius:18px}
    .number{min-width:2ch;text-align:right;flex:none}
    .label{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
    mark{color:inherit;background:light-dark(#ffeaad,#735717);border-radius:3px}
    .item[aria-current],.item[aria-current]:hover{background:var(--active);font-weight:550}
    .item[aria-current] .number{color:inherit;font-weight:700}
    .empty{text-align:center;font-size:13px;margin:auto}
    .views,.jump-options{display:flex;padding:3px;border-radius:999px;background:var(--hover);flex:none}
    .views{margin:0 12px 9px}
    :is(.views,.jump-options) button{flex:1;min-width:0;min-height:28px;color:var(--muted);font-size:12px;font-weight:500}
    :is(.views,.jump-options) button[aria-pressed=true]{color:var(--ink);background:var(--bg);box-shadow:0 1px 4px #0001}
    .excerpts-list{padding:0 9px 8px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;flex:auto}
    .library{border-top:1px solid var(--line);border-radius:0 0 23px 23px;font-size:13px;
      font-weight:550;padding:11px 8px;flex:none}
    .chapter+.chapter{border-top:1px solid var(--line);padding-top:5px;margin-top:4px}
    .chapter-title{width:100%;border-radius:12px;text-align:start;justify-content:start;align-items:start;
      padding:5px;gap:6px;font-weight:600;line-height:1.45}
    .chapter-title .number{display:block;padding:1px 6px;line-height:18px;border-radius:8px;
      font-size:11px;flex:none;color:var(--muted);background:var(--active)}
    .chapter-title:disabled{color:var(--muted);font-weight:400}
    .excerpt{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:start;gap:2px;
      padding-block:1px;padding-inline-start:clamp(6px,3.5cqw,16px)}
    .quote{display:block;min-width:0;text-align:start;border-radius:10px;padding:5px 3px;
      white-space:pre-wrap;text-wrap:pretty;overflow-wrap:anywhere;line-height:1.65}
    .quote.truncated{white-space:normal}
    .quote .thought{display:inline-block;margin-inline-end:6px;padding:1px 5px;
      border-radius:5px;background:var(--hover);color:var(--muted);font:500 11px/1.5 system-ui}
    .quote.figure{grid-column:1/3;line-height:1.55;padding:6px}
    .figure img{display:block;width:100%;max-height:130px;object-fit:contain;margin-bottom:6px;
      border:1px solid var(--line);border-radius:9px;background:var(--hover)}
    .figure.formula img{height:54px;padding:6px;object-fit:scale-down;background:white}
    .figure svg{display:inline-block;vertical-align:middle;margin-inline-end:6px;color:var(--muted)}
    .figure.code{white-space:pre-wrap;font:12px/1.6 ui-monospace,monospace;tab-size:2}
    .table-preview{display:table;table-layout:fixed;width:100%;margin-top:6px;overflow:hidden;
      border:1px solid var(--line);border-radius:8px;font-size:.92em}
    .table-preview>span{display:table-row}
    .table-preview>span:first-child{font-weight:600;background:var(--hover)}
    .table-preview>span>span{display:table-cell;text-align:start;white-space:nowrap;padding:4px 6px;
      overflow:hidden;text-overflow:ellipsis}
    .table-preview>span+span>span{border-top:1px solid var(--line)}
    .table-preview>span>span+span{border-inline-start:1px solid var(--line)}
    .table-preview>span>span:has(mark){white-space:normal}
    .quote-full .table-preview{table-layout:auto}
    .quote-full .table-preview>span>span{white-space:normal;min-width:70px}
    .quote-full{position:fixed;inset:auto;margin:0;width:min(400px,100% - 24px);max-height:min(440px,60dvh);
      padding:13px 16px;border:1px solid var(--line);border-radius:18px;background:var(--bg);color:var(--ink);
      box-shadow:0 2px 6px #00000008,0 10px 32px #0002;white-space:pre-wrap;overflow-wrap:anywhere;
      overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;line-height:1.7;text-align:start}
    .quote span{text-underline-offset:3px;text-decoration-skip-ink:none}
    .quote mark{box-shadow:inset 0 0 0 1px #b88b274a}
    .excerpt-actions{display:grid;gap:2px;margin-top:2px}
    .write-note{position:relative}
    .write-note:is(:hover,:focus-visible)::after{content:attr(aria-label);position:absolute;right:calc(100% + 4px);
      top:50%;transform:translateY(-50%);pointer-events:none;white-space:nowrap;font-size:12px;
      padding:4px 8px;border-radius:7px;background:var(--ink);color:var(--bg)}
    .note-preview{grid-column:1/-1;justify-content:start;min-width:0;justify-self:start;
      max-width:100%;padding:4px 7px;border-radius:9px;font-size:12px;text-align:start;
      background:var(--hover);margin:1px 0 5px}
    .note-preview span{overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;
      -webkit-box-orient:vertical;overflow:hidden;white-space:pre-line;line-height:1.55}
    .ink-edit,.excerpt-actions button{color:var(--muted);min-width:30px}
    .ink-edit{margin-top:2px}
    .ink-edit svg{width:18px;height:18px}
    .ink-edit[aria-expanded=true]{background:var(--active);color:var(--ink)}
    .excerpt .ink-tools{grid-column:1/-1;margin:2px 0 5px;--size:clamp(24px,8.6cqw,26px)}
    ${ink.css}
    @container (max-width:340px){
      .show-excerpts header{padding:8px 9px 7px 14px}
      .show-excerpts .views,.show-excerpts .search{margin:0 9px 6px}
      .show-excerpts .search{padding-inline:10px 2px}
      .show-excerpts .search label{gap:6px}
      .show-excerpts .search input{height:33px}
      .show-excerpts .clear{min-width:26px}
      .library{padding-block:8px}
      /* 为非悬浮滚动条留出宽度，保持窄栏摘记正文的可读空间。 */
      .excerpts-list{padding:0 4px 5px}
      .chapter+.chapter{padding-top:3px;margin-top:3px}
      .chapter-title{padding:4px;gap:5px;min-height:28px}
      .chapter-title .number{padding:0 4px;border-radius:6px}
      .excerpt{gap:0;padding-inline-start:6px}
      .quote,.quote.figure{padding:3px 2px;line-height:1.52}
      .ink-edit,.excerpt-actions{margin-top:0}
      .excerpt-actions{gap:1px}
      .ink-edit,.excerpt-actions button{min-width:25px;min-height:25px}
      .note-preview{padding:3px 6px;margin:1px 0 3px;min-height:25px}
      .note-preview span{line-height:1.45}
    }
    @container (max-width:245px){
      .chapter-title{padding-inline:2px;gap:4px}
      .chapter-title .label{-webkit-line-clamp:1}
      .excerpt{padding-inline-start:3px}
      .ink-edit,.excerpt-actions button{min-width:24px}
      .excerpt-filters{margin-inline:6px}
      .filter-palette{flex-direction:column}
      .filter-palette button{width:clamp(24px,16cqw,32px)}
      .sort-row>svg,.reset-filters span{display:none}
      .sort-row{gap:3px}
      .excerpt-order{padding-inline:4px}
      .reset-filters{min-width:26px;padding:0}
      .reset-filters svg{display:block;width:15px}
    }
    @container (max-width:205px){
      .transparency-setting{padding-inline:5px;font-size:12px}
      .show-excerpts header{padding-inline:8px}
      .show-excerpts header>button{min-width:27px;min-height:27px}
      .show-excerpts .search label svg{display:none}
      .excerpt .ink-tools{padding-inline:1px}
    }
    .remove svg{width:15px;height:15px}
    .remove.confirm{background:light-dark(#fff0eb,#542722);color:light-dark(#b43018,#ffc2ae)}
    .remove.confirm:enabled:hover{background:light-dark(#ffe5dc,#69362d)}
    footer{margin-top:8px;border-top:1px solid var(--line);padding:10px 10px 12px;gap:5px;justify-content:space-evenly}
    footer button{font-size:12px;font-weight:500;flex:1 0 auto;padding:0 5px;gap:4px;white-space:nowrap}
    footer button svg{width:15px;height:15px}
    footer .scan{background:var(--hover)}
    footer .scan:enabled:hover,.settings[aria-expanded=true]:enabled:hover{background:var(--active)}
    /* 三个按钮一起切换，保留图标和完整的无障碍名称。 */
    @container (max-width:356px){
      :host([lang=en]) footer button{flex:none;padding:0}
      :host([lang=en]) footer span{display:none}
    }
    @container (max-width:280px){
      footer button{flex:none;padding:0}
      footer span{display:none}
    }
    @container (max-width:246px){
      header{flex-wrap:wrap;padding:10px;gap:4px}
      strong{flex-basis:100%;padding:0 4px}
      .search{margin-inline:8px;gap:4px;padding-left:9px}
      .search label{gap:5px}
      .item{gap:6px;padding-inline:8px}
    }
    [role=status]:not([hidden]){font-size:12px;color:var(--muted);text-align:center;padding:8px}
    @media(pointer:coarse){:host{--target:44px}.search input{min-height:44px;font-size:16px}.panel-transparency{height:32px}}
    @media(max-width:760px),(max-height:420px){
      :host{--edge:8px}.pin[aria-pressed=false]{display:none}
      :host([data-refined-chatgpt-outline]) :is(.dock button:not(.open,.excerpts),.progress){display:none}
      :host([data-refined-chatgpt-outline]) .open{padding:0;aspect-ratio:1}
      .panel{max-height:90dvh}
    }
    :host([data-compact]){--edge:3px}
    :host([data-gemini][data-compact]){--edge:8px}
    :host([data-gemini]) .dock{translate:0 var(--dock-shift,0px)}
    :host([data-compact]) .progress{display:none}
    :host([data-compact]) .dock button{min-width:0;width:24px;padding:0}
    @media(pointer:fine){:host([data-compact]) .dock button:not(.open){min-height:24px}}
    :host([data-compact]) .open svg{width:16px}
    :host([data-compact]) .excerpts span{right:0}
    :host([data-refined-chatgpt-side-outline]){--edge:5px}
    :host([data-refined-chatgpt-side-outline]) .panel{max-height:min(620px,var(--panel-height))}
    :host([data-refined-chatgpt-side-outline]) .excerpts span{right:-3px}
    :host([data-refined-chatgpt-side-outline][data-compact]) .dock button{width:26px;min-height:26px}
    :host([data-refined-chatgpt-side-outline][data-compact]) .dock .open{padding:6px 1px}
    :host([data-refined-chatgpt-side-outline][data-compact]) .progress{display:block;--progress-size:10px;line-height:15px}
    @media print{:host{display:none}}
  `;

  const paths = {
    writeNote:notes.pen,
    filter:'M3 5h18M6 12h12M9 19h6',
    sort:'M8 20V4L4 8m4-4 4 4M16 4v16l-4-4m4 4 4-4',
    resetFilters:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
    library:'M4 5v14m4-14v14m4-14v14m3-13 5 12',
    ...ink.blockIcons,
    excerpts:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4zM9 8h6M9 11h4',
    remove:'M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6',
    confirm:'m5 12 4 4L19 6',
    outline:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
    answerOutline:'M4 5.5h.6M4 12h.6M4 18.5h.6M9 5.5h11M9 12h11M9 18.5h11',
    collapseAnswer:'m11 6-6 6 6 6m8-12-6 6 6 6',
    previousPrompt:'m6 15 6-6 6 6', nextPrompt:'m6 9 6 6 6-6',
    firstPrompt:'M5 4h14M12 20V8m-6 6 6-6 6 6', latest:'M5 20h14M12 4v12m-6-6 6 6 6-6',
    scan:'M8 4H5a1 1 0 0 0-1 1v3m12-4h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3m8 0h3a1 1 0 0 0 1-1v-3M3 12h18',
    stopScan:'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
    pinOutline:'M8 4h8m-7 0v6l-4 4v1h14v-1l-4-4V4m-3 11v6',
    cache:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
    settings:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    closeOutline:'M6 6l12 12M6 18 18 6',
    searchPrompts:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6'
  };
  function icon(parent, name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    parent.append(svg);
  }
  function button(parent, cls, action, name) {
    const el = element('button', parent, cls);
    el.type = 'button';
    if (name) icon(el, name);
    if (!el.closest('.settings,.settings-menu')) el.addEventListener('mousedown', e => e.preventDefault());
    el.addEventListener('click', e => {
      e.stopPropagation();
      if (e.isTrusted) action();
    });
    return el;
  }

  const dock = element('div', root, 'dock');
  const prev = button(dock, 'prev', () => jump(current - 1), 'previousPrompt');
  const open = button(dock, 'open', () => expand(true), 'outline');
  const progress = element('span', open, 'progress');
  const saved = button(dock, 'excerpts', () => expand(true,true,true), 'excerpts');
  const badge = element('span', saved);
  saved.hidden = true;
  const next = button(dock, 'next', () => jump(current + 1), 'nextPrompt');
  const panel = element('nav', root, 'panel');
  panel.id = 'outline';
  open.setAttribute('aria-controls', panel.id);
  saved.setAttribute('aria-controls', panel.id);
  const grip = element('div', panel, 'resize');
  grip.tabIndex = 0;
  grip.setAttribute('role','separator');
  grip.setAttribute('aria-orientation','vertical');
  grip.setAttribute('aria-controls',panel.id);
  const header = element('header', panel);
  const title = element('strong', header);
  title.dir = 'auto';
  const count = element('span', header, 'count');
  const settingsButton = button(header, 'settings', toggleSettings, 'settings');
  const settingsMenu = element('div', header, 'settings-menu');
  settingsMenu.hidden = true;
  settingsMenu.id = 'settings-menu';
  settingsMenu.setAttribute('role', 'dialog');
  settingsButton.setAttribute('aria-haspopup', 'dialog');
  settingsButton.setAttribute('aria-controls', settingsMenu.id);
  settingsButton.setAttribute('aria-expanded', 'false');

  const jumpTitle = element('div', settingsMenu, 'jump-title');
  const jumpOptions = element('div', settingsMenu, 'jump-options');
  const fast = button(jumpOptions, 'jump-fast', () => saveJumpMode('fast'));
  const smooth = button(jumpOptions, 'jump-smooth', () => saveJumpMode('smooth'));
  const jumpHint = element('div', settingsMenu, 'jump-hint');

  const previewSetting = element('label', settingsMenu, 'preview-setting');
  const previewLabel = element('span', previewSetting);
  const limitSelect = element('select', previewSetting, 'excerpt-limit');
  const previewLimits = [30,60,100,200,0];
  const defaultLimit = 60;
  for (const limit of previewLimits) element('option',limitSelect).value = limit;
  limitSelect.value = defaultLimit;

  const transparencySetting = element('label',settingsMenu,'transparency-setting');
  const transparencyLabel = element('span',transparencySetting);
  const transparencyValue = element('span',transparencySetting,'transparency-value','0%');
  transparencyValue.setAttribute('aria-hidden','true');
  const slider = element('input',transparencySetting,'panel-transparency');
  slider.type = 'range';
  slider.min = 0;
  slider.max = 100;
  slider.value = 0;
  slider.setAttribute('aria-valuetext','0%');

  const cacheSection = element('div', settingsMenu, 'cache');
  const cacheSwitch = button(cacheSection, 'cache-switch', () => changeCache(cache.disabled ? 'enable' : 'pause'));
  cacheSwitch.setAttribute('role', 'switch');
  const cacheIcon = element('span', cacheSwitch, 'cache-icon');
  cacheIcon.setAttribute('aria-hidden', 'true');
  icon(cacheIcon, 'cache');
  const cacheBadge = element('span', cacheIcon, 'cache-badge');
  icon(cacheBadge, 'confirm');
  const cacheLabel = element('span', cacheSwitch);
  element('span', cacheSwitch, 'cache-track');
  const cacheStatus = element('div', cacheSection, 'cache-status');
  cacheStatus.setAttribute('aria-live', 'polite');
  const cacheActions = element('div', cacheSection, 'cache-actions');
  const cacheRetry = button(cacheActions, 'cache-retry', () => changeCache('retry'));
  const cacheClear = button(cacheActions, 'cache-clear', () => confirmClear(true), 'remove');
  const cacheClearLabel = element('span', cacheClear);
  const cacheCancel = button(cacheActions, 'cache-cancel', () => confirmClear(false));
  const cacheConfirm = button(cacheActions, 'cache-confirm', () => changeCache('clear'));
  cacheCancel.hidden = cacheConfirm.hidden = true;
  const pin = button(header, 'pin', () => setPinned(!pinned), 'pinOutline');
  const close = button(header, 'close', () => expand(false), 'closeOutline');
  const views = element('div', panel, 'views');
  views.hidden = true;
  const promptView = button(views, 'prompts-tab', () => changeView(false));
  const excerptView = button(views, 'excerpts-tab', () => changeView(true));
  const search = element('div', panel, 'search');
  const field = element('label', search);
  icon(field, 'searchPrompts');
  const input = element('input', field);
  input.type = 'search';
  input.autocomplete = 'off';
  input.spellcheck = false;
  const clear = button(search, 'clear', () => {
    input.value = '';
    filter();
    input.focus({preventScroll:true});
  }, 'closeOutline');
  const filterToggle = button(search,'filter-toggle',() => showFilters(filters.hidden),'filter');
  filterToggle.hidden = true;
  const filters = element('div',panel,'excerpt-filters');
  filters.id = 'excerpt-filters';
  filters.hidden = true;
  filterToggle.setAttribute('aria-controls',filters.id);
  filterToggle.setAttribute('aria-expanded','false');
  const sortRow = element('div',filters,'sort-row');
  icon(sortRow,'sort');
  const order = element('select',sortRow,'excerpt-order');
  for (const key of ['recentChapters','chapterOrder','newestNotes','oldestNotes']) {
    element('option',order).value = key;
  }
  order.addEventListener('change',applyFilters);
  const resetFilters = button(sortRow,'reset-filters',() => {
    clearFilters();
    applyFilters();
  },'resetFilters');
  const resetCaption = element('span',resetFilters);
  const palette = element('div',filters,'filter-palette');
  const colors = new Set(), lines = new Set();
  const colorGroup = filterGroup('color',colors,Object.keys(ink.colors));
  const lineGroup = filterGroup('line',lines,ink.lines);
  function filterGroup(key,selected,options) {
    const group = element('div',palette,'filter-'+key);
    group.setAttribute('role','group');
    for (const option of options) {
      const toggle = button(group,'',() => {
        if (selected.has(option)) selected.delete(option);
        else selected.add(option);
        applyFilters();
      });
      toggle.dataset.filter = option;
      if (key === 'line') ink.sample(toggle,option);
      else toggle.style.setProperty('--dot',ink.colors[option]);
    }
    return group;
  }
  const list = element('div', panel, 'list');
  const excerptsList = element('div', panel, 'excerpts-list');
  excerptsList.hidden = true;
  const empty = element('div', panel, 'empty');
  empty.setAttribute('role','status');
  const note = element('div', panel);
  note.setAttribute('role','status');
  note.hidden = true;
  const footer = element('footer', panel);
  const first = button(footer, 'first', () => jump(0));
  const scan = button(footer, 'scan', () => scanning ? stopScan(true) : scanChat());
  const latest = button(footer, 'latest', () => jump(items.length - 1, true));
  const libraryButton = button(panel,'library',async () => {
    if (await library.open()) return;
    note.textContent = t('libraryUnavailable');
    note.hidden = false;
  },'library');
  libraryButton.hidden = true;
  const libraryCaption = element('span',libraryButton);
  let items = [], mounted = [], current = -1, pinned = false, frame = 0, page = sites.session();
  let cache, cacheKey;
  let entries = [], viewingExcerpts = false;

  function showFilters(show) {
    filters.hidden = !show;
    filterToggle.setAttribute('aria-expanded',String(show));
    // 少量结果时先解除搜索锁定的高度，给展开的控件留出空间。
    if (show && panel.style.height && excerptsList.clientHeight < 80) panel.style.height = '';
    hideFullQuote();
  }
  function clearFilters() {
    colors.clear();
    lines.clear();
    order.selectedIndex = 0;
  }
  function updateFilters() {
    const selected = [...colors,...lines];
    const active = selected.length > 0 || order.selectedIndex !== 0;
    filterToggle.toggleAttribute('data-active',active);
    resetFilters.disabled = !active;
    const label = [t('excerptFilters'),t(order.value),...selected.map(key => t(key))].join(' · ');
    filterToggle.title = label;
    filterToggle.setAttribute('aria-label',label);
    for (const toggle of palette.querySelectorAll('button')) {
      toggle.setAttribute('aria-pressed',String(selected.includes(toggle.dataset.filter)));
    }
  }
  function applyFilters() {
    updateFilters();
    excerptsList.scrollTop = 0;
    filter();
  }

  // 预览和展开共用一个偏好。缩放时仅约束显示宽度，不改写用户选定的值。
  const {storage,expired} = globalThis.RefinedChatGPTContext;
  const minWidth = 168, maxWidth = 640;
  let preferredWidth, drag;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let jumpMode;
  function updateJumpMode() {
    const animated = jumpMode === 'smooth';
    fast.setAttribute('aria-pressed', String(!animated));
    smooth.setAttribute('aria-pressed', String(animated));
    jumpHint.textContent = t(reducedMotion.matches ? 'jumpReduced' : 'jumpHint');
  }
  reducedMotion.addEventListener('change', updateJumpMode,{signal});
  async function saveSetting(data,keepOpen = false) {
    if (!keepOpen) {
      closeSettings();
      settingsButton.focus({preventScroll:true});
    }
    if (!storage) return;
    try {
      await storage.set(data);
    } catch {
      note.textContent = t('settingNotSaved');
      note.hidden = false;
    }
  }
  function saveJumpMode(mode) {
    jumpMode = mode;
    updateJumpMode();
    saveSetting({outlineJumpMode:mode});
  }
  let excerptLimit;
  function receiveLimit(value) {
    const limit = previewLimits.includes(value) ? value : defaultLimit;
    if (limit === excerptLimit) return;
    excerptLimit = limit;
    limitSelect.value = limit;
    if (viewingExcerpts && !panel.hidden) filter();
  }
  limitSelect.addEventListener('change', () => {
    receiveLimit(Number(limitSelect.value));
    saveSetting({excerptPreviewLimit:excerptLimit});
  });
  let transparency;
  function receiveTransparency(value) {
    transparency = Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0;
    slider.value = transparency;
    transparencyValue.textContent = transparency + '%';
    slider.setAttribute('aria-valuetext',transparencyValue.textContent);
    panel.style.setProperty('--panel-fill',(100 - transparency) + '%');
    panel.toggleAttribute('data-translucent',transparency > 0);
  }
  // 拖动时只预览，松手或键盘调节后保存，不打断下一次微调。
  slider.addEventListener('input',() => receiveTransparency(slider.valueAsNumber));
  slider.addEventListener('change',() => saveSetting({outlineTransparency:slider.valueAsNumber},true));
  function displayWidth(width) {
    if (width) panel.style.setProperty('--outline-width', width + 'px');
    else panel.style.removeProperty('--outline-width');
  }
  function receiveWidth(width) {
    preferredWidth = Number.isInteger(width) && width >= minWidth && width <= maxWidth ? width : null;
    if (!drag) displayWidth(preferredWidth);
  }
  if (storage) {
    const onPreference = (changes, area) => {
      if (area === 'local' && changes.excerptPreviewLimit) receiveLimit(changes.excerptPreviewLimit.newValue);
      if (area === 'local' && changes.outlineWidth) receiveWidth(changes.outlineWidth.newValue);
      if (area === 'local' && changes.outlineTransparency && !slider.matches(':active')) {
        receiveTransparency(changes.outlineTransparency.newValue);
      }
      if (area === 'local' && changes.outlineJumpMode) {
        jumpMode = changes.outlineJumpMode.newValue || 'fast';
        updateJumpMode();
      }
    };
    signal.addEventListener('abort',storage.watch(onPreference));
    storage.get('excerptPreviewLimit').then(excerptPreviewLimit => {
      if (excerptLimit === undefined) receiveLimit(excerptPreviewLimit);
    }).catch(() => {});
    storage.get('outlineWidth').then(outlineWidth => {
      if (preferredWidth === undefined) receiveWidth(outlineWidth);
    }).catch(() => {});
    storage.get('outlineTransparency').then(value => {
      if (transparency === undefined) receiveTransparency(value);
    }).catch(() => {});
    storage.get('outlineJumpMode').then(outlineJumpMode => {
      if (jumpMode === undefined) {
        jumpMode = outlineJumpMode || 'fast';
        updateJumpMode();
      }
    }).catch(() => {});
  }
  async function saveWidth(width) {
    receiveWidth(width);
    if (!storage) return;
    try {
      await storage.set({outlineWidth:width});
    } catch {
      note.textContent = t('widthNotSaved');
      note.hidden = false;
    }
  }
  // 拖动分隔线只改变滚动区的尺寸，不一定触发 window.resize。
  // 缩窄时仅限制本次显示宽度，不改动用户保存的宽度或固定状态。
  let pane;
  const paneResize = new ResizeObserver(() => placeDock());
  const edges = messages.geminiEdges;
  const panels = new Set();
  if (edges) host.setAttribute('data-gemini','');
  // 窄栏内原生表格、代码区或按钮可能恰在入口下方。仅在停滚或布局变化后移开，
  // 操作中不挪动按钮，展开的面板仍以对话区为准。
  function clearDock() {
    if (!edges || !pane || !panel.hidden || host.matches(':hover,:focus-within')) return;
    let shift=0;
    if (pane.compact && pane.width>=180) {
      const x=pane.right-22, half=dock.offsetHeight/2;
      for (const delta of [0,60,-60,120,-120,180,-180]) {
        const y=pane.y+delta;
        if (y-half<pane.top || y+half>pane.bottom) continue;
        if ([y-half,y,y+half].every(py=>!document.elementsFromPoint(x,py).some(el=>
            el!==host && el.closest('table,code-block,button,a,[role="button"],message-actions,[data-refined-chatgpt-copy]')))) {
          shift=delta;
          break;
        }
      }
    }
    host.style.setProperty('--dock-shift',shift+'px');
  }
  function updateEdges() {
    if (!edges) return;
    const active=new Set(document.querySelectorAll(edges));
    for (const node of panels) if (!active.has(node)) {
      paneResize.unobserve(node);
      panels.delete(node);
    }
    for (const node of active) if (!panels.has(node)) {
      paneResize.observe(node);
      panels.add(node);
    }
  }
  const hasRail=!sideRoot && sites.key==='deepseek';
  let rail, preview, railFrame;
  // 右侧刻度即使只画了几像素，也有更宽的点击、拖动区。只在栏边取样，
  // 不扫描每条消息，不依赖站点构建生成的类名，也不改宿主的层级或事件。
  function reserveRail(bounds) {
    let next, popup;
    const y=innerHeight/2;
    for (const gap of [24,10,40,60]) {
      for (const hit of document.elementsFromPoint(bounds.right-gap,y)) {
        if (hit===host || hit===bounds.region || hit.closest('[data-refined-chatgpt-answer-outline],'+prompt+','+messages.assistant)) continue;
        for (let el=hit;el && el!==document.body && el!==bounds.region;el=el.parentElement) {
          const box=el.getBoundingClientRect();
          if (box.width<6 || box.width>108 || box.height<18 || box.left<bounds.right-132 ||
              !['fixed','absolute','sticky'].includes(getComputedStyle(el).position)) continue;
          next=el;
        }
        if (next) break;
      }
      if (next) break;
    }
    // 悬停后真正展开的是导航的子层，外层命中区宽度可能完全不变。
    if (next) {
      const edge=next.getBoundingClientRect().left;
      for (const el of document.elementsFromPoint(edge-8,y)) {
        if (!next.contains(el)) continue;
        if (!popup || el.getBoundingClientRect().left<popup.getBoundingClientRect().left) popup=el;
      }
    }
    if (rail!==next || preview!==popup) {
      if (rail) paneResize.unobserve(rail);
      if (preview) paneResize.unobserve(preview);
      rail=next;
      preview=popup;
      if (rail) paneResize.observe(rail);
      if (preview) paneResize.observe(preview);
    }
    // 迟到或仅在悬停时出现的刻度预留一条窄带。原生预览收起后恢复可用宽度。
    const box=rail?.getBoundingClientRect();
    const left=preview?.getBoundingClientRect().left ?? box?.left;
    const right=Math.min(bounds.right,document.documentElement.clientWidth-50,left==null ? Infinity : left-5);
    const top=box?.top ?? y-150;
    const above=bounds.width<950 && top-bounds.top>(innerWidth<=760 ? 128 : 220);
    const rise=above ? innerHeight*dockLine-top+12 : 0;
    return {...bounds,right,width:Math.max(0,right-bounds.left),rise,shift:bounds.right-right};
  }
  function scheduleRail() {
    if (!railFrame && scroller) railFrame=requestAnimationFrame(()=>{
      railFrame=0;
      placeDock();
    });
  }
  if (hasRail) {
    for (const type of ['pointerover','pointerout','focusin','focusout','transitionend','scrollend']) {
      document.addEventListener(type,e=>{
        if (type==='scrollend' || rail?.contains(e.target) || (type==='pointerover' && e.clientX>innerWidth-100)) scheduleRail();
      },{signal,capture:true,passive:true});
    }
  }
  function placeDock(node = mounted[0]?.node) {
    let bounds = scroller && viewport(scroller,node);
    if (bounds?.region !== pane?.region) {
      paneResize.disconnect();
      panels.clear();
      rail=preview=null;
      if (bounds) paneResize.observe(bounds.region);
    }
    if (!bounds) {
      pane = null;
      host.style.display = 'none';
      return;
    }
    if (edges) {
      updateEdges();
      if (!pane || pane.left!==bounds.left || pane.right!==bounds.right) answers?.update();
    }
    const viewRight=sites.key==='kimi' || edges ? document.documentElement.clientWidth : innerWidth;
    const compact=sideRoot ? bounds.width < 540 :
      (edges && bounds.width < 540) || (viewRight-bounds.right > 20 && bounds.width < 900);
    if (hasRail) bounds=reserveRail(bounds);
    // 固定定位的右边界不含页面滚动条。不要在收窄面板时重复扣除这段宽度。
    const offset = (hasRail ? document.documentElement.clientWidth : viewRight) - bounds.right;
    // 沿用主栏的视口位置，只有侧聊上下空间不足时才让它避开边界。
    const height = bounds.bottom - bounds.top;
    const center = innerHeight * dockLine;
    const margin = Math.min(104,height / 2);
    const y = sideRoot ? Math.max(bounds.top + margin,Math.min(center,bounds.bottom - margin)) : center;
    if (pane?.region === bounds.region && pane.left === bounds.left && pane.right === bounds.right && pane.offset === offset &&
        pane.top === bounds.top && pane.bottom === bounds.bottom && pane.y === y &&
        pane.rise===bounds.rise && pane.shift===bounds.shift && pane.compact===compact) return;
    pane = {...bounds,offset,y,compact};
    hideFullQuote();
    host.style.setProperty('--offset',offset+'px');
    host.style.setProperty('--pane',bounds.width+'px');
    if (hasRail) {
      host.toggleAttribute('data-above-rail',bounds.rise>0);
      host.style.setProperty('--rise',bounds.rise+'px');
      host.style.setProperty('--shift',bounds.shift+'px');
    }
    if (sideRoot) {
      host.style.top = y === center ? '' : y+'px';
      const room = Math.min(y - bounds.top,bounds.bottom - y) - 8;
      host.style.setProperty('--panel-height',Math.floor(Math.min(height * .88,room * 2)) + 'px');
    }
    host.toggleAttribute('data-compact',compact);
    host.style.display = bounds.width < 180 || (sideRoot && height < 180) ? 'none' : '';
    if (edges) clearDock();
    syncGrip();
  }
  function widthLimit() {
    return Math.min(maxWidth, Math.floor(panel.getBoundingClientRect().right - pane.left - 16));
  }
  function updateSearchHint() {
    const short = viewingExcerpts && panel.offsetWidth < (i18n.locale === 'en' ? 315 : 225);
    const hint = short ? t('searchShort') : input.getAttribute('aria-label');
    if (input.placeholder !== hint) input.placeholder = hint;
  }
  function syncGrip() {
    if (panel.hidden || !pane || !panel.offsetWidth) return;
    updateSearchHint();
    const max = widthLimit();
    grip.setAttribute('aria-valuemin',Math.min(minWidth,max));
    grip.setAttribute('aria-valuemax',max);
    grip.setAttribute('aria-valuenow',panel.offsetWidth);
  }
  const gripResize = new ResizeObserver(syncGrip);
  gripResize.observe(panel);
  const dockResize = edges && new ResizeObserver(clearDock);
  if (edges) {
    dockResize.observe(dock);
    document.addEventListener('scrollend',clearDock,{capture:true,passive:true,signal});
  }
  function clampWidth(width, max) {
    return Math.max(minWidth, Math.min(max, Math.round(width)));
  }
  grip.addEventListener('pointerdown', e => {
    if (!e.isTrusted || e.button !== 0 || !e.isPrimary || drag) return;
    e.preventDefault();
    clearTimeout(closeTimer);
    grip.setPointerCapture(e.pointerId);
    grip.toggleAttribute('data-dragging',true);
    drag = {id:e.pointerId, x:e.clientX, start:panel.offsetWidth, max:widthLimit()};
  });
  grip.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    displayWidth(clampWidth(drag.start + drag.x - e.clientX, drag.max));
  });
  function endResize(e) {
    if (!drag || (e?.pointerId != null && e.pointerId !== drag.id)) return;
    const {id,start,x,max} = drag;
    drag = null;
    grip.removeAttribute('data-dragging');
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
    // 仅正常松手时保存一次。取消拖动或点击边缘时沿用之前的偏好。
    const width = e?.type === 'pointerup' ? clampWidth(start + x - e.clientX,max) : start;
    if (width !== start && max >= minWidth) {
      saveWidth(width);
    } else displayWidth(preferredWidth);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) grip.addEventListener(type,endResize);
  window.addEventListener('blur', endResize,{signal});
  grip.addEventListener('dblclick', e => {
    if (e.isTrusted) saveWidth(null);
  });
  grip.addEventListener('keydown', e => {
    if (!e.isTrusted || drag || !['ArrowLeft','ArrowRight','Enter'].includes(e.key)) return;
    e.preventDefault();
    const delta = e.key === 'ArrowLeft' ? 8 : -8;
    const width = e.key === 'Enter' ? null : clampWidth(panel.offsetWidth + delta,widthLimit());
    if (width !== panel.offsetWidth) saveWidth(width);
  });

  function describe(el, key) {
    el.title = t(key);
    el.setAttribute('aria-label', el.title);
  }
  function setCounter(el, value) {
    el.textContent = value;
    el.style.setProperty('--chars',el.textContent.length);
  }
  function setPinned(value) {
    pinned = value;
    pin.setAttribute('aria-pressed', String(value));
    describe(pin, value ? 'unpinOutline' : 'pinOutline');
  }
  function showCacheState() {
    cacheSection.hidden = !cache;
    if (!cache) return;
    const disconnected = expired();
    const busy = cache.loading || cache.switching;
    if (!cache.disabled && note.textContent === t('cacheCleared')) note.hidden = true;
    const state = disconnected ? 'failed' : busy ? 'pending' : cache.failed ? 'failed' : cache.disabled ? 'off' :
      cache.count ? 'on' : 'pending';
    const message = disconnected ? t('refreshStorage') : state === 'pending' ? t('cachePending') : cache.failed ? t('cacheFailed') :
      cache.disabled ? (cache.count ? t('cachePaused',cache.count) : t('cacheOff')) : t('cacheOn',cache.count);
    cacheSection.dataset.state = state;
    cacheSection.classList.toggle('failed', state === 'failed');
    cacheBadge.hidden = state !== 'on';
    cacheSwitch.hidden = state === 'failed';
    cacheSwitch.setAttribute('aria-checked', String(!cache.disabled));
    cacheSwitch.disabled = busy;
    if (cacheStatus.textContent !== message) cacheStatus.textContent = message;
    cacheRetry.hidden = disconnected || !cache.failed;
    cacheRetry.disabled = busy;
    cacheActions.hidden = disconnected || (!cache.failed && cache.disabled && !cache.count);
    if (cache.failed || cacheActions.hidden) cacheCancel.hidden = cacheConfirm.hidden = true;
    cacheClear.hidden = !!cache.failed || !cacheConfirm.hidden;
    cacheClear.disabled = cacheConfirm.disabled = busy;
  }
  function closeSettings() {
    if (settingsMenu.hidden) return;
    settingsMenu.hidden = true;
    cacheCancel.hidden = cacheConfirm.hidden = true;
    settingsButton.setAttribute('aria-expanded', 'false');
  }
  function toggleSettings() {
    if (!settingsMenu.hidden) return closeSettings();
    showCacheState();
    settingsMenu.hidden = false;
    settingsButton.setAttribute('aria-expanded', 'true');
    settingsMenu.scrollTop = 0;
    (jumpMode === 'smooth' ? smooth : fast).focus({preventScroll:true});
  }
  function confirmClear(confirming) {
    cacheClear.hidden = confirming;
    cacheCancel.hidden = cacheConfirm.hidden = !confirming;
    (confirming ? cacheCancel : cacheClear).focus({preventScroll:true});
  }
  async function changeCache(mode) {
    const active = cache;
    if (!active || active.loading || active.switching || settingsMenu.hidden) return;
    cacheCancel.hidden = cacheConfirm.hidden = true;
    const change = mode === 'retry' ? active.load() : active.configure(mode, items);
    showCacheState();
    await change;
    if (active !== cache) return;
    if (mode === 'retry' && !active.failed && !active.disabled) {
      // 失败后先重新合并本地记录，再重试保存，避免丢失其他标签页收集的提问。
      sync();
      if (active !== cache) return;
      active.update(items);
      await active.flush();
      if (active !== cache) return;
    }
    showCacheState();
    if (settingsMenu.hidden) return;
    if (mode === 'clear' && !active.failed) {
      closeSettings();
      settingsButton.focus({preventScroll:true});
      note.textContent = t('cacheCleared');
      note.hidden = false;
    } else (active.failed ? cacheRetry : cacheSwitch).focus({preventScroll:true});
  }

  // 只看指向当前聊天的侧栏条目。侧栏折叠或标题尚未挂载时使用标签页标题。
  const titleChanges = new MutationObserver(updateTitle);
  let titleLink;
  function sourceInfo() {
    if (sideRoot) return {parentId:location.pathname.match(/\/c\/([\w-]+)\/?$/)?.[1]};
    // 停用目录缓存的对话不额外保存标题。不要记录页面地址、查询参数或整条提问。
    if (cache?.disabled || cache?.failed || cache?.loading) return {};
    const info = chatInfo();
    if (sites.adapter && !info.link) return {};
    const chatTitle = info.text.slice(0,100).replace(/[\uD800-\uDBFF]$/, '');
    return chatTitle ? {chatTitle} : {};
  }
  function chatInfo() {
    const path = location.pathname.replace(/\/$/, '');
    if (sites.adapter) {
      // 仅使用明确指向当前会话的标题，避免切换途中将上个页面的 document.title 写入摘记。
      const link = path ? document.querySelector(`:is(nav,aside) a[href="${CSS.escape(path)}"]`) : null;
      return {link,text:link?.textContent?.trim() || sites.adapter.name};
    }
    const chat = path.match(/\/c\/[^/]+$/)?.[0];
    let link;
    for (const href of new Set([path,chat])) {
      if (!href) continue;
      link = document.querySelector(`:is(nav,aside) a[href="${CSS.escape(href)}"]`);
      if (link) break;
    }
    const label = link?.querySelector('[data-testid="conversation-title"],.truncate,[dir="auto"]') || link;
    const tab = document.title.trim().replace(/^ChatGPT\s+[-–—|]\s+|\s+[-–—|]\s+ChatGPT$/gi, '').trim();
    return {link,text:label?.textContent?.trim() || (tab === 'ChatGPT' ? '' : tab)};
  }
  function updateTitle() {
    titleChanges.disconnect();
    titleLink = null;
    if (panel.hidden) {
      title.textContent = title.title = '';
      panel.removeAttribute('aria-label');
      return;
    }
    if (sideRoot) {
      title.textContent = title.title = t(outlineLabel);
      panel.setAttribute('aria-label',title.title);
      return;
    }
    const info = chatInfo();
    titleLink = info.link;
    const text = info.text || t('outline');
    title.textContent = title.title = text;
    panel.setAttribute('aria-label', text);
    const options = {subtree:true,childList:true,characterData:true};
    if (document.head) titleChanges.observe(document.head, {childList:true});
    const tabTitle = document.head?.querySelector('title');
    if (tabTitle) titleChanges.observe(tabTitle, options);
    if (titleLink) titleChanges.observe(titleLink, {...options,attributeFilter:['href']});
  }
  function updateScanButton() {
    const key = scanning ? 'stopScan' : 'scan';
    describe(scan, key);
    if (!scanning) scan.title += ' · ' + t('scanHint');
    scan.replaceChildren();
    icon(scan, key);
    element('span', scan, '', t(key));
  }
  function localize() {
    host.lang = i18n.locale;
    jumpTitle.textContent = t('jumpAnimation');
    describe(settingsButton, 'outlineSettings');
    settingsMenu.setAttribute('aria-label', t('outlineSettings'));
    fast.textContent = t('jumpFast');
    smooth.textContent = t('jumpSmooth');
    updateJumpMode();
    previewLabel.textContent = t('excerptPreview');
    transparencyLabel.textContent = t('panelTransparency');
    for (const option of limitSelect.options) {
      option.textContent = option.value === '0' ? t('fullExcerpt') : t('previewChars',option.value);
    }
    cacheLabel.textContent = t('cacheTitle');
    cacheRetry.textContent = t('cacheRetry');
    cacheClearLabel.textContent = t('cacheClear');
    cacheCancel.textContent = t('cacheCancel');
    cacheConfirm.textContent = t('cacheConfirm');
    showCacheState();
    updateTitle();
    input.setAttribute('aria-label',t(viewingExcerpts ? 'searchExcerpts' : 'searchPrompts'));
    updateSearchHint();
    describe(grip, 'resizeOutline');
    describe(clear, 'clearSearch');
    describe(order,'excerptOrder');
    for (const option of order.options) option.textContent = t(option.value);
    describe(resetFilters,'resetFilters');
    resetCaption.textContent = resetFilters.title;
    colorGroup.setAttribute('aria-label',t('excerptColors'));
    lineGroup.setAttribute('aria-label',t('excerptStyle'));
    for (const toggle of palette.querySelectorAll('button')) describe(toggle,toggle.dataset.filter);
    updateFilters();
    empty.textContent = t(viewingExcerpts ? 'noExcerpts' : 'noPrompts');
    describe(saved,'excerpts');
    describe(libraryButton,'openLibrary');
    libraryCaption.textContent = libraryButton.title;
    promptView.textContent = t('prompts');
    excerptView.textContent = t('excerpts');
    promptView.setAttribute('aria-pressed',String(!viewingExcerpts));
    excerptView.setAttribute('aria-pressed',String(viewingExcerpts));
    updateScanButton();
    for (const [el, key] of [[prev,'previousPrompt'],[next,'nextPrompt'],[open,outlineLabel],[close,'closeOutline']]) describe(el, key);
    for (const [el, key] of [[first,'firstPrompt'],[latest,'latest']]) {
      describe(el, key);
      el.replaceChildren();
      icon(el, key);
      element('span', el, '', t(key));
    }
    setPinned(pinned);
  }

  function revealCurrent() {
    if (panel.hidden || viewingExcerpts) return;
    // 整份目录只占一个 Tab 停靠点，方向键仍可以逐条浏览。
    const row = items[current]?.button;
    const focusable = row && !row.hidden ? row : list.querySelector('.item:not([hidden])');
    const previous = list.querySelector('[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    if (focusable) focusable.tabIndex = 0;
    if (!input.value.trim()) row?.scrollIntoView({block:'nearest', behavior:'instant'});
  }

  function changeView(excerpts) {
    if (viewingExcerpts === excerpts) return;
    editing = null;
    interrupt();
    viewingExcerpts = excerpts;
    panel.classList.toggle('show-excerpts',excerpts);
    filterToggle.hidden = !excerpts;
    showFilters(false);
    input.value = '';
    panel.style.height = '';
    open.setAttribute('aria-expanded',String(!panel.hidden && !excerpts));
    saved.setAttribute('aria-expanded',String(!panel.hidden && excerpts));
    footer.hidden = excerpts;
    libraryButton.hidden = !excerpts || !library;
    excerptsList.hidden = !excerpts;
    if (!excerpts) {
      hideFullQuote();
      firstExcerpt = null;
      excerptsList.replaceChildren();
    }
    localize();
    if (!panel.hidden) filter();
  }
  function excerptsChanged(rows, error) {
    entries = rows;
    saved.hidden = views.hidden = !rows.length;
    setCounter(badge,rows.length);
    if (!rows.length) {
      clearFilters();
      changeView(false);
    }
    if (viewingExcerpts && !panel.hidden) filter();
    if (error) {
      note.textContent = t(error);
      note.hidden = false;
    }
  }
  // 章节复用目录里的标题，摘记只额外记录对应提问的标识和位置。
  // 同一轮的回答和提问可能在两个独立的 article 里，也可能拥有不同的消息 ID。
  function promptFor(root) {
    if (!root?.isConnected) return;
    return mounted.findLast(item => item.node?.isConnected &&
      (item.node.contains(root) || item.node.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING));
  }
  const instances = new WeakMap(), tableInstances = new WeakMap();
  function chapterFor(root,table=false) {
    const item = promptFor(root);
    if (!item) return;
    const chapter = {id:item.id,hint:item.hint,top:Math.round(item.top)};
    if (sites.adapter) {
      if (!item.node.matches(prompt) || messages.fingerprint(promptText(item.node)) !== item.anchor) return;
      chapter.anchor = item.anchor;
      const identity=messages.identity(root);
      if (!item.id && !identity.id) {
        const bindings=table ? tableInstances : instances;
        // 标识从首次定位起就存在，邻轮卸载、重新挂载不能改变本轮身份。
        const repeated=items.some(other=>other!==item && other.anchor===item.anchor);
        const answer=root.matches(messages.assistant);
        const body=answer ? messages.bodyText(root,table) : undefined;
        const reply=answer ? messages.fingerprint(body) : undefined;
        const hint=identity.hint;
        const old=bindings.get(root);
        // 只有生成中的原文完整保留为前缀时才延用实例。只保留长度和指纹。
        const continued=answer && old?.streamLength>0 && body.length>old.streamLength &&
          messages.fingerprint(body.slice(0,old.streamLength))===old.reply;
        if (!old || old.prompt!==item.node || old.anchor!==item.anchor || (old.reply!==reply && !continued) ||
            old.hint!==hint || old.questionHint!==item.hint) {
          bindings.set(root,{prompt:item.node,anchor:item.anchor,reply,hint,questionHint:item.hint,id:crypto.randomUUID()});
        }
        const binding=bindings.get(root);
        binding.reply=reply;
        binding.streamLength=answer && messages.isStreaming(root) ? body.length : 0;
        chapter.instance=binding.id;
        chapter.reply=reply;
        chapter.rebind=mounted.length>1 && !repeated;
        if (repeated) chapter.repeated=true;
        if (repeated && answer) {
          // 只有跨节点恢复才要求同问组中有唯一的回答，原节点的匹配不依赖组大小。
          const replies=threadNodes(messages.assistant).filter(node=>!node.parentElement.closest(messages.assistant) &&
            promptFor(node)?.anchor===item.anchor);
          chapter.rebind=replies.length>1 && replies.includes(root) &&
            !replies.some(node=>node!==root && messages.bodyStamp(node,table)===reply);
        }
      }
    }
    return chapter;
  }
  function chapterOf(entry) {
    const key = entry.chapter || entry;
    const direct = key.id && items.find(item => item.id === key.id);
    if (direct) return direct;
    if (sites.adapter && key.anchor) {
      const candidates=items.filter(item=>item.anchor===key.anchor);
      return candidates.length===1 ? candidates[0] : undefined;
    }
    const mountedPrompt = promptFor(excerpts.rootFor(entry));
    if (mountedPrompt && (!entry.chapter?.id || !mountedPrompt.id || entry.chapter.id === mountedPrompt.id)) return mountedPrompt;
    if (entry.chapter?.id) return;
    if (key.hint) {
      const hinted = items.find(item => item.hint === key.hint);
      if (hinted) return hinted;
    }
    if (entry.chapter) return items.find(item => Math.abs(item.top-key.top) < 4);
    // 老摘记没有章节字段，最后再尝试按原来的滚动坐标恢复。
    return items.findLast(item => item.top <= entry.top + 1);
  }

  let editing, firstExcerpt;
  function closeEditor() {
    editing = null;
    excerptsList.querySelector('.ink-tools')?.remove();
    excerptsList.querySelector('.ink-edit[aria-expanded=true]')?.setAttribute('aria-expanded','false');
  }
  function excerptFailed(error,operation) {
    note.hidden = false;
    note.textContent = i18n.excerptFailure(error,operation).message;
  }
  function showEditor(row,entry,edit) {
    editing = entry.uid;
    edit.setAttribute('aria-expanded','true');
    const picker = ink.picker(entry,async patch => {
      try {
        await excerpts.restyle(entry.uid,patch);
        note.hidden = true;
      } catch (error) {
        filter();
        excerptFailed(error,'styleError');
      }
    });
    row.append(picker);
    return picker;
  }
  // 全文浮层仍属于原按钮。进入浮层可以滚动，点击两处都沿用同一次原文跳转。
  let fullQuote, quoteTimer;
  function hideFullQuote() {
    clearTimeout(quoteTimer);
    fullQuote?.remove();
    fullQuote = null;
  }
  function showFullQuote(e) {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    const quote = e.currentTarget;
    clearTimeout(quoteTimer);
    if (fullQuote?.parentElement === quote) return;
    hideFullQuote();
    const row = quote.getBoundingClientRect();
    const left = panel.getBoundingClientRect().left;
    const popup = fullQuote = element('span',quote,'quote-full');
    const text = quote.getAttribute('aria-label');
    if (quote.classList.contains('table')) renderTable(popup,text,input.value.trim().toLowerCase(),true);
    else popup.textContent = text;
    popup.setAttribute('aria-hidden','true');
    popup.dir = 'auto';
    popup.popover = 'manual';
    popup.showPopover();
    if (left - pane.left >= 260) {
      popup.style.maxWidth = left - pane.left - 20 + 'px';
      popup.style.left = left - popup.offsetWidth - 8 + 'px';
      const y = (row.top + row.bottom - popup.offsetHeight) / 2;
      popup.style.top = Math.max(12,Math.min(y,innerHeight-popup.offsetHeight-12)) + 'px';
    } else {
      // 窄屏优先避开整条摘记，条目特别高时至少留出鼠标所在的位置。
      const above = row.top > innerHeight - row.bottom;
      const space = Math.max(row.top,innerHeight-row.bottom);
      const up = space >= 140 ? above : e.clientY > innerHeight / 2;
      const edge = space >= 140 ? (up ? row.top : row.bottom) : e.clientY;
      popup.style.maxHeight = Math.min(440,(up ? edge : innerHeight-edge)-20) + 'px';
      popup.style.maxWidth = pane.width - 24 + 'px';
      popup.style.right = pane.offset + 12 + 'px';
      popup.style[up ? 'bottom' : 'top'] = (up ? innerHeight-edge : edge) + 8 + 'px';
    }
    const match = popup.querySelector('mark');
    if (match) {
      const bounds = popup.getBoundingClientRect(), hit = match.getBoundingClientRect();
      popup.scrollBy(hit.left-bounds.left-popup.clientWidth/2,hit.top-bounds.top-popup.clientHeight/2);
    }
  }
  function leaveFullQuote() {
    // 给指针留出跨过列表边缘、移入浮层的时间。
    quoteTimer = setTimeout(hideFullQuote,180);
  }
  excerptsList.addEventListener('scroll',hideFullQuote);
  window.addEventListener('resize',hideFullQuote,{signal});

  // 只裁剪列表预览。按字素切分，保留完整的组合字符和表情，搜索时优先展示命中处。
  const graphemes = new Intl.Segmenter();
  function expandOnHover(quote,text) {
    quote.classList.add('truncated');
    quote.setAttribute('aria-label',text);
    quote.addEventListener('pointerenter',showFullQuote);
    quote.addEventListener('pointerleave',leaveFullQuote);
  }

  // 列表保留表头和首列，搜索时把命中单元格带进预览。悬停时才构建完整表格。
  function renderTable(parent,text,query,full=false) {
    const [title,...lines] = text.split('\n');
    const rows = lines.map(line => line.split('\t'));
    const hit = query ? lines.findIndex(line => line.toLowerCase().includes(query)) : -1;
    const column = hit < 0 ? -1 : rows[hit].findIndex(cell => cell.toLowerCase().includes(query));
    const sample = (values,index) => {
      if (full || values.length <= 3) return values;
      return [values[0],values[1],values[Math.max(2,index)]];
    };
    const label = element('span',parent);
    renderExcerpt(label,title,query ? title.toLowerCase().indexOf(query) : -1,query,0);
    const grid = element('span',parent,'table-preview');
    for (const cells of sample(rows,hit)) {
      const tr = element('span',grid);
      for (const value of sample(cells,column)) {
        const td = element('span',tr);
        const start = query ? value.toLowerCase().indexOf(query) : -1;
        if (start < 0) td.textContent = value;
        else renderExcerpt(td,value,start,query,full ? 0 : query.length);
      }
    }
    if (!full) expandOnHover(parent,text);
  }

  function renderExcerpt(node, text, hit, query, limit = excerptLimit ?? defaultLimit) {
    let from = 0, to = text.length;
    if (limit && text.length > limit) {
      const offsets = [];
      let match = 0;
      for (const {index} of graphemes.segment(text)) {
        if (index <= hit) match = offsets.length;
        offsets.push(index);
        if (offsets.length > match + limit) break;
      }
      const before = Math.min(Math.floor(limit / 3),Math.max(0,limit - query.length));
      const start = Math.max(0,Math.min(match - before,offsets.length - limit));
      from = offsets[start];
      to = offsets[start + limit] ?? text.length;
    }
    if ((from || to < text.length) && node.parentElement.matches('.quote')) expandOnHover(node.parentElement,text);
    if (from) node.append('…');
    if (query && hit >= 0) {
      node.append(text.slice(from,hit));
      const end = Math.min(hit + query.length,to);
      element('mark',node,'',text.slice(hit,end));
      node.append(text.slice(end,to));
    } else node.append(text.slice(from,to));
    if (to < text.length) node.append('…');
  }

  function matchingExcerpts(query) {
    const matches = [];
    for (const entry of entries) {
      if (colors.size || lines.size) {
        if (entry.kind) continue; // 整块摘记没有笔型，不能误认为旧版的绿色高亮。
        const style = ink.styleOf(entry);
        if ((colors.size && !colors.has(style.color)) || (lines.size && !lines.has(style.line))) continue;
      }
      const item = chapterOf(entry);
      const title = item?.text || t('unloadedTurn');
      const hit = entry.text.toLowerCase().indexOf(query);
      const annotation = notes.text(entry);
      const noteHit = annotation.toLowerCase().indexOf(query);
      const source = entry.thought ? t('thoughtLabel') : '';
      if (hit < 0 && noteHit < 0 && !title.toLowerCase().includes(query) && !source.toLowerCase().includes(query)) continue;
      const key = item || entry.chapter?.id || entry.id || entry.hint || entry.uid;
      matches.push({entry,item,title,hit,annotation,noteHit,source,key});
    }
    // 按时间查看时只合并相邻的同章摘记，避免较早的笔记被带到列表前面。
    if (order.value === 'newestNotes' || order.value === 'oldestNotes') {
      const direction = order.value === 'oldestNotes' ? 1 : -1;
      const valid = n => Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
      const time = ({entry,annotation}) => {
        if (annotation && valid(entry.noteCreatedAt)) return entry.noteCreatedAt;
        return valid(entry.createdAt) ? entry.createdAt : 0;
      };
      return matches.sort((a,b) => {
        const x = time(a), y = time(b);
        return x && y ? direction * (x-y) : y-x;
      });
    }
    const groups = [...Map.groupBy(matches,row => row.key).values()];
    if (order.value === 'chapterOrder') {
      // 章节按目录编号，章内按原文位置。同一行的多个选区按起点排列。
      const top = ({entry,item}) => entry.top - (entry.chapter?.top ?? item?.top ?? 0);
      const start = ({entry}) => entry.kind ? 0 : entry.offset - entry.text.replace(/\s/g,'').length;
      const index = ([row]) => row.item?.index ?? items.length;
      groups.sort((a,b) => index(a)-index(b) || a[0].entry.top-b[0].entry.top);
      for (const group of groups) group.sort((a,b) => top(a)-top(b) || start(a)-start(b));
    }
    return groups.flat();
  }

  let excerptQuery = '';
  function filterExcerpts(query) {
    hideFullQuote();
    list.hidden = true;
    const focus = root.activeElement?.closest('.ink-tools') && root.activeElement.dataset;
    const scrollTop = query === excerptQuery ? excerptsList.scrollTop : 0;
    excerptQuery = query;
    excerptsList.replaceChildren();
    const matches = matchingExcerpts(query);
    firstExcerpt = matches[0]?.entry;
    let chapter, previousKey;
    for (const {entry,item,title,hit,annotation,noteHit,source,key} of matches) {
      if (!chapter || previousKey !== key) {
        previousKey = key;
        chapter = element('section',excerptsList,'chapter');
        const heading = button(chapter,'chapter-title',() => jump(item.index));
        heading.disabled = !item;
        heading.title = title;
        if (item) element('span',heading,'number',String(item.index + 1).padStart(2,'0'));
        element('span',heading,'label',title).dir = 'auto';
      }
      const row = element('div',chapter,'excerpt');
      let edit;
      if (!entry.kind) {
        edit = button(row,'ink-edit',() => {
          const open = editing === entry.uid;
          closeEditor();
          if (!open) {
            const picker = showEditor(row,entry,edit);
            picker.scrollIntoView({block:'nearest',behavior:'instant'});
          }
        });
        edit.setAttribute('aria-expanded','false');
      }
      const quote = button(row, 'quote', () => jumpToExcerpt(entry));
      quote.dir = 'auto';
      if (source) element('span',quote,'thought',source);
      if (entry.kind) {
        quote.classList.add('figure');
        if (['code','table','formula'].includes(entry.kind)) quote.classList.add(entry.kind);
        if (entry.preview?.startsWith('data:image/webp;base64,')) {
          const img = element('img',quote);
          img.alt = '';
          img.src = entry.preview;
        } else icon(quote,Object.hasOwn(paths,entry.kind) ? entry.kind : 'image');
      }
      if (entry.kind === 'table') renderTable(quote,entry.text,query);
      else {
        const text = element('span',quote);
        if (edit) ink.decorate(entry,edit,text);
        renderExcerpt(text,entry.text,hit,query);
      }
      const actions = element('div',row,'excerpt-actions');
      const remove = button(actions,'remove',async () => {
        if (!remove.classList.contains('confirm')) {
          remove.classList.add('confirm');
          remove.replaceChildren();
          icon(remove,'confirm');
          describe(remove,'confirmRemoval');
          setTimeout(() => {
            remove.classList.remove('confirm');
            remove.replaceChildren();
            icon(remove,'remove');
            describe(remove,annotation ? 'noteRemoveBoth' : 'removeExcerpt');
          },3000);
          return;
        }
        try {
          await excerpts.remove(entry.uid,annotation);
          note.hidden = true;
        } catch (error) { excerptFailed(error,'excerptDeleteError'); }
      },'remove');
      describe(remove,annotation ? 'noteRemoveBoth' : 'removeExcerpt');
      const write = button(actions,'write-note',() => excerpts.editNote(entry,{anchor:write,panel}),'writeNote');
      write.setAttribute('aria-haspopup','dialog');
      write.setAttribute('aria-label',t(annotation ? 'editNote' : 'writeNote'));
      if (annotation) {
        const openNote = button(row,'note-preview',() => excerpts.editNote(entry,{anchor:openNote,panel}));
        openNote.title = t('editNote');
        openNote.setAttribute('aria-haspopup','dialog');
        const preview = element('span',openNote);
        preview.dir = 'auto';
        renderExcerpt(preview,annotation,noteHit,query,86);
      }
      if (editing === entry.uid) showEditor(row,entry,edit);
    }
    if (!excerptsList.querySelector('.ink-tools')) editing = null;
    if (focus?.line || focus?.color) {
      const key = focus.line ? 'line' : 'color';
      excerptsList.querySelector('[data-'+key+'="'+focus[key]+'"]')?.focus({preventScroll:true});
    }
    excerptsList.scrollTop = scrollTop;
    count.textContent = query || colors.size || lines.size ? matches.length + '/' + entries.length : entries.length;
    empty.hidden = !!matches.length;
    excerptsList.hidden = !matches.length;
  }

  function filter() {
    const query = input.value.trim().toLowerCase();
    clear.hidden = !input.value;
    // 筛选时固定面板高度，避免搜索框随结果数上下移动。
    const filtering = query || viewingExcerpts && (colors.size || lines.size);
    if (filtering && !panel.style.height && (!viewingExcerpts || excerptsList.childElementCount)) {
      panel.style.height = panel.offsetHeight + 'px';
    }
    if (!filtering) panel.style.height = '';
    if (viewingExcerpts) return filterExcerpts(query);
    excerptsList.hidden = true;
    let matches = 0;
    for (const item of items) {
      const text = item.text || t('unloadedTurn');
      const hit = query ? text.toLowerCase().indexOf(query) : 0;
      item.button.hidden = hit < 0;
      if (hit < 0) continue;
      matches++;
      // 长提问显示命中位置附近的上下文，保留原轮次编号。
      const start = Math.max(0, hit - 6);
      item.label.textContent = (start ? '…' : '') + text.slice(start, hit);
      if (query) element('mark', item.label, '', text.slice(hit, hit + query.length));
      item.label.append(text.slice(hit + query.length, hit + query.length + 160));
    }
    count.textContent = query ? matches + '/' + items.length : items.length;
    empty.hidden = !!matches;
    list.hidden = !matches;
    list.scrollTop = 0;
    revealCurrent();
  }

  let closeTimer;
  function expand(show, focus = true, excerpts = false) {
    clearTimeout(closeTimer);
    if (!show) {
      showFilters(false);
      closeEditor();
      endResize();
      closeSettings();
    }
    const wasHidden = panel.hidden;
    panel.hidden = !show;
    dock.hidden = show && focus;
    if (hasRail) host.toggleAttribute('data-panel-only',dock.hidden);
    updateTitle();
    open.setAttribute('aria-expanded', String(show && !excerpts));
    saved.setAttribute('aria-expanded', String(show && excerpts));
    if (show) {
      if (cache && expired()) {
        note.textContent = t('refreshStorage');
        note.hidden = false;
      }
      if (viewingExcerpts !== excerpts) changeView(excerpts);
      else if (wasHidden) filter();
      if (!focus) return;
      // 不抢走已有的正文选区，也不在触屏上自动弹出键盘。
      const focusSearch = getSelection()?.isCollapsed && !matchMedia('(pointer:coarse)').matches;
      (focusSearch ? input : close).focus({preventScroll:true});
    } else {
      interrupt();
      input.value = '';
      setPinned(false);
      if (focus) (viewingExcerpts && !saved.hidden ? saved : open).focus({preventScroll:true});
    }
  }

  // 仅鼠标经过目录按钮时预览。保留页面输入焦点，拖选和触摸仍沿用原来的操作。
  // 只响应真实移动，避免按 Escape 后入口重新落在静止指针下又弹出。
  for (const trigger of [open,saved]) trigger.addEventListener('pointermove', e => {
    if (!e.isTrusted || e.pointerType !== 'mouse' || e.buttons || notes.editing(panel)) return;
    if (panel.hidden || (!pinned && !scanning && !panel.matches(':focus-within') && viewingExcerpts !== (trigger === saved))) {
      expand(true, false, trigger === saved);
    }
  });
  host.addEventListener('pointerenter', () => clearTimeout(closeTimer));
  host.addEventListener('pointerleave', () => {
    if (panel.hidden || dock.hidden || pinned || drag || notes.editing(panel)) return;
    closeTimer = setTimeout(() => {
      if (!panel.matches(':focus-within') && !pinned && !scanning && !seeking && !drag && !notes.editing(panel)) expand(false, false);
    }, 200);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.isComposing && !panel.hidden && !dock.hidden && !pinned && !notes.editing(panel)) expand(false, false);
  },{signal});

  function select(index) {
    if (index === current) return;
    items[current]?.button.removeAttribute('aria-current');
    current = index;
    items[index].button.setAttribute('aria-current', 'location');
    setCounter(progress,(index + 1) + '/' + items.length);
    prev.disabled = index === 0;
    next.disabled = index === items.length - 1;
    revealCurrent();
  }

  // 既支持页面滚动，也支持 ChatGPT 自己的滚动容器。顶部预留固定标题栏的空间。
  const origin = el => el === document.scrollingElement ? 0 : el.getBoundingClientRect().top;
  const inset = el => Math.min(88, el.clientHeight * .22);
  let scroller, landed;
  function track() {
    frame = 0;
    if (!mounted.length || !scroller) return;
    // 末屏多条提问可能共享同一个最大滚动位置，保留用户明确选中的那一条。
    if (landed === scroller.scrollTop) return;
    landed = undefined;
    if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) {
      return select(mounted.at(-1).index);
    }
    const line = origin(scroller) + inset(scroller) + 2;
    let low = 0, high = mounted.length;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (mounted[mid].node.getBoundingClientRect().top <= line) low = mid;
      else high = mid;
    }
    select(mounted[low].index);
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let seeking, scanning, pendingNote;
  function cancelJump() {
    seeking?.cancel?.();
    seeking = null;
    pendingNote = null;
    note.hidden = true;
  }
  function scroll(top) {
    scroller.scrollTo({top, behavior:'instant'});
  }

  // 仅手动跳转走动画。补全目录、恢复位置和虚拟列表的探测滚动仍即时完成。
  function moveTo(job, container, destination) {
    const target = () => Math.max(0, Math.min(destination(), container.scrollHeight - container.clientHeight));
    const from = container.scrollTop, to = target();
    const distance = Math.abs(to - from);
    if (jumpMode !== 'smooth' || reducedMotion.matches || distance < 4) {
      container.scrollTo({top:to, behavior:'instant'});
      return true;
    }
    // 用屏数归一化。跨一屏约 380ms，跨十屏约 690ms，极长距离也不超过 920ms。
    const screens = distance / Math.max(1, container.clientHeight);
    const duration = 160 + 760 * (1 - 1 / Math.sqrt(1 + screens));
    return new Promise(resolve => {
      let id, position = from, previous = 0;
      const start = performance.now();
      job.cancel = () => {
        cancelAnimationFrame(id);
        resolve(false);
      };
      function tick(now) {
        const stopped = job.signal?.aborted || job !== seeking;
        if (stopped || page !== sites.session() || !container.isConnected || job.target?.isConnected === false) {
          if (job === seeking) cancelJump();
          else resolve(false);
          return;
        }
        const p = Math.max(0, (now - start) / duration);
        const end = target();
        if (p >= 1 || previous >= 1 || reducedMotion.matches || jumpMode !== 'smooth') {
          container.scrollTo({top:end, behavior:'instant'});
          job.cancel = null;
          resolve(true);
          return;
        }
        // 五次平滑插值在两端的速度和加速度都为零。目标重排时只修正剩余路程。
        const eased = p * p * p * (10 + p * (6 * p - 15));
        position += (end - position) * (eased - previous) / (1 - previous);
        previous = eased;
        container.scrollTo({top:position, behavior:'instant'});
        id = requestAnimationFrame(tick);
      }
      id = requestAnimationFrame(tick);
    });
  }

  // 侧聊共用动画偏好，但取消和落点由所属栏管理，不改变主栏的提问高亮。
  async function jumpHeading(target, container, signal, clearance = 0) {
    if (!target.isConnected || !container.isConnected || page !== sites.session()) return false;
    const job = {target,signal};
    interrupt();
    seeking = job;
    landed = undefined;
    const destination = () => container.scrollTop + target.getBoundingClientRect().top - origin(container) -
      Math.max(inset(container),clearance);
    if (!await moveTo(job, container, destination)) return false;
    if (job !== seeking) return false;
    seeking = null;
    track();
    return true;
  }
  const answers = globalThis.RefinedChatGPTAnswerOutline;
  const helpers = {element,button,icon,scrollParent,inset,jumpHeading};
  const answer = sideRoot ? answers.createOutline(helpers,true) :
    answers?.connect(helpers,(chat,id) => createOutline(chat,id,outgoing));
  const followPrompt = answer?.follow;

  const excerpts = globalThis.RefinedChatGPTExcerpts?.({turnInfo,scrollParent,origin,chapterFor,sourceInfo,icon,changed:excerptsChanged,
    painted(visible) {
      seeking?.painted?.(visible);
      if (pendingNote && visible.has(pendingNote)) {
        pendingNote = null;
        if (note.textContent === t('excerptPending')) note.hidden = true;
      }
    },
    singleTurn:()=>items.length===1 && mounted.length===1 && cache && cache.count<=1 && !cache.loading && !cache.failed,
    threadNodes,inThread,scope:sideRoot || document.body,signal});

  library?.listen(signal,(key,uid) => {
    if (!cacheKey || key !== cacheKey.replace(/^outline:/,'excerpts:') ||
        !scroller?.isConnected || sites.session() !== page) return;
    const entry = entries.find(row => row.uid === uid);
    if (!entry) return;
    jumpToExcerpt(entry);
    return true;
  });

  // 图表可能依次经历整轮卸载、代码占位、预览挂载和尺寸调整。坐标只用于触发加载，
  // 每次换壳后重新匹配原图，等落点稳定才闪烁。用户接管后不再纠偏或恢复旧位置。
  async function seekFigure(job, entry, container, found) {
    const estimate = () => {
      const item = chapterOf(entry);
      let top = entry.top;
      if (item && entry.chapter) {
        const start = item.node?.isConnected
          ? item.node.getBoundingClientRect().top + container.scrollTop - origin(container) : item.top;
        // 已折叠的虚拟轮次可能比原回答短很多，先让占位轮次本身进入视口。
        top = item.placeholder && item.node?.isConnected ? start : start + entry.top - entry.chapter.top;
      }
      return top - Math.max(inset(container),container.clientHeight * .3);
    };
    const destination = node => {
      const rect = node.getBoundingClientRect();
      return rect.top + container.scrollTop - origin(container) -
        Math.max(inset(container),(container.clientHeight - rect.height) / 2);
    };
    if (found && found.container !== container) return;
    let anchored = !!found;
    let goal = found ? destination(found.node) : estimate();
    if (!await moveTo(job,container,() => {
      if (found?.node.isConnected) goal = destination(found.node);
      return goal;
    })) return;
    const deadline = performance.now() + 2400;
    let stableSince;
    while (job === seeking && page === sites.session() && container === scroller && container.isConnected) {
      const previous = found;
      found = excerpts.locate(entry);
      if (found && found.container !== container) return;
      if (found) {
        anchored = true;
        goal = destination(found.node);
      } else if (!anchored) goal = estimate();
      const top = Math.max(0,Math.min(goal,container.scrollHeight-container.clientHeight));
      const moved = Math.abs(container.scrollTop-top) > 1;
      if (moved) scroll(top);
      if (!found || found.pending || moved || previous?.node !== found.node) {
        stableSince = undefined;
      } else {
        const rect = found.node.getBoundingClientRect();
        const clip = viewport(container,found.root);
        if (rect.width && rect.height && rect.bottom > clip.top && rect.top < clip.bottom &&
            rect.right > clip.left && rect.left < clip.right && found.node.checkVisibility({visibilityProperty:true})) {
          stableSince ??= performance.now();
          if (performance.now()-stableSince >= 120) return found;
        } else stableSince = undefined;
      }
      if (performance.now() >= deadline) return;
      await wait(60);
    }
  }

  // 仅在用户主动跳回思考摘记时展开同轮的原生记录，恢复高亮时不改变页面。
  function revealThought(entry) {
    if (!entry.thought) return false;
    const item = chapterOf(entry);
    const transcript = item?.node?.closest('[data-turn-transcript]');
    if (!transcript || !inThread(transcript)) return false;
    if (entry.chapter?.id ? item.id !== entry.chapter.id : !entry.hint || item.hint !== entry.hint) return false;
    const buttons = [...transcript.querySelectorAll('button[data-turn-disclosure-button][aria-expanded="false"]:enabled')]
      .filter(button => button.getClientRects().length && !button.closest('[inert],[hidden],[aria-hidden="true"]'));
    if (buttons.length !== 1) return false;
    buttons[0].click();
    return true;
  }

  // 来源页可先收到定位请求，稍后才挂载正文。复用高亮的观察结果，等候期间不轮询整页。
  function waitForPassage(job,uid) {
    return new Promise(resolve => {
      const timeout = setTimeout(finish,6000);
      function finish() {
        clearTimeout(timeout);
        job.cancel = job.painted = null;
        resolve();
      }
      job.cancel = finish;
      job.painted = visible => { if (visible.has(uid)) finish(); };
    });
  }

  async function jumpToExcerpt(entry) {
    hideFullQuote();
    stopScan(false);
    cancelJump();
    if (!scroller || page !== sites.session()) return;
    const initial = scroller, before = scroller.scrollTop;
    let found = excerpts.locate(entry);
    if (found && !found.pending && !pinned) expand(false);
    const job = seeking = {};
    const path = page, key = cacheKey;
    function current() {
      if (job !== seeking) return false;
      if (!signal.aborted && initial === scroller && initial.isConnected &&
          path === sites.session() && key === cacheKey && entries.some(row => row.uid === entry.uid)) return true;
      cancelJump();
      return false;
    }
    const delayed = sites.key === 'claude' && !entry.kind;
    const figure = ['diagram','image','chart'].includes(entry.kind);
    if (!found || found.pending) {
      note.textContent = t(figure ? 'locatingFigure' : entry.kind ? 'locatingBlock' : 'locatingExcerpt');
      note.hidden = false;
    }
    if (entry.kind) {
      found = await seekFigure(job,entry,initial,found);
    } else if (!found) {
      // 首尾屏的记录位置可能恰好被钳制为当前 scrollTop，需移动窗口才能触发重新挂载。
      let revealed = revealThought(entry);
      if (!revealed) {
        const estimate = entry.top - Math.max(inset(scroller), scroller.clientHeight * .3);
        if (!await moveTo(job, scroller, () => estimate)) return;
        if (!current()) return;
        if (scroller.scrollTop === before) scroll(before + (before ? -1 : 1) * scroller.clientHeight * .5);
      }
      if (delayed) {
        if (!excerpts.locate(entry)) await waitForPassage(job,entry.uid);
        if (!current()) return;
        found = excerpts.locate(entry);
      } else for (let i=0; i<12 && !found; i++) {
        await wait(i < 3 ? 50 : 140);
        if (job !== seeking || page !== sites.session() || !scroller) return;
        found = excerpts.locate(entry);
        if (!found && !revealed) revealed = revealThought(entry);
      }
    }
    if (found && !entry.kind) {
      const {container,range,top} = found;
      const destination = () => {
        const offset = range.startContainer.isConnected && !range.collapsed
          ? range.getBoundingClientRect().top + container.scrollTop - origin(container) : top;
        return offset - Math.max(inset(container), container.clientHeight * .3);
      };
      if (!await moveTo(job, container, destination)) return;
      if (!current()) return;
      found = excerpts.locate(entry);
    }
    if (job !== seeking) return;
    if (initial !== scroller || page !== sites.session() || !initial.isConnected) return cancelJump();
    seeking = null;
    if (!found) {
      scroll(before);
      if (panel.hidden) expand(true,false,true);
      if (delayed) pendingNote = entry.uid;
      note.textContent = t(figure ? 'figureMissing' : entry.kind ? 'blockMissing' : delayed ? 'excerptPending' :
        entry.thought ? 'thoughtMissing' : 'excerptMissing');
      note.hidden = false;
      return;
    }
    note.hidden = true;
    if (!panel.hidden && !pinned) expand(false);
    if (delayed) {
      // 最后一次定位可能独自发现仅靠 CSSOM 恢复的正文。先恢复常驻标记，
      // 再同步其他仍在等待的控件，整次请求只在此处触发一次跳转强调。
      if (excerpts.rootFor(entry) !== found.root) excerpts.syncHighlights();
      messages.layoutFound();
    }
    excerpts.flash(entry,found);
  }

  // 旧节点已被卸载时，先回到上次测得的位置。等页面重新挂载目标，
  // 再用新节点精确定位。期间若用户操作、切换聊天或发起另一次跳转即停止。
  async function jump(index, bottom = false) {
    stopScan(false);
    cancelJump();
    const item = items[index];
    if (!item || !scroller || page !== sites.session()) return;
    const ready = () => item.node?.isConnected && !item.placeholder;
    if ((bottom || ready()) && !panel.hidden && !pinned) expand(false);
    const job = seeking = {};
    if (bottom) {
      const container = scroller;
      if (!await moveTo(job, container, () => container.scrollHeight)) return;
      seeking = null;
      landed = undefined;
      followPrompt?.();
      track();
      return;
    }
    if (ready()) scroller = scrollParent(item.node);
    const container = scroller;
    const destination = () => (ready() ?
      container.scrollTop + item.node.getBoundingClientRect().top - origin(container) : item.top) - inset(container);
    if (!ready()) {
      note.textContent = t('locating');
      note.hidden = false;
    }
    if (!await moveTo(job, container, destination)) return;
    if (!ready()) {
      for (let step = 0; step < 12 && !ready(); step++) {
        if (step && step % 3 === 0) {
          let top = item.top - inset(scroller);
          // 变高的回答可能令旧坐标偏出窗口。根据已挂载范围逐屏纠偏。
          if (mounted.length) {
            const first = mounted[0], last = mounted.at(-1);
            if (item.index < first.index) top = Math.min(top, first.top - scroller.clientHeight * .8);
            if (item.index > last.index) top = Math.max(top, last.top + scroller.clientHeight * .8);
          }
          scroll(top);
        }
        await wait(step < 3 ? 50 : 140);
        if (job !== seeking || page !== sites.session() || !scroller) return;
      }
      if (ready() && !await moveTo(job, container, destination)) return;
    }
    seeking = null;
    if (!ready()) {
      if (panel.hidden) expand(true, false);
      note.textContent = t('notLocated');
      note.hidden = false;
      return;
    }
    note.hidden = true;
    if (!panel.hidden && !pinned) expand(false);
    const node = item.node;
    landed = scroller.scrollTop;
    select(item.index);
    followPrompt?.(node,items[item.index+1]?.node);
    if (!reducedMotion.matches) {
      const bubble = node.querySelector('.user-message-bubble-color,.whitespace-pre-wrap') || node;
      bubble.animate([{outline:'2px solid #4285f4aa',outlineOffset:'3px'},
                      {outline:'2px solid transparent',outlineOffset:'6px'}], {duration:950});
    }
  }

  function stopScan(restore) {
    if (!scanning) return;
    const {container, anchor, offset, top} = scanning;
    scanning = null;
    updateScanButton();
    cache?.flush();
    if (!restore || container !== scroller || page !== sites.session()) return;
    scroll(anchor ? anchor.top + offset : top);
  }

  // 仅在用户主动点击时逐屏触发站点自己的虚拟加载，不调用会话接口。
  async function scanChat() {
    if (!scroller || scanning) return;
    cancelJump();
    const anchor = items[current];
    const top = scroller.scrollTop;
    const job = scanning = {container:scroller, anchor, top, offset:top - (anchor?.top || 0)};
    updateScanButton();
    const active = () => job === scanning && page === sites.session() && scroller === job.container;
    scroll(scroller.scrollHeight);
    let lastTop = Infinity, stalled = 0;
    while (active()) {
      await wait(90);
      if (!active()) break;
      if (scroller.scrollTop <= 1) {
        // 到顶后留出异步插入更早轮次的时间。
        await wait(350);
        if (!active() || scroller.scrollTop <= 1) break;
      }
      const before = scroller.scrollTop;
      // 站点持续吸附到底部时，避免无限争抢滚动位置。
      stalled = before >= lastTop ? stalled + 1 : 0;
      if (stalled >= 3) break;
      lastTop = before;
      scroll(Math.max(0, before - Math.max(1, scroller.clientHeight * .85)));
      if (scroller.scrollTop >= before) break;
    }
    if (job === scanning) stopScan(true);
  }

  function interrupt() {
    cancelJump();
    stopScan(false);
  }
  const sideControls = sideChat + ',' + rightPane + ',[data-refined-chatgpt-side-answer-outline],[data-refined-chatgpt-side-outline]';
  const ownsEvent = target => sideRoot ? sideRoot.contains(target) || target === host : !target.closest?.(sideControls);
  for (const type of ['wheel','touchstart','pointerdown']) {
    window.addEventListener(type, e => {
      if ((seeking || scanning) && e.target !== host && ownsEvent(e.target)) interrupt();
    }, {capture:true,passive:true,signal});
  }
  window.addEventListener('keydown', e => {
    if (['Escape','ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(e.key) &&
        ownsEvent(e.target)) interrupt();
  }, {capture:true,signal});

  function panelKeyDown(e, target = e.target) {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!settingsMenu.hidden) {
        closeSettings();
        settingsButton.focus({preventScroll:true});
      } else if (editing) {
        const trigger = excerptsList.querySelector('.ink-edit[aria-expanded=true]');
        closeEditor();
        trigger?.focus({preventScroll:true});
      } else if (!filters.hidden) {
        showFilters(false);
        filterToggle.focus({preventScroll:true});
      } else expand(false);
    } else if (e.key === 'Enter' && target === input) {
      e.preventDefault();
      if (viewingExcerpts) {
        if (firstExcerpt) jumpToExcerpt(firstExcerpt);
      } else jump(items.findIndex(item => !item.button.hidden));
    } else if (['ArrowDown','ArrowUp'].includes(e.key) && (target === input || target.matches('.item,.quote'))) {
      e.preventDefault();
      const results = viewingExcerpts ? [...excerptsList.querySelectorAll('.quote')] :
        items.filter(item => !item.button.hidden).map(item => item.button);
      const index = results.indexOf(target);
      const nextIndex = e.key === 'ArrowDown' ? index + 1 : index < 0 ? results.length - 1 : index - 1;
      (results[nextIndex] || input).focus();
    }
  }
  panel.addEventListener('keydown', panelKeyDown);
  input.addEventListener('input', filter);
  globalThis.RefinedChatGPTSearch?.(host, input, panelKeyDown, filter);
  for (const type of ['pointerdown','focusin']) {
    root.addEventListener(type, e => {
      if (!settingsMenu.contains(e.target) && !settingsButton.contains(e.target)) closeSettings();
    }, true);
    document.addEventListener(type, e => {
      if (e.target !== host) {
        closeSettings();
      }
    }, {capture:true,signal});
  }
  document.addEventListener('pointerdown', e => {
    if (!panel.hidden && !pinned && e.target !== host && !e.target.hasAttribute?.('data-refined-chatgpt-note') &&
        !notes.editing(panel,{dirtyOnly:true})) expand(false, false);
  }, {capture:true,signal});
  window.addEventListener('scroll', e => {
    if (!items.length || frame) return;
    const target = e.target === document ? document.scrollingElement : e.target;
    if (target !== scroller) {
      const node = mounted[0]?.node;
      if (!node || !target.contains?.(node) || scrollParent(node) !== target) return;
      scroller = target;
      placeDock();
    }
    frame = requestAnimationFrame(track);
  }, {capture:true, passive:true,signal});

  const textChanges = new MutationObserver(schedule);
  function reset() {
    interrupt();
    expand(false, false);
    textChanges.disconnect();
    list.replaceChildren();
    items = [];
    mounted = [];
    current = -1;
    scroller = null;
    placeDock();
    landed = undefined;
    host.remove();
  }

  // 整批提问必须能一一对应，单条相同的短句不足以确认会话。只缩小窗口时
  // 保留原有参照，防止 [甲,继续] → [继续] → [乙,继续] 逐步替换被误当作追加。
  let confirmed=[], displaced=false;
  // 虚拟窗口单向滑动。只有相邻两轮以上的独立消息 ID 和全文按序重合才采信。
  function slides(from,to) {
    if (!to[0]?.id) return false;
    const start=from.findIndex(row=>row.id===to[0].id);
    if (start<1) return false;
    const overlap=from.slice(start);
    return overlap.length>=2 && new Set(overlap.map(row=>row.id)).size===overlap.length &&
      overlap.every((row,i)=>row.id && row.id===to[i]?.id && row.text===to[i].text);
  }
  function observePrompts(prompts,key) {
    const remaining=new Set(confirmed);
    let added=false, retained=false;
    for (const row of prompts) {
      const compatible=old=>old.text===row.text && (!row.id || !old.id || old.id===row.id);
      const direct=confirmed.find(old=>remaining.has(old) && old.node===row.node &&
        (compatible(old) || growing(old,row)));
      const match=direct || confirmed.find(old=>remaining.has(old) && compatible(old));
      if (!match) added=true;
      else {
        remaining.delete(match);
        if (direct || (row.id && row.id===match.id)) retained=true;
      }
    }
    const evidence=prompts.map(row=>messages.declaredOwner(row.node,key.split(':').at(-1)));
    const sameConversation=evidence.every(Boolean);
    const changedWindow=confirmed.length && added && (remaining.size || !retained);
    const rolling=changedWindow && (slides(confirmed,prompts)||slides(prompts,confirmed));
    const verify=!sameConversation && confirmed.length===1 && !remaining.size &&
      (added || confirmed[0].text!==prompts[0].text);
    if (evidence.includes(false) || (changedWindow && !sameConversation && !rolling)) displaced=true;
    else if (sameConversation || rolling || !remaining.size) {
      displaced=false;
      confirmed=prompts;
    }
    messages.stage(displaced || verify || (cacheKey===key && cache?.verifying));
    return verify;
  }
  function sync() {
    scheduled = false;
    if (signal.aborted) return;
    if (!sideRoot && page !== sites.session() && sites.home(page)) threadNodes(prompt+','+messages.assistant);
    let key = !sideRoot && messages.unconfirmed() ? null : cacheAPI?.keyFor(location,tab);
    const moved=page!==sites.session();
    let rows,verify=false;
    if (moved) {
      if (!displaced && !cache?.verifying && (!key || key !== cacheKey) && /\/(?:c|share|chat)\//.test(page)) rememberMounted();
      confirmed=[];
      displaced=false;
    }
    if (!sideRoot && key) {
      rows=collect();
      const prompts=rows.filter(row=>row.text);
      if (prompts.length) verify=observePrompts(prompts,key);
      if (displaced) key=null;
    }
    if (page !== sites.session() || key !== cacheKey) {
      cache?.close();
      cacheKey = key;
      cache = key ? cacheAPI.open(key, schedule) : null;
      reset();
      page = sites.session();
    }
    excerpts?.navigate(key);
    showCacheState();
    // 先读后合并，避免刷新时用首屏的少数提问覆盖已补全的目录。
    if (cache?.loading) return;
    rows ??= collect();
    if (!rows.length) {
      // 快速滚动时页面会短暂清空窗口。滚动区域仍在，保留已见的条目。
      if (items.length && ((!sideRoot && /\/(?:c|share|chat)\//.test(page)) ||
          (scroller?.isConnected && scroller.scrollHeight > scroller.clientHeight))) {
        textChanges.disconnect();
        for (const item of mounted) item.node = item.slot = null;
        mounted = [];
        if (!scroller?.isConnected) {
          interrupt();
          scroller = null;
          placeDock();
        }
      } else reset();
      return;
    }
    if (!host.isConnected) document.body.append(host);
    scroller = scrollParent(rows[0].node);
    placeDock(rows[0].node);
    if (pinned && !pin.getClientRects().length && pane.width >= 180) setPinned(false);
    const received = cache?.restored.length;
    if (received) {
      // 至少有本话题的提问节点后才展示本地内容，不在空白页主动滚动。
      const saved = cache.restored;
      cache.restored = [];
      items.push(...saved.filter(entry => !items.some(item =>
        entry.id && item.id ? item.id === entry.id :
          ((entry.hint && entry.hint === item.hint) || Math.abs(item.top - entry.top) < 4) &&
          sameText(entry, item.text))));
    }
    const nextItems = merge(rows);
    textChanges.disconnect();
    for (const item of mounted) {
      if (!item.placeholder) textChanges.observe(item.node, {characterData:true, subtree:true});
    }
    // 只替换了挂载节点时沿用已有按钮，避免丢失搜索、焦点及目录滚动位置。
    const changed = nextItems.length !== items.length || nextItems.some((item, i) =>
      items[i] !== item || item.labelText !== (item.text || t('unloadedTurn')));
    if (changed) {
      items[current]?.button.removeAttribute('aria-current');
      current = -1;
      items = nextItems;
      items.forEach((item,index) => {
        item.index = index;
        item.labelText = item.text || t('unloadedTurn');
        if (!item.button) {
          item.button = button(list, 'item', () => jump(item.index));
          item.button.tabIndex = -1;
          item.number = element('span', item.button, 'number');
          item.label = element('span', item.button, 'label');
          item.label.dir = 'auto';
        }
        item.number.textContent = String(index + 1).padStart(2,'0');
        item.button.title = item.labelText.slice(0,512);
      });
      list.replaceChildren(...items.map(item => item.button));
      if (!panel.hidden) filter();
    }
    // 目录完成重新绑定后，再按所属提问核对同文摘记与内容块。
    if (sites.adapter || moved || changed || recovering) excerpts?.syncHighlights();
    recovering=false;
    // 其他标签页的快照可能只覆盖部分轮次。有新增才回写合并结果，避免来回覆盖滚动位置。
    if (received ? items.filter(item => item.text).length > received : changed) cache?.update(items,verify);
    if (changed) landed = undefined;
    track();
  }

  let scheduled = false, recovering=false;
  function schedule() {
    if (scheduled || signal.aborted) return;
    scheduled = true;
    requestAnimationFrame(sync);
  }
  // 流式输出的字符变化只在提问节点内监听。回答正文的逐字更新不重建目录。
  const watcher = new MutationObserver(records => {
    if (edges && records.some(r=>r.type==='attributes' ? r.target.matches(edges+',chat-window') :
        r.type==='childList' && [...r.addedNodes,...r.removedNodes].some(node=>
          node.nodeType===1 && (node.matches(edges) || node.querySelector(edges))))) scheduleRail();
    if (hasRail && (rail && !rail.isConnected || records.some(r=>
      r.type!=='characterData' && r.target!==host && (rail?.contains(r.target) ||
        (!rail && r.type==='childList' && r.addedNodes.length && !r.target.closest?.(messages.assistant+','+prompt)))))) scheduleRail();
    // 对话链接可能比正文晚挂载，也可能随侧栏折叠被移除。
    if (!sideRoot && !panel.hidden && (titleLink ? !titleLink.isConnected : records.some(record =>
      record.target.closest?.('nav,aside') ||
      [...record.addedNodes].some(node => node.nodeType === Node.ELEMENT_NODE && node.matches('nav,aside'))
    ))) updateTitle();
    if (!sideRoot && records.some(record=>(record.type==='characterData' || record.type==='childList') &&
        messages.waiting(record.target))) {
      recovering=true;
      return schedule();
    }
    if (scheduled) return;
    if (page !== sites.session() || records.some(record => {
      if (record.type === 'characterData') return false;
      if (!cacheKey && !sideRoot && record.type==='childList' &&
          [...record.addedNodes].some(node=>node.nodeType===1 &&
            (node.matches(messages.assistant)||node.querySelector(messages.assistant)))) return true;
      if (record.target.closest(prompt) || record.target.matches(virtual + ',[data-turn-key]')) return true;
      if (record.type === 'attributes') return record.target.querySelector(marker) ||
        items.some(item => item.node === record.target);
      return [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === Node.ELEMENT_NODE &&
        (node === host ? !node.isConnected : node.matches(marker) || node.querySelector(marker)));
    })) schedule();
  });
  watcher.observe(sideRoot || document.documentElement, {subtree:true,childList:true,characterData:true,
    attributeFilter:['data-message-author-role','data-turn','data-chatgpt-user-message','data-virtualized-turn','data-turn-key',
      'data-turn-id','data-message-id','data-testid','hidden','data-app-shell-active-page','inert','aria-hidden',...messages.attributes]});
  window.navigation?.addEventListener('currententrychange', schedule,{signal});
  window.addEventListener('popstate',schedule,{signal});
  window.addEventListener('pageshow',schedule,{signal});
  window.addEventListener('pagehide', () => { cancelJump(); cache?.flush(); },{signal});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cache?.flush();
    else schedule();
  },{signal});
  window.addEventListener('resize', schedule,{signal});
  if (edges) document.addEventListener('transitionend',e=>{
    if (e.target.closest?.(edges+',chat-window')) scheduleRail();
  },{capture:true,signal});
  window.addEventListener('languagechange', () => {
    localize();
    if (viewingExcerpts && !panel.hidden) filter();
    schedule();
  },{signal});
  localize();
  expand(false, false);
  sync();
  function dispose() {
    if (tab) rememberMounted();
    lifetime.abort();
    watcher.disconnect();
    paneResize.disconnect();
    if (edges) dockResize.disconnect();
    cancelAnimationFrame(railFrame);
    gripResize.disconnect();
    cancelAnimationFrame(frame);
    cache?.close();
    answer?.dispose();
    reset();
  }
  return {tab,update:answer?.update,dispose};
})();
