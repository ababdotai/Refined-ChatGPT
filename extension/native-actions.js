// 只识别宿主现有的操作区。保留原节点和事件，边界或用途不明确时交还调用方回退。
(() => {
  'use strict';
  const {key,adapter} = globalThis.RefinedChatGPTPlatforms;
  if (!adapter) return;
  const {assistant,prompt} = globalThis.RefinedChatGPTMessages;
  const config = {
    gemini: {
      turn:'model-response,.conversation-container',
      row:'message-actions,.response-actions,[data-test-id="response-actions"]',
      button:'button,[role="button"]'
    },
    claude: {
      turn:'[data-testid="transcript-row"],article[data-perf-row="assistant"],[data-transcript-row]',
      row:'[data-testid="message-actions"],[data-testid="assistant-message-actions"],[data-cds="MessageActions"]',
      button:'button,[role="button"]'
    },
    kimi: {
      turn:'.chat-content-item-assistant,.chat-content-item,.segment-assistant',
      row:'.segment-assistant-actions-content,.segment-assistant-actions,.segment-actions',
      button:'button,[role="button"],.icon-button'
    },
    deepseek: {
      turn:'[data-virtual-list-item-key],.ds-message',
      row:'.ds-message-actions,.ds-message-action-bar',
      button:'.ds-icon-button,button,[role="button"],[tabindex="0"]:has(svg)'
    }
  }[key];
  const own='[data-refined-chatgpt-excerpt],[data-refined-chatgpt-write-note],[data-refined-chatgpt-selection],[data-refined-chatgpt-figure],[data-refined-chatgpt-copy]';
  const hidden='[hidden],[inert],[aria-hidden="true"],.sr-only,nav,aside,form,[contenteditable="true"],[role="textbox"],[role="dialog"]';
  const skip=hidden+',pre,code,table,figure,[role="menu"],[data-not-prose],[data-code-block],.segment-code,.md-code-block,'+
    '.ds-think-content,.segment-think,.segment-tool,[data-testid*="thinking"],[data-testid*="tool-use"],[data-testid*="artifact"],'+own;
  const prose='.markdown,.standard-markdown,[data-cds="Prose"],.ds-markdown';
  const names=el=>[el.ariaLabel,el.title,el.dataset.testid,el.dataset.testId,el.textContent,el.firstElementChild?.textContent].filter(Boolean)
    .map(s=>s.replace(/[-_]+/g,' ').replace(/\s+/g,' ').trim());
  const visible=el=>el.checkVisibility({visibilityProperty:true}) && el.offsetWidth>4 && el.offsetHeight>4;
  const clickable='button,a,[role="button"],[role="menuitem"],.ds-icon-button,.icon-button';
  function horizontal(row) {
    const css=getComputedStyle(row);
    return !row.closest(clickable) && (/flex/.test(css.display) ? css.flexDirection==='row' :
      !/grid/.test(css.display) && row.offsetHeight<=58);
  }
  // 包含 tooltip 外壳时，找同一个按钮组，不向某个按钮或其单独的提示节点内追加。
  function common(a,b) {
    let row=a;
    while (row && !row.contains(b)) row=row.parentElement;
    return row;
  }
  // 同一条回答的图标可能在气泡外，也可能分成多个并排的按钮组。
  // 只在本条消息内找各图标的共同横排，不跨到另一条回答或提问。
  function deepseekRow(reply) {
    const item='[data-virtual-list-item-key]';
    const boundary=reply.closest(item);
    let scope=boundary || reply.closest('.ds-message') || reply;
    if (!boundary) {
      for (let depth=0;depth<3;depth++) {
        const parent=scope.parentElement;
        if (!parent || parent.matches('main,body,[role="main"],.ds-virtual-list,.ds-virtual-list-visible-items') ||
            parent.querySelector(prompt+','+item) || parent.querySelectorAll('.ds-message').length>1 ||
            [...parent.querySelectorAll(assistant)].some(el=>!reply.contains(el) && !el.closest(skip))) break;
        scope=parent;
      }
    }
    const body=reply.querySelector('.ds-markdown') || reply;
    const icons=[];
    for (const el of scope.querySelectorAll(config.button)) {
      if (el.closest(skip+','+prompt+',.md-code-block-banner,.ds-think-header') ||
          el.parentElement.closest(clickable) || el.closest(item)!==boundary ||
          !(body.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || !visible(el)) continue;
      if (el.closest('.ds-markdown') && !el.closest(config.row)) continue;
      if (!el.closest(config.row) && !el.matches('.ds-icon-button') && !el.querySelector('.ds-icon-button') &&
          !(el.closest('.ds-flex,[role="toolbar"]') && el.querySelector('svg') && !el.textContent.trim())) continue;
      icons.push(el);
    }
    if (icons.length<2) return;
    const row=icons.reduce(common);
    if (!row || row.contains(body) || !horizontal(row) || row.querySelector('pre,table,textarea,input,[contenteditable="true"]')) return;
    if ([...scope.querySelectorAll(assistant)].some(el=>!reply.contains(el) && !el.closest(skip))) return;
    return row;
  }
  // Gemini 的操作组件通常包着多层 Angular 按钮。只在当前回答正文之后寻找横排，
  // 不能把书签塞进图标按钮，也不能误用代码、表格、来源和评分弹窗里的复制操作。
  function geminiRow(reply) {
    const body=reply.querySelector(adapter.body);
    if (!body) return;
    const turn=reply.closest('.conversation-container');
    // 单轮只有一条回答时允许操作栏与 model-response 平级，比较回答时不能跨分支。
    const scope=turn && turn.querySelectorAll(assistant).length===1 ? turn : reply;
    const groups=[];
    for (const shell of scope.querySelectorAll(config.row)) {
      if (shell.closest(skip+',user-query,code-block,model-thoughts,message-content,.markdown') ||
          shell.contains(body) || !(body.compareDocumentPosition(shell) & Node.DOCUMENT_POSITION_FOLLOWING) ||
          shell.querySelector('textarea,input,[contenteditable="true"]')) continue;
      const buttons=[...shell.querySelectorAll(config.button)].filter(el=>
        visible(el) && !el.closest(skip) && !el.parentElement.closest(clickable));
      if (!buttons.length) continue;
      const bar=buttons[0].closest('.buttons-container-v2,.buttons-container,.actions-container,[role="toolbar"]');
      const row=bar && shell.contains(bar) && buttons.every(b=>bar.contains(b)) ?
        bar : buttons.length>1 ? buttons.reduce(common) : shell;
      if (horizontal(row) && !groups.includes(row)) groups.push(row);
    }
    if (groups.length===1) return groups[0];
  }
  function nativeRow(reply) {
    if (key==='gemini') return geminiRow(reply);
    if (key==='deepseek') return deepseekRow(reply);
    const turn=reply.closest(config.turn);
    const boundary=key==='claude' ? reply.closest('[data-testid="transcript-row"]') : reply.closest('.chat-content-item');
    const scope=boundary || turn || reply;
    if (scope.querySelector(prompt) || [...scope.querySelectorAll(assistant)].some(node=>
        !reply.contains(node) && !node.closest(skip))) return;
    const groups=new Map();
    const body=reply.querySelector(prose) || reply;
    for (const el of scope.querySelectorAll(config.button)) {
      if (el.closest(skip) || el.parentElement.closest(clickable) || el.closest(prose) || !visible(el)) continue;
      const known=el.closest(config.row);
      if (!(body.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (!known && body.contains(el)) continue;
      if (known && (!scope.contains(known) || known.contains(body))) continue;
      let row=known;
      if (!row) {
        if (!names(el).some(n=>/^(?:action bar copy|copy(?: (?:message|response|answer|to clipboard|action button))?|复制(?:回复|回答|消息)?|複製(?:回覆|回答|訊息)?)$/i.test(n))) continue;
        for (let p=el.parentElement;p && p!==scope && !p.contains(body);p=p.parentElement) {
          const buttons=[...p.querySelectorAll(config.button)].filter(b=>!b.closest(skip) && !b.parentElement.closest(clickable) && visible(b));
          if (buttons.length<2) continue;
          row=p;
          break;
        }
      }
      if (!row || !horizontal(row) || row.querySelector('pre,table,textarea,input,[contenteditable="true"]')) continue;
      // 同一个明确行可包含两个独立按钮组，仅加入带复制的组。
      groups.set(row,!!groups.get(row) || names(el).some(n=>/copy|复制|複製/i.test(n)));
    }
    const matches=[...groups.keys()];
    if (matches.length===1) return matches[0];
    const copy=matches.filter(row=>groups.get(row));
    if (copy.length===1) return copy[0];
  }

  const selectionControl=config.button+',[role="menuitem"],[data-selection-shortcut],[class~="cursor-pointer"]'+
    (key==='gemini' ? ',gem-button:not(:has(button)),[data-test-id="ask-gemini"],.ask-gemini-button' : '');
  const selectionGroup='[data-selection-popup],[data-testid*="selection"],.selection-toolbar,.selection-menu,.text-selection-menu,.ds-selection-toolbar'+
    (key==='gemini' ? ',[data-test-id*="selection"],text-selection-toolbar,selection-actions,.text-selection-toolbar,.selection-actions' : '');
  const replyName=/^(?:reply|quote|reply to selection|回复|回覆|引用|引用回答|引用选中内容|引用選取內容)$/i;
  const readName=/^(?:read aloud|read selection aloud|朗读|朗讀|大声朗读|大聲朗讀)$/i;
  const copyName=/^(?:copy|copy text|复制|複製)$/i;
  const askName=/^(?:ask kimi|ask deepseek|追问|追問|提问|提問)$/i;
  const about=/^(?:ask gemini|ask about (?:this|selection)|quote (?:selection|text|selected text)|add to (?:prompt|chat)|modify selected text|check sources|(?:询问|詢問|问问|問問|向)\s*gemini(?: 提问)?|引用所选文字|添加到提示词|修改所选文字|核实来源|查看来源)$/i;
  // Material 图标可能用文本连字绘制。整按钮的 textContent 还包含箭头的英文名称。
  function geminiLabel(el) {
    return el.querySelector('.mdc-button__label')?.textContent.trim() ||
      [...el.childNodes].filter(n=>!n.matches?.('mat-icon,svg,[aria-hidden="true"]'))
        .map(n=>n.textContent).join('').trim();
  }
  const floating=el=>el.matches('[popover]') || (key==='gemini' && el.matches('.cdk-overlay-pane')) ||
    ['absolute','fixed'].includes(getComputedStyle(el).position);
  function near(box,rect,clip,geminiAsk=false) {
    // 短选区在行首时，Ask Gemini 仍可能在聊天栏中心。只为有明确标签、
    // 紧贴选区上下边缘的工具栏放宽水平距离，不接管同名输入框或普通菜单。
    const center=(clip.left+clip.right)/2;
    const centered=geminiAsk && box.left<=center+64 && box.right>=center-64 &&
      (Math.abs(box.top-rect.bottom)<40 || Math.abs(box.bottom-rect.top)<40);
    return box.height<=100 && box.width<=620 && box.top<=rect.bottom+86 && box.bottom>=rect.top-86 &&
      (centered || (box.right>=rect.left-60 && box.left<=rect.right+60)) && box.right>clip.left && box.left<clip.right &&
      box.top<innerHeight && box.bottom>0;
  }
  function selection(rect,clip) {
    const candidates=new Map();
    // 优先看选区上、下方实际绘制的浮层。没有按钮语义的浮层也要留出位置。
    let avoid;
    const controls=new Set(document.querySelectorAll(selectionControl));
    const shells=new Set();
    for (const x of [rect.left+8,(rect.left+rect.right)/2,rect.right-8]) {
      for (const y of [rect.top-20,rect.bottom+20,rect.top-34,rect.bottom+34]) {
        for (let el of document.elementsFromPoint(x,y)) {
          if (el.closest(own+',[data-refined-chatgpt-palette]')) continue;
          while (el && el!==document.body && !floating(el)) el=el.parentElement;
          if (!el || el===document.body || el.closest(hidden+',dialog') || el.offsetWidth<48 ||
              el.offsetWidth>620 || el.offsetHeight<16 || el.offsetHeight>100) continue;
          avoid=el;
          shells.add(el);
          break;
        }
      }
    }
    // 多行选区的菜单可能靠近某一端，且两个选项都只由文字和 SVG 组成。
    // 只在选区附近的小浮层中识别这对标签，不能把正文里的同名文字当成菜单。
    if (key==='claude') {
      for (const el of document.querySelectorAll('[role="toolbar"],[role="menu"],[popover],.fixed,.absolute,[style*="position: fixed"],[style*="position: absolute"]')) {
        if (!el.closest(hidden+','+own) && floating(el) && near(el.getBoundingClientRect(),rect,clip)) shells.add(el);
      }
      for (const shell of shells) {
        for (const item of shell.querySelectorAll('div,span')) {
          if (item.closest(selectionControl) || item.querySelector(selectionControl)) continue;
          const name=item.textContent.trim();
          if (replyName.test(name) || readName.test(name)) controls.add(item);
        }
      }
    }
    for (const el of controls) {
      if (el.closest(hidden+','+own+',pre,table,dialog')) continue;
      if (key==='gemini' && el.closest(config.row+',input-area,rich-textarea,side-navigation-content,code-block,[role="tooltip"]')) continue;
      const labels=names(el);
      const geminiAsk=key==='gemini' && (labels.some(label=>about.test(label)) || about.test(geminiLabel(el)));
      const kind=(key==='gemini' && (geminiAsk || el.closest(selectionGroup))) ? 3 :
        [replyName,readName,copyName,askName].findIndex(re=>labels.some(label=>re.test(label)));
      if (kind<0 || !visible(el)) continue;
      if (geminiAsk && floating(el) && near(el.getBoundingClientRect(),rect,clip,true) &&
          !el.closest('[role="menu"]') && !el.querySelector('button')) return {shell:el,beside:true};
      // 首位加入摘记后，原末项可能已被移到选区之外。距离只检查共同浮层。
      // 提示层也可能单独定位。向上找到共同浮层，兼容无尺寸的定位外壳。
      for (let shell=el.parentElement;shell && shell!==document.body;shell=shell.parentElement) {
        if (shell.matches('main,article,[role="main"]')) break;
        if (!floating(shell) || shell.closest(clickable)) continue;
        let box=shell;
        while (box!==el && !visible(box) && box.childElementCount===1) box=box.firstElementChild;
        if (box===el || !visible(box) || !near(box.getBoundingClientRect(),rect,clip,geminiAsk) ||
            box.querySelector('input,textarea,pre,[contenteditable="true"]')) continue;
        if (!candidates.has(box)) candidates.set(box,new Map());
        if (!candidates.get(box).has(kind)) candidates.get(box).set(kind,el);
      }
    }
    for (const [shell,actions] of candidates) {
      const [reply,read,copy,ask]=[0,1,2,3].map(i=>actions.get(i));
      const marked=shell.matches(selectionGroup) || shell.querySelector(selectionGroup);
      const single=key==='gemini' && (ask || (reply && shell.matches('.cdk-overlay-pane')));
      const pair=key==='claude' ? reply && read : (reply || ask) && (copy || read || (reply && ask));
      if (!pair && !marked && !reply && !read && !ask) continue;
      avoid=shell;
      if (key==='gemini' && !marked && (shell.matches('[role="menu"]') || shell.querySelector('[role="menu"]'))) continue;
      if (!pair && !single && !(marked && (reply || ask || read || copy))) continue;
      const items=key==='gemini' ? [...shell.querySelectorAll(selectionControl)].filter(item=>
        !item.closest(hidden+','+own) && !item.parentElement.closest(clickable) && visible(item)) : [...actions.values()];
      if (!items.length) continue;
      const row=items.length===1 ? items[0].parentElement : items.reduce(common);
      if (!row || !shell.contains(row) || !horizontal(row) || items.some(item=>item.contains(row))) continue;
      return {row,el:items[0],shell,items,beside:single && items.length===1};
    }
    if (avoid) return {shell:avoid};
  }
  function menuText(node) {
    if (key!=='claude' || !node || node.nodeType!==1 || node.childElementCount>12 ||
        node.matches('body,html,main,article,[role=main]')) return false;
    const value=node.textContent.trim();
    return value.length<120 && (replyName.test(value) || readName.test(value) ||
      (/reply|回复|回覆/i.test(value) && /read aloud|朗读|朗讀/i.test(value)));
  }
  globalThis.RefinedChatGPTNative=Object.freeze({nativeRow,selection,selectionGroup,selectionControl,menuText,turn:config.turn,marker:config.row+','+config.button});
})();
