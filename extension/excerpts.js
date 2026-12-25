// 只在用户点击「摘记」或选定样式时保存选区。正文定位使用消息标识、文字偏移和滚动位置。
(() => {
  'use strict';
  const {t,excerptFailure} = globalThis.RefinedChatGPTI18n;
  const ink = globalThis.RefinedChatGPTExcerptStyle;
  const {storage,logoURL,expired} = globalThis.RefinedChatGPTContext;
  const {prompt,assistant,thought,thoughtText,excluded,viewport} = globalThis.RefinedChatGPTMessages;
  const controlsOrHidden = excluded + ',input,textarea,button,[role="button"],[role="toolbar"],nav,dialog,[hidden],[inert],' +
    '[aria-hidden="true"],.sr-only,.hidden,script,style,[data-refined-chatgpt-copy],[data-selection-popup]';
  const skip = thought + ',' + controlsOrHidden;
  const compact = text => text.replace(/\s/g,'');
  const element = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const menuLabel = /^(?:(?:询问|問問|詢問|提问|ask)\s*chatgpt|在(?:侧边|側邊)聊天中提[问問]|ask in (?:a )?side chat)$/i;
  const popup = '[data-selection-popup]';
  const controls = '[data-selection-shortcut],button,[role="button"],[role="menuitem"],[class~="cursor-pointer"]';

  // 选区、保存偏移和重建高亮使用同一份正文，避免把工具栏或同文的思考过程算进去。
  function* textNodes(root,range) {
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,node => {
      if (range && !range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return node.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    });
    while (walker.nextNode()) yield walker.currentNode;
  }

  function readSelection(inThread) {
    const sel = getSelection();
    if (sel?.rangeCount !== 1 || sel.isCollapsed) return;
    const raw = sel.getRangeAt(0);
    const common = element(raw.commonAncestorContainer);
    if (!common || common.closest(controlsOrHidden)) return;
    const text = sel.toString().trim();
    if (!text) return;
    // 三击末段时终点可能在回答外的占位元素，反向拖选也一样。只收紧副本，
    // 保留原生选区和换行，并核对没有裁掉另一条消息或不可摘记的可见文字。
    const range = raw.cloneRange();
    let root, answer, last, end, included = '';
    for (const node of textNodes(common,raw)) {
      const from = node === raw.startContainer ? raw.startOffset : 0;
      const to = node === raw.endContainer ? raw.endOffset : node.length;
      const part = node.data.slice(from,to);
      if (!part.trim()) continue;
      if (!root) {
        const start = node.parentElement;
        answer = !start.closest(prompt);
        if (start.closest(controlsOrHidden)) return;
        const selector = !answer ? prompt : start.closest(thought) ? thoughtText : assistant;
        root = start.closest(selector);
        if (!root) return;
        while (root.parentElement?.closest(selector)) root = root.parentElement.closest(selector);
        if (!inThread(root)) return;
        range.setStart(node,from + part.length - part.trimStart().length);
      }
      if (!root.contains(node)) return;
      included += part;
      last = node;
      end = from + part.trimEnd().length;
    }
    if (!root || compact(included) !== compact(text)) return;
    range.setEnd(last,end);
    if (range.getClientRects().length) return {root,range,text,answer};
  }

  // 页面选区在块间可能包含额外换行，而 DOM 文本直接相连。仅匹配时忽略空白，
  // 实际保存的仍是用户看到的选中文字。相同短语以距原偏移最近的一次为准。
  function rangeOf(nodes, text, row) {
    const needle = compact(row.text);
    let best = text.indexOf(needle);
    if (best < 0 || !needle) return;
    // 历史记录的 offset 是选区末尾，indexOf 返回开头。统一起点后再比较相邻的同文片段。
    const expected = Math.max(0,row.offset - needle.length);
    for (let i = best; i >= 0 && i < expected;) {
      i = text.indexOf(needle,i + 1);
      if (i >= 0 && Math.abs(i - expected) < Math.abs(best - expected)) best = i;
    }
    const range = document.createRange();
    let index = 0;
    for (const node of nodes) {
      for (let i = 0; i < node.length; i++) {
        if (/\s/.test(node.data[i])) continue;
        if (index === best) range.setStart(node,i);
        if (++index === best + needle.length) {
          range.setEnd(node,i + 1);
          if (range.getClientRects().length) return range;
          return;
        }
      }
    }
  }

  // 新版原生选区菜单有专用标记，不依赖语言、按钮数或是否提供侧边聊天。
  // 旧版才匹配操作名，且必须处于选区附近的浮层，避免误改普通按钮。
  function nativeAction(rect,clip) {
    return findAction(document.querySelectorAll(popup + ' :is(' + controls + '),[data-selection-shortcut]'),rect,clip,true)
      || findAction(document.querySelectorAll(controls),rect,clip,false);
  }
  function findAction(candidates,rect,clip,marked) {
    for (const el of candidates) {
      if (el.hasAttribute('data-refined-chatgpt-excerpt')) continue;
      if (!marked && ![el.getAttribute('aria-label'),el.title,el.textContent].some(label => label && menuLabel.test(label.trim()))) continue;
      if (el.closest('nav,[hidden],[inert],[aria-hidden="true"],[data-refined-chatgpt-copy]') ||
          !el.checkVisibility({visibilityProperty:true})) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || box.bottom <= 0 || box.top >= innerHeight || box.right <= clip.left || box.left >= clip.right ||
          box.bottom < rect.top - 100 || box.top > rect.bottom + 100) continue;
      let group = el.closest(popup);
      if (!group) {
        group = el;
        while (group && group !== document.body) {
          const style = getComputedStyle(group);
          if (group.matches('[role="toolbar"],[role="menu"],[popover]') ||
              style.position === 'fixed' || style.position === 'absolute') break;
          group = group.parentElement;
        }
      }
      if (!group || group === document.body || group === el) continue;
      let first = el;
      while (first.parentElement !== group && first.parentElement.childElementCount === 1 &&
             !/flex|grid/.test(getComputedStyle(first.parentElement).display)) first = first.parentElement;
      return {el,first};
    }
  }

  // CSS.highlights 是全页共享的。同色摘记放在同一个 Highlight，按栏移除自己的 Range。
  function addMark(name,range,priority = 0) {
    let mark = CSS.highlights.get(name);
    if (!mark) {
      mark = new Highlight();
      mark.priority = priority;
      CSS.highlights.set(name,mark);
    }
    mark.add(range);
    return () => {
      mark.delete(range);
      if (!mark.size && CSS.highlights.get(name) === mark) CSS.highlights.delete(name);
    };
  }

  globalThis.RefinedChatGPTExcerpts = function({turnInfo,scrollParent,origin,chapterFor,sourceInfo,changed,icon,threadNodes,inThread,scope,signal}) {
    const selection = () => readSelection(inThread);
    const figures = globalThis.RefinedChatGPTFigures({identity,scrollParent,origin,chapterFor,icon,current:()=>session,write,remove,
      threadNodes,scope,signal});
    let session, action, caption, arrow, menuUid, palette, paletteBar, timer, feedbackTimer, hideTimer, selecting = false;
    let tracked, menuFrame, failure, pendingPath;
    const layout = new ResizeObserver(scheduleMenu);
    const observer = new MutationObserver(records => {
      if (!tracked) return;
      const needsMount = !action?.isConnected || action.popover;
      const menuChanged = records.some(record => {
        const target = record.target;
        if (action?.contains(target) || target === palette) return false;
        if (target.closest(popup) || (target === action?.parentElement && target !== document.body)) return true;
        if (record.type === 'attributes') {
          // 浮层可能先隐藏挂载，随后在外层容器上设置显示状态或定位。
          return target.matches(controls) || target.contains(action) || (needsMount && target.querySelector(popup));
        }
        return [...record.addedNodes,...record.removedNodes].some(node =>
          node.nodeType === Node.ELEMENT_NODE && node !== action && (node.matches(controls) || node.querySelector(controls)));
      });
      // 页面可能在自己的动画帧内才挂载菜单。此时再排一帧会先画出窄菜单，
      // 随后整个操作行横移。首次插入、重建和从独立按钮切换都在本次绘制前完成。
      if (needsMount && (menuChanged || (action && !action.isConnected))) showMenu();
      else if (menuChanged || records.some(record => record.target.contains(tracked.root))) scheduleMenu();
    });
    function receive(value) {
      session.revision++;
      session.rows = Array.isArray(value) ? value.filter(row => row && typeof row.text === 'string' &&
        row.text.trim() && Number.isFinite(row.top) && Number.isInteger(row.offset)) : [];
      syncHighlights();
      if (action && !feedbackTimer && !failure) updateAction();
      changed(session.rows);
    }
    function navigate(cacheKey) {
      const key = cacheKey?.replace(/^outline:/,'excerpts:');
      if (session && session.path === location.pathname && session.key === key) return;
      const resume = pendingPath === location.pathname;
      dismiss();
      const current = session = {path:location.pathname,key,rows:[],revision:0};
      syncHighlights();
      changed([]);
      if (resume) selectedTextChanged();
      if (key) storage.get(key).then(rows => {
        if (session === current && !current.revision) receive(rows);
      }, error => {
        if (session === current && !current.revision) changed([],expired(error) ? 'excerptDisconnected' : 'excerptReadError');
      });
    }
    function onChanged(changes, area) {
      const key = session?.key;
      if (area === 'local' && key && changes[key]) receive(changes[key].newValue);
    }
    const unwatch = storage?.watch(onChanged);

    // 选完线型紧接着点颜色时，第二次修改要基于第一次写入的结果。
    function write(transform) {
      const current = session;
      const task = (current.pending || Promise.resolve()).then(() => apply(current,transform));
      current.pending = task.catch(() => {});
      return task;
    }
    async function apply(current,transform) {
      const {key} = current;
      const old = key ? await storage.get(key) : current.rows;
      if (session !== current || current.path !== location.pathname) return;
      const previous = Array.isArray(old) ? old : [];
      const rows = transform(previous);
      // 文字与内容块共用这条写入路径。只为新建的记录补充来源，改笔型时保留原时间。
      if (key && rows.length > previous.length) {
        Object.assign(rows[0],sourceInfo(),{createdAt:Date.now()});
      }
      if (key) await storage.set({[key]:rows});
      if (session === current && JSON.stringify(current.rows) !== JSON.stringify(rows)) receive(rows);
    }
    function remove(uid) {
      return write(rows => rows.filter(row => row.uid !== uid));
    }
    function restyle(uid,patch) {
      return write(rows => rows.map(row => row.uid === uid ? {...row,...patch} : row));
    }
    function identity(root) {
      const {id,hint} = turnInfo(root);
      // 有些回答没有自己的 ID，但与提问共用一个轮次容器。
      const owner = root.closest('article,[data-turn-key],[data-virtualized-turn]');
      const promptId = !id && owner?.querySelector('[data-message-author-role="user"][data-message-id]')?.dataset.messageId;
      return {id:id || promptId,hint};
    }
    function label(key) {
      if (!action) return;
      caption.textContent = t(key);
      action.setAttribute('aria-label',t(key));
    }
    function endOffset(root,range) {
      const prefix = range.cloneRange();
      prefix.setStart(root,0);
      let length = 0;
      for (const node of textNodes(root,prefix)) {
        length += compact(node === prefix.endContainer ? node.data.slice(0,prefix.endOffset) : node.data).length;
      }
      return length;
    }
    // 完成后 ChatGPT 会重新编号 transcript-key。只统计本轮的说明段，不计搜索或工具步骤。
    function thoughtKey(root) {
      if (!root.matches(thoughtText)) return;
      const turn = root.closest('[data-turn-transcript],[data-turn-key],article');
      if (!turn) return 1;
      const parts = [...turn.querySelectorAll(thoughtText)].filter(node =>
        !node.parentElement.closest(thoughtText) && !node.closest(excluded));
      return parts.indexOf(root) + 1;
    }
    function selectedRow({root,range,text,answer}) {
      const container = scrollParent(root);
      const {id,hint} = identity(root);
      const top = Math.round(range.getBoundingClientRect().top + container.scrollTop - origin(container));
      const offset = endOffset(root,range);
      return {id,hint,answer,thought:thoughtKey(root),offset,top,text,chapter:chapterFor(root)};
    }
    function samePassage({id,hint,answer,thought,offset,top,text},other) {
      return !other.kind && other.answer === answer && other.thought === thought && other.text === text && other.offset === offset &&
        (id && other.id ? other.id === id : hint && other.hint ? hint === other.hint : Math.abs(other.top - top) < 6);
    }
    // 以当前绘制的原文位置为准。只重选整段才可删除，同文的另一处或局部选区仍可新建。
    function selectedExcerpt(selected = selection()) {
      if (!selected || session?.path !== location.pathname || !session.rows.length) return;
      const {root,range,text,answer} = selected;
      const needle = compact(text);
      let offset;
      return session.rows.find(row => {
        if (row.kind || row.answer !== answer || compact(row.text) !== needle) return false;
        const match = visible.get(row.uid);
        if (!match) return samePassage(selectedRow(selected),row);
        if (match.root !== root || match.range.collapsed) return false;
        offset ??= endOffset(root,range);
        return endOffset(root,match.range) === offset;
      });
    }
    function updateAction(selected) {
      clearFailure();
      menuUid = selectedExcerpt(selected)?.uid;
      label(menuUid ? 'removeExcerpt' : 'saveExcerpt');
    }
    function clearFailure() {
      if (!failure) return;
      failure.tip.remove();
      failure = null;
      action.removeAttribute('aria-disabled');
      action.title = t('excerptStyle');
      arrow.style.display = 'inline-block';
    }
    // 说明占用原样式条的位置，避免撑宽 ChatGPT 的菜单。只在同一个选区内保留重试意图。
    function failed(error,operation,patch) {
      const deleting = operation === 'excerptDeleteError';
      const {title,detail,message,disconnected} = excerptFailure(error,operation,
        failure ? 'excerptRepeated' : deleting ? 'excerptTryAgain' : 'excerptRetained');
      hidePalette();
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
      clearFailure();
      const tip = document.createElement('div');
      tip.setAttribute('data-refined-chatgpt-excerpt-error','');
      tip.popover = 'manual';
      tip.lang = action.lang;
      tip.setAttribute('role','alert');
      const heading = document.createElement('strong');
      heading.textContent = title;
      tip.append(heading,detail);
      failure = {tip,deleting,disconnected,patch};
      label(disconnected ? 'excerptOffline' : deleting ? 'retryRemoval' : 'retryExcerpt');
      if (disconnected) action.setAttribute('aria-disabled','true');
      action.removeAttribute('title');
      action.setAttribute('aria-label',caption.textContent + ' · ' + message);
      arrow.style.display = 'none';
      showMenu();
    }
    function feedback(key) {
      clearFailure();
      clearTimeout(feedbackTimer);
      label(key);
      feedbackTimer = setTimeout(() => {
        feedbackTimer = null;
        updateAction();
      },1500);
    }
    async function deleteSelected() {
      const target = action;
      hidePalette();
      if (selectedExcerpt()?.uid !== menuUid) return updateAction();
      try {
        await remove(menuUid);
        if (target === action) feedback('removedExcerpt');
      } catch (error) {
        if (target === action) failed(error,'excerptDeleteError');
      }
    }
    async function save(patch) {
      const selected = selection();
      if (!selected || session?.path !== location.pathname) return dismiss();
      const row = selectedRow(selected);
      const saved = selectedExcerpt(selected);
      const editing = menuUid && !feedbackTimer;
      if (failure && editing && saved?.uid !== menuUid) return updateAction(selected);
      const target = action;
      try {
        await write(rows => {
          const old = rows.find(other => saved ? other.uid === saved.uid : samePassage(row,other));
          if (old) return rows.map(entry => entry === old ? {...old,...patch,chapter:row.chapter || old.chapter} : entry);
          return [{uid:crypto.randomUUID(),...row,...ink.styleOf(patch)},...rows];
        });
        if (target !== action) return;
        if (editing && failure) feedback('styleSaved');
        else if (editing) updateAction();
        else feedback(session.key ? 'savedExcerpt' : 'tabExcerpt');
      } catch (error) {
        if (target === action) failed(error,editing ? 'styleError' : 'excerptError',patch);
      }
    }
    function hidePalette() {
      clearTimeout(hideTimer);
      palette?.remove();
      palette = paletteBar = null;
      action?.setAttribute('aria-expanded','false');
    }
    function leavePalette() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (palette && document.activeElement !== palette) hidePalette();
      },300);
    }
    function paletteHost(bar) {
      bar.classList.add('floating');
      const host = document.createElement('div');
      host.lang = action.lang;
      host.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;width:max-content';
      const style = document.createElement('style');
      style.textContent = ink.css;
      host.attachShadow({mode:'closed'}).append(style,bar);
      return host;
    }
    // 首次悬停前也要知道工具条会不会换行。按视口宽度复用实测高度，滚动时无需再建工具条。
    let measuredWidth, measuredHeight;
    function paletteHeight(width) {
      if (measuredWidth !== width) {
        const bar = ink.picker();
        bar.style.maxWidth = width-16+'px';
        const probe = paletteHost(bar);
        probe.style.visibility = 'hidden';
        document.body.append(probe);
        measuredHeight = probe.getBoundingClientRect().height;
        measuredWidth = width;
        probe.remove();
      }
      return measuredHeight;
    }
    function openPalette(keyboard = false) {
      clearTimeout(hideTimer);
      if (!action?.isConnected || failure) return;
      if (palette) {
        if (keyboard) paletteBar.querySelector('[aria-pressed=true]').focus({preventScroll:true});
        return;
      }
      const selected = selection();
      if (!selected || session?.path !== location.pathname) return;
      const saved = selectedExcerpt(selected);
      // 连续点线型和颜色时，首次写入可能还未完成。失败后仍要能恢复两次选择。
      let changes = {};
      const bar = paletteBar = ink.picker(saved,patch => {
        changes = {...changes,...patch};
        save(changes);
      });
      palette = paletteHost(bar);
      palette.setAttribute('data-refined-chatgpt-palette','');
      palette.popover = 'manual';
      palette.addEventListener('pointerenter',() => clearTimeout(hideTimer));
      palette.addEventListener('pointerleave',leavePalette);
      document.body.append(palette);
      palette.showPopover();
      action.setAttribute('aria-expanded','true');
      positionPalette(selected.range.getBoundingClientRect());
      if (keyboard) bar.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    }
    function positionPalette(bounds,clip = viewport(scrollParent(tracked.root),tracked.root)) {
      const rect = action.getBoundingClientRect();
      if (palette) paletteBar.style.maxWidth = clip.width-16+'px';
      const panel = palette || failure?.tip;
      if (failure) {
        panel.style.maxWidth = clip.width-16+'px';
        if (!panel.isConnected) {
          document.body.append(panel);
          panel.showPopover();
        }
      }
      const size = panel?.getBoundingClientRect();
      const height = size?.height ?? paletteHeight(clip.width);
      const above = rect.top - height - 7, below = rect.bottom + 7;
      const upwards = rect.top < bounds.top;
      const y = upwards && above >= 6 ? above : !upwards && below + height <= innerHeight - 6 ? below :
        upwards ? Math.min(bounds.bottom + 7,innerHeight - height - 6) : Math.max(6,bounds.top - height - 7);
      // 按最终落点指示方向，靠近视口边缘时面板可能翻到选区另一侧。
      const top = Math.max(6,y);
      const up = top + height / 2 < rect.top + rect.height / 2;
      arrow.style.transform = up ? 'rotate(45deg)' : 'rotate(225deg)';
      if (!panel) return;
      panel.style.left = Math.max(clip.left+8,Math.min(rect.left,clip.right - size.width - 8))+'px';
      panel.style.top = top+'px';
    }
    function dismiss() {
      tracked = null;
      pendingPath = null;
      layout.disconnect();
      cancelAnimationFrame(menuFrame);
      menuFrame = null;
      hidePalette();
      clearTimeout(timer);
      timer = null;
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
      observer.disconnect();
      clearFailure();
      action?.remove();
      action = null;
    }
    function createAction(selected) {
      action = document.createElement('button');
      action.type = 'button';
      action.setAttribute('data-refined-chatgpt-excerpt','');
      action.lang = globalThis.RefinedChatGPTI18n.locale;
      if (logoURL) {
        const logo = document.createElement('img');
        logo.alt = '';
        logo.draggable = false;
        logo.style.cssText = 'display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-inline-end:4px;flex:none;pointer-events:none';
        logo.addEventListener('error', () => logo.remove());
        logo.src = logoURL;
        action.append(logo);
      }
      caption = document.createElement('span');
      arrow = document.createElement('span');
      arrow.style.cssText = 'display:inline-block;width:6px;height:6px;margin:0 3px 0 7px;border:solid currentColor;border-width:1.4px 0 0 1.4px;opacity:.7';
      arrow.setAttribute('aria-hidden','true');
      action.append(caption,arrow);
      action.title = t('excerptStyle');
      action.setAttribute('aria-expanded','false');
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
      updateAction(selected);
      for (const type of ['pointerdown','mousedown']) action.addEventListener(type, e => {
        e.preventDefault();
        e.stopPropagation();
      });
      action.addEventListener('pointerenter',event => {
        if (!event.isTrusted || event.pointerType !== 'mouse') return;
        if (!event.currentTarget.popover) event.currentTarget.style.backgroundColor = 'color-mix(in srgb,currentColor 8%,transparent)';
        openPalette();
      });
      action.addEventListener('pointerleave',event => {
        if (!event.currentTarget.popover) event.currentTarget.style.removeProperty('background-color');
        leavePalette();
      });
      action.addEventListener('keydown',event => {
        if (event.isTrusted && event.key === 'ArrowDown') {
          event.preventDefault();
          event.stopPropagation();
          openPalette(true);
        }
      });
      action.addEventListener('click',event => {
        event.preventDefault();
        event.stopPropagation();
        if (!event.isTrusted || event.currentTarget !== action) return;
        if (event.target === arrow) return openPalette();
        // 防止快速双击在保存后立刻删除，或在删除后又存回去。
        if (feedbackTimer) return;
        if (failure) {
          if (failure.disconnected) return;
          if (failure.deleting) return deleteSelected();
          return save(failure.patch);
        }
        if (menuUid) return deleteSelected();
        openPalette();
        save();
      });
    }
    function attachAction(native) {
      if (action.isConnected && (native ? action.nextElementSibling === native.first : action.matches(':popover-open'))) return;
      action.remove();
      action.removeAttribute('popover');
      action.removeAttribute('style');
      action.className = '';
      if (native) {
        const style = getComputedStyle(native.el);
        action.className = native.el.className;
        Object.assign(action.style,{
          font:style.font,color:style.color,height:style.height,paddingInline:style.paddingInline,
          whiteSpace:'nowrap',cursor:'pointer',flex:'none',borderStartEndRadius:'0',borderEndEndRadius:'0',
          borderInlineEnd:'1px solid color-mix(in srgb,currentColor 10%,transparent)'
        });
        native.first.before(action);
      } else {
        // 没有原生选区菜单时，紧贴选区展示独立按钮。原生菜单迟到时会移入其中。
        action.popover = 'manual';
        action.style.cssText = 'position:fixed;inset:auto;margin:0;cursor:pointer;font:500 14px/1.4 system-ui;padding:6px 11px;border-radius:9px;border:1px solid #8883;color-scheme:light dark;background:light-dark(white,#303030);color:light-dark(#171717,#fafafa);box-shadow:0 3px 12px #0002';
        document.body.append(action);
        action.showPopover();
      }
    }
    function showMenu() {
      cancelAnimationFrame(menuFrame);
      menuFrame = null;
      // 位置变化只读取已有 Range 的布局。选区变化和实际写入时才重新核对全文。
      if (!tracked?.root.isConnected || tracked.range.collapsed || !session || session.path !== location.pathname) return dismiss();
      const rect = tracked.range.getBoundingClientRect();
      const container = scrollParent(tracked.root);
      const clip = viewport(container,tracked.root);
      if (rect.bottom <= clip.top || rect.top >= clip.bottom || rect.right <= clip.left || rect.left >= clip.right) {
        hidePalette();
        failure?.tip.remove();
        action?.remove();
        return;
      }
      const native = nativeAction(rect,clip);
      if (!native && timer && !action) return;
      if (!action) createAction(tracked);
      attachAction(native);
      if (!native) {
        const {width,height} = action.getBoundingClientRect();
        action.style.left = Math.max(clip.left+6,Math.min(rect.left,clip.right-width-6)) + 'px';
        action.style.top = Math.max(6,rect.top > height+8 ? rect.top-height-6 : Math.min(innerHeight-height-6,rect.bottom+6)) + 'px';
      }
      positionPalette(rect,clip);
    }
    function scheduleMenu() {
      if (tracked && !menuFrame) menuFrame = requestAnimationFrame(showMenu);
    }
    function selectedTextChanged() {
      if (selecting) return;
      const selected = selection();
      // pointerup 后浏览器可能再次通知完全相同的选区，不重复拆装按钮。
      if (selected && tracked && selected.root === tracked.root && selected.text === tracked.text &&
          selected.range.compareBoundaryPoints(Range.START_TO_START,tracked.range) === 0 &&
          selected.range.compareBoundaryPoints(Range.END_TO_END,tracked.range) === 0) return;
      dismiss();
      if (!selected) return;
      // 新对话的 selectionchange 可能早于同一帧的目录初始化。切换完成后重新校验选区。
      if (session?.path !== location.pathname) {
        pendingPath = location.pathname;
        return;
      }
      tracked = selected;
      layout.observe(tracked.root);
      layout.observe(viewport(scrollParent(tracked.root),tracked.root).region);
      observer.observe(document.body,{childList:true,subtree:true,
        attributeFilter:['hidden','aria-hidden','class','style','data-selection-popup','data-selection-shortcut']});
      // 只在首次展示时给原生菜单留出时间。后续切换宿主时复用同一个按钮和保存状态。
      timer = setTimeout(() => { timer = null; scheduleMenu(); },120);
      showMenu();
    }
    document.addEventListener('selectionchange',selectedTextChanged,{signal});
    document.addEventListener('pointerdown', e => {
      // 原生按钮按下时保留菜单宽度，避免松手前布局移动导致点击落空。
      if (e.target === palette || action?.contains(e.target) || (action && !action.popover && action.parentElement?.contains(e.target))) return;
      selecting = true;
      dismiss();
    },{capture:true,signal});
    document.addEventListener('pointerup', e => {
      if (!selecting) return;
      selecting = false;
      selectedTextChanged();
    },{capture:true,signal});
    document.addEventListener('pointercancel', () => { selecting = false; },{capture:true,signal});
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (palette) {
        const focus = document.activeElement === palette;
        hidePalette();
        if (focus) action?.focus({preventScroll:true});
      } else dismiss();
    },{capture:true,signal});
    window.addEventListener('scroll',scheduleMenu,{capture:true,signal});
    window.addEventListener('resize',scheduleMenu,{signal});

    // 跳转和常驻标记共用定位逻辑。每条消息只读取一次正文，多个相同短语按原位置区分。
    function matches(rows, watched) {
      const found = new Map();
      for (const selector of [assistant,prompt,thoughtText]) {
        const thinking = selector === thoughtText;
        const entries = rows.filter(row => !row.kind && row.answer === (selector !== prompt) && !!row.thought === thinking);
        if (!entries.length) continue;
        for (const root of threadNodes(selector)) {
          if (root.parentElement?.closest(selector) || root.closest(thinking ? controlsOrHidden : skip) ||
              (selector !== prompt && root.closest(prompt))) continue;
          const {id,hint} = identity(root);
          const key = thinking && thoughtKey(root);
          const candidates = entries.filter(row => (!thinking || row.thought === key) &&
            (row.id ? row.id === id : !row.hint || row.hint === hint));
          if (!candidates.length) continue;
          watched?.add(root);
          const nodes = [...textNodes(root)];
          const text = nodes.map(node => compact(node.data)).join('');
          for (const row of candidates) {
            const range = rangeOf(nodes,text,row);
            if (!range) continue;
            const container = scrollParent(root);
            const top = range.getBoundingClientRect().top + container.scrollTop - origin(container);
            const distance = Math.abs(row.top - top);
            if (!found.has(row) || distance < found.get(row).distance) found.set(row,{root,range,container,top,distance});
          }
        }
      }
      return found;
    }
    function locate(row) {
      return row.kind ? figures.locate(row) : matches([row]).get(row);
    }

    const message = assistant + ',' + prompt + ',' + thoughtText;
    let watched = new WeakSet(), frame, flashTimer, flashing, removeFlash;
    const active = [];
    const visible = new Map();
    const mutations = new MutationObserver(records => {
      if (frame) return;
      // 仅跟踪摘记所在消息的正文变化，以及虚拟滚动造成的消息增删和标识复用。
      if (records.some(record => {
        const target = element(record.target);
        for (let node = target; node; node = node.parentElement) {
          if (watched.has(node)) return true;
        }
        if (record.type === 'attributes') return target.matches(message) || target.querySelector(message);
        return [...record.addedNodes,...record.removedNodes].some(node =>
          node.nodeType === Node.ELEMENT_NODE && (node.matches(message) || node.querySelector(message)));
      })) frame = requestAnimationFrame(paint);
    });
    function paint() {
      frame = null;
      watched = new WeakSet();
      const rows = session.rows;
      const found = matches(rows,watched);
      for (const remove of active) remove();
      active.length = 0;
      visible.clear();
      for (const row of rows) {
        const match = found.get(row);
        if (!match) continue;
        visible.set(row.uid,match);
        const {line,color} = ink.styleOf(row);
        const name = 'refined-chatgpt-excerpt-'+line+'-'+color;
        active.push(addMark(name,match.range));
      }
      if (flashing) {
        const range = found.get(flashing)?.range;
        if (range) markJump(range);
        else clearFlash();
      }
    }
    function syncHighlights() {
      figures.refresh();
      if (!CSS.highlights) return;
      mutations.disconnect();
      cancelAnimationFrame(frame);
      paint();
      if (session.rows.some(row => !row.kind)) mutations.observe(scope,{subtree:true,childList:true,characterData:true,
        attributeFilter:['data-message-id','data-turn-id','data-turn-key','data-virtualized-turn','data-testid',
          'data-turn','data-message-author-role','data-chatgpt-user-message','data-chatgpt-assistant-response','data-turn-response',
          'data-final-response','data-turn-transcript','data-response-body','data-markdown-animated','data-turn-section',
          'data-turn-recap','data-markdown-text-style','data-selected-text-overlay-target','data-transcript-key',
          'data-history-section','data-open','aria-hidden','hidden','inert','class']});
    }
    function clearFlash() {
      clearTimeout(flashTimer);
      flashing = null;
      removeFlash?.();
      removeFlash = null;
    }
    function markJump(range) {
      removeFlash?.();
      removeFlash = addMark('refined-chatgpt-excerpt-jump-'+ink.styleOf(flashing).color,range,1);
    }
    function flash(row,{node,range}) {
      if (node) {
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) node.animate([
          {outline:'3px solid #3b82f6',outlineOffset:'3px'},
          {outline:'3px solid transparent',outlineOffset:'6px'}
        ],{duration:850,easing:'ease-in'});
        return;
      }
      if (!CSS.highlights || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      clearFlash();
      flashing = row;
      markJump(range);
      flashTimer = setTimeout(clearFlash,700);
    }
    signal.addEventListener('abort',() => {
      session = null;
      unwatch?.();
      dismiss();
      mutations.disconnect();
      cancelAnimationFrame(frame);
      clearFlash();
      for (const remove of active) remove();
    });
    return {navigate,remove,locate,flash,restyle,rootFor:row => visible.get(row.uid)?.root};
  };
})();
