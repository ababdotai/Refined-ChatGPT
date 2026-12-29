// 用户确认摘记、选定样式或保存笔记时才写入。正文定位使用消息标识、文字偏移和滚动位置。
(() => {
  'use strict';
  const sites = globalThis.RefinedChatGPTPlatforms;
  const {t,excerptFailure} = globalThis.RefinedChatGPTI18n;
  const ink = globalThis.RefinedChatGPTExcerptStyle;
  const notes = globalThis.RefinedChatGPTNotes;
  const {storage,expired,incognito} = globalThis.RefinedChatGPTContext;
  const guard = globalThis.RefinedChatGPTSaveGuard;
  const {prompt,assistant,thought,thoughtText,excluded,viewport} = globalThis.RefinedChatGPTMessages;
  const controlsOrHidden = excluded + ',input,textarea,button,[role="button"],[role="toolbar"],nav,dialog,[hidden],[inert],' +
    '[aria-hidden="true"],.sr-only,.hidden,script,style,[data-refined-chatgpt-copy],[data-selection-popup]';
  const skip = thought + ',' + controlsOrHidden;
  const compact = text => text.replace(/\s/g,'');
  const element = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const menuLabel = /^(?:(?:询问|問問|詢問|提问|ask)\s*chatgpt|在(?:侧边|側邊)聊天中提[问問]|ask in (?:a )?side chat)$/i;
  const adapters = globalThis.RefinedChatGPTNative;
  const popup = adapters?.selectionGroup || '[data-selection-popup]';
  const controls = adapters?.selectionControl || '[data-selection-shortcut],button,[role="button"],[role="menuitem"],[class~="cursor-pointer"]';

  const {mathSelector,mathInfo,citationSelector} = globalThis.RefinedChatGPTCopy;
  const formula = mathSelector + ',[data-math-source]';
  const block = 'p,li,div,blockquote,pre,td,th,h1,h2,h3,h4,h5,h6,.katex-display';
  // 引用徽标可能是不可选的链接，普通正文链接仍按文字处理。
  function badge(node) {
    return node.matches(citationSelector) || (node.matches('a,[role="link"],span') &&
      !node.matches(formula) && getComputedStyle(node).userSelect === 'none');
  }

  // 混排选区、偏移和回跳共用同一套映射。旧摘记沿用原来的纯文本坐标，不改写存储。
  function passage(root,range,rich) {
    const nodes = [], gaps = [];
    let mixed = false, blocked = false, newline = false;
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,node => {
      if (range && !range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      if (rich && badge(node)) {
        mixed = true;
        gaps.push(node);
        return NodeFilter.FILTER_REJECT;
      }
      if (node.matches(skip)) {
        if (rich && range && node.textContent.trim() && !node.matches('[hidden],.hidden,.sr-only,script,style') &&
            node.checkVisibility({visibilityProperty:true})) blocked = true;
        return NodeFilter.FILTER_REJECT;
      }
      // CSS 隐藏的副本不一定带 hidden。display:contents 自身没有盒子，仍要检查子节点。
      if (rich && !node.checkVisibility({visibilityProperty:true}) && getComputedStyle(node).display !== 'contents') {
        if (node.textContent.trim()) mixed = true;
        return NodeFilter.FILTER_REJECT;
      }
      if (rich && node.matches(formula) && !node.closest('pre,code')) {
        // 可见排版层通常 aria-hidden，另有一份 MathML 和 TeX。整式只取一次。
        const {tex,display,linear,readable} = mathInfo(node);
        const source = (tex || node.dataset.mathSource || '').trim();
        const fence = display || node.dataset.mathDisplay === 'true' ? '$$' : '$';
        const data = source ? fence + source + fence : linear || readable || node.querySelector('.katex-html')?.textContent;
        if (data) {
          mixed = true;
          nodes.push({node,data,newline});
          newline = false;
          return NodeFilter.FILTER_REJECT;
        }
      }
      if (rich && node.localName === 'br') newline = true;
      return NodeFilter.FILTER_SKIP;
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      nodes.push({node,data:node.data,newline});
      newline = false;
    }
    return {nodes,gaps,mixed,blocked};
  }
  function startAt(range,node,offset) {
    if (node.nodeType === Node.TEXT_NODE) range.setStart(node,offset);
    else range.setStartBefore(node);
  }
  function endAt(range,node,offset) {
    if (node.nodeType === Node.TEXT_NODE) range.setEnd(node,offset);
    else range.setEndAfter(node);
  }

  function readSelection(inThread) {
    const sel = getSelection();
    if (sel?.rangeCount !== 1 || sel.isCollapsed) return;
    const raw = sel.getRangeAt(0);
    let common = element(raw.commonAncestorContainer);
    // 选区的两端也可能都在公式的可见层。
    let math;
    while ((math = common?.closest(formula))) common = math.parentElement;
    if (!common || common.closest(controlsOrHidden + ',' + citationSelector)) return;
    const text = sel.toString().trim();
    if (!text) return;
    const {nodes,gaps,mixed,blocked} = passage(common,raw,true);
    // 三击末段时终点可能在回答外的占位元素，反向拖选也一样。只收紧副本，
    // 保留原生选区和换行，并核对没有裁掉另一条消息或不可摘记的可见文字。
    const range = raw.cloneRange();
    const visibleText = compact(text);
    let root, answer, last, end, previous, cursor = 0, included = '';
    for (const {node,data,newline} of nodes) {
      // 元素的 DOM 偏移量是子节点数，不能当作公式源码的字符下标。
      const plain = node.nodeType === Node.TEXT_NODE;
      const from = plain && node === raw.startContainer ? raw.startOffset : 0;
      const to = plain && node === raw.endContainer ? raw.endOffset : data.length;
      const part = data.slice(from,to);
      if (!part.trim()) {
        if (root) included += part;
        continue;
      }
      const start = element(node);
      if (!root) {
        answer = !start.closest(prompt);
        if (start.closest(controlsOrHidden)) return;
        const selector = !answer ? prompt : start.closest(thought) ? thoughtText : assistant;
        root = start.closest(selector);
        if (!root) return;
        while (root.parentElement?.closest(selector)) root = root.parentElement.closest(selector);
        if (!inThread(root)) return;
        startAt(range,node,from + part.length - part.trimStart().length);
      }
      if (!root.contains(node)) return;
      if (mixed) {
        // 允许公式的排版文字和源码不同，周围的正文仍须按顺序出现在浏览器选区中。
        if (plain) {
          const value = compact(part);
          const index = visibleText.indexOf(value,cursor);
          if (index < 0) return;
          cursor = index + value.length;
        }
        const current = start.closest(block);
        if (last && (newline || previous !== current)) included = included.trimEnd() + '\n';
        previous = current;
      }
      included += part;
      last = node;
      end = from + part.trimEnd().length;
    }
    if (!root) return;
    // 只有同一条消息内的已知混排允许重建文字。未知控件和跨消息仍拒绝。
    if (mixed ? blocked || !root.contains(common) : compact(included) !== visibleText) return;
    endAt(range,last,end);
    if (range.getClientRects().length) return {root,range,text:mixed ? included.trim() : text,answer,mixed,gaps};
  }

  // 页面选区在块间可能包含额外换行，而 DOM 文本直接相连。仅匹配时忽略空白，
  // 实际保存的仍是用户看到的选中文字。相同短语以距原偏移最近的一次为准。
  function rangeOf(nodes, text, row, layout) {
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
    for (const {node,data} of nodes) {
      for (let i = 0; i < data.length; i++) {
        if (/\s/.test(data[i])) continue;
        if (index === best) startAt(range,node,i);
        if (++index === best + needle.length) {
          endAt(range,node,i + 1);
          if (layout?.watch(range.startContainer.parentElement) || layout?.watch(node.parentElement)) return;
          if (range.getClientRects().length) return range;
          return;
        }
      }
    }
  }

  // 新版原生选区菜单有专用标记，不依赖语言、按钮数或是否提供侧边聊天。
  // 旧版才匹配操作名，且必须处于选区附近的浮层，避免误改普通按钮。
  function nativeAction(rect,clip) {
    if (adapters) return adapters.selection(rect,clip);
    return findAction(document.querySelectorAll(popup + ' :is(' + controls + '),[data-selection-shortcut]'),rect,clip,true)
      || findAction(document.querySelectorAll(controls),rect,clip,false);
  }
  function findAction(candidates,rect,clip,marked) {
    for (const el of candidates) {
      if (el.matches('[data-refined-chatgpt-excerpt],[data-refined-chatgpt-write-note]')) continue;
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
      // 菜单末尾可能有隐藏的占位或 Portal。只用可见的原生操作判断是否同排。
      const row=first.parentElement;
      const items=[...row.querySelectorAll(controls)].filter(item=>
        !item.closest('[data-refined-chatgpt-excerpt],[data-refined-chatgpt-write-note]') &&
        item.offsetWidth && item.offsetHeight && item.checkVisibility({visibilityProperty:true}));
      return {el,first,row,items,shell:group};
    }
  }

  // 定位仍然用一个连续范围。绘制时断开引用标签，避免笔记预览、常驻标记或回跳染到来源按钮。
  function paintedRanges(range,gaps) {
    const parts = [];
    let rest = range;
    for (const gap of gaps || []) {
      if (!rest.intersectsNode(gap)) continue;
      const before = rest.cloneRange();
      before.setEndBefore(gap);
      parts.push(before);
      rest = rest.cloneRange();
      rest.setStartAfter(gap);
    }
    return [...parts,rest];
  }
  // CSS.highlights 是全页共享的。同色摘记放在同一个 Highlight，按栏移除自己的 Range。
  function addMark(name,range,gaps,priority = 0) {
    let mark = CSS.highlights.get(name);
    if (!mark) {
      mark = new Highlight();
      mark.priority = priority;
      CSS.highlights.set(name,mark);
    }
    let parts = paintedRanges(range,gaps);
    for (const part of parts) mark.add(part);
    function remove() {
      for (const part of parts) mark.delete(part);
      if (!mark.size && CSS.highlights.get(name) === mark) CSS.highlights.delete(name);
    }
    // 正文重排时只替换本栏的范围。保持同一个 Highlight、其他栏和原有到期时间。
    remove.replace = (next,gaps) => {
      for (const part of parts) mark.delete(part);
      parts = paintedRanges(next,gaps);
      for (const part of parts) mark.add(part);
    };
    return remove;
  }

  globalThis.RefinedChatGPTExcerpts = function({turnInfo,scrollParent,origin,chapterFor,singleTurn,sourceInfo,changed,painted,icon,threadNodes,inThread,scope,signal}) {
    const initialPath=sites.session();
    const selection = () => readSelection(inThread);
    const previews = globalThis.RefinedChatGPTNotePreviews({icon,scrollParent,editNote,signal});
    const figures = globalThis.RefinedChatGPTFigures({identity,scrollParent,origin,chapterFor,icon,current:()=>session,write,remove,
      threadNodes,scope,signal,showNotes:previews.blocks});
    let session, action, caption, arrow, menuUid, palette, paletteBar, timer, feedbackTimer, hideTimer, selecting = false;
    let tracked, menuFrame, failure, pendingPath, menuShell;
    let noteAction, noteCaption, tray, removeDraft;
    const backup = Symbol();
    const failedText = new Set();
    let previousText = [];
    function backupText(current) {
      const local = current.key ? [] : current.rows;
      guard.hold(backup,previousText.concat(local,Array.from(failedText,text=>({text}))));
    }
    const marker='[data-refined-chatgpt-excerpt],[data-refined-chatgpt-write-note],[data-refined-chatgpt-selection]';
    const ours = el => el===action || el===noteAction || el===tray;
    // 旧浮层已经被移除时，变量 tray 可能已指向新的浮层。忽略这次拆卸，避免反复试插。
    const moved = el => ours(el) || (!el.isConnected && el.matches?.(marker));
    function removeClones() {
      for (const copy of document.querySelectorAll(marker)) if (!ours(copy)) copy.remove();
    }
    const layout = new ResizeObserver(scheduleMenu);
    const observer = new MutationObserver(records => {
      if (!tracked) return;
      // 移动带图标的按钮会令内容块重新检查图片、更新书签的 aria-label。
      // 这些扩展自己的更新不应再次触发「试插入 → 回退」。
      if (action?.isConnected && noteAction?.isConnected) records=records.filter(record=>
        !element(record.target)?.closest('[data-refined-chatgpt-figure],[data-refined-chatgpt-copy],'+marker) &&
        (record.type!=='childList' || [...record.addedNodes,...record.removedNodes].some(node=>!moved(node))));
      if (!records.length) return;
      if (adapters && records.some(r=>r.addedNodes.length)) removeClones();
      const needsMount = !action?.isConnected || !noteAction?.isConnected || !!tray;
      const menuChanged = records.some(record => {
        const target = element(record.target);
        if (!target) return false;
        if (action?.contains(target) || noteAction?.contains(target) || target === palette || target === tray) return false;
        if (needsMount && adapters && (adapters.menuText(target) ||
            [...record.addedNodes].some(adapters.menuText))) return true;
        if (adapters && (menuShell?.contains(target) || target.closest(controls) ||
            (record.type==='attributes' && target.querySelector(controls)))) return true;
        if (target.closest(popup) || (target === action?.parentElement && target !== document.body)) return true;
        if (record.type === 'attributes') {
          // 浮层可能先隐藏挂载，随后在外层容器上设置显示状态或定位。
          return target.matches(controls) || target.contains(action) || (needsMount && target.querySelector(popup));
        }
        return [...record.addedNodes,...record.removedNodes].some(node =>
          node.nodeType === Node.ELEMENT_NODE && !ours(node) && (node.matches(controls) || node.querySelector(controls)));
      });
      // 页面可能在自己的动画帧内才挂载菜单。此时再排一帧会先画出窄菜单，
      // 随后整个操作行横移。首次插入、重建和从独立按钮切换都在本次绘制前完成。
      if (needsMount && (menuChanged || (action && (!action.isConnected || !noteAction.isConnected)))) showMenu();
      else if (menuChanged || records.some(record => record.target.contains(tracked.root))) scheduleMenu();
    });
    function receive(value,initial=false) {
      session.revision++;
      session.rows = Array.isArray(value) ? value.filter(row => row && typeof row.text === 'string' &&
        row.text.trim() && Number.isFinite(row.top) && Number.isInteger(row.offset)) : [];
      if (initial) {
        // 仅允许文档首次读取时已有的 UID。换页、重绘、当前页新增和其他标签写入不能获得这项资格。
        session.restore=new Map(session.rows.filter(row=>row.uid && row.answer && !row.kind && !row.id &&
          row.chapter?.reply && row.chapter.anchor && !row.chapter.id && !row.chapter.repeated && !row.chapter.rebind)
          .map(row=>[row.uid,null]));
      }
      syncHighlights();
      if (action && !feedbackTimer && !failure) updateAction();
      changed(session.rows);
    }
    function navigate(cacheKey) {
      const key = cacheKey?.replace(/^outline:/,'excerpts:');
      if (session && session.path === sites.session() && session.key === key) return;
      removeDraft?.();
      const resume = pendingPath === sites.session();
      const initial=!!sites.adapter && !session && sites.session()===initialPath;
      dismiss();
      // 同一地址恢复会话标识时，仍可备份之前的临时文字，但不猜测其所属话题。
      if (session && session.path !== sites.session()) {
        guard.hold(backup,[]);
        failedText.clear();
        previousText = [];
      } else if (session && !session.key) {
        previousText = previousText.concat(session.rows.map(({text,note})=>({text,note})));
      }
      const current = session = {path:sites.session(),key,rows:[],revision:0};
      syncHighlights();
      changed([]);
      if (resume) selectedTextChanged();
      if (key) storage.get(key).then(rows => {
        if (session === current && !current.revision) receive(rows,initial);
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
    function write(transform,passage) {
      const current = session;
      const task = guard.writing(async () => {
        await current.pending;
        try { return await apply(current,transform); }
        catch (error) {
          // 失效的页面不能重试存储。即使选区消失，仍可手动带走本次选择的文字。
          if (passage && expired(error) && current === session) {
            failedText.add(passage.text);
            backupText(current);
          }
          throw error;
        }
      });
      current.pending = task.catch(() => {});
      return task;
    }
    async function apply(current,transform) {
      if (expired()) throw Error('Extension context invalidated.');
      const {key} = current;
      const old = key ? await storage.get(key) : current.rows;
      if (session !== current || current.path !== sites.session()) return false;
      if (old != null && !Array.isArray(old)) throw new notes.Changed();
      const previous = old || [];
      const rows = transform(previous);
      // 文字与内容块共用这条写入路径。只为新建的记录补充来源，改笔型时保留原时间。
      if (rows.length > previous.length) {
        if (key) Object.assign(rows[0],sourceInfo());
        rows[0].createdAt = Date.now();
      }
      if (key) await storage.set({[key]:rows});
      if (session === current && JSON.stringify(current.rows) !== JSON.stringify(rows)) receive(rows);
      if (!key && session === current) backupText(current);
      return true;
    }
    function remove(uid,expected = '') {
      return write(rows => {
        const matches = rows.filter(row => row.uid === uid);
        if (matches.length > 1 || notes.text(matches[0]) !== expected) throw new notes.Changed();
        return rows.filter(row => row.uid !== uid);
      });
    }
    function restyle(uid,patch) {
      return write(rows => rows.map(row => row.uid === uid ? {...row,...patch} : row));
    }
    function identity(root) {
      const {id,hint} = turnInfo(root);
      if (sites.adapter) return {id,hint};
      // 有些回答没有自己的 ID，但与提问共用一个轮次容器。
      const owner = root.closest('article,[data-turn-key],[data-virtualized-turn]');
      const promptId = !id && owner?.querySelector('[data-message-author-role="user"][data-message-id]')?.dataset.messageId;
      return {id:id || promptId,hint};
    }
    function label(key) {
      if (!action) return;
      caption.textContent = t(key);
      action.setAttribute('aria-label',t(key));
      if (!failure) action.title = caption.textContent+' · '+t('excerptStyle');
    }
    function endOffset(root,range,mixed) {
      const prefix = range.cloneRange();
      prefix.setStart(root,0);
      let length = 0;
      for (const {node,data} of passage(root,prefix,mixed).nodes) {
        length += compact(node === prefix.endContainer ? data.slice(0,prefix.endOffset) : data).length;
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
    function selectedRow({root,range,text,answer,mixed}) {
      const container = scrollParent(root);
      const {id,hint} = identity(root);
      const top = Math.round(range.getBoundingClientRect().top + container.scrollTop - origin(container));
      const offset = endOffset(root,range,mixed);
      return {id,hint,answer,thought:thoughtKey(root),offset,top,text,...(mixed && {mixed:true}),chapter:chapterFor(root)};
    }
    function samePassage({id,hint,answer,thought,offset,top,text,chapter},other) {
      return !other.kind && other.answer === answer && other.thought === thought && other.text === text && other.offset === offset &&
        (sites.adapter ? globalThis.RefinedChatGPTMessages.sameOwner(other,{id,chapter}) :
          id && other.id ? other.id === id : hint && other.hint ? hint === other.hint : Math.abs(other.top - top) < 6);
    }
    // 单轮无消息 ID 时，刷新会丢失挂载身份。必须同时核对同一会话、唯一问答、
    // 完整问答指纹和选区。只在内存中绑定到本次挂载，不把随机实例当成跨文档 ID。
    function owner(row,target,root,allowRestore=false) {
      if (globalThis.RefinedChatGPTMessages.sameOwner(row,target)) return true;
      const chapter=target.chapter, saved=row.chapter;
      if (!session.restore?.has(row.uid) || session.path!==sites.session() || !session.key ||
          row.id || saved?.id || saved?.repeated || target.id || !chapter?.instance || chapter.repeated || chapter.id ||
          !saved?.anchor || saved.anchor!==chapter.anchor || !saved.reply || saved.reply!==chapter.reply) return false;
      const bound=session.restore.get(row.uid);
      if (bound) return bound===chapter.instance;
      if (!allowRestore || !singleTurn() || globalThis.RefinedChatGPTMessages.isStreaming(root)) return false;
      if (session.rows.some(other=>other!==row && !other.kind && other.answer &&
          other.chapter?.anchor===saved.anchor && other.chapter.reply===saved.reply &&
          other.offset===row.offset && compact(other.text)===compact(row.text))) return false;
      const replies=threadNodes(assistant).filter(node=>!node.parentElement?.closest(assistant) && !node.closest(prompt));
      return replies.length===1 && replies[0]===root;
    }
    // 以当前绘制的原文位置为准。只重选整段才可删除，同文的另一处或局部选区仍可新建。
    function selectedExcerpt(selected = selection()) {
      if (!selected || session?.path !== sites.session() || !session.rows.length) return;
      const {root,range,text,answer} = selected;
      const needle = compact(text);
      const target = sites.adapter && {...identity(root),chapter:chapterFor(root)};
      let offset;
      return session.rows.find(row => {
        if (row.kind || row.answer !== answer || compact(row.text) !== needle) return false;
        if (target && !owner(row,target,root)) return false;
        const match = visible.get(row.uid);
        if (!match) return samePassage(selectedRow(selected),row);
        if (match.root !== root || match.range.collapsed) return false;
        offset ??= endOffset(root,range,selected.mixed);
        return endOffset(root,match.range,selected.mixed) === offset;
      });
    }
    function updateAction(selected) {
      clearFailure();
      const saved = selectedExcerpt(selected);
      menuUid = saved?.uid;
      label(menuUid ? 'removeExcerpt' : 'saveExcerpt');
      const key = notes.text(saved) ? 'editNote' : 'writeNote';
      noteCaption.textContent = noteAction.title = t(key);
      noteAction.setAttribute('aria-label',t(key));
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
      const saved = selectedExcerpt();
      if (saved?.uid !== menuUid) return updateAction();
      if (notes.text(saved) && !window.confirm(t('noteDeleteBoth'))) return;
      try {
        await remove(menuUid,notes.text(saved));
        if (target === action) feedback('removedExcerpt');
      } catch (error) {
        if (target === action) failed(error,'excerptDeleteError');
      }
    }
    async function save(patch) {
      const selected = selection();
      if (!selected || session?.path !== sites.session()) return dismiss();
      const row = selectedRow(selected);
      const saved = selectedExcerpt(selected);
      if (patch) session.ink = {...ink.styleOf(saved || session.ink),...patch};
      const style = ink.styleOf(session.ink);
      const editing = menuUid && !feedbackTimer;
      if (failure && editing && saved?.uid !== menuUid) return updateAction(selected);
      const target = action;
      try {
        const written = await write(rows => {
          const old = rows.find(other => saved ? other.uid === saved.uid : samePassage(row,other));
          if (old) return rows.map(entry => entry === old ? {...old,...patch,chapter:row.chapter || old.chapter} : entry);
          return [{uid:crypto.randomUUID(),...row,...style},...rows];
        },saved ? null : row);
        if (!written || target !== action) return;
        if (editing && failure) feedback('styleSaved');
        else if (editing) updateAction();
        else feedback(session.key ? 'savedExcerpt' : 'tabExcerpt');
      } catch (error) {
        if (target === action) failed(error,editing ? 'styleError' : 'excerptError',patch);
      }
    }
    // 聚焦输入框会折叠原生选区。打开前只取定位快照，点保存时才新建或更新。
    function editNote(saved,{passage,anchor,panel,source}) {
      const current = session;
      if (!current || current.path !== sites.session()) return;
      if (!notes.ready()) return;
      const range = passage && tracked.range.cloneRange();
      const gaps = tracked?.gaps;
      const root = passage ? tracked.root : source;
      const row = saved || {...passage,...ink.styleOf(current.ink)};
      dismiss();
      if (range) getSelection().removeAllRanges();
      // 临时绘制只持续到气泡关闭，取消、切换话题和脚本卸载都不保留标记。
      function preview(style) {
        removeDraft?.();
        removeDraft = null;
        if (style && CSS.highlights && session===current && root.isConnected && !range.collapsed) {
          removeDraft = addMark('refined-chatgpt-excerpt-'+style.line+'-'+style.color,range,gaps);
        }
      }
      notes.open(row,async (value,style) => {
        if (session !== current || signal.aborted) throw new notes.Changed();
        const written = await write(rows => {
          if (saved) return notes.update(rows,saved,value);
          const matches = rows.filter(other => samePassage(passage,other));
          if (!matches.length) {
            return [{uid:crypto.randomUUID(),...passage,...style,note:value},...rows];
          }
          // 先选颜色后立即写笔记时，样式写入可能还在队列中。
          if (matches.length !== 1 || notes.text(matches[0])) throw new notes.Changed();
          return notes.update(rows,matches[0],value);
        });
        if (!written) throw new notes.Changed();
        if (!saved) current.ink = style;
      },{notice:current.key ? null : incognito || sites.isPrivate() ? 'notePrivate' :
          storage ? 'noteUnconfirmed' : 'noteNoStorage',
        anchor:range || anchor,panel,preview:saved ? null : preview,
        bounds:root && (()=>root.isConnected && viewport(scrollParent(root),root))});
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
      if (!selected || session?.path !== sites.session()) return;
      const saved = selectedExcerpt(selected);
      // 连续点线型和颜色时，首次写入可能还未完成。失败后仍要能恢复两次选择。
      let changes = {};
      const bar = paletteBar = ink.picker(saved || session.ink,patch => {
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
      const shell=sites.key==='gemini' && menuShell?.getBoundingClientRect();
      const above = Math.min(rect.top,shell?.top ?? rect.top) - height - 7;
      const below = Math.max(rect.bottom,shell?.bottom ?? rect.bottom) + 7;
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
      menuShell?.removeAttribute('data-refined-excerpt-shift');
      menuShell = null;
      cancelAnimationFrame(menuFrame);
      menuFrame = null;
      hidePalette();
      clearTimeout(timer);
      timer = null;
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
      observer.disconnect();
      clearFailure();
      detach();
      action = noteAction = noteCaption = null;
    }
    function detach() {
      tray?.remove();
      tray = null;
      action?.remove();
      noteAction?.remove();
    }
    function createAction(selected) {
      action = document.createElement('button');
      action.type = 'button';
      action.setAttribute('data-refined-chatgpt-excerpt','');
      action.lang = globalThis.RefinedChatGPTI18n.locale;
      icon(action,'excerpts');
      caption = document.createElement('span');
      arrow = document.createElement('span');
      arrow.style.cssText = 'display:inline-block;width:6px;height:6px;margin:0 3px 0 7px;border:solid currentColor;border-width:1.4px 0 0 1.4px;opacity:.7';
      arrow.setAttribute('aria-hidden','true');
      action.append(caption,arrow);
      noteAction = document.createElement('button');
      noteAction.type = 'button';
      noteAction.lang = action.lang;
      noteAction.setAttribute('data-refined-chatgpt-write-note','');
      noteAction.setAttribute('aria-haspopup','dialog');
      icon(noteAction,'writeNote');
      noteCaption = document.createElement('span');
      noteAction.append(noteCaption);
      noteAction.addEventListener('pointerenter',hidePalette);
      noteAction.addEventListener('click',event => {
        event.preventDefault();
        event.stopPropagation();
        if (!event.isTrusted || event.currentTarget !== noteAction) return;
        const current = selection();
        if (!current || current.root !== tracked?.root || current.text !== tracked.text) return dismiss();
        editNote(selectedExcerpt(current),{passage:selectedRow(current)});
      });
      action.setAttribute('aria-expanded','false');
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
      updateAction(selected);
      for (const el of [action,noteAction]) for (const type of ['pointerdown','mousedown']) el.addEventListener(type, e => {
        e.preventDefault();
        e.stopPropagation();
      });
      action.addEventListener('pointerenter',event => {
        if (!event.isTrusted || event.pointerType !== 'mouse') return;
        if (!tray) event.currentTarget.style.backgroundColor = 'color-mix(in srgb,currentColor 8%,transparent)';
        openPalette();
      });
      action.addEventListener('pointerleave',event => {
        if (!tray) event.currentTarget.style.removeProperty('background-color');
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
    const nativeWidths = new WeakMap();
    function resetButtons() {
      detach();
      for (const button of [action,noteAction]) {
        button.removeAttribute('style');
        button.removeAttribute('data-refined-label-fit');
        button.className = '';
      }
      action.dataset.refinedChatgptExcerpt = '';
    }
    // 先收间距，再去掉装饰图标，两个操作始终有可见文字。
    function fitLabels(fits) {
      for (const mode of ['', 'compact', 'text']) {
        for (const button of [action,noteAction]) {
          if (mode) button.dataset.refinedLabelFit=mode;
          else button.removeAttribute('data-refined-label-fit');
        }
        if (fits()) return true;
      }
      return false;
    }
    function joinSelection({row,el,items,shell,first},clip) {
      if (!row) return false;
      if (first && noteAction.nextElementSibling!==first) {
        // ChatGPT 主聊与侧聊可能并存，只清理当前菜单里的克隆。
        for (const child of [...row.children]) if (child.matches(marker) && !ours(child)) child.remove();
      }
      for (const item of items) {
        if (action.parentElement!==row || !nativeWidths.has(item)) nativeWidths.set(item,item.offsetWidth);
      }
      if ((first ? noteAction.nextElementSibling!==first : row.firstElementChild!==action) ||
          action.nextElementSibling!==noteAction) {
        resetButtons();
        action.dataset.refinedChatgptExcerpt='inline';
        if (first) {
          action.className=noteAction.className=el.className;
          first.before(action,noteAction);
        } else row.prepend(action,noteAction);
      }
      const css=getComputedStyle(el);
      for (const button of [action,noteAction]) Object.assign(button.style,{
        color:css.color,font:css.font,fontFamily:css.fontFamily,fontSize:css.fontSize,
        height:css.height,paddingInline:parseFloat(css.paddingInlineStart)>=5?css.paddingInline:'8px'
      });
      Object.assign(action.style,{borderStartStartRadius:css.borderStartStartRadius,borderEndStartRadius:css.borderEndStartRadius});
      // 两个入口必须同排，同时保留每个原生项的宽度和点击区域。
      const fits=()=>{
        const box=action.getBoundingClientRect(), note=noteAction.getBoundingClientRect(), pane=shell.getBoundingClientRect();
        if (!box.width || !note.width || box.left<clip.left || note.right>clip.right || box.top<0 || box.bottom>innerHeight ||
            box.left<pane.left-1 || note.right>pane.right+1 || box.bottom>pane.bottom+1 || box.top<pane.top-1 ||
            note.left<box.right-1 || Math.abs(note.top-box.top)>3) return false;
        return items.every(item=>{
          const r=item.getBoundingClientRect();
          return r.left>=clip.left && r.right<=Math.min(clip.right,pane.right+1) && r.width>=8 && r.height>0 &&
            item.offsetWidth>=nativeWidths.get(item) && item.scrollWidth<=item.clientWidth+1 &&
            Math.abs((r.top+r.bottom-box.top-box.bottom)/2)<6 && r.left>=note.right-1;
        });
      };
      const shift='data-refined-excerpt-shift';
      shell.removeAttribute(shift);
      const fitOrShift = () => {
        if (fits()) return true;
        const pane=shell.getBoundingClientRect();
        // 原生浮层可能略超出聊天栏左边界；先把整组移回栏内，保持原来的上下关系。
        const leftRoom=Math.floor(pane.left-clip.left-4);
        const delta=leftRoom<0 ? -leftRoom : pane.right>=clip.right-20 ?
          -Math.min(action.offsetWidth+noteAction.offsetWidth,leftRoom) : 0;
        const cssShell=getComputedStyle(shell);
        if (delta && ['fixed','absolute'].includes(cssShell.position) && parseFloat(cssShell.marginLeft)===0) {
          shell.setAttribute(shift,String(delta));
          if (fits()) return true;
          shell.removeAttribute(shift);
        }
        return false;
      };
      return fitLabels(fitOrShift);
    }
    function attachTray() {
      if (tray?.matches(':popover-open') && tray.firstElementChild===action && action.nextElementSibling===noteAction) return;
      // 缺少原生菜单时共用一个浮层，站点菜单迟到时，将两个入口一起移过去。
      resetButtons();
      tray = document.createElement('div');
      tray.setAttribute('data-refined-chatgpt-selection','');
      tray.popover = 'manual';
      tray.style.cssText = 'position:fixed;inset:auto;margin:0;display:flex;align-items:center;padding:0;font:500 14px/1.4 system-ui;border-radius:10px;border:1px solid #8883;color-scheme:var(--refined-chatgpt-scheme,light dark);background:light-dark(white,#303030);color:light-dark(#171717,#fafafa);box-shadow:0 3px 12px #0002';
      for (const button of [action,noteAction]) {
        button.style.cssText='position:relative;display:inline-flex;align-items:center;cursor:pointer;white-space:nowrap;font:inherit;color:inherit;background:inherit;border:0;border-radius:0;padding:7px 10px;margin:0';
      }
      tray.append(action,noteAction);
      document.body.append(tray);
      tray.showPopover();
    }
    function showMenu() {
      cancelAnimationFrame(menuFrame);
      menuFrame = null;
      // 位置变化只读取已有 Range 的布局。选区变化和实际写入时才重新核对全文。
      if (!tracked?.root.isConnected || tracked.range.collapsed || !session || session.path !== sites.session()) return dismiss();
      const rect = tracked.range.getBoundingClientRect();
      const container = scrollParent(tracked.root);
      const clip = viewport(container,tracked.root);
      if (rect.bottom <= clip.top || rect.top >= clip.bottom || rect.right <= clip.left || rect.left >= clip.right ||
          (sites.key==='gemini' && clip.width<180)) {
        hidePalette();
        menuShell?.removeAttribute('data-refined-excerpt-shift');
        failure?.tip.remove();
        detach();
        return;
      }
      const native = nativeAction(rect,clip);
      if (!native && timer && !action) return;
      if (!action) createAction(tracked);
      if (menuShell!==native?.shell) {
        if (menuShell) {
          layout.unobserve(menuShell);
          menuShell.removeAttribute('data-refined-excerpt-shift');
        }
        menuShell=native?.shell;
        if (menuShell) layout.observe(menuShell);
      }
      const joined=native && joinSelection(native,clip);
      if (!joined) {
        menuShell?.removeAttribute('data-refined-excerpt-shift');
        attachTray();
      }
      if (tray) {
        tray.style.maxWidth=clip.width-12+'px';
        fitLabels(()=>tray.scrollWidth<=tray.clientWidth && action.offsetTop===noteAction.offsetTop);
        const {width,height} = tray.getBoundingClientRect();
        let left=Math.max(clip.left+6,Math.min(rect.left,clip.right-width-6));
        let top=Math.max(6,rect.top > height+8 ? rect.top-height-6 : Math.min(innerHeight-height-6,rect.bottom+6));
        const avoid=menuShell?.getBoundingClientRect();
        // 有的 Gemini 版本只定位 Ask Gemini 按钮本身。不能往按钮中再嵌按钮。
        if (native?.beside && avoid.left-width-12>=clip.left && avoid.top>=clip.top &&
            avoid.bottom<=clip.bottom && avoid.right<=clip.right) {
          left=avoid.left-width-6;
          top=avoid.top+(avoid.height-height)/2;
        } else if (avoid && top<avoid.bottom+4 && top+height>avoid.top-4) {
          const below=Math.max(rect.bottom,avoid.bottom)+6;
          top=below+height<innerHeight-5 ? below : Math.max(5,Math.min(rect.top,avoid.top)-height-6);
        }
        tray.style.left=left+'px';
        tray.style.top=top+'px';
      }
      positionPalette(rect,clip);
    }
    function scheduleMenu() {
      if (tracked && !menuFrame) menuFrame = requestAnimationFrame(showMenu);
    }
    function selectedTextChanged() {
      if (selecting || document.activeElement?.hasAttribute('data-refined-chatgpt-note')) return;
      const selected = selection();
      // pointerup 后浏览器可能再次通知完全相同的选区，不重复拆装按钮。
      if (selected && tracked && selected.root === tracked.root && selected.text === tracked.text &&
          selected.range.compareBoundaryPoints(Range.START_TO_START,tracked.range) === 0 &&
          selected.range.compareBoundaryPoints(Range.END_TO_END,tracked.range) === 0) return;
      dismiss();
      if (!selected) return;
      // 新对话的 selectionchange 可能早于同一帧的目录初始化。切换完成后重新校验选区。
      if (session?.path !== sites.session()) {
        pendingPath = sites.session();
        return;
      }
      tracked = selected;
      layout.observe(tracked.root);
      layout.observe(viewport(scrollParent(tracked.root),tracked.root).region);
      if (adapters) removeClones();
      observer.observe(document.body,{childList:true,subtree:true,characterData:!!adapters,
        attributeFilter:['hidden','aria-hidden','class','style','data-selection-popup','data-selection-shortcut',
          ...(adapters ? ['aria-label','role','title','data-testid','inert','open'] : []),
          ...(sites.key==='gemini' ? ['data-test-id'] : [])]});
      if (adapters) observer.observe(document.documentElement,{attributeFilter:['class','style','data-theme','data-mode']});
      // 只在首次展示时给原生菜单留出时间。后续切换宿主时复用同一个按钮和保存状态。
      timer = setTimeout(() => { timer = null; scheduleMenu(); },120);
      showMenu();
    }
    document.addEventListener('selectionchange',selectedTextChanged,{signal});
    document.addEventListener('pointerdown', e => {
      // 原生按钮按下时保留菜单宽度，避免松手前布局移动导致点击落空。
      if (e.target === palette || action?.parentElement?.contains(e.target) || e.target.hasAttribute?.('data-refined-chatgpt-note')) return;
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
    if (adapters) matchMedia('(prefers-color-scheme: dark)').addEventListener('change',scheduleMenu,{signal});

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
          const target = sites.adapter && {id,chapter:chapterFor(root)};
          const candidates = entries.filter(row => (!thinking || row.thought === key) &&
            (target ? owner(row,target,root,true) :
              row.id ? row.id === id : !row.hint || row.hint === hint));
          // 重绘时正文可能还在逐字生成。同一提问下先继续观察，正文匹配后才恢复高亮。
          if (candidates.length || (target?.chapter?.anchor &&
              entries.some(row=>row.chapter?.anchor===target.chapter.anchor))) watched?.add(root);
          if (!candidates.length) continue;
          const versions = new Map();
          for (const row of candidates) {
            const mixed = !!row.mixed;
            if (!versions.has(mixed)) {
              const body = passage(root,null,mixed);
              body.text = body.nodes.map(part => compact(part.data)).join('');
              versions.set(mixed,body);
            }
            const {nodes,text,gaps} = versions.get(mixed);
            const range = rangeOf(nodes,text,row,deferred);
            if (!range) continue;
            if (session.restore?.get(row.uid)===null) {
              if (endOffset(root,range,mixed)!==row.offset) continue;
              session.restore.set(row.uid,target.chapter.instance);
            }
            const container = scrollParent(root);
            const top = range.getBoundingClientRect().top + container.scrollTop - origin(container);
            const distance = Math.abs(row.top - top);
            if (!found.has(row) || distance < found.get(row).distance) found.set(row,{root,range,gaps,container,top,distance});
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
    const deferred = globalThis.RefinedChatGPTMessages.layoutRetry(() => {
      if (!frame) frame = requestAnimationFrame(paint);
    },signal);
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
      deferred?.reset();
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
        active.push(addMark(name,match.range,match.gaps));
      }
      previews.passages(found);
      if (flashing) {
        const match = found.get(flashing);
        if (match) removeFlash.replace(match.range,match.gaps);
        else clearFlash();
      }
      painted?.(visible);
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
          'data-history-section','data-open','aria-hidden','hidden','inert','class','data-tex','data-latex','data-math',
          'data-math-source','data-math-display',...globalThis.RefinedChatGPTMessages.attributes]});
    }
    function clearFlash() {
      clearTimeout(flashTimer);
      flashing = null;
      removeFlash?.();
      removeFlash = null;
    }
    function markJump(range,gaps) {
      removeFlash?.();
      removeFlash = addMark('refined-chatgpt-excerpt-jump-'+ink.styleOf(flashing).color,range,gaps,1);
    }
    function flash(row,{node,range,gaps}) {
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
      markJump(range,gaps);
      flashTimer = setTimeout(clearFlash,700);
    }
    signal.addEventListener('abort',() => {
      guard.hold(backup,[]);
      session = null;
      removeDraft?.();
      unwatch?.();
      dismiss();
      mutations.disconnect();
      cancelAnimationFrame(frame);
      clearFlash();
      for (const remove of active) remove();
    });
    return {navigate,remove,locate,flash,restyle,editNote,syncHighlights,rootFor:row => visible.get(row.uid)?.root};
  };
})();
