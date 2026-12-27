// 可独立回看的回答内容。识别和工具栏定位不读取全文，保存、恢复和跳转时才提取内容。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const site = globalThis.RefinedChatGPTPlatforms.key;
  const codeWrapper = {gemini:'code-block,.code-block',kimi:'.segment-code',deepseek:'.md-code-block',claude:'[data-not-prose] [role="group"],[data-not-prose]'}[site];
  const nativeTools = {gemini:'.code-block-decoration,.code-block-header,.table-block-actions,.table-actions',
    kimi:'.table-buttons,.segment-code-header',deepseek:'.md-code-block-banner',claude:'[data-chrome]'}[site];
  const {chartSelector,chartOptions,pendingMermaid,citationSelector,codePanelSelector,
    panelSource,literalCode,editorCode,mathInfo} = globalThis.RefinedChatGPTCopy;
  const formula = '[data-math-display="true"],.katex-display,mjx-container[display="true"],math[display="block"],[data-math="block"],[data-math="display"]';
  const code = codePanelSelector + ',pre';
  const file = 'a[download][href],a[href^="sandbox:/mnt/data/"],a[data-file-id][href],a[href^="/backend-api/estuary/content?"]';
  const visual = 'canvas,svg[role="img"],svg[aria-roledescription]';
  const selector = ['table',formula,code,file,visual,'audio,video'].join(',');
  const ignored = citationSelector + ',button,[role="toolbar"],[role="menu"],[data-code-block-controls],.katex-html,[data-math-display="false"],svg';
  const clean = text => text?.replace(/\s+/g,' ').trim() || '';

  function kimiTable(node) {
    const panel=node.closest('.table.markdown-table');
    if (!panel || panel.querySelectorAll('table').length!==2) return;
    const head=panel.querySelector(':scope > .table-header > table.header-table');
    const body=panel.querySelector(':scope > .table-container > table.body-table');
    if (head!==node || head.rows.length!==1 || !body?.rows.length || !body.getClientRects().length ||
        !head.tHead || !body.tBodies.length || !head.rows[0].cells.length) return;
    const rows=[...head.rows,...body.rows];
    if (!rows.every((r,i)=>r.cells.length===rows[0].cells.length && [...r.cells].every(c=>
        c.localName===(i?'td':'th') && c.rowSpan===1 && c.colSpan===1))) return;
    return {panel,rows};
  }

  function identify(node,root) {
    if (node.parentElement.closest(selector + ',' + ignored) || !node.getClientRects().length) return;
    let panel = node, kind;
    if (node.matches('table')) {
      if (site==='kimi' && node.closest('.table.markdown-table')?.querySelector('table.header-table')) {
        const table=kimiTable(node);
        if (table) return {root,node,kind:'table',...table};
        if (node.matches('.header-table,.body-table')) return;
      }
      if (!node.rows.length || node.matches('[role="presentation"],[role="none"]')) return;
      kind = 'table';
      panel = node.closest('[data-markdown-table]') || node;
      if (site==='gemini') {
        const block=node.closest('table-block,.table-block-component');
        if (block && root.contains(block) && block.querySelectorAll('table').length===1) panel=block;
      }
      // 旧版没有表格容器标记，只在单表的局部容器内查找原生操作。
      if (panel === node) {
        for (let p=node.parentElement; p && p!==root && root.contains(p); p=p.parentElement) {
          if (p.querySelectorAll('table').length !== 1) break;
          if (p.querySelector('button[aria-label="复制表格"],button[aria-label="複製表格"],button[aria-label="Copy table" i]')) {
            panel = p;
            break;
          }
        }
      }
    } else if (node.matches(code)) {
      // Mermaid 源码、预览和占位是同一张图，不能再给外壳加一次书签。
      if (node.matches('[data-language="mermaid" i]') || node.querySelector(chartSelector+','+chartOptions) ||
          pendingMermaid(node) || node.querySelector('.cm-gap') ||
          (!node.querySelector('.cm-line') && !panelSource(node))) return;
      kind = 'code';
      const wrapper=codeWrapper && node.closest(codeWrapper);
      if (wrapper && root.contains(wrapper) && wrapper.querySelectorAll('pre').length===1) panel=wrapper;
    } else if (node.matches(formula)) {
      kind = 'formula';
    } else if (node.matches(visual)) {
      const box = node.getBoundingClientRect();
      if (node.closest('a,[role="button"],.katex,mjx-container') || Math.min(box.width,box.height)<64) return;
      kind = 'chart';
    } else if (node.matches(file)) {
      if (node.querySelector('video,audio,img') || node.closest(citationSelector) || !node.getAttribute('href')) return;
      kind = 'file';
    } else {
      if (!node.controls && !node.clientHeight) return;
      kind = node.localName;
    }
    return {root,node,panel,kind};
  }

  function toolbar({kind,panel,rows}) {
    if (kind !== 'table' && kind !== 'code') return;
    if (nativeTools) {
      const controls=':is(button,[role="button"],.ds-icon-button,.icon-button,.table-action-btn):not([data-refined-chatgpt-figure])';
      const bar=panel.querySelector(rows ? '.table-buttons' : kind==='code' || site==='gemini' ? nativeTools : '[data-block-actions]');
      const first=bar?.querySelector(controls);
      if (first && !first.parentElement.closest('button,a,[role="button"],[hidden],[inert]')) return first;
    }
    const buttons = [...panel.querySelectorAll('button:not([data-refined-chatgpt-figure])')];
    const action = kind === 'table' ? /^(?:复制表格|複製表格|copy table)$/i : /^(?:复制代码|複製程式碼|copy code)$/i;
    const group = kind === 'table' ? '[data-block-actions]' : '[data-code-block-controls]';
    return buttons.find(b => !b.closest('table') && action.test(clean(b.ariaLabel || b.title || b.textContent))) ||
      buttons.find(b => b.closest(group) && !b.closest('table'));
  }

  function tableText(node,parts) {
    const rows = [];
    let columns = 0;
    for (const row of parts || node.rows) {
      if (row.hidden || row.getAttribute('aria-hidden') === 'true') continue;
      const cells = Array.from(row.cells, cell => {
        if (cell.hidden || cell.getAttribute('aria-hidden') === 'true') return '';
        if (!cell.childElementCount) return clean(cell.textContent);
        const walker = document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);
        let text = '';
        while (walker.nextNode()) {
          if (!walker.currentNode.parentElement.closest('button,.table-buttons,svg,script,style,[aria-hidden="true"],[hidden],.sr-only,.katex-html,annotation')) {
            text += walker.currentNode.data;
          }
        }
        return clean(text);
      });
      columns = Math.max(columns,cells.length);
      rows.push(cells.join('\t'));
    }
    return {title:rows.length+' × '+columns,body:rows.join('\n')};
  }

  function describe({kind,node,rows}) {
    if (kind === 'table') return tableText(node,rows);
    if (kind === 'formula') {
      const source = mathInfo(node).tex || node.dataset.mathSource || node.querySelector('math')?.textContent || node.textContent;
      return {body:source.trim()};
    }
    if (kind === 'code') {
      const editor = node.querySelector('.cm-content');
      const source = panelSource(node);
      const block = editor && !editor.querySelector('.cm-gap') ? editorCode(node,editor,null) :
        source && literalCode(source,null,node);
      // 编辑器只挂载一部分行时，不把可见的几行当成整段代码。
      if (!block) return null;
      return {title:block.lang,body:block.text.trimEnd()};
    }
    const caption = node.closest('figure')?.querySelector('figcaption')?.textContent;
    const filename = kind === 'file' && (node.download || node.textContent);
    const label = clean(filename || node.ariaLabel || node.title || caption || node.querySelector('title')?.textContent);
    // 不下载文件或媒体，不把临时地址、查询参数、二进制内容写进摘记。
    const source = node.getAttribute('href') || node.getAttribute('src') || node.querySelector('source')?.getAttribute('src');
    const path = source && !/^(data|blob):/i.test(source) ? source.split(/[?#]/)[0] : '';
    const title = label.replace(/(?:https?:\/\/|data:|blob:|sandbox:)\S+/gi,'').trim().slice(0,500);
    const id = node.dataset.fileId || (path.endsWith('/backend-api/estuary/content') && new URLSearchParams(node.search).get('id'));
    return {title,key:id || path || title || kind};
  }

  function snapshot(item) {
    const data = describe(item);
    if (!data) return;
    const {title,body} = data;
    const text = t(item.kind+'Label') + (title ? ' · '+title : '') + (body ? '\n'+body : '');
    return {key:data.key || body || title || item.kind, text};
  }
  globalThis.RefinedChatGPTBlocks = Object.freeze({selector,identify,toolbar,snapshot,nativeTools});
})();
