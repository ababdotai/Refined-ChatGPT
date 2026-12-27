(function startCopy() {
  'use strict';
  if (!document.body) return globalThis.RefinedChatGPTContext.whenBody(startCopy);
  const {scope, formulaAt, convert, write, CopyError} = globalThis.RefinedChatGPTCopy;
  const i18n = globalThis.RefinedChatGPTI18n;
  const {t} = i18n;
  const legacy = '[data-message-author-role="assistant"]';
  const response = '[data-chatgpt-assistant-response]';
  const body = '[data-response-body]';
  const sites = globalThis.RefinedChatGPTPlatforms;
  const messages = globalThis.RefinedChatGPTMessages;
  const native = globalThis.RefinedChatGPTNative;
  const answer = sites.adapter ? messages.assistant : legacy + ',' + response + ' ' + body;
  const answerOutline = globalThis.RefinedChatGPTAnswerOutline;
  const {scrollParent,viewport} = globalThis.RefinedChatGPTMessages;
  const turn = '[data-talvt-turn-state],[data-testid^="conversation-turn-"],[data-turn="assistant"]';
  const containerOf = node => sites.adapter ? null :
    node.closest(turn) || node.closest('[data-turn-key],[data-virtualized-turn],article,section');
  const nativeAction = 'button[data-testid="copy-turn-action-button"],button[data-testid="good-response-turn-action-button"],button[data-testid="bad-response-turn-action-button"]';
  // 以正文节点为键。虚拟滚动复用操作行时必须解除旧正文的绑定。
  const tools = new Map();
  const replyResize = new ResizeObserver(entries => {
    for (const {target,contentRect} of entries) tools.get(target)?.fit(contentRect.width);
  });
  const {storage,logoURL} = globalThis.RefinedChatGPTContext;
  let defaultMode = 'editable';
  let modeChanged = false;
  let busy = false;
  let hover = null;

  function applyMode(mode) {
    modeChanged = true;
    defaultMode = mode === 'visual' ? 'visual' : 'editable';
    for (const tool of tools.values()) tool.syncMode();
  }

  // 仅保存一个模式名。异步读取若晚于用户切换，不覆盖已选的默认值。
  if (storage) {
    storage.watch((changes, area) => {
      if (area === 'local' && changes.feishuMode) applyMode(changes.feishuMode.newValue);
    });
    storage.get('feishuMode').then(feishuMode => {
      if (!modeChanged) applyMode(feishuMode);
    }).catch(() => {});
  }

  function isAnswer(node,scoped = false) {
    if (sites.adapter) return node.matches(answer) && !node.parentElement?.closest(answer) &&
      (!sites.adapter.body || !!node.querySelector(sites.adapter.body)) &&
      !node.closest(messages.prompt) && (scoped || messages.inThread(node)) && !messages.isStreaming(node) &&
      (sites.key === 'claude' ? messages.visibleBox(node) :
        node.getClientRects().length > 0 || getComputedStyle(node).display === 'contents');
    if (!node.matches(answer) || node.closest('[data-message-author-role="user"]')) return false;
    if (!node.closest(messages.sideChat+','+messages.rightPane) && !messages.currentMessage(node)) return false;
    // 同一条消息同时带有两代标记时，优先选择明确的正文边界。
    return node.matches(body) || !node.closest(response)?.querySelector(body) &&
      !node.querySelector(response + ' ' + body);
  }

  function report(output, kind) {
    if (output.mode === 'tex') return t('copiedTeX');
    if (output.linkOnly) return t('copiedLink');
    const notes = [t(output.mode === 'markdown' ? 'copiedMarkdown' :
      kind === 'text' ? 'plainFallback' : 'copied')];
    if (output.restoreFailed) notes.push(t('restore'));
    if (output.missingSource) notes.push(t('noSourceCount', output.missingSource));
    if (output.trial) notes.push(t('trial'));
    if (output.inlineTex) notes.push(t('inlineCount', output.inlineTex));
    if (output.expandedTables && kind === 'rich') notes.push(t('tablesExpanded'));
    if (output.pictures && kind === 'rich') notes.push(t('images'));
    if (output.failed) notes.push(t('failedCount', output.failed));
    if (output.missingTex) notes.push(t('missingCount', output.missingTex));
    return notes.join(' · ');
  }

  // 浮层属于扩展工具栏，不插入公式，也不改动网页选区。
  function formulaHover(reply, popup, event) {
    if (!event.isTrusted || event.pointerType !== 'mouse' || event.buttons || !popup.isConnected) return;
    // 整行容器两侧留白不算悬停公式。
    if (event.target.matches('.katex-display') && event.target.querySelector('.katex')) return;
    if (hover?.node.contains(event.target)) return hover.stay();
    const formula = formulaAt(reply, event.target);
    if (!formula) return;
    const {node, display} = formula;
    hover?.close();
    const events = new AbortController();
    const {signal} = events;
    let timer;
    const stay = () => clearTimeout(timer);
    function close() {
      stay();
      events.abort();
      observer.disconnect();
      if (popup.matches(':popover-open')) popup.hidePopover();
      hover = null;
    }
    // 留出鼠标从公式移到按钮的时间。
    function leave() {
      stay();
      timer = setTimeout(close, 220);
    }
    const observer = new MutationObserver(() => {
      if (!reply.contains(node)) close();
    });
    observer.observe(reply, {childList:true, subtree:true});
    hover = {node, popup, stay, close};
    node.addEventListener('pointerleave', leave, {signal});
    popup.addEventListener('pointerenter', stay, {signal});
    popup.addEventListener('pointerleave', leave, {signal});
    window.addEventListener('scroll', close, {capture:true, signal});
    window.addEventListener('resize', close, {signal});
    window.addEventListener('blur', close, {signal});
    window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, {signal});

    const rect = node.getBoundingClientRect();
    popup.showPopover();
    const {width, height} = popup.getBoundingClientRect();
    let top = rect.top > height + 10 ? rect.top - height - 4 : rect.bottom + 4;
    let left = event.clientX - width / 2;
    if (display) {
      // 块级容器可能占满整行，用实际排版范围找两侧空白，避开上方正文。
      const row = reply.getBoundingClientRect();
      const katex = node.querySelector('.katex-html');
      const visual = katex?.getClientRects().length ? katex : node.querySelector('math') || node;
      const range = document.createRange();
      range.selectNodeContents(visual.querySelector('semantics > mrow:only-of-type') || visual);
      const ink = range.getBoundingClientRect();
      const fitsRight = ink.right + width + 10 <= Math.min(innerWidth, row.right);
      if (ink.width && ink.height && (fitsRight || ink.left - width - 10 >= Math.max(0, row.left))) {
        left = fitsRight ? ink.right + 8 : ink.left - width - 8;
        top = (ink.top + ink.bottom - height) / 2;
      }
    }
    const pane = viewport(scrollParent(reply),reply);
    popup.style.left = Math.max(pane.left+6, Math.min(left, pane.right - width - 6)) + 'px';
    popup.style.top = Math.max(6, Math.min(top, innerHeight - height - 6)) + 'px';
  }

  function makeTools(reply) {
    const host = document.createElement('span');
    host.lang = i18n.locale;
    host.dir = 'ltr';
    host.setAttribute('data-refined-chatgpt-copy', '');
    host.setAttribute('contenteditable', 'false');
    const root = host.attachShadow({mode: 'closed'});
    const sheet = document.createElement('style');
    sheet.textContent = `
      :host{display:inline-flex;align-items:center;flex:none;user-select:none;color:inherit;
        font:500 13px/1.4 ${sites.adapter?.uiFont || '-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif'};
        --line:color-mix(in srgb,currentColor 10%,transparent);
        --hover:color-mix(in srgb,currentColor 5%,transparent)}
      button{font:inherit;cursor:pointer;display:inline-flex;align-items:center;color:inherit;
        background:none;border:0;white-space:nowrap;border-radius:999px;padding:0 11px;height:32px;box-sizing:border-box}
      .main{border:1px solid var(--line)}
      .markdown{margin-right:6px}
      @media(prefers-reduced-motion:no-preference){button,.choice label{transition:background-color .14s}}
      .logo{width:19px;height:19px;flex:none;margin-right:4px;pointer-events:none}
      .extra{white-space:pre}
      :host([lang="en"]) .menu{width:340px}
      button:hover,button:focus-visible,button[aria-expanded=true]{background:var(--hover)}
      button:active{background:var(--line)}
      button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
      .feishu{border-right:0;border-radius:999px 0 0 999px;padding-right:3px}
      .options{border-left:0;border-radius:0 999px 999px 0;padding:0 10px 0 6px}
      .options::before{content:"";width:6px;height:6px;transform:rotate(225deg);border:solid currentColor;
        border-width:0 1.6px 1.6px 0;margin:3px 2px 0;opacity:.65}
      .options.below[aria-expanded=true]::before{transform:rotate(45deg);margin:0 2px 3px}
      [popover]{position:fixed;inset:auto;margin:0;box-sizing:border-box;background:#fff;color:#202124;
        max-width:calc(100vw - 24px);border:1px solid var(--line);border-radius:20px;box-shadow:0 6px 24px #0002;font:inherit}
      .menu{padding:6px;width:316px;max-height:calc(100vh - 16px);overflow-y:auto}
      .choice{display:flex;align-items:stretch}
      .choice button{flex:1;min-width:0;height:auto;align-items:start;flex-direction:column;gap:3px;padding:9px 10px;
        white-space:normal;text-align:left;border-radius:14px}
      .choice label{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:2px;cursor:pointer;
        width:46px;border-radius:14px;font-size:10px;color:#1c64d8}
      .choice label:hover{background:var(--hover)}
      .choice input{margin:0;width:16px;height:16px;cursor:pointer;accent-color:#2370fb;color-scheme:light dark}
      .choice input:not(:checked)+span{visibility:hidden}
      @media(prefers-color-scheme:dark){.choice label{color:#8fbaff}}
      .source{border-radius:999px}
      .source button{padding:0 12px;height:30px;font-size:12px}
      small{font-weight:400;font-size:12px;opacity:.7}
      .status{bottom:28px;left:50%;transform:translateX(-50%);padding:10px 16px;pointer-events:none;width:max-content}
      @media(prefers-color-scheme:dark){[popover]{background:#262626;color:#f5f5f5;border-color:#fff2}}
      :host-context(html[data-refined-chatgpt-theme]) [popover]{
        color-scheme:var(--refined-chatgpt-scheme);background:light-dark(#fff,#262626);
        color:light-dark(#202124,#f5f5f5);border-color:light-dark(var(--line),#fff2)}
      :host-context(html[data-refined-chatgpt-theme]) .choice label{color:light-dark(#1c64d8,#8fbaff)}
      :host-context(html[data-refined-chatgpt-theme]) .choice input{color-scheme:inherit}
      @media(max-width:720px){.main{padding-inline:5px;font-size:12px}.extra{display:none}}
      @media(max-width:480px){.short{display:none}}
      @media(min-width:481px){.tiny{display:none}}
      :host([data-compact]) .main{padding-inline:5px;font-size:12px}
      :host([data-compact]) .extra,:host([data-tiny]) .short{display:none}
      :host([data-tiny]) .tiny{display:inline}
      :host([data-inline]){align-self:center;vertical-align:middle}
      :host([data-tight]) .logo{width:16px;height:16px;margin-right:2px}
      :host([data-tight]) .main{padding-inline:3px}
      :host([data-tight]) .markdown{margin-right:4px}
      :host([data-tight]) .options{padding-right:6px}
    `;
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.popover = 'auto';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.className = 'status';
    status.popover = 'manual';
    root.append(sheet);
    let timer;

    function positionStatus() {
      const pane = viewport(scrollParent(reply),reply);
      status.style.left = (pane.left+pane.right)/2+'px';
      status.style.maxWidth = pane.width-24+'px';
    }
    function notify(text) {
      if (!host.isConnected) return;
      positionStatus();
      status.textContent = text;
      status.showPopover();
      clearTimeout(timer);
      timer = setTimeout(() => status.hidePopover(), 4200);
    }

    async function copy(mode, target = reply) {
      if (!reply.isConnected || !isAnswer(reply)) return;
      if (native && mode!=='tex' && host.hasAttribute('data-inline') && native.nativeRow(reply)!==host.parentElement) return;
      const page = sites.session();
      const messageId = messages.identity(reply).id;
      if (busy) return notify(t('busy'));
      const unchanged = !messageId && messages.copyGuard(reply);
      busy = true;
      let output;
      try {
        if (mode === 'tex' && (target === reply || formulaAt(reply, target)?.node !== target)) {
          throw new CopyError(t('formulaChanged'));
        }
        const range = mode === 'tex' ? null : scope(reply);
        if (menu.matches(':popover-open')) menu.hidePopover();
        const mermaid = !sites.adapter && globalThis.RefinedChatGPTMermaid;
        output = await convert(target, {mode, range, readSource: mermaid?.read, loadPreviews: mermaid?.loadPreviews});
        if (page !== sites.session() || !reply.isConnected || !isAnswer(reply) ||
            messageId !== messages.identity(reply).id ||
            (unchanged && !unchanged(output.restoreFailed))) throw new CopyError(t('replyChanged'));
        const kind = await write(output);
        notify(report(output, kind));
      } catch (error) {
        const reason = error instanceof CopyError ? error.message : t('failed');
        notify(output?.restoreFailed ? reason + ' · ' + t('restore') : reason);
      } finally {
        busy = false;
      }
    }

    function button(parent, title, onPress) {
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', title);
      el.title = title;
      el.addEventListener('mousedown', event => event.preventDefault());
      el.addEventListener('click', event => {
        event.stopPropagation();
        if (event.isTrusted) onPress();
      });
      parent.append(el);
      return el;
    }

    function action(prefix, label, short, onPress) {
      const el = button(root, prefix + label, onPress);
      el.className = 'main';
      const logo = document.createElement('img');
      logo.className = 'logo';
      logo.alt = '';
      logo.draggable = false;
      if (logoURL) logo.src = logoURL;
      logo.addEventListener('error', () => logo.remove());
      el.append(logo);
      for (const [cls, text] of [['extra', prefix], ['short', label], ['tiny', short]]) {
        const span = document.createElement('span');
        span.className = cls;
        span.textContent = text;
        el.append(span);
      }
      return el;
    }
    const markdown = action(t('markdownPrefix'), 'Markdown', 'MD', () => copy('markdown'));
    markdown.classList.add('markdown');
    markdown.title += ' · ' + t('markdownHint');
    const feishu = action(t('feishuPrefix'), t('feishu'), t('feishu'), () => copy(defaultMode));
    feishu.classList.add('feishu');
    const more = button(root, t('options'), () => {
      if (menu.matches(':popover-open')) return menu.hidePopover();
      menu.showPopover();
      positionMenu();
    });
    function positionMenu() {
      const pane = viewport(scrollParent(reply),reply);
      menu.style.maxWidth = pane.width-24+'px';
      const anchor = more.getBoundingClientRect();
      const size = menu.getBoundingClientRect();
      menu.style.left = Math.max(pane.left+12, Math.min(anchor.right, pane.right-12) - size.width) + 'px';
      const above = anchor.top > size.height + 12 || anchor.top > innerHeight - anchor.bottom;
      more.classList.toggle('below', !above);
      const y = above ? anchor.top - size.height - 6 : anchor.bottom + 6;
      menu.style.top = Math.max(8, Math.min(y, innerHeight - size.height - 8)) + 'px';
    }
    more.className = 'main options';
    more.setAttribute('aria-expanded', 'false');
    menu.addEventListener('toggle', () => more.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
    function syncMode() {
      feishu.title = t('feishuHint', t(defaultMode));
      for (const check of menu.querySelectorAll('input')) check.checked = check.value === defaultMode;
    }
    for (const mode of ['visual', 'editable']) {
      const name = t(mode);
      const row = document.createElement('div');
      row.className = 'choice';
      const once = button(row, name, () => copy(mode));
      const detail = document.createElement('small');
      detail.textContent = t(mode + 'Detail');
      once.append(name, detail);
      once.title = t(mode + 'Hint');
      const label = document.createElement('label');
      label.title = t('defaultHint', name);
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = mode;
      check.setAttribute('aria-label', t('setDefault', name));
      const caption = document.createElement('span');
      caption.textContent = t('defaultLabel');
      label.addEventListener('mousedown', e => e.preventDefault());
      label.addEventListener('click', e => e.stopPropagation());
      check.addEventListener('click', async e => {
        if (!e.isTrusted || mode === defaultMode) return syncMode();
        applyMode(mode);
        try {
          if (!storage) return notify(t('localDefault', name));
          await storage.set({feishuMode: mode});
        } catch {
          notify(t('notSaved'));
        }
      });
      label.append(check, caption);
      row.append(label);
      menu.append(row);
    }
    syncMode();

    const popup = document.createElement('div');
    popup.className = 'source';
    popup.popover = 'manual';
    const source = button(popup, t('formula'), () => {
      if (hover?.popup !== popup) return;
      const {node} = hover;
      hover.close();
      copy('tex', node);
    });
    source.textContent = t('formula');
    source.title = t('formulaHint');
    root.append(menu, status, popup);
    const onHover = event => formulaHover(reply, popup, event);
    reply.addEventListener('pointerover', onHover);
    // 两栏共用同一个窗口宽度，按钮的文案长度取决于所在回答的实际宽度。
    replyResize.observe(reply);
    // 首次观察每条回答也会触发尺寸通知。仅重排受影响的操作行，不重扫会话。
    const rowResize = native && new ResizeObserver(() => {
      if (reply.isConnected && observed?.isConnected) place(observed);
    });
    let observed;
    const nativeWidths=new WeakMap();
    function place(row) {
      if (row !== observed) {
        rowResize.disconnect();
        observed=row;
        if (row) {
          rowResize.observe(row);
          rowResize.observe(row.parentElement);
        }
      }
      let inline=false;
      if (row) {
        // 按第一行的实际余量选用 GPT 的完整、短文案和 MD 三档按钮。
        const box=row.getBoundingClientRect(), parent=row.parentElement.getBoundingClientRect();
        const css=getComputedStyle(row);
        const gap=parseFloat(css.columnGap)||0;
        // DeepSeek 和 Gemini 末尾的空 flex 项会让出空间。只让它自然收缩，不改宿主样式。
        const trailing=sites.key==='deepseek' || sites.key==='gemini';
        const spacer=el=>trailing && el && !el.childElementCount &&
          !el.textContent.trim() && !el.matches('button,a,[role],[tabindex]') &&
          parseFloat(getComputedStyle(el).flexGrow)>0;
        const following=row.nextElementSibling;
        const next=following && following!==host && !spacer(following) && following.getBoundingClientRect();
        const end=Math.min(innerWidth,parent.right,
          next && next.left>box.left && next.top<box.bottom ? next.left-gap : parent.right,
          css.overflowX!=='visible' ? box.right : parent.right);
        const siblings=[...row.children].filter(el=>el!==host && el.offsetWidth && getComputedStyle(el).position!=='absolute');
        const last=row.lastElementChild===host ? host.previousElementSibling : row.lastElementChild;
        const fill=spacer(last) ? last : null;
        const used=siblings.reduce((sum,el)=>sum+(el===fill ? 0 : el.offsetWidth)+gap,0);
        const room=end-box.left-used-parseFloat(css.paddingInlineStart)-parseFloat(css.paddingInlineEnd);
        inline=room>=100;
        if (inline) {
          const buttons=siblings.filter(el=>el.matches('button,[role=button],.ds-icon-button,.icon-button') ||
            el.querySelector('button,[role=button],.ds-icon-button,.icon-button'));
          for (const el of buttons) {
            if (host.parentElement!==row || !nativeWidths.has(el)) nativeWidths.set(el,el.offsetWidth);
          }
          host.toggleAttribute('data-inline',true);
          if (host.parentElement!==row || (trailing && host.nextElementSibling!==fill)) row.insertBefore(host,fill);
          // 宿主可能有固定宽度、换行或 flex 收缩。核对放入后的实际布局。
          const fits=()=>{
            const r=host.getBoundingClientRect(), b=row.getBoundingClientRect();
            return r.width>0 && r.left>=Math.max(0,b.left)-1 && r.right<=Math.min(end,b.right)+1 &&
              buttons.every(el=>{
                const p=el.getBoundingClientRect();
                return el.offsetWidth>=nativeWidths.get(el)-1 && (p.right<=r.left+1 || p.left>=r.right-1) &&
                  Math.abs(p.top+p.bottom-r.top-r.bottom)<12;
              });
          };
          inline=[0,1,2,3].some(level=>{
            host.toggleAttribute('data-compact',level>=1);
            host.toggleAttribute('data-tiny',level>=2);
            host.toggleAttribute('data-tight',level===3);
            return fits();
          });
        }
      }
      if (!inline) {
        host.removeAttribute('data-inline');
        host.removeAttribute('data-tight');
        fit(reply.clientWidth);
        const anchor=row && (sites.key==='deepseek' || !reply.contains(row)) ? row : reply;
        if (anchor.nextElementSibling!==host) anchor.after(host);
      }
      if (menu.matches(':popover-open')) positionMenu();
    }
    function fit(width) {
      if (!host.hasAttribute('data-inline')) {
        host.toggleAttribute('data-compact',width>0 && width<540);
        host.toggleAttribute('data-tiny',width>0 && width<400);
      }
      if (menu.matches(':popover-open')) positionMenu();
      if (status.matches(':popover-open')) positionStatus();
    }
    return {host, syncMode, place, fit, reposition() {
      if (menu.matches(':popover-open')) positionMenu();
    }, dispose() {
      rowResize?.disconnect();
      replyResize.unobserve(reply);
      clearTimeout(timer);
      reply.removeEventListener('pointerover', onHover);
      if (hover?.popup === popup) hover.close();
      host.remove();
    }};
  }

  function toolbar(container, reply) {
    // 新版同轮里还有用户的复制、代码和图表操作。只选正文之后、transcript 外的原生行。
    // data-markdown-copy 同时出现在外层容器和内层操作行，按按钮的直接父节点定位。
    for (const button of container.querySelectorAll('[data-markdown-copy] > button')) {
      const row = button.parentElement;
      if (containerOf(row) !== container || row.contains(reply) ||
          row.closest('[data-turn-transcript],[data-code-block],[data-code-block-controls],[data-response-body],[data-message-author-role]')) continue;
      if (reply.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) return row;
    }
    const action = container.querySelector(nativeAction);
    if (!action || containerOf(action) !== container || reply.contains(action)) return null;
    let row = action.parentElement;
    // 旧版有时会为每个按钮增加一层 tooltip 容器。
    while (row && row !== container && !row.contains(reply)) {
      if (row.querySelectorAll('button').length > 1 || row.matches('[role="toolbar"]')) return row;
      row = row.parentElement;
    }
    return null;
  }

  const layout = messages.layoutRetry(routeChanged);
  function reconcile() {
    frame = 0;
    const candidates = sites.adapter ? messages.threadNodes(answer) : Array.from(document.querySelectorAll(answer));
    layout?.reset();
    if (layout) for (const node of candidates) layout.watch(node);
    const current = new Set(candidates.filter(node => isAnswer(node,true)));
    // 流式正文可以早于可复制的回答出现，目录独立识别，复制仍只绑定正式正文。
    answerOutline?.update();
    for (const [reply, tool] of tools) {
      if (current.has(reply)) continue;
      tools.delete(reply);
      tool.dispose();
    }
    if (sites.adapter) {
      const live = new Set([...tools.values()].map(tool => tool.host));
      for (const host of document.querySelectorAll('[data-refined-chatgpt-copy]')) if (!live.has(host)) host.remove();
    }
    const groups = new Map();
    for (const reply of current) {
      if (native) {
        if (!tools.has(reply)) tools.set(reply,makeTools(reply));
        tools.get(reply).place(native.nativeRow(reply));
        continue;
      }
      const container = containerOf(reply);
      if (!groups.has(container)) groups.set(container, []);
      groups.get(container).push(reply);
    }
    for (const [container, replies] of groups) {
      // 多个独立正文不能共用一个按钮组，回退到各自正文末尾。
      const row = container && replies.length === 1 ? toolbar(container, replies[0]) : null;
      for (const reply of replies) {
        if (!tools.has(reply)) tools.set(reply, makeTools(reply));
        const {host} = tools.get(reply);
        if (row) {
          if (row.lastElementChild !== host) row.append(host);
        } else if (reply.nextElementSibling !== host) {
          reply.after(host);
        }
      }
    }
  }

  // 仅在消息边界或操作行有结构变化时合并检查，忽略流式文字和扩展自己的插入。
  let frame = 0;
  const marker = [answer,legacy,response,body,'[data-markdown-copy]',nativeAction,answerOutline?.selector,
    sites.adapter?.body,sites.key === 'claude' && messages.live,native?.marker].filter(Boolean).join(',');
  function relevant(record) {
    if (record.type === 'characterData') return messages.waiting(record.target);
    if (record.type === 'childList' && messages.waiting(record.target)) return true;
    if (record.type === 'attributes') {
      if (!sites.adapter) return true;
      if (record.target.closest('[data-refined-chatgpt-figure],[data-refined-chatgpt-excerpt],[data-refined-chatgpt-copy]')) return false;
      return record.target.matches(marker) || record.target.querySelector(marker) ||
        record.target.closest(answer) || tools.has(record.target);
    }
    if (record.target.closest?.('[data-thread-floating-chat-actions]')) return true;
    for (const node of [...record.addedNodes, ...record.removedNodes]) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.matches('[data-refined-chatgpt-copy]')) {
        if (!node.isConnected) return true;
        continue;
      }
      if (node.matches(marker) || node.querySelector(marker + ',[data-refined-chatgpt-copy]')) return true;
      if ((node.matches('button') || node.querySelector('button')) && containerOf(record.target)) return true;
    }
    return false;
  }
  const watcher = new MutationObserver(records => {
    if (!frame && records.some(relevant)) frame = requestAnimationFrame(reconcile);
  });
  watcher.observe(document.documentElement, {
    childList: true, characterData:true, subtree: true,
    attributeFilter: ['data-message-author-role','data-chatgpt-assistant-response','data-response-body',
      'data-talvt-turn-state','data-turn-key','data-virtualized-turn','data-turn','data-testid','data-markdown-copy',
      'data-turn-response','data-final-response','data-markdown-animated','data-is-streaming','data-streaming',
      'data-turn-transcript','data-markdown-text-style','data-transcript-key','data-history-section','data-turn-section',
      'data-work-side-chat','data-tab-id','data-thread-floating-chat-actions','data-control-group','data-app-shell-active-page',
      'data-message-id',...(native ? ['aria-label','title','role','data-cds'] : []),...messages.attributes]
  });
  function routeChanged() {
    if (!frame) frame = requestAnimationFrame(reconcile);
  }
  window.navigation?.addEventListener('currententrychange',routeChanged);
  window.addEventListener('popstate',routeChanged);
  window.addEventListener('pageshow',routeChanged);
  if (native) {
    window.addEventListener('resize',routeChanged);
    // 仅由 :hover / :focus-within 显示的工具栏不一定有 DOM 变更。
    for (const type of ['pointerover','focusin']) document.addEventListener(type,event=>{
      const turn=event.target.closest?.(native.turn);
      if (!turn || turn.contains(event.relatedTarget)) return;
      const reply=tools.has(turn) ? turn : turn.querySelector(answer);
      if (reply && tools.has(reply)) tools.get(reply).place(native.nativeRow(reply));
    });
    window.addEventListener('scroll',() => {
      for (const tool of tools.values()) tool.reposition();
    },{capture:true,passive:true});
  }
  // 仅重建扩展自己的控件，保留页面原文、选区和用户选择的复制方式。
  let mountedLocale = i18n.locale;
  window.addEventListener('languagechange', () => {
    if (mountedLocale === i18n.locale) return;
    mountedLocale = i18n.locale;
    for (const tool of tools.values()) tool.dispose();
    tools.clear();
    if (!frame) frame = requestAnimationFrame(reconcile);
  });
  reconcile();
})();
