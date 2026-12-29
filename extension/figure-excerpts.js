// 整块摘记共用定位、工具栏和保存逻辑。缩略图只在用户点击时从已渲染的内容生成。
(() => {
  'use strict';
  const sites = globalThis.RefinedChatGPTPlatforms;
  const {t} = globalThis.RefinedChatGPTI18n;
  const {prompt,assistant,nonBody,isStreaming,viewport} = globalThis.RefinedChatGPTMessages;
  const {chartSelector,chartOptions,chartVisual,diagramLabels,pendingMermaid} = globalThis.RefinedChatGPTCopy;
  const blocks = globalThis.RefinedChatGPTBlocks;
  const excluded = [prompt,nonBody,'nav,dialog,[hidden],[inert],[aria-hidden="true"],[role="menu"],.katex'].join(',');
  const chart = chartSelector + ',svg[id*="mermaid"],svg[aria-roledescription^="flowchart"]';
  const block = '[data-markdown-copy="code-block"]';
  const images = chart + ',img,' + chartOptions;
  const candidates = images + ',' + blocks.selector;
  const marker = 'data-refined-chatgpt-figure';
  let anchorId = 0;
  const imagePanel = '[data-generated-image],[data-image-gen],[data-testid*="image-gen"]';
  const options = /^(?:图表选项|圖表選項|图片选项|圖片選項|(?:diagram|chart|image) options)$/i;

  function generated(img) {
    if (img.closest('svg,pre,code,[role="toolbar"],[data-testid*="avatar"],[data-testid*="citation"]')) return false;
    if (!img.complete || Math.min(img.naturalWidth,img.naturalHeight) < 64) return false;
    return img.closest(imagePanel) ||
      /^(?:generated image|image (?:created|generated)|生成的图像|生成的图片|已生成图片|图片已创建|已创建图片)/i.test(img.alt) ||
      /\/(?:backend-api\/(?:estuary|files)|files)\//.test(img.src);
  }

  // 签名区分同条回答里的不同图。只使用稳定文件标识，不保存临时地址、授权参数或 SVG 源码。
  function signature(node, panel, label) {
    let key = panel.getAttribute('data-mermaid-source') || panel.getAttribute('data-diagram-source') ||
      panel.closest(block)?.dataset.markdownCopyText || label;
    if (node.localName === 'img') {
      const url = new URL(node.currentSrc || node.src);
      key = node.dataset.fileId || url.searchParams.get('id') ||
        (url.protocol === 'data:' ? url.pathname.slice(-512) : url.protocol === 'blob:' ? label : url.pathname);
    }
    return hash(key);
  }

  function hash(key) {
    let value = 0;
    for (let i = 0; i < key.length; i++) value = (Math.imul(value,31) + key.charCodeAt(i)) | 0;
    return value;
  }

  function nativeButton(panel,kind) {
    if (kind === 'image' && panel.querySelectorAll('img').length > 1) return;
    const buttons = [...panel.querySelectorAll('button')].filter(el => !el.hasAttribute(marker));
    const named = buttons.find(el => options.test((el.getAttribute('aria-label') || el.title || el.textContent).trim()));
    if (named || kind === 'image') return named;
    const menus = buttons.filter(el => el.matches('[aria-haspopup="menu"]'));
    if (menus.length === 1) return menus[0];
  }

  function panels(threadNodes,includePending) {
    const results = new Map();
    for (const el of threadNodes(candidates)) {
      let root = el.closest(assistant);
      if (!root || el.closest(excluded) || el.parentElement.closest(chart)) continue;
      while (root.parentElement?.closest(assistant)) root = root.parentElement.closest(assistant);
      // 离屏时整张图可能被换成代码块。占位块参与排序和探测，不注入按钮或当成已找到的图。
      if (!el.matches(images)) {
        if (includePending && el.matches(block) && !el.querySelector(chart) && pendingMermaid(el)?.pending) {
          results.set(el,{root,node:el,kind:'diagram',pending:true});
        } else if (!results.has(el)) {
          const item = blocks.identify(el,root);
          if (item) results.set(el,{...item,block:true});
        }
        continue;
      }
      const image = el.localName === 'img' && !el.matches(chart);
      if (image && !generated(el)) continue;
      let panel = image ? el.closest(imagePanel+',figure') || el : el;
      // 部分预览把工具栏放在绘图区的同级。仅在同一块内寻找图，不越过回答边界。
      if (el.matches(chartOptions)) {
        panel = el.parentElement;
        while (panel !== root && !chartVisual(panel)) panel = panel.parentElement;
        if (panel === root) continue;
      }
      const node = image ? el : chartVisual(panel);
      if (includePending && !node && el.matches('[data-chatgpt-mermaid-preview]')) {
        results.set(el,{root,node:el,kind:'diagram',pending:true});
      }
      if (!node || node.closest(excluded) || !node.getClientRects().length ||
          (node.localName === 'img' && !node.naturalWidth)) continue;
      const kind = image ? 'image' : 'diagram';
      if (!results.has(node) || el.matches(chartOptions)) results.set(node,{root,node,panel,kind});
    }
    return results.values();
  }

  const tableInstances=new WeakMap();
  // 同一回答可在多张表之间切换 hidden。只要原表还在该回答内，它仍独占已匹配的 UID。
  // 弱引用不保留已卸载的表。整轮重绘及真正替换节点仍可走原有的恢复流程。
  const boundTables=new WeakMap();
  function bindTable(item,uid) {
    if (item.kind!=='table' || !uid) return;
    if (!boundTables.has(item.root)) boundTables.set(item.root,new Map());
    boundTables.get(item.root).set(uid,new WeakRef(item.node));
  }
  function figures(threadNodes,position,kinds,rows) {
    const items = [...panels(threadNodes,!!position)];
    if (!position) return items;
    const counts = new Map();
    for (const item of items) {
      const {root,node,panel,kind,pending} = item;
      if (!kinds.has(kind)) continue;
      const target = {...position(item),kind};
      // 长对话中的表格和代码块可能很大，只读取有同类摘记的回答。
      if (item.block && rows && !rows.some(row => row.kind === kind && sameReply(row,target))) continue;
      const snapshot = item.block && blocks.snapshot(item);
      if (item.block && !snapshot) continue;
      if (!counts.has(root)) counts.set(root,{diagrams:0,pending:0,offsets:new Map(),tables:new Map()});
      const group = counts.get(root);
      item.target = target;
      if (kind === 'diagram') {
        target.diagramIndex = group.diagrams++;
        item.pendingBefore = group.pending;
      }
      if (pending) {
        group.pending++;
        continue;
      }
      if (snapshot) {
        item.index = group.offsets.get(kind) || 0;
        group.offsets.set(kind,item.index+1);
        target.signature = hash(snapshot.key);
        target.text = snapshot.text;
      } else {
        const label = (kind === 'image' ? node.alt : diagramLabels(node) || node.querySelector('title')?.textContent ||
          node.getAttribute('aria-label') || node.alt || '').replace(/\s+/g,' ').trim();
        target.signature = signature(node,panel,label);
        const caption = label.replace(/(?:https?:\/\/|data:|blob:)\S+/gi,'').trim();
        target.text = t(kind+'Label') + (caption ? ' · '+caption.slice(0,500) : '');
      }
      const name = kind + target.signature;
      if (kind==='table') {
        // 相同表格卸载后剩余表格会重新编号。重复出现时记住各自的节点身份，
        // 无法确认重建后的同表属于哪条摘记时，不允许按序号删除。
        const first=group.tables.get(name);
        if (first) {
          for (const entry of [first,item]) {
            if (!tableInstances.has(entry.node)) tableInstances.set(entry.node,crypto.randomUUID());
            entry.target.tableInstance=tableInstances.get(entry.node);
          }
        } else group.tables.set(name,item);
        if (tableInstances.has(node)) target.tableInstance=tableInstances.get(node);
      }
      target.offset = group.offsets.get(name) || 0;
      group.offsets.set(name,target.offset + 1);
      if (target.text === t(kind+'Label')) target.text += ' '+((item.index ?? target.offset)+1);
    }
    return items;
  }

  function sameReply(row,target) {
    if (sites.adapter) return globalThis.RefinedChatGPTMessages.sameOwner(row,target);
    if (row.id && target.id) return row.id === target.id;
    if (row.chapter?.id && target.chapter?.id) return row.chapter.id === target.chapter.id;
    if (row.hint) return row.hint === target.hint;
    if (row.chapter?.hint) return row.chapter.hint === target.chapter?.hint;
    return !row.id && Math.abs((row.chapter?.top ?? row.top) - (target.chapter?.top ?? target.top)) < 8;
  }

  // 按钮状态、删除与跳转共用唯一匹配。图表序号包含占位块，内容签名只在原图挂载后核对。
  function match(row,items) {
    const item=findMatch(row,items);
    if (item) bindTable(item,row.uid);
    return item;
  }
  function findMatch(row,items) {
    let nearest, distance = Infinity;
    for (const item of items) {
      const {target,pending,pendingBefore = 0} = item;
      if (!target || row.kind !== target.kind || !sameReply(row,target)) continue;
      if (row.kind==='table') {
        const original=boundTables.get(item.root)?.get(row.uid)?.deref();
        if (original && original!==item.node && item.root.contains(original)) continue;
      }
      if (row.tableInstance || target.tableInstance) {
        if (row.tableInstance!==target.tableInstance) continue;
        if (row.signature===target.signature) return item;
      }
      // 生成中保存的表格或代码只保留点击时的快照。后续追加内容仍能回跳，改写已有内容则不猜测。
      if (row.streamIndex != null) {
        if (row.streamIndex !== item.index) continue;
        const body = text => text.slice(text.indexOf('\n')+1);
        if (body(target.text).startsWith(body(row.text))) return item;
        continue;
      }
      if (!pending && row.signature !== target.signature) continue;
      if (row.diagramIndex != null) {
        if (target.diagramIndex === row.diagramIndex) return item;
        continue;
      }
      // 旧摘记只记录同文序号。前面的占位块可能也是同文图，在可能的范围内按距提问的位置选一张。
      if (pending) {
        if (target.diagramIndex < row.offset) continue;
      } else {
        if (row.offset < target.offset || row.offset > target.offset + pendingBefore) continue;
        if (!pendingBefore) return item;
      }
      const delta = row.chapter && target.chapter ? target.chapter.top - row.chapter.top : 0;
      const diff = Math.abs(target.top - row.top - delta);
      if (diff < distance) {
        distance = diff;
        nearest = item;
      }
    }
    return nearest;
  }

  globalThis.RefinedChatGPTFigures = function({identity,scrollParent,origin,chapterFor,icon,current,write,remove,threadNodes,scope,signal,showNotes}) {
    const mounted = new Map();
    function position({root,node,kind}) {
      const container = scrollParent(root);
      const top = Math.round(node.getBoundingClientRect().top + container.scrollTop - origin(container));
      return {...identity(root),answer:true,top,chapter:chapterFor(root,kind==='table')};
    }
    function locate(row) {
      const item = match(row,figures(threadNodes,position,new Set([row.kind]),[row]));
      if (!item) return;
      const {node,root,pending} = item;
      return {node,root,pending,container:scrollParent(root)};
    }

    // 代码块等宿主会裁剪子元素。提示放在浏览器顶层，保持宿主的圆角和滚动行为。
    const tip = document.createElement('span');
    tip.setAttribute('data-refined-chatgpt-figure-tip','');
    tip.popover = 'manual';
    let owner, tipTimer;
    function dismissTip() {
      if (!owner) return;
      clearTimeout(tipTimer);
      delete owner.dataset.figureStatus;
      owner = null;
      tip.remove();
    }
    function showTip(button,status,duration = 1500) {
      if (signal.aborted || !button.isConnected) return;
      if (owner !== button) dismissTip();
      const root = button.closest(assistant) || button;
      const pane = viewport(scrollParent(root),root);
      const box = button.getBoundingClientRect();
      if (!box.width || box.bottom <= pane.top || box.top >= pane.bottom || pane.width < 40) return dismissTip();
      owner = button;
      if (status) {
        button.dataset.figureStatus = status;
        clearTimeout(tipTimer);
        tipTimer = setTimeout(() => {
          delete button.dataset.figureStatus;
          if (button.matches(':hover,:focus-visible')) showTip(button);
          else dismissTip();
        },duration);
      }
      tip.textContent = button.dataset.figureStatus || button.ariaLabel;
      tip.style.maxWidth = Math.min(340,pane.width-12)+'px';
      if (!tip.isConnected) {
        document.body.append(tip);
        tip.showPopover();
      }
      const {width,height} = tip.getBoundingClientRect();
      const left = (box.left+box.right-width)/2;
      const gap = 10;
      const above = box.top-height-gap;
      const top = above >= pane.top+4 ? above : box.bottom+gap;
      if (top+height > pane.bottom-4) return dismissTip();
      tip.style.left = Math.max(pane.left+6, Math.min(left,pane.right-width-6))+'px';
      tip.style.top = top+'px';
    }
    window.addEventListener('scroll',dismissTip,{capture:true,signal});
    window.addEventListener('resize',dismissTip,{signal});
    window.addEventListener('blur',dismissTip,{signal});
    window.addEventListener('keydown',e => { if (e.key === 'Escape') dismissTip(); },{signal});

    async function toggle(button,node) {
      const session = current();
      if (!session || session.path !== sites.session() || button.ariaBusy === 'true') return;
      const items = figures(threadNodes,position,new Set([button.dataset.figureKind]));
      const item = items.find(entry => entry.node === node && !entry.pending);
      if (!item) return;
      const selected = row => match(row,items) === item;
      const saved = session.rows.find(selected);
      button.ariaBusy = 'true';
      try {
        if (saved) {
          const note = globalThis.RefinedChatGPTNotes.text(saved);
          if (note && !window.confirm(t('noteDeleteBoth'))) return;
          await remove(saved.uid,note);
        }
        else {
          if (!item.target) {
            showTip(button,t('incompleteCode'));
            return;
          }
          const raster = globalThis.RefinedChatGPTRaster;
          let preview;
          if (item.kind === 'formula') preview = await raster.formula(node,true,{thumbnail:true}).catch(() => null);
          else if (!item.block || item.kind === 'chart') preview = await raster.diagram(node,{thumbnail:true}).catch(() => null);
          if (session !== current() || session.path !== sites.session()) return;
          const row = {uid:crypto.randomUUID(),...item.target};
          bindTable(item,row.uid);
          if (['table','code'].includes(row.kind) && isStreaming(item.root)) row.streamIndex = item.index;
          if (preview !== undefined) row.preview = preview;
          await write(rows => rows.some(selected) ? rows : [row,...rows],row);
        }
        showTip(button,t(saved ? 'removedExcerpt' : session.key ? 'savedExcerpt' : 'tabExcerpt'));
      } catch (error) {
        const {message} = globalThis.RefinedChatGPTI18n.excerptFailure(error,saved ? 'excerptDeleteError' : 'excerptError');
        showTip(button,message,6000);
      } finally {
        button.ariaBusy = 'false';
      }
    }

    function control(node) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute(marker,'');
      icon(button,'excerpts');
      button.addEventListener('pointerenter',() => showTip(button));
      button.addEventListener('focus',() => { if (button.matches(':focus-visible')) showTip(button); });
      const leave = () => { if (owner === button) dismissTip(); };
      button.addEventListener('pointerleave',leave);
      button.addEventListener('blur',leave);
      button.addEventListener('pointerdown',e => e.stopPropagation());
      button.addEventListener('click',e => {
        e.preventDefault();
        e.stopPropagation();
        if (e.isTrusted && e.detail < 2) toggle(button,node);
      });
      return button;
    }

    function refresh() {
      const rows = current()?.rows.filter(row => row.kind) || [];
      const items = figures(threadNodes,rows.length ? position : null,new Set(rows.map(row => row.kind)),rows);
      const marked = new Map(rows.map(row => [match(row,items),row]));
      const annotated = new Map();
      const seen = new Set();
      for (const item of items) {
        if (item.pending) continue;
        const {node,panel,kind} = item;
        seen.add(node);
        const button = mounted.get(node) || control(node);
        mounted.set(node,button);
        const saved = marked.get(item);
        if (saved?.note) annotated.set(saved,item);
        button.ariaPressed = String(!!saved);
        button.dataset.figureKind = kind;
        button.ariaLabel = t(saved ? 'removeBlock' : 'saveBlock',t(kind+'Label').toLowerCase());
        let before = item.block ? blocks.toolbar(item) : nativeButton(panel,kind);
        if (before) {
          // 单个原生按钮可能包在提示气泡容器中。保留原生按钮及其事件。
          while (before.parentElement !== panel && !before.parentElement.matches(blocks.nativeTools || ':not(*)') &&
            before.parentElement.childElementCount === 1 &&
            !/flex|grid/.test(getComputedStyle(before.parentElement).display)) before = before.parentElement;
          node.removeAttribute('data-refined-figure-anchor');
          if (sites.adapter) button.dataset.nativeBlock='';
          button.setAttribute(marker,'inline');
          if (button.nextElementSibling !== before) before.before(button);
        } else {
          // 不包裹原图，不向负责放大图片的按钮中嵌套另一个按钮。
          const after = node.closest('button,a,[role="button"]') || node.closest('picture') || node;
          // 同一滚动区可以有多张表和多幅图，重复的锚点名会把所有按钮叠到最后一张上。
          if (!button.dataset.figureAnchor) button.dataset.figureAnchor = '--refined-figure-'+(++anchorId);
          node.setAttribute('data-refined-figure-anchor',button.dataset.figureAnchor);
          button.setAttribute(marker,'overlay');
          if (after.nextElementSibling !== button) after.after(button);
        }
      }
      showNotes(annotated);
      for (const [node,button] of mounted) if (!seen.has(node)) {
        node.removeAttribute('data-refined-figure-anchor');
        button.remove();
        mounted.delete(node);
      }
      // 宿主克隆旧工具栏时也会复制书签的外观，但新节点上没有点击处理器。
      const live = new Set(mounted.values());
      for (const button of (sites.adapter ? scope.querySelectorAll('['+marker+']') : threadNodes('['+marker+']'))) if (!live.has(button)) button.remove();
      if (owner && !live.has(owner)) dismissTip();
    }

    let frame;
    const changes = new MutationObserver(records => {
      let contentChanged = false;
      if (records.some(record => {
        const target = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
        // characterData 也会收到注释变化，跳过该条，继续处理同批正文更新。
        if (target?.nodeType !== Node.ELEMENT_NODE) return false;
        if (target.closest('['+marker+']')) return false;
        if (sites.adapter && (target.closest('[data-refined-chatgpt-excerpt],[data-refined-chatgpt-write-note]') ||
            (record.type==='childList' && [...record.addedNodes,...record.removedNodes]
              .every(el=>el.matches?.('[data-refined-chatgpt-excerpt],[data-refined-chatgpt-write-note],[data-refined-chatgpt-selection]'))))) return false;
        if (blocks.nativeTools && target.closest(assistant)) {
          if (record.type==='childList' && [...record.addedNodes,...record.removedNodes].every(el=>el.hasAttribute?.(marker)) &&
              ![...record.removedNodes].some(el=>!el.isConnected)) return false;
          if (record.type!=='characterData' && (target.closest(blocks.nativeTools) ||
              [...record.addedNodes,...record.removedNodes].some(el=>el.nodeType===1 &&
                (el.matches(blocks.nativeTools) || el.querySelector(blocks.nativeTools+',['+marker+']'))))) return true;
        }
        if (record.type === 'attributes') return target.matches(candidates) || target.closest(chart) || target.querySelector(candidates);
        const changed = [...record.addedNodes,...record.removedNodes];
        if (changed.length && changed.every(el => el.hasAttribute?.(marker))) return false;
        // 复用回答时表格本身可以完全不动。正文其他部分也参与无 ID 书签的归属判断。
        if (sites.adapter && current()?.rows.some(row=>row.kind && row.chapter?.reply) &&
            target.closest(assistant)) contentChanged=true;
        if (changed.some(el => el.nodeType === Node.ELEMENT_NODE &&
          (el.matches(candidates) || el.querySelector(candidates)))) return true;
        if (target.closest(chart+',[data-block-actions],[data-code-block-controls]')) return true;
        const host = target.closest(blocks.selector+',[data-markdown-table]');
        if (!host) return false;
        const button = mounted.get(host);
        if (record.type === 'characterData' && (!button || !current()?.rows.some(row=>row.kind===button.dataset.figureKind))) return false;
        contentChanged = true;
        return false;
      })) {
        cancelAnimationFrame(frame);
        frame = 0;
        refresh();
      } else if (contentChanged && !frame) {
        frame = requestAnimationFrame(() => { frame = 0; refresh(); });
      }
    });
    changes.observe(scope,{subtree:true,childList:true,characterData:true,attributeFilter:['src','alt','hidden','aria-hidden','aria-label',
      'data-math-display','data-math-source','data-code-block','data-markdown-table','href','download','data-file-id',
      'data-message-id','data-turn-key','data-message-author-role',...(sites.adapter?['data-chrome','role','title']:[]),'data-turn-response','data-mermaid-render-status',
      'data-chatgpt-mermaid-preview','data-markdown-copy-text','data-generated-image','data-image-gen',...globalThis.RefinedChatGPTMessages.attributes]});
    scope.addEventListener('load',e => {
      if (e.target instanceof HTMLImageElement && e.target.closest(assistant) &&
          (e.target.closest(chart) || generated(e.target))) refresh();
    },{capture:true,signal});
    window.addEventListener('languagechange',refresh,{signal});
    signal.addEventListener('abort',() => {
      dismissTip();
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const [node,button] of mounted) {
        node.removeAttribute('data-refined-figure-anchor');
        button.remove();
      }
      mounted.clear();
    });
    return {refresh,locate};
  };
})();
