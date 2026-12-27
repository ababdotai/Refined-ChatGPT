(() => {
  'use strict';
  const i18n = globalThis.RefinedChatGPTI18n;
  const {tr} = globalThis.RefinedLibraryData;
  const ink = globalThis.RefinedChatGPTExcerptStyle;
  const labels = {
    close:['关闭','Close'],filters:['筛选','Filters'],types:['摘记类型','Excerpt types'],
    color:['标注颜色','Colors'],sources:['来源对话','Conversations'],findChat:['搜索对话','Find a chat'],
    platforms:['按来源平台筛选','Filter by platform'],
    local:['仅保存在本机','Stored on this device'],select:['选择','Select'],export:['导出','Export'],
    search:['搜索摘记、想法、对话或提问','Search excerpts, notes, chats or prompts'],
    sort:['排序方式','Sort order'],latest:['最近保存','Newest first'],oldest:['最早保存','Oldest first'],
    byChat:['按对话','By chat'],modes:['视图','View'],grid:['卡片视图','Grid view'],list:['列表视图','List view'],
    selectAll:['全选结果','Select all results'],review:['查看已选','Review selection'],clearPicked:['清空选择','Clear selection'],
    deleteExcerpt:['删除摘记','Delete excerpt'],deleteSelected:['删除所选','Delete selected'],deleteAction:['删除','Delete'],
    deleteHint:['附在摘记上的想法和原文中的标记也会移除，来源对话内容会保留。删除后无法恢复。',
      'This also deletes attached notes and removes the marks from your chats. Original messages stay intact. This cannot be undone.'],
    reset:['清除筛选','Clear filters'],go:['打开 ChatGPT','Open ChatGPT'],prev:['上一条摘记','Previous excerpt'],
    next:['下一条摘记','Next excerpt'],copy:['复制内容','Copy text'],copyMd:['复制 Markdown','Copy Markdown'],
    exportTitle:['导出摘记','Export excerpts'],links:['附上对话标题和链接','Include chat titles and links'],
    includeNotes:['附上我的想法','Include my notes'],
    cancel:['取消','Cancel'],all:['全部摘记','All excerpts'],early:['早期摘记','Undated'],
    original:['回到原文','Go to original'],parent:['打开主对话','Open parent chat'],
    side:['侧聊','Side chat'],emptyChat:['没有匹配的对话','No matching chats']
  };
  const paths = {
    writeNote:globalThis.RefinedChatGPTNotes.pen,
    all:'M5.5 4.5A1.5 1.5 0 0 1 7 3h10a1.5 1.5 0 0 1 1.5 1.5V21L12 17l-6.5 4ZM9 8h6m-6 3.5h4',
    text:'M4 7h16M4 12h16M4 17h10',
    thought:'M9 18h6m-5 3h4m-5-6C9 13 5.5 12 5.5 8.5a6.5 6.5 0 0 1 13 0C18.5 12 15 13 15 15',
    ...ink.blockIcons,
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
    sort:'M8 20V4L4 8m4-4 4 4M16 4v16l-4-4m4 4 4-4',
    grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
    select:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 9 3 3 5-6',
    check:'m5 12 4 4L19 6',
    copy:'M9 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM4 16H3V5a2 2 0 0 1 2-2h9v1',
    open:'M6 18 18 6M7 6h11v11',
    trash:'M4 6h16M9 6V3h6v3M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7',
    export:'M12 3v12m-5-5 5 5 5-5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
    shield:'M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6ZM9 12l2 2 4-4',
    prev:'m15 6-6 6 6 6',next:'m9 6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',
    sidebar:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16'
  };
  function t(key) {
    return labels[key] ? tr(...labels[key]) : i18n.t(key);
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(ns,'path');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  }
  // 只使用平台白名单对应的本地图标，不向来源网站请求 favicon。
  function platformIcon(platform) {
    const image = document.createElement('img');
    image.className = 'platform-icon';
    image.alt = '';
    image.src = 'icons/'+platform+'.svg';
    return image;
  }
  function add(parent,tag,cls,text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  function label(el,text) {
    el.title = text;
    el.setAttribute('aria-label',text);
  }
  function button(parent,cls,title,glyph,click) {
    const el = add(parent,'button',cls);
    label(el,title);
    if (glyph) el.append(icon(glyph));
    el.addEventListener('click',click);
    return el;
  }
  function localize() {
    document.documentElement.lang = i18n.locale;
    document.title = t('library')+' · Refined ChatGPT';
    for (const el of document.querySelectorAll('[data-text]')) el.textContent = t(el.dataset.text);
    for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));
    for (const el of document.querySelectorAll('[data-label]')) {
      const text = t(el.dataset.label);
      if (el.matches('button,select')) label(el,text);
      else el.setAttribute('aria-label',text);
      if (el.matches('input')) el.placeholder = text;
    }
    document.querySelector('kbd').textContent = /Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  }

  const date = new Intl.DateTimeFormat(i18n.locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const earlier = new Intl.DateTimeFormat(i18n.locale,{year:'numeric',month:'short',day:'numeric'});
  const fullDate = new Intl.DateTimeFormat(i18n.locale,{dateStyle:'long',timeStyle:'short'});
  function time(note,full = false) {
    if (!note.createdAt) return t('early');
    if (full) return fullDate.format(note.createdAt);
    if (new Date(note.createdAt).getFullYear() !== new Date().getFullYear()) return earlier.format(note.createdAt);
    return date.format(note.createdAt);
  }
  // 预览围绕命中位置裁剪。表格也要同时定位行和列，全文和导出均保留原值。
  function marked(parent,value,query,limit = 0) {
    let offset = query ? value.toLowerCase().indexOf(query) : -1;
    if (limit && value.length > limit) {
      let from = Math.max(0,offset-Math.floor(limit/8));
      if (from && /[\uDC00-\uDFFF]/.test(value[from])) from--;
      const end = Math.min(value.length,from+limit);
      value = (from ? '…' : '')+value.slice(from,end).replace(/[\uD800-\uDBFF]$/, '')+(end < value.length ? '…' : '');
      offset = offset < 0 ? -1 : offset-from+Number(!!from);
    }
    if (offset < 0) { parent.textContent = value; return; }
    parent.append(value.slice(0,offset));
    add(parent,'mark','',value.slice(offset,offset+query.length));
    parent.append(value.slice(offset+query.length));
  }
  function table(parent,note,query,full) {
    const rows = note.body.split('\n');
    const at = !full && query ? rows.findIndex(row => row.toLowerCase().includes(query)) : -1;
    const col = at < 0 ? -1 : rows[at].split('\t').findIndex(s => s.toLowerCase().includes(query));
    const table = add(add(parent,'div','matrix'),'table');
    const start = Math.max(1,Math.min(at-1,rows.length-3));
    const sample = full ? rows : [rows[0],...rows.slice(start,start+3)];
    sample.forEach((row,i) => {
      const line = table.insertRow();
      const cells = row.split('\t');
      const shown = full ? cells : col >= 3 ? [cells[0],cells[col-1],cells[col]] : cells.slice(0,3);
      for (const cell of shown) marked(add(line,i ? 'td' : 'th'),cell || '',query,full ? 0 : 32);
    });
  }
  function content(parent,note,query,full = false) {
    const {preview,kind,body,caption} = note;
    if (preview) {
      const image = add(parent,'img','thumbnail');
      image.alt = note.label;
      image.loading = 'lazy';
      image.addEventListener('error',() => image.remove(),{once:true});
      image.src = preview;
    }
    if (kind === 'table' && caption) return table(parent,note,query,full);
    if (kind === 'code' || kind === 'formula') {
      const code = add(parent,'pre');
      marked(code,body,query,full ? 0 : 200);
      return;
    }
    const quote = add(parent,'p',!note.ink ? 'caption' : '');
    quote.dir = 'auto';
    const span = add(quote,'span');
    if (note.ink) ink.decorate(note.ink,null,span);
    marked(span,body,query,full ? 0 : 220);
  }
  function type(parent,note) {
    const el = add(parent,'span','kind');
    if (note.ink) {
      const sample = add(el,'span','sample');
      ink.decorate(note.ink,sample);
      add(el,'span','type-name',note.kind === 'thought' ? note.label : t(note.ink.line));
    } else {
      el.append(icon(note.kind));
      add(el,'span','type-name',note.label+(note.caption.includes(' · ') ? ' · '+note.caption.split(' · ')[1] : ''));
    }
  }
  globalThis.RefinedLibraryView = Object.freeze({tr,t,localize,icon,platformIcon,add,button,content,type,time,marked});
})();
