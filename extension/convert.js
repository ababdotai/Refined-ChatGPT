(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const {adapter,key:platform} = globalThis.RefinedChatGPTPlatforms;
  const skip = (adapter ? adapter.exclude+',form,[role="menu"],[role="dialog"],[contenteditable="true"],' : '') +
    'style,script,noscript,template,iframe,object,embed,link,meta,button,textarea,input,select,nav,[role="button"],[role="toolbar"],[data-refined-chatgpt-copy],.sr-only,.katex-html,.line-numbers,.linenumber,[hidden],[inert]';
  const mathSelector = '.katex-display,.katex,.katex-mathml,mjx-container,math,[data-tex],[data-latex],[data-math]';
  const mermaidSelector = '.mermaid,[data-mermaid-source],[data-type="mermaid"],[data-chatgpt-mermaid-preview],[data-mermaid-render-status]';
  const chartSelector = mermaidSelector + ',[data-diagram-source],[data-type="diagram"]';
  const chartOptions = 'button:is([aria-label="图表选项"],[aria-label="圖表選項"],[aria-label="Diagram options" i],[aria-label="Chart options" i])';
  const citationSelector = '[data-testid="chatgpt-citation"],[data-chatgpt-copy-reference],[data-testid="webpage-citation-pill"],[data-testid="citation-pill"]';
  const codePanelSelector = '[data-code-block],[data-markdown-copy="code-block"]';
  const codeContainerSelector = codePanelSelector + ',[data-chatgpt-copy-code],[data-code-block-source]';
  const maxImages = 40;
  const blocks = new Set('p div section article figure figcaption h1 h2 h3 h4 h5 h6 blockquote ul ol li table caption thead tbody tfoot tr th td'.split(' '));
  const inline = new Set('strong b em i s del u sub sup'.split(' '));
  const escape = value => value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const mdEscape = value => value.replace(/([\\`*_[\]<>~$])/g, '\\$1');
  const result = (html = '', text = '', block = false) => ({html, text, block});
  const inside = (node, range) => !range || range.intersectsNode(node);
  function visible(el) {
    if (el.matches(skip) || el.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }
  const number = (value, fallback) => value && /^-?\d{1,6}$/.test(value) ? Number(value) : fallback;
  class CopyError extends Error {}

  function scope(reply, selection = window.getSelection()) {
    const active = document.activeElement;
    if (active?.matches('input,textarea') && active.selectionStart !== active.selectionEnd) {
      throw new CopyError(t('inputSelection'));
    }
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (selection.rangeCount !== 1 || !reply.contains(range.commonAncestorContainer)) {
      const whole = document.createRange();
      whole.selectNode(reply);
      if (selection.rangeCount === 1 && range.compareBoundaryPoints(Range.START_TO_START, whole) === 0
        && range.compareBoundaryPoints(Range.END_TO_END, whole) === 0) return null;
      throw new CopyError(t('outside'));
    }
    return range.cloneRange();
  }

  function slice(node, range) {
    return node.data.slice(range?.startContainer === node ? range.startOffset : 0,
      range?.endContainer === node ? range.endOffset : undefined);
  }

  // 保留代码内部空白，不经过 innerText 的折叠、可见性或语言栏推断。
  function literal(node, range) {
    if (!inside(node, range)) return '';
    if (node.nodeType === Node.TEXT_NODE) return slice(node, range);
    if (node.nodeType !== Node.ELEMENT_NODE || !visible(node) || node.matches('svg,canvas')) return '';
    if (node.localName === 'br') return '\n';
    // 有些高亮器用一行一个元素，空行表现为一个空元素或单独的 br。
    const children = Array.from(node.childNodes).filter(child => inside(child, range) &&
      (child.nodeType === Node.TEXT_NODE || (child.nodeType === Node.ELEMENT_NODE && visible(child))));
    const isLine = child => child.nodeType === Node.ELEMENT_NODE && child.matches('div,.line');
    if (children.length && children.every(isLine)) {
      return children.map((row, i) => {
        const blank = row.childNodes.length === 1 && row.firstChild.localName === 'br';
        const value = blank ? '' : literal(row, range);
        return i === children.length - 1 || value.endsWith('\n') ? value : value + '\n';
      }).join('');
    }
    let text = '';
    let previousLine = false;
    for (const child of children) {
      const line = isLine(child);
      const value = literal(child, range);
      if ((line || previousLine) && text && !text.endsWith('\n') && value && !value.startsWith('\n')) text += '\n';
      text += value;
      previousLine = line;
    }
    return text;
  }

  // 仅对能完整表示的简单表达式使用 Unicode。复杂公式不拆词、不删命令。
  const subscript = new Map(Array.from('0123456789+-=()aehijklmnoprstuvx', (c,i) =>
    [c,'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'[i]]));
  const superscript = new Map(Array.from('0123456789+-=()in', (c,i) =>
    [c,'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿ'[i]]));
  function readableInline(tex, el) {
    const raw = tex.trim();
    if (/^[\p{L}\p{N}]+$/u.test(raw)) return raw;
    const bar = raw.match(/^\\(?:bar|overline)(?:\s*\{(\p{L})\}|\s+(\p{L}))$/u);
    if (bar) return (bar[1] || bar[2]) + '\u0304';
    const script = raw.match(/^([\p{L}\p{N}])([_^])(?:\{([^{}]+)\}|([\p{L}\p{N}]))$/u);
    if (script) {
      const alphabet = script[2] === '_' ? subscript : superscript;
      const glyphs = Array.from(script[3] || script[4], c => alphabet.get(c));
      if (glyphs.every(Boolean)) return script[1] + glyphs.join('');
    }
    if (!raw) {
      // 只有 MathML 时仅展示无歧义的单个记号，不将其标为源 TeX。
      const math = el.matches('math') ? el : el.querySelector('math');
      const token = math?.querySelector('mi,mn');
      if (token && !math.querySelector(':not(semantics,mrow,mi,mn,annotation)') &&
          math.querySelectorAll('mi,mn').length === 1) return token.textContent.trim();
    }
    return '';
  }

  // Kimi 可能只提供 KaTeX 的可视层。限于同一基线的叶子记号，不反推 TeX，
  // 不将嵌套的上下标、分式、根号或其他二维排版拼成误导性的纯文本。
  function linearMath(el) {
    const layer=el.querySelector(':scope > .katex-html');
    if (!layer || !layer.checkVisibility({visibilityProperty:true})) return '';
    let text='';
    for (const group of layer.childNodes) {
      if (group.nodeType===Node.COMMENT_NODE || (group.nodeType===Node.TEXT_NODE && !group.data.trim())) continue;
      if (!group.matches?.('span.base')) return '';
      for (const part of group.childNodes) {
        if (part.nodeType===Node.COMMENT_NODE || (part.nodeType===Node.TEXT_NODE && !part.data.trim())) continue;
        if (part.matches?.('span.strut,span.mspace') && !part.textContent.trim()) continue;
        if (!part.matches?.('span:is(.mord,.mbin,.mrel,.mopen,.mclose,.mpunct)') ||
            part.childElementCount || !part.checkVisibility({visibilityProperty:true,opacityProperty:true}) ||
            !/^[\p{L}\p{N}+=−×÷±·.,()<>≤≥≠*/-]+$/u.test(part.textContent)) return '';
        text+=part.textContent;
      }
    }
    return text;
  }

  function mathInfo(el) {
    const annotation = el.querySelector('annotation[encoding="application/x-tex" i],annotation[encoding="application/x-latex" i],annotation[encoding="text/tex" i]');
    const data = el.matches('[data-tex],[data-latex]') ? el : el.querySelector('[data-tex],[data-latex]');
    const attr = el.getAttribute('data-math') || el.querySelector('[data-math]')?.getAttribute('data-math');
    const tex = (!annotation?.childElementCount && annotation?.textContent?.trim() ? annotation.textContent : '') ||
      data?.getAttribute('data-tex') || data?.getAttribute('data-latex') ||
      (attr && !/^(inline|block|display|true|false)$/.test(attr) ? attr : '');
    const display = el.matches('.katex-display,[display="block"],[display="true"],[data-display="block"],[data-display="true"],[data-math="block"],[data-math="display"]')
      || !!el.closest('.math-display,.math-block') || !!el.querySelector('math[display="block"],.katex-display');
    const linear=platform==='kimi' && !tex.trim() && !display && el.matches('.katex') ? linearMath(el) : '';
    return {kind: 'math', node: el, tex: tex.trim() ? tex : '', display,linear,
      readable: display ? '' : readableInline(tex, el)};
  }

  // KaTeX 的鼠标目标常在 aria-hidden 的排版层，源码在同一公式的 MathML 层。
  function formulaAt(reply, target) {
    if (!reply.contains(target) || target.closest('pre,code,[data-code-block],button,[role="button"],' + chartSelector)) return null;
    let el = target.closest('.katex,mjx-container') || target.closest(mathSelector);
    while (el && el !== reply && reply.contains(el)) {
      if (visible(el)) {
        const info = mathInfo(el);
        if (info.tex) return {node:el, display:info.display};
      }
      el = el.parentElement?.closest(mathSelector);
    }
    return null;
  }

  function chartVisual(el) {
    if (el.matches('svg,canvas,img')) return el;
    const candidates = Array.from(el.querySelectorAll('svg,canvas,img')).filter(node =>
      !node.closest('button,[role="button"],[role="toolbar"],[hidden],defs') && !node.parentElement.closest('svg'));
    return candidates.find(n => n.matches('svg[aria-roledescription],svg[id*="mermaid"]')) ||
      candidates.find(n => n.getBoundingClientRect().width > 0) || candidates[0];
  }

  // 仅取渲染器标出的可见节点及边标签。不读取 SVG 整体文本，不推断拓扑。
  function diagramLabels(svg) {
    if (svg?.localName !== 'svg') return '';
    const labels = [];
    for (const text of svg.querySelectorAll('g.node text,g.edgeLabel text,g.node foreignObject,g.edgeLabel foreignObject')) {
      if (text.closest('defs,marker,clipPath,mask,[hidden]') || !text.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
      const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
      let label = '';
      while (walker.nextNode()) {
        const parent = walker.currentNode.parentElement;
        if (!parent.closest('style,script,title,desc,template,[hidden]') && visible(parent)) label += walker.currentNode.data;
      }
      label = label.replace(/\s+/g, ' ').trim();
      if (chartSource(label)) labels.push(label);
    }
    return labels.join('、');
  }

  function chartSource(value) {
    // 图表组件的 source 有时是整段 SVG、样式表或 data URL。不能当 Mermaid 复制。
    if (!value?.trim() || /<\s*\/?\s*(?:svg|style|script)\b|data:[^,\s]*;\s*base64\s*,|^\s*(?:@(?:import|media|font-face)|[^{};\n]+\{\s*[-\w]+\s*:)/i.test(value)) return '';
    return value;
  }

  // 视口外的 Mermaid 只有占位块。只解开本块完整的一对围栏，不把普通代码、混合正文当图表。
  function pendingMermaid(el) {
    if (!el.matches('[data-markdown-copy="code-block"]')) return null;
    const raw = el.getAttribute('data-markdown-copy-text')?.trim() || '';
    const match = raw.match(/^(`{3,}|~{3,})[ \t]*mermaid[ \t]*\r?\n([\s\S]*?)\r?\n\1$/i);
    const loader = el.querySelector('[data-loading-indicator][aria-label*="Mermaid" i]');
    if ((!match && !loader) || el.querySelector('.cm-content,[data-code-block-source],pre code')) return null;
    const source = match && !/^[ \t]*(?:`{3,}|~{3,})/m.test(match[2]) ? chartSource(match[2]) : '';
    const node = loader ? null : chartVisual(el);
    return {kind:'diagram', mermaid:true, panel:el, source, node, pending:!node};
  }

  function diagramInfo(el, node) {
    const code = el.querySelector('code.language-mermaid,code.lang-mermaid,[data-code-block-source] code[data-language="mermaid" i]');
    const mermaid = !!code || el.matches(mermaidSelector) || !!node?.matches('svg[id*="mermaid"],svg[aria-roledescription^="flowchart"]');
    const src = el.querySelector('[data-mermaid-source],[data-diagram-source]');
    const candidate = el.getAttribute('data-mermaid-source') || el.getAttribute('data-diagram-source') ||
      src?.getAttribute('data-mermaid-source') || src?.getAttribute('data-diagram-source') ||
      (mermaid && el.getAttribute('data-source')) || (code && literal(code, null)) || '';
    const source = chartSource(candidate);
    return {kind: 'diagram', node, source, mermaid, panel: el, labels: mermaid && !source ? diagramLabels(node) : ''};
  }

  function link(el) {
    try {
      const href = el.getAttribute('href')?.trim();
      // 页内锚点和仅有查询参数的链接不能继承私有会话路径、搜索参数或片段。
      if (!href || /^[?#]/.test(href)) return '';
      const url = new URL(href, location.href);
      const current = location.pathname.replace(/\/$/,'');
      if (current && url.origin === location.origin &&
          (url.pathname === current || url.pathname.startsWith(current+'/'))) return '';
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }

  // 引用标签里的 favicon 只是装饰。只读可见文字和经过校验的 href，不从提示文字推断链接。
  function citation(el, range) {
    const href = link(el);
    const selected = literal(el, range).trim();
    if (!href) return selected ? {kind:'text', text:selected} : null;
    const partial = range && selected !== literal(el, null).trim();
    if (partial && !selected) return null;
    // 「+1」等计数打开的是来源面板，当前链接只代表其中一个来源。
    const label = partial ? selected : selected.replace(/\s*\+\s*\d+$/, '') || new URL(href).hostname;
    return {kind:'a', href, citation:!partial, children:[{kind:'text', text:label}]};
  }

  function linkIcon(el) {
    const anchor = el.closest('a[href]');
    if (!anchor || el.matches(chartSelector) || el.hasAttribute('aria-roledescription')) return false;
    const {width,height} = el.getBoundingClientRect();
    const favicon = el.matches('img[src*="/favicon" i],img[class*="favicon" i]');
    return (favicon || (width <= 32 && height <= 32)) && !!literal(anchor,null).trim();
  }

  const whitespace = item => item.kind === 'text' && !item.text.trim();
  function soleCitation(item) {
    while (['div','section','article','p','span'].includes(item.kind)) {
      const children = item.children.filter(child => !whitespace(child));
      if (children.length !== 1) return null;
      item = children[0];
    }
    return item.citation ? item.href : null;
  }

  function codeLanguage(...nodes) {
    for (const node of nodes) {
      const lang = node?.getAttribute('data-language') || '';
      if (/^[\w.+#-]+$/.test(lang)) return lang.toLowerCase();
      const cls = node?.getAttribute('class')?.match(/(?:^|\s)(?:language|lang)-([\w.+#-]+)(?=\s|$)/);
      if (cls) return cls[1];
    }
    return '';
  }

  // ChatGPT 有时直接在源码区放 code，有时用 pre 包裹。只取代码正文，
  // 跳过同级的语言栏、执行结果，以及隐藏的副本。
  function panelSource(panel) {
    const hasSource = panel.querySelector('[data-code-block-source]');
    const candidates = panel.matches('pre,code') ? [panel] : panel.querySelectorAll('pre,code');
    for (const node of candidates) {
      if (hasSource && !node.closest('[data-code-block-source]')) continue;
      let parent = node;
      while (parent !== panel && visible(parent) &&
        !parent.matches('[data-markdown-copy="exclude"],[data-code-block-controls],[data-code-block-preview-pane],[data-code-block-output]')) {
        parent = parent.parentElement;
      }
      if (parent === panel) return node;
    }
    return null;
  }

  function literalCode(el, range, panel) {
    const codes = el.localName === 'pre' ? el.querySelectorAll('code') : [];
    const code = codes.length === 1 ? codes[0] : el;
    const text = literal(code, range);
    if (!text) return null;
    const lang = codeLanguage(code, el, panel, panel?.closest('[data-chatgpt-copy-code]'));
    return {kind:'code', text, lang, block:!!panel || el.localName === 'pre'};
  }

  // 新版的可视 CodeMirror 位于 aria-hidden 容器内。只从已确认的代码块读取行，
  // 不遍历外层语言栏、行号、执行输出或无障碍副本。
  function editorCode(block, editor, range) {
    const rows = Array.from(editor.children).filter(row => inside(row, range));
    if (rows.some(row => row.matches('.cm-gap'))) {
      throw new CopyError(t('incompleteCode'));
    }
    const lines = rows.filter(line => line.matches('.cm-line'));
    const text = lines.map(line => {
      if (line.childNodes.length === 1 && line.firstChild.localName === 'br') return '';
      return literal(line, range);
    }).join('\n');
    if (!text) return null;
    return {kind: 'code', text, lang: codeLanguage(editor, block), block: true};
  }

  function mermaidCode(panel, code, range, media) {
    if (range && (!code || !inside(code, range))) return null;
    const text = code && chartSource(literal(code, range));
    if (text) return {kind: 'code', text, block: true, lang: 'mermaid'};
    // 已切到源码视图，但内容还没挂载或给出的是图片数据。保留原位置和缺失提示。
    const item = {kind: 'diagram', mermaid: true, panel, source: '', node: null};
    media.push(item);
    return item;
  }

  // Kimi 固定表头与滚动区各有一张物理表。只合并完整、列数一致的一对；
  // 仅使用已通过可见性和选区过滤的转换树，不能补入选区外的表头或单元格。
  function joinedTable(children) {
    const parts=children.filter(c=>!whitespace(c));
    if (parts.length!==2) return;
    const groups=[];
    let width;
    for (const [i,part] of parts.entries()) {
      const content=part.children?.filter(c=>!whitespace(c));
      if (content?.length!==1 || content[0].kind!=='table' || content[0].partial) return;
      const sections=content[0].children.filter(c=>!whitespace(c) && c.kind!=='colgroup');
      if (sections.length!==1 || sections[0].kind!==(i?'tbody':'thead')) return;
      const rows=sections[0].children.filter(c=>!whitespace(c));
      if (!rows.length || (!i && rows.length!==1)) return;
      for (const row of rows) {
        if (row.kind!=='tr') return;
        const cells=row.children.filter(c=>!whitespace(c));
        width ??= cells.length;
        if (!width || cells.length!==width || cells.some(c=>c.kind!==(i?'td':'th') || c.rowspan!==1 || c.colspan!==1)) return;
      }
      groups.push(sections[0]);
    }
    return {kind:'table',children:groups};
  }

  // 只去掉紧邻代码块、与围栏语言相同的界面标签。正文里的独立语言名仍属正文。
  function duplicateLanguage(el,range) {
    let header;
    if (platform==='kimi' && el.matches('header.segment-code-header > .segment-code-header-content > .segment-code-lang')) {
      header=el.closest('header.segment-code-header');
      // 吸顶栏和代码正文分处同一个 segment-code 的两个相邻分支。
      const sticky=header.closest('.segment-code > .sticky-release');
      if (sticky?.nextElementSibling?.matches('.segment-code-content')) header=sticky;
    } else if (platform==='claude' && el.matches('[data-not-prose] > [role="group"] > [data-chrome]')) {
      header=el;
    } else return false;
    const next=header.nextElementSibling;
    if (!next || !visible(next)) return false;
    const blocks=next.matches('pre') ? [next] : next.querySelectorAll('pre');
    if (blocks.length!==1) return false;
    const pre=blocks[0];
    if (platform==='claude' && !pre.matches('.code-block__code')) return false;
    if (!visible(pre) || !pre.checkVisibility({visibilityProperty:true})) return false;
    // Range 终点位于代码首字符前也会与 code 相交。用实际裁剪规则确认有围栏可承载语言名。
    const lang=literalCode(pre,range)?.lang;
    return !!lang && literal(el,range).trim().toLowerCase()===lang.toLowerCase();
  }

  // 直接遍历原树，Range 只裁剪文字，公式和图表以整项为边界。绝不向页面写回。
  function collect(el, range, media) {
    if (!inside(el, range)) return null;
    if (el.nodeType === Node.TEXT_NODE) {
      const text = slice(el, range);
      return text ? {kind: 'text', text} : null;
    }
    if (el.nodeType !== Node.ELEMENT_NODE || !visible(el)) return null;
    const tag = el.localName;
    if (duplicateLanguage(el,range)) return null;
    if (tag === 'a' && el.closest(citationSelector)) return citation(el,range);
    if (el.matches(codeContainerSelector) && !el.querySelector(codePanelSelector)) {
      const editor = el.querySelector('.cm-content');
      if (editor?.querySelector('.cm-line,.cm-gap')) return editorCode(el, editor, range);
      if (!el.querySelector('[data-chatgpt-mermaid-preview]')) {
        if (el.matches('[data-language="mermaid" i]')) {
          const source = el.querySelector('[data-code-block-source] code[data-language="mermaid" i],pre code');
          return mermaidCode(el, source, range, media);
        }
        const source = panelSource(el);
        if (source) return literalCode(source, range, el);
      }
    }
    const pending = pendingMermaid(el);
    if (pending) {
      media.push(pending);
      return pending;
    }
    if (el.matches('.mermaid') && !el.matches('svg,canvas,img,[data-mermaid-source],[data-source]') &&
        !el.querySelector('svg,canvas,img,[data-mermaid-source]')) return mermaidCode(el, el, range, media);
    if ((tag === 'pre' || tag === 'code') && !(el.matches(chartSelector) && el.querySelector('svg,canvas,img'))) {
      return literalCode(el, range);
    }
    if (el.matches(mathSelector)) {
      const item = mathInfo(el);
      media.push(item);
      return item;
    }
    if (el.matches(chartSelector + ',svg,canvas,img')) {
      if (el.matches('svg,canvas,img') && linkIcon(el)) return null;
      const node = chartVisual(el);
      if (node === el && tag === 'svg' && !el.matches('[role="img"],[aria-roledescription], [viewBox][id^="mermaid"]')) {
        const {width, height} = el.getBoundingClientRect();
        if (width <= 32 && height <= 32) return null;
      }
      const item = diagramInfo(el, node);
      media.push(item);
      return item;
    }
    if (tag === 'br' || tag === 'hr') return {kind: tag};
    const children = [];
    for (const child of el.childNodes) {
      const item = collect(child, range, media);
      if (!item) continue;
      if (item.kind === 'span' && item.children.some(part => part.citation)) children.push(...item.children);
      else children.push(item);
    }
    if (!children.length && !['th', 'td'].includes(tag)) return null;
    if (platform==='kimi' && el.matches('.table.markdown-table') &&
        el.querySelector(':scope > .table-header > table.header-table') &&
        el.querySelector(':scope > .table-container > table.body-table')) {
      const table=joinedTable(children);
      if (table) return table;
    }
    const item = {kind: tag, children};
    if (tag === 'a') item.href = link(el);
    if (tag === 'p' && children.findLast(child => !whitespace(child))?.citation && !el.closest('td,th,li,blockquote')) {
      item.referencesAt = children.findLastIndex(child => !child.citation && !whitespace(child)) + 1;
    }
    if (tag === 'ol') {
      const first = Array.from(el.children).filter(li => li.localName === 'li').findIndex(li => inside(li, range));
      item.start = number(el.getAttribute('start'), 1) + Math.max(first, 0);
    }
    if (tag === 'table' && range) {
      const cells = el.querySelectorAll('th,td');
      item.partial = cells.length && (!inside(cells[0],range) || !inside(cells[cells.length-1],range));
    }
    if (tag === 'td' || tag === 'th') {
      item.rowspan = number(el.getAttribute('rowspan'), 1);
      item.colspan = number(el.getAttribute('colspan'), 1);
    }
    return item;
  }

  function fenced(text, lang) {
    const runs = text.match(/`+/g) || [];
    const ticks = '`'.repeat(runs.reduce((size, run) => Math.max(size, run.length + 1), 3));
    return ticks + lang + '\n' + text + (text.endsWith('\n') ? '' : '\n') + ticks;
  }

  function codeBlock(text, lang = '') {
    const cls = lang ? ` class="language-${lang}"` : '';
    return `<pre><code${cls}>${escape(text)}</code></pre>`;
  }

  function code(item, md) {
    const {text, lang, block} = item;
    if (block) return result(codeBlock(text, lang), md ? fenced(text, lang) : text, true);
    let plain = text;
    if (md) {
      const ticks = '`'.repeat((text.match(/`+/g) || []).reduce((n, run) => Math.max(n, run.length + 1), 1));
      const pad = /^[` ]|[` ]$/.test(text) ? ' ' : '';
      plain = ticks + pad + text + pad + ticks;
    }
    return result('<code>' + escape(text) + '</code>', plain);
  }

  function picture(image, alt) {
    return `<img src="${image.src}" width="${image.width}" height="${image.height}" alt="${escape(alt)}">`;
  }

  function mediaResult(item, mode) {
    const md = mode === 'markdown';
    const {image, tex, display, source} = item;
    if (item.kind === 'math') {
      const missing = t('noTeX');
      if (item.linear) return result(escape(item.linear),md ? mdEscape(item.linear) : item.linear);
      // 飞书的输入语法行内、独行均用双美元符；排版位置由外层结构保留。
      const plain = !tex ? (item.readable || '') + missing : md
        ? (display ? '$$\n' + tex + '\n$$' : '$' + (platform==='claude' ? tex.trim() : tex) + '$')
        : '$$' + (mode === 'editable' ? tex.trim() : tex) + '$$';
      // 保持已验证的简单行内文字。编辑优先模式下，复杂公式用飞书的候选语法。
      if (!display && (mode === 'visual' || (mode === 'editable' && item.readable))) {
        const shown = item.readable || tex.trim().replace(/[\r\n]+/g, ' ') || missing;
        return result(escape(shown), plain);
      }
      const body = image ? picture(image, plain) : escape(plain);
      return result(display ? '<div>' + body + '</div>' : body, plain, display);
    }
    if (md && source) return result('', fenced(source, item.mermaid ? 'mermaid' : ''), true);
    if (mode === 'editable' && source) {
      return result(codeBlock(source, item.mermaid ? 'mermaid' : ''), source, true);
    }
    const title = image ? t('diagramImage') : t('noImage');
    const labels = item.labels ? t('labels') + item.labels : '';
    if (item.mermaid && !source) {
      const missing = t('noMermaid');
      const hint = t('retryMermaid');
      const text = missing + hint + labels;
      if (md) return result('', '> ' + mdEscape(text), true);
      const html = image ? picture(image, text) + (mode === 'editable' ? '<p>' + missing + '</p>' : '')
        : escape(text);
      return result('<div>' + html + '</div>', text, true);
    }
    const plain = source ? title + '\n' + source : title + t('noText') + labels;
    if (md) return result('', mdEscape(plain), true);
    const html = image ? picture(image, plain) : source ? title + codeBlock(source, item.mermaid ? 'mermaid' : '') : escape(plain);
    return result('<div>' + html + '</div>', plain, true);
  }

  function join(parts, separator = '\n\n') {
    let html = '', text = '', block = false;
    for (const [i, part] of parts.entries()) {
      if (!part.html && !part.text) continue;
      if (part.html === ' ' && (block || parts[i+1]?.block)) continue;
      if (text && (block || part.block)) text += separator;
      else if (text && part.citation && !/[\s(（【「]$/.test(text)) {
        html += ' ';
        text += ' ';
      }
      html += part.html;
      text += part.text;
      block = part.block;
    }
    return result(html, text);
  }

  // 有些粘贴目标会把表格重建成等宽网格，丢弃整表和各列的宽度。
  // 只在规则表格上分配额外的网格列。每行同一字段跨相同列数，不插入空数据。
  function tableSpans(widths) {
    const spans = widths.map(() => 1);
    const gridWidth = 115; // 飞书文档内嵌电子表格的默认列宽估值，单位为 CSS 像素。
    for (let remaining = 8 - widths.length; remaining > 0; remaining--) {
      let best = -1, need = gridWidth;
      for (const [i, width] of widths.entries()) {
        if (spans[i] < 4 && width / spans[i] > need) {
          best = i;
          need = width / spans[i];
        }
      }
      if (best < 0) break;
      spans[best]++;
    }
    return spans;
  }

  // 只测量已经裁剪过的内容，不依赖 ChatGPT 当前窗口和页面缩放。
  function tableLayout(table, tables) {
    const widths = [], cells = [];
    const ctx = document.createElement('canvas').getContext?.('2d');
    const label = node => node.kind === 'br' ? '\n' : node.children
      ? node.children.map(label).join('') : node.text || node.readable || node.tex || '';
    let regular = !table.partial, columns;
    for (const group of table.children) {
      const rows = group.kind === 'tr' ? [group] : ['thead','tbody','tfoot'].includes(group.kind)
        ? group.children.filter(node => node.kind === 'tr') : [];
      const occupied = [];
      for (const [r,row] of rows.entries()) {
        let column = 0;
        for (const cell of row.children) {
          if (cell.kind !== 'th' && cell.kind !== 'td') continue;
          while (occupied[column] > r) column++;
          const span = Math.max(1,cell.colspan);
          if (column + span > 256) return null;
          if (cell.colspan !== 1 || cell.rowspan !== 1) regular = false;
          cells.push({cell,column,span});
          if (ctx) ctx.font = cell.kind === 'th' ? 'bold 14px system-ui' : '14px system-ui';
          let width = 0;
          for (const line of label(cell).split('\n')) {
            const text = line.trim().replace(/\s+/g,' ').slice(0,128);
            const px = ctx ? ctx.measureText(text).width : text.replace(/[^\x00-\xff]/gu,'xx').length * 7;
            width = Math.max(width, px + 18);
          }
          for (let i=0; i<span; i++,column++) {
            widths[column] = Math.max(widths[column] || 72, Math.min(460,width/span));
            occupied[column] = r + cell.rowspan;
          }
        }
        columns ??= column;
        if (columns !== column) regular = false;
      }
    }
    if (!widths.length) return null;
    const spans = regular && columns > 1 ? tableSpans(widths) : widths.map(() => 1);
    // 支持 HTML 列宽的编辑器仍按文字比例分配空间。各子列宽度相加等于原字段宽度。
    const width = Math.max(864,widths.length * 96);
    const unit = (width - widths.length * 80) / widths.reduce((a,b) => a+b,0);
    const edges = [0], cols = [];
    let end = 0;
    for (const [i, weight] of widths.entries()) {
      end += 80 + weight * unit;
      const start = edges[i], size = Math.round(end) - start;
      edges.push(start + size);
      for (let j=0; j<spans[i]; j++) {
        const px = Math.round(size*(j+1)/spans[i]) - Math.round(size*j/spans[i]);
        cols.push(`<col width="${px}" style="width:${(px*100/width).toFixed(4)}%">`);
      }
    }
    for (const {cell,column,span} of cells) {
      cell.cellWidth = edges[column+span] - edges[column];
      if (spans[column] > 1) {
        cell.colspan = spans[column];
        tables.expanded = true;
      }
    }
    return {width,html:'<colgroup>'+cols.join('')+'</colgroup>'};
  }

  function emit(item, mode, tables) {
    const md = mode === 'markdown';
    const tag = item.kind;
    if (tag === 'math' || tag === 'diagram') return mediaResult(item, mode);
    if (tag === 'text') {
      const value = item.text.replace(/[\t\r\n ]+/g, ' ');
      return result(escape(value), md ? mdEscape(value) : value);
    }
    if (tag === 'code') return code(item, md);
    if (tag === 'br') return result('<br>', md ? '  \n' : '\n');
    if (tag === 'hr') return result('<hr>', '---', true);
    // 飞书的网页卡片由编辑器生成。段末网址独立成段，句中、列表和表格仍保留短链接。
    if (item.referencesAt !== undefined && (mode === 'visual' || mode === 'editable')) {
      const before = item.children.slice(0,item.referencesAt);
      const parts = before.length ? [emit({kind:'p',children:before},mode,tables)] : [];
      for (const ref of item.children.slice(item.referencesAt)) {
        if (!ref.citation) continue;
        const url = escape(ref.href);
        parts.push(result(`<p><a href="${url}">${url}</a></p>`,ref.href,true));
      }
      return join(parts);
    }
    const layout = tag === 'table' && (mode === 'visual' || mode === 'editable') && tableLayout(item,tables);
    const children = item.children.map(child => emit(child, mode, tables));
    if (layout) {
      // caption 仍在 colgroup 前面，列信息不进入文本回退。
      const firstGroup = item.children.findIndex(node => ['thead','tbody','tfoot','tr'].includes(node.kind));
      children[firstGroup].html = layout.html + children[firstGroup].html;
    }
    if (tag === 'ul' || tag === 'ol') {
      const rows = children.filter(row => row.text.trim());
      const start = tag === 'ol' && item.start !== 1 ? ` start="${item.start}"` : '';
      const text = rows.map((row, i) => {
        const prefix = tag === 'ol' ? (item.start + i) + '. ' : '- ';
        return prefix + row.text.replace(/\n/g, '\n' + ' '.repeat(prefix.length));
      }).join('\n');
      return result(`<${tag}${start}>${rows.map(row => row.html).join('')}</${tag}>`, text, true);
    }
    if (tag === 'tr') {
      const cells = children.filter((_, i) => ['td','th'].includes(item.children[i].kind));
      const text = md ? '| ' + cells.map(c => c.text.replace(/\|/g, '\\|').replace(/\n/g, '<br>')).join(' | ') + ' |'
        : cells.map(c => c.text).join('\t');
      return result('<tr>' + cells.map(c => c.html).join('') + '</tr>', text, true);
    }
    const compact = ['li','table','thead','tbody','tfoot'].includes(tag);
    const body = join(children, compact ? '\n' : '\n\n');
    if (tag === 'a' && item.href) {
      const target = item.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
      const anchor = result(`<a href="${escape(item.href)}">${body.html}</a>`,
        md ? `[${body.text}](${target})` : body.text === item.href ? body.text : `${body.text} (${item.href})`);
      anchor.citation = item.citation;
      return anchor;
    }
    if (inline.has(tag)) {
      const mark = md ? ({b:'**',strong:'**',i:'*',em:'*',del:'~~',s:'~~'})[tag] || '' : '';
      return result(`<${tag}>${body.html}</${tag}>`, mark + body.text + mark);
    }
    if (!blocks.has(tag)) return body;
    let attrs = '';
    if (layout) attrs = ` width="${layout.width}" style="width:100%;table-layout:fixed;overflow-wrap:anywhere"`;
    if (item.cellWidth) attrs = ` width="${item.cellWidth}" style="width:${item.cellWidth}px"`;
    for (const key of ['rowspan', 'colspan']) {
      if (item[key] > 1) attrs += ` ${key}="${item[key]}"`;
    }
    if (md && /^h[1-6]$/.test(tag)) body.text = '#'.repeat(Number(tag[1])) + ' ' + body.text;
    if (tag === 'blockquote') body.text = body.text.replace(/^/gm, '> ');
    if (md && tag === 'table') {
      const lines = body.text.split('\n');
      const first = lines.findIndex(line => line.startsWith('|'));
      if (first >= 0) {
        const cols = lines[first].split(/(?<!\\)\|/).length - 2;
        lines.splice(first + 1, 0, '|' + ' --- |'.repeat(cols));
        body.text = lines.join('\n');
      }
    }
    // 段内的块级公式应当独立，避免浏览器自动闭合 p 时多出空段落。
    const wrap = tag === 'p' && children.some(c => c.block) ? 'div' : tag;
    return result(`<${wrap}${attrs}>${body.html}</${wrap}>`, body.text, true);
  }

  async function render(media, raster) {
    let cursor = 0, remaining = 12000000;
    const deadline = performance.now() + 3000;
    async function next() {
      while (cursor < Math.min(media.length, maxImages) && remaining > 0 && performance.now() < deadline) {
        const item = media[cursor++];
        if (!item.node) continue;
        try {
          const image = await (item.kind === 'math' ? raster.formula(item.node, item.display) : raster.diagram(item.node));
          if (image.src.length > remaining) continue;
          remaining -= image.src.length;
          item.image = image;
        } catch {
          // 单个媒体失败只影响该项。禁止回退到 outerHTML、innerText 或全页文本。
        }
      }
    }
    await Promise.all([next(), next(), next()]);
  }

  async function convert(reply, {range = null, mode = 'visual', raster = globalThis.RefinedChatGPTRaster, readSource, loadPreviews} = {}) {
    if (range && (range.collapsed || !reply.contains(range.commonAncestorContainer))) {
      throw new CopyError(t('select'));
    }
    const media = [];
    const tree = collect(reply, range, media);
    if (!tree) throw new CopyError(t('empty'));
    if (mode === 'visual' || mode === 'editable') {
      const url = soleCitation(tree);
      if (url) return {mode,text:url,linkOnly:true};
    }
    const formulas = media.filter(item => item.kind === 'math');
    if (mode === 'tex') {
      if (formulas.length !== 1 || !formulas[0].tex) throw new CopyError(t('selectFormula'));
      return {text: formulas[0].tex, mode};
    }
    const charts = media.filter(item => item.mermaid);
    // 视图切换会移除原 SVG。先为飞书保留本地图片回退，Markdown 全程不生成图片。
    const targets = media.filter(item => {
      if (mode !== 'visual' && mode !== 'editable') return false;
      if (item.kind === 'diagram') return mode === 'visual' || !item.source;
      return item.display && (mode === 'visual' || !item.tex);
    });
    const deadline = performance.now() + 2600;
    if (loadPreviews && targets.length) {
      const pending = targets.slice(0, maxImages).filter(item => item.pending);
      if (pending.length) {
        try {
          const previews = await loadPreviews(reply, pending.map(item => item.panel));
          for (const item of pending) item.node = previews.get(item.panel);
        } catch {
          // 页面未能挂载预览，仍按原位置输出已有源码或缺失提示。
        }
      }
    }
    if (targets.length) await render(targets, raster);
    let restoreFailed = false;
    if (readSource && !range && (mode === 'markdown' || mode === 'editable')) {
      for (const item of charts) {
        if (item.source || !item.panel.matches('[data-chatgpt-mermaid-preview]')) continue;
        if (restoreFailed || performance.now() >= deadline) break;
        try {
          const result = await readSource(reply, item.panel);
          restoreFailed = !!result?.restoreFailed;
          item.source = chartSource(result?.source);
          if (item.source) delete item.image;
        } catch {
          restoreFailed = !item.panel.isConnected;
        }
      }
    }
    const tables = {expanded:false};
    const output = emit(tree, mode, tables);
    if (!output.text.trim()) throw new CopyError(t('empty'));
    const missingSource = charts.filter(item => !item.source).length;
    const failed = targets.filter(item => !item.image && !(mode === 'editable' && item.source)).length;
    const info = {text: output.text, mode, failed, missingSource, restoreFailed};
    if (mode === 'markdown' || mode === 'plain') {
      if (adapter) info.missingTex=formulas.filter(item=>!item.tex).length;
      return info;
    }
    const single = media.length === 1 && output.text.trim() === mediaResult(media[0], mode).text.trim();
    return {
      ...info, html: output.html, expandedTables: tables.expanded,
      png: single ? media[0].image?.src : undefined,
      pictures: media.filter(item => item.image).length,
      missingTex: formulas.filter(item => !item.tex).length,
      trial: mode === 'editable' && formulas.some(item => item.tex && !item.readable),
      inlineTex: mode === 'visual' ? formulas.filter(item => !item.display && item.tex && !item.readable).length : 0
    };
  }

  // 单个 ClipboardItem 同时提供 HTML 和可恢复的纯文本。只含一张图时再提供独立 PNG。
  async function write(output, clipboard = navigator.clipboard) {
    if (output.html && clipboard?.write && typeof ClipboardItem !== 'undefined') {
      try {
        const data = {
          'text/html': new Blob([output.html], {type: 'text/html'}),
          'text/plain': new Blob([output.text], {type: 'text/plain'})
        };
        if (output.png) {
          try {
            const bytes = Uint8Array.from(atob(output.png.split(',')[1]), c => c.charCodeAt(0));
            const image = new Blob([bytes], {type: 'image/png'});
            await clipboard.write([new ClipboardItem({...data, 'image/png': image})]);
            return 'rich';
          } catch (error) {
            // 某些接收路径不支持附加 PNG，先保留 HTML 中的内嵌图。
            if (error.name === 'NotAllowedError') throw error;
          }
        }
        await clipboard.write([new ClipboardItem(data)]);
        return 'rich';
      } catch {
        // 浏览器可能不支持该组合，保留原始代码、TeX 与图表回退。
      }
    }
    try {
      await clipboard.writeText(output.text);
      return 'text';
    } catch {
      throw new CopyError(t('clipboard'));
    }
  }

  globalThis.RefinedChatGPTCopy = Object.freeze({scope, formulaAt, convert, write, CopyError,
    mathInfo, mathSelector, codePanelSelector, panelSource, literalCode, editorCode, citationSelector,
    chartSelector, chartOptions, chartVisual, diagramLabels, pendingMermaid});
})();
