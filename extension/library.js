// 摘记库仅在扩展的独立标签页运行。筛选、选择、预览和导出始终用同一批本地快照。
(() => {
  'use strict';
  const {tr,t,localize,icon,platformIcon,add,button,content,type,time,marked} = globalThis.RefinedLibraryView;
  const sites = globalThis.RefinedChatGPTPlatforms;
  const data = globalThis.RefinedLibraryData;
  const notesAPI = globalThis.RefinedChatGPTNotes;
  const output = globalThis.RefinedLibraryExport;
  const {colors} = globalThis.RefinedChatGPTExcerptStyle;
  const $ = id => document.getElementById(id);
  const pageSize = 36;
  let model = {notes:[],sources:new Map()}, ordered = [], results = [], limit = pageSize;
  let kind = '', color = '', platform = '', chat = '', query = '', rawQuery = '', selecting = false, reviewing = false;
  let current, snapshot, toastTimer, loading = true, error = false, revision = 0;
  const selected = new Set();
  const scoped = () => selecting ? ordered.filter(n => selected.has(n.id)) : results;
  const filtered = () => !!(kind || color || platform || chat || query);
  const noteCount = n => tr(n+' 条摘记',n+(n === 1 ? ' excerpt' : ' excerpts'));
  const closeReader = () => $('reader').close();
  const deletion = $('deletion');
  let deleting = false;
  function say(text) {
    const toast = $('toast');
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.showPopover();
    toastTimer = setTimeout(() => toast.hidePopover(),3000);
  }
  localize();
  const mobile = matchMedia('(max-width: 800px)');
  function filters(open) {
    open = open && mobile.matches;
    $('showFilters').setAttribute('aria-expanded',String(open));
    $('sidebar').classList.toggle('expanded',open);
    $('sidebar').inert = !open && mobile.matches;
    $('shade').hidden = !open;
    document.querySelector('main').inert = open;
    if (open) $('hideFilters').focus();
    else if (mobile.matches && $('sidebar').contains(document.activeElement)) $('showFilters').focus();
  }
  mobile.addEventListener('change',() => filters(false));
  filters(false);
  $('showFilters').onclick = () => filters(true);
  $('hideFilters').onclick = $('shade').onclick = () => filters(false);

  function reset() {
    kind = color = platform = chat = query = rawQuery = $('query').value = $('chatQuery').value = '';
    reviewing = false;
    renderChats();
    change();
  }
  function change() {
    reviewing = false;
    filters(false);
    limit = pageSize;
    render();
    window.scrollTo(0,0);
  }
  function navigation(parent,glyph,title,count,click) {
    const el = button(parent,'nav-row',title,glyph,click);
    add(el,'span','nav-name',title).dir = 'auto';
    add(el,'span','count',String(count));
    return el;
  }
  function renderFilters() {
    const kinds = $('kinds');
    kinds.replaceChildren();
    const counts = new Map(), paints = new Set();
    for (const note of model.notes) {
      counts.set(note.kind,(counts.get(note.kind) || 0)+1);
      if (note.ink) paints.add(note.ink.color);
    }
    navigation(kinds,'all',t('all'),model.notes.length,reset).dataset.kind = '';
    for (const key of data.types) {
      if (!counts.has(key)) continue;
      const row = navigation(kinds,key,data.typeName(key),counts.get(key),() => {
        kind = kind === key ? '' : key;
        if (!['text','thought'].includes(key)) color = '';
        change();
      });
      row.dataset.kind = key;
    }
    $('colors').replaceChildren();
    $('ink').hidden = !paints.size;
    for (const [name,hex] of Object.entries(colors)) {
      const swatch = button($('colors'),'swatch',t(name),'check',() => {
        color = color === name ? '' : name;
        if (kind && !['text','thought'].includes(kind)) kind = '';
        change();
      });
      swatch.dataset.color = name;
      swatch.style.setProperty('--swatch',hex);
      swatch.disabled = !paints.has(name);
    }
    const platforms = $('platforms');
    platforms.replaceChildren();
    const totals = new Map();
    for (const source of model.sources.values()) {
      totals.set(source.platform,(totals.get(source.platform) || 0)+source.count);
    }
    // 跨标签更新后即使当前平台变空，也不能悄悄扩大筛选与导出范围。
    for (const key of ['chatgpt','kimi','deepseek','claude','gemini']) {
      if (!totals.has(key) && key !== platform) continue;
      const name = sites.name(key), count = totals.get(key) || 0;
      const row = button(platforms,'',name+' · '+noteCount(count),null,() => {
        platform = platform === key ? '' : key;
        if (platform && model.sources.get(chat)?.platform !== platform) chat = '';
        renderChats();
        change();
      });
      row.dataset.platform = key;
      row.append(platformIcon(key),name);
      add(row,'span','count',String(count));
    }
    renderChats();
  }
  function renderChats() {
    const chats = $('chats');
    $('conversations').hidden = !model.sources.size;
    chats.replaceChildren();
    const term = $('chatQuery').value.trim().toLowerCase();
    const grouped = [...model.sources.values()].sort((a,b) => b.latest-a.latest || a.name.localeCompare(b.name));
    for (const source of grouped) {
      if (platform && source.platform !== platform) continue;
      if (term && !source.name.toLowerCase().includes(term)) continue;
      const row = navigation(chats,null,source.name,source.count,() => {
        chat = chat === source.key ? '' : source.key;
        change();
      });
      row.prepend(platformIcon(source.platform));
      row.dataset.source = source.key;
      row.setAttribute('aria-pressed',String(source.key === chat));
    }
    if (!chats.childElementCount) add(chats,'p','no-chat',t('emptyChat'));
  }
  function chatSearch(show) {
    $('findChat').setAttribute('aria-expanded',String(show));
    $('chatQuery').hidden = !show;
    if (show) $('chatQuery').focus();
    else {
      $('chatQuery').value = '';
      $('findChat').focus();
      renderChats();
    }
  }
  $('findChat').onclick = () => chatSearch($('chatQuery').hidden);
  $('chatQuery').oninput = renderChats;
  $('reset').onclick = reset;
  $('query').oninput = () => {
    rawQuery = $('query').value;
    query = rawQuery.trim().toLowerCase();
    change();
  };
  $('order').onchange = () => {
    ordered = data.sort(model.notes,$('order').value);
    render();
    window.scrollTo(0,0);
  };
  for (const toggle of document.querySelectorAll('[data-mode]')) toggle.onclick = () => {
    for (const item of document.querySelectorAll('[data-mode]')) item.setAttribute('aria-pressed',String(item === toggle));
    $('feed').classList.toggle('compact',toggle.dataset.mode === 'list');
  };

  function reflect() {
    const platforms = $('platforms');
    platforms.hidden = reviewing || (platforms.childElementCount < 2 && !platform);
    for (const el of platforms.children) el.setAttribute('aria-pressed',String(el.dataset.platform === platform));
    for (const el of $('kinds').children) {
      el.setAttribute('aria-pressed',String(!reviewing && (el.dataset.kind ? el.dataset.kind === kind : !kind && !chat && !color && !platform)));
    }
    for (const el of $('colors').children) el.setAttribute('aria-pressed',String(!reviewing && el.dataset.color === color));
    for (const el of $('chats').querySelectorAll('button')) el.setAttribute('aria-pressed',String(!reviewing && el.dataset.source === chat));
    const bar = $('applied');
    bar.replaceChildren();
    function chip(text,clear,source) {
      const el = button(bar,'chip',tr('取消筛选','Remove filter')+' · '+text,'close',() => { clear(); change(); });
      const caption = document.createElement('span');
      caption.textContent = text;
      el.prepend(caption);
      if (source) el.prepend(platformIcon(source.platform));
    }
    if (!reviewing) {
      if (kind) chip(data.typeName(kind),() => { kind = ''; });
      if (color) chip(t(color),() => { color = ''; });
      if (chat) chip(model.sources.get(chat)?.name || t('sources'),() => { chat = ''; },model.sources.get(chat));
      if (bar.childElementCount > 1 || (bar.childElementCount && query)) {
        const button = add(bar,'button','link',t('reset'));
        button.onclick = reset;
      }
    }
    bar.hidden = !bar.childElementCount;
    const count = new Set(results.map(n => n.source.key)).size;
    $('summary').textContent = loading && !model.notes.length ? tr('正在读取本机摘记…','Loading excerpts…') :
      error && !model.notes.length ? tr('无法读取摘记','Unable to load excerpts') :
      noteCount(results.length)+' · '+tr(count+' 个对话',count+(count === 1 ? ' chat' : ' chats'));
    $('select').disabled = !model.notes.length;
    // 输入中不回写 value，以免打断拼音组合或移动光标。
    if ($('query').disabled !== reviewing) {
      $('query').disabled = reviewing;
      $('query').value = reviewing ? '' : rawQuery;
      $('query').placeholder = reviewing ? tr('正在查看已选摘记','Reviewing selected excerpts') : t('search');
    }
  }

  function selection() {
    $('selection').hidden = !selecting;
    if ($('select').getAttribute('aria-pressed') !== String(selecting)) {
      $('select').setAttribute('aria-pressed',String(selecting));
      $('select').querySelector('svg').replaceWith(icon(selecting ? 'close' : 'select'));
    }
    const selectLabel = t(selecting ? 'cancel' : 'select');
    $('select').querySelector('span').textContent = selectLabel;
    $('select').setAttribute('aria-label',selectLabel);
    $('select').title = selectLabel;
    const visible = results.reduce((n,item) => n+Number(selected.has(item.id)),0);
    $('all').disabled = !results.length;
    $('all').checked = !!visible && visible === results.length;
    $('all').indeterminate = visible > 0 && visible < results.length;
    $('picked').textContent = tr('已选 '+selected.size+' 条',selected.size+' selected');
    $('review').hidden = !selected.size && !reviewing;
    $('review').textContent = reviewing ? tr('返回结果','Back to results') : t('review');
    $('clearPicked').hidden = !selected.size;
    $('deleteSelected').hidden = !selected.size;
    $('deleteSelected').disabled = $('deleteCurrent').disabled = loading || error;
    $('export').disabled = loading || error || !(selecting ? selected.size : results.length);
    $('export').querySelector('span').textContent = t('export')+(selected.size ? ' ('+selected.size+')' : '');
    $('feed').classList.toggle('selecting',selecting);
    for (const el of $('feed').children) {
      const on = selected.has(el.dataset.note);
      el.classList.toggle('picked',on);
      if (selecting) el.querySelector('.read').setAttribute('aria-pressed',String(on));
      else el.querySelector('.read').removeAttribute('aria-pressed');
    }
  }
  function toggleMode() {
    selecting = !selecting;
    selected.clear();
    if (reviewing) change();
    else selection();
  }
  $('select').onclick = toggleMode;
  $('all').onchange = () => {
    for (const note of results) {
      if ($('all').checked) selected.add(note.id);
      else selected.delete(note.id);
    }
    if (reviewing) change();
    else selection();
  };
  $('clearPicked').onclick = () => {
    selected.clear();
    if (reviewing) change();
    else selection();
  };
  $('review').onclick = () => {
    reviewing = !reviewing;
    render();
    window.scrollTo(0,0);
  };
  function select(note) {
    if (selected.has(note.id)) selected.delete(note.id);
    else selected.add(note.id);
    if (reviewing && !selected.size) change();
    else if (reviewing) render();
    else selection();
  }

  async function copy(note,markdown = false) {
    try {
      await navigator.clipboard.writeText(markdown ? output.markdownBody(note) : note.body);
      say(t(markdown ? 'copiedMarkdown' : 'copied'));
    } catch { say(tr('复制失败，请打开摘记后手动选择内容','Could not copy. Open the excerpt and select the text manually.')); }
  }
  async function openSource(note) {
    let tab;
    try { tab = await chrome.tabs.create({url:note.url}); }
    catch {
      say(tr('未能打开对话，请重新加载摘记库后再试','Could not open the chat. Reload the library and try again.'));
      return;
    }
    // 仅在刚创建的标签页中请求定位，找不到时保留对话。
    const end = Date.now()+15000;
    while (Date.now() < end) {
      try {
        if (await chrome.tabs.sendMessage(tab.id,{type:'locate-excerpt',key:note.source.key,uid:note.uid})) return;
      } catch { /* 页面尚未注入内容脚本。 */ }
      await new Promise(resolve => setTimeout(resolve,300));
    }
  }

  function writeButton(parent,note,cls) {
    const title = t(note.note ? 'editNote' : 'writeNote');
    const el = button(parent,cls,title,'writeNote',() => {
      if (!loading && !error) notesAPI.open(note,value => data.saveNote(note,value),{anchor:el});
    });
    el.setAttribute('aria-haspopup','dialog');
    el.disabled = loading || error;
    return el;
  }

  function card(parent,note) {
    const el = add(parent,'article','card');
    el.dataset.note = note.id;
    const heading = add(el,'div','card-top');
    type(heading,note);
    const date = add(heading,'span','date',time(note));
    date.title = time(note,true);
    add(heading,'span','tick').append(icon('check'));
    const main = add(el,'div','preview');
    content(main,note,reviewing ? '' : query);
    if (note.note) {
      const summary = add(el,'div','note-preview');
      summary.append(icon('writeNote'));
      const value = add(summary,'span');
      value.dir = 'auto';
      marked(value,note.note,reviewing ? '' : query,92);
    }
    const read = add(el,'button','read');
    read.setAttribute('aria-label',sites.name(note.source.platform)+' · '+note.label+' · '+note.body.slice(0,120));
    read.onclick = () => selecting ? select(note) : showReader(note);
    const footer = add(el,'div','card-bottom');
    const name = add(footer,'span','origin');
    name.append(platformIcon(note.source.platform));
    const title = note.source.name;
    name.title = title;
    const hit = !reviewing && query && !note.body.toLowerCase().includes(query) && note.prompt.toLowerCase().includes(query);
    marked(add(name,'span'),hit ? sites.name(note.source.platform)+' · '+note.prompt : title,reviewing ? '' : query,96);
    writeButton(footer,note,'icon write-note');
    button(footer,'icon',t('copy'),'copy',() => copy(note));
    if (note.url) button(footer,'icon open',t(note.source.side ? 'parent' : 'original'),'open',() => openSource(note));
    const remove = button(footer,'icon remove',t('deleteExcerpt'),'trash',() => askDelete([note]));
    remove.setAttribute('aria-haspopup','dialog');
    remove.disabled = loading || error;
  }
  function draw(from = 0) {
    const fragment = document.createDocumentFragment();
    for (const note of results.slice(from,limit)) card(fragment,note);
    if (!from) $('feed').replaceChildren(fragment);
    else $('feed').append(fragment);
    $('more').hidden = limit >= results.length;
    $('more').textContent = tr('显示更多','Show more')+' · '+Math.min(limit,results.length)+' / '+results.length;
    selection();
  }
  $('more').onclick = () => {
    limit += pageSize;
    draw(limit-pageSize);
    $('feed').children[limit-pageSize]?.querySelector('.read').focus({preventScroll:true});
  };

  function render() {
    const search = reviewing ? '' : query;
    results = ordered.filter(note => reviewing ? selected.has(note.id) :
      (!platform || note.source.platform === platform) &&
      (!kind || note.kind === kind) && (!color || note.ink?.color === color) &&
      (!chat || note.source.key === chat) && (!search || note.search.includes(search)));
    reflect();
    draw();
    const empty = $('empty');
    empty.hidden = loading || error || !!results.length;
    $('warning').hidden = !error && !model.skipped;
    $('warning').querySelector('span').textContent = error ? (model.notes.length ?
      tr('读取失败，仍显示上次读取的摘记。请重试后再导出或删除。','Showing the last available excerpts. Retry before exporting or deleting.') :
      tr('暂时无法读取本机摘记，请重试或重新加载此页面。','Cannot read local excerpts. Retry or reload this page.')) :
      tr(model.skipped+' 条记录无法读取，已跳过。',model.skipped+' unreadable records skipped.');
    $('retry').hidden = !error;
    if (empty.hidden) return;
    const noMatch = !!model.notes.length;
    $('emptyIcon').replaceChildren(icon(noMatch ? 'search' : 'all'));
    empty.querySelector('h2').textContent = noMatch ? tr('没有符合条件的摘记','No matching excerpts') : tr('还没有保存摘记','No saved excerpts yet');
    empty.querySelector('p').textContent = noMatch ? tr('换个关键词，或清除筛选条件再试。','Try a different word or clear your filters.') :
        tr('在 ChatGPT、Gemini、Kimi、DeepSeek 或 Claude 对话里选中文字，点「摘记」，或点内容块旁的书签。',
          'Select text in ChatGPT, Gemini, Kimi, DeepSeek or Claude and choose Save excerpt, or click a bookmark next to a block.');
    $('reset').hidden = !noMatch;
    empty.querySelector('a').hidden = noMatch;
  }

  function showReader(note) {
    const index = results.indexOf(note);
    if (index < 0) return;
    const same = $('reader').open && current?.id === note.id;
    const reading = $('reader').querySelector('.reading');
    const top = same ? reading.scrollTop : 0;
    const keepContent = same && current.text === note.text && current.kind === note.kind &&
      current.preview === note.preview && current.ink?.color === note.ink?.color && current.ink?.line === note.ink?.line;
    current = note;
    $('noteTitle').replaceChildren();
    type($('noteTitle'),note);
    $('index').textContent = (index+1)+' / '+results.length;
    $('prev').disabled = index === 0;
    $('next').disabled = index === results.length-1;
    $('metadata').replaceChildren(platformIcon(note.source.platform),note.source.name+'  ·  '+time(note,true));
    if (!keepContent) {
      $('full').replaceChildren();
      content($('full'),note,query,true);
    }
    const annotation = $('annotation');
    annotation.replaceChildren();
    const write = writeButton(annotation,note,'action write-note');
    write.append(t(note.note ? 'editNote' : 'writeNote'));
    if (note.note) {
      const body = add(annotation,'p');
      body.dir = 'auto';
      marked(body,note.note,query);
    }
    $('context').replaceChildren();
    if (note.prompt && note.prompt !== note.source.name) {
      add($('context'),'strong','',tr('提问预览','Prompt preview'));
      marked(add($('context'),'p'),note.prompt,query);
    }
    if (['audio','file','video'].includes(note.kind)) add($('context'),'p','',
      tr('这条摘记保存了说明和位置，未保存原文件。','This excerpt contains a description and location only. The file is not stored.'));
    if (note.source.side) add($('context'),'p','',note.url ?
      tr('打开主对话后，可能需要重新展开侧聊。','You may need to reopen the side chat in the original conversation.') :
      tr('这条早期侧聊摘记没有保存主对话链接。','This older side chat has no saved link to its parent chat.'));
    $('copy').onclick = () => copy(note);
    $('copyMd').onclick = () => copy(note,true);
    $('original').hidden = !note.url;
    $('original').querySelector('span').textContent = t(note.source.side ? 'parent' : 'original');
    $('original').onclick = () => openSource(note);
    if (!$('reader').open) $('reader').showModal();
    reading.scrollTop = top;
    // 在长摘记和宽表格中直接展示命中位置。其他标签页的更新不重新定位。
    if (!same && query) reading.querySelector('mark')?.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  }
  function step(delta) {
    const note = results[results.indexOf(current)+delta];
    if (note) showReader(note);
  }
  $('reader').onclose = () => { if (!$('reader').open) current = null; };
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('deleteCurrent').onclick = () => { if ($('reader').open) askDelete([current]); };
  $('deleteSelected').onclick = () => { if (selecting && selected.size) askDelete(scoped()); };
  const changedMessage = tr('摘记已更新，请核对后重新删除。','Excerpts changed. Review them before deleting.');
  function askDelete(notes) {
    if (!notes.length || loading || error || deletion.open || deleting) return;
    const single = notes.length === 1;
    const sources = new Set(notes.map(note => note.source.key)).size;
    const outside = selecting ? notes.length-results.filter(note => selected.has(note.id)).length : 0;
    $('deleteTitle').textContent = single ? tr('删除这条摘记？','Delete this excerpt?') :
      tr('删除选中的 '+notes.length+' 条摘记？','Delete '+noteCount(notes.length)+'?');
    $('deleteScope').textContent = (sources === 1 ? notes[0].source.name : tr('来自 '+sources+' 个对话','From '+sources+' chats'))+
      (outside ? tr('（含当前筛选外的 '+outside+' 条）',' (including '+outside+' outside the current filter)') : '');
    if (sources === 1) $('deleteScope').prepend(platformIcon(notes[0].source.platform));
    $('deletePreview').hidden = !single;
    if (single) marked($('deletePreview'),notes[0].body.replace(/\s+/g,' '),'',90);
    $('deleteError').hidden = true;
    $('confirmDelete').onclick = () => remove(notes);
    deletion.showModal();
  }
  deletion.oncancel = event => { if (deleting) event.preventDefault(); };
  deletion.onclose = () => {
    if (deletion.open) return;
    $('confirmDelete').onclick = null;
    $('deletePreview').textContent = '';
  };
  async function remove(notes) {
    if (deleting || loading || error || !deletion.open) return;
    const version = revision;
    const cancel = deletion.querySelector('.dismiss'), confirm = $('confirmDelete');
    deleting = cancel.disabled = confirm.disabled = true;
    confirm.textContent = tr('删除中…','Deleting…');
    $('deleteError').hidden = true;
    try {
      const removed = await data.remove(notes,() => version === revision);
      deletion.close();
      if (removed && selecting) {
        selected.clear();
        selecting = reviewing = false;
      }
      clearTimeout(reloadTimer);
      await load();
      say(removed ? tr('已删除 '+noteCount(notes.length),'Deleted '+noteCount(notes.length)) : changedMessage);
    } catch {
      $('deleteError').textContent = tr('删除失败，请重试。','Could not delete. Try again.');
      $('deleteError').hidden = false;
    } finally {
      deleting = cancel.disabled = confirm.disabled = false;
      confirm.textContent = t('deleteAction');
    }
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    for (const btn of dialog.querySelectorAll('.dismiss')) btn.onclick = () => dialog.close();
    dialog.addEventListener('click',e => {
      if (e.target !== dialog || (dialog === deletion && deleting)) return;
      const rect = dialog.getBoundingClientRect();
      if (e.x < rect.left || e.x > rect.right || e.y < rect.top || e.y > rect.bottom) dialog.close();
    });
  }

  const formats = [
    ['md','Markdown',tr('表格、代码围栏和 TeX','Tables, code fences and TeX')],
    ['html','HTML',tr('离线阅读，保留标注和预览图','Styled excerpts with available previews')],
    ['csv','CSV',tr('适合 Excel 和飞书表格','For Excel and spreadsheets')],
    ['json','JSON',tr('结构化数据，含可用缩略图','Structured data with thumbnails')],
    ['txt',tr('纯文本','Plain text'),tr('保留原文和换行','Text with line breaks')],
    ['pdf',tr('打印 / PDF','Print / PDF'),tr('在打印窗口选择另存为 PDF','Choose Save as PDF when printing')]
  ];
  const downloadLabel = () => {
    const format = $('download').elements.format.value;
    $('copyExport').hidden = format === 'pdf';
    $('copyExport').querySelector('span').textContent = format === 'html' ? tr('复制富文本','Copy rich text') : tr('复制','Copy');
    $('download').querySelector('[type=submit] span').textContent =
      format === 'pdf' ? tr('打开打印窗口','Print…') : tr('下载','Download');
  };
  for (const [value,name,hint] of formats) {
    const row = add($('choices'),'label','format');
    const radio = add(row,'input');
    Object.assign(radio,{type:'radio',name:'format',value,checked:value === 'md'});
    radio.onchange = downloadLabel;
    const detail = add(row,'span');
    add(detail,'strong','',name);
    add(detail,'small','',hint);
  }
  $('export').onclick = () => {
    if (loading || error) return;
    snapshot = scoped();
    if (!snapshot.length) return;
    $('includeNotes').checked = false;
    $('includeNotes').parentElement.hidden = !snapshot.some(note => note.note);
    const hidden = selecting ? selected.size-results.filter(note => selected.has(note.id)).length : 0;
    const prefix = selecting ? tr('已选','Selected') : filtered() ? tr('筛选结果','Filtered results') : tr('全部','All');
    $('scope').textContent = prefix+' · '+noteCount(snapshot.length)+(hidden ?
      tr('（含当前筛选外的 '+hidden+' 条）',' (including '+hidden+' outside the current filter)') : '');
    downloadLabel();
    $('formats').showModal();
    $('choices').querySelector(':checked').focus({preventScroll:true});
  };
  $('formats').onclose = () => { if (!$('formats').open) snapshot = null; };
  // 单条复制和直接打印只包含原文。每次导出均需主动勾选私人的想法。
  function exportRows(rows,include = false) {
    return include ? rows : rows.map(({note,...row}) => row);
  }
  $('copyExport').onclick = async () => {
    if (!$('formats').open || !snapshot?.length) return;
    const notes = snapshot;
    const format = $('download').elements.format.value;
    $('copyExport').disabled = true;
    try {
      await output.copy(format,exportRows(notes,$('includeNotes').checked),$('links').checked);
      if (snapshot === notes) $('formats').close();
      say(tr('已复制 '+noteCount(notes.length),'Copied '+noteCount(notes.length)));
    } catch {
      say(tr('复制失败，可改用下载。','Could not copy. Try downloading instead.'));
    } finally { $('copyExport').disabled = false; }
  };
  // 打印独立副本，避免打印界面控件、未勾选项，或被预览行数和分页截断。
  add(document.head,'style','',output.paperCSS);
  function preparePrint(notes,links) {
    $('print').replaceChildren(output.paper(notes,links));
  }
  window.addEventListener('beforeprint',() => {
    if (!$('print').childElementCount) preparePrint(exportRows($('reader').open && current ? [current] : scoped()),$('links').checked);
  });
  window.addEventListener('afterprint',() => $('print').replaceChildren());
  $('download').onsubmit = async event => {
    event.preventDefault();
    if (!$('formats').open || !snapshot?.length) return;
    const format = $('download').elements.format.value;
    const notes = exportRows(snapshot,$('includeNotes').checked), links = $('links').checked;
    try {
      if (format === 'pdf') {
        preparePrint(notes,links);
        $('formats').close();
        await Promise.allSettled([...$('print').querySelectorAll('img')].map(image => image.decode()));
        window.print();
      } else {
        output.download(format,notes,links);
        $('formats').close();
        say(tr('已请求下载 '+noteCount(notes.length),'Download requested for '+noteCount(notes.length)));
      }
    } catch {
      $('print').replaceChildren();
      say(tr('导出失败，请重试或减少选择条数。','Export failed. Try again or select fewer excerpts.'));
    }
  };

  document.addEventListener('keydown',event => {
    if (event.isComposing || $('formats').open || deletion.open) return;
    if ($('reader').open) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (event.target.closest('.matrix') || !getSelection().isCollapsed) return;
        event.preventDefault();
        step(event.key === 'ArrowLeft' ? -1 : 1);
      }
      return;
    }
    if (event.key === 'Escape') {
      if (event.target === $('chatQuery') && !$('chatQuery').value) chatSearch(false);
      else if (!$('shade').hidden) filters(false);
      else if (event.target !== $('query') && selecting) toggleMode();
    }
    if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') ||
        (event.key === '/' && !event.target.matches('input,select,textarea'))) {
      event.preventDefault();
      if (reviewing) change();
      filters(false);
      $('query').select();
    }
  });

  async function load() {
    const token = ++revision;
    try {
      const fresh = await data.read();
      if (token !== revision) return;
      model = fresh;
      error = false;
      const ids = new Set(model.notes.map(n => n.id));
      for (const id of selected) if (!ids.has(id)) selected.delete(id);
      if (!selected.size) reviewing = false;
      if (!model.notes.length) selecting = false;
      ordered = data.sort(model.notes,$('order').value);
      renderFilters();
    } catch {
      if (token !== revision) return;
      error = true;
    }
    loading = false;
    render();
    if ($('reader').open) {
      const replacement = results.find(note => note.id === current.id);
      if (replacement) showReader(replacement);
      else closeReader();
    }
  }
  $('retry').onclick = load;
  let reloadTimer;
  globalThis.RefinedChatGPTContext.storage?.watch((changes,area) => {
    if (area !== 'local') return;
    const keys = Object.keys(changes);
    const changed = keys.some(key => data.keyPattern.test(key));
    // 忽略目录滚动坐标变化。提问预览仅在内容、顺序或缓存状态改变时影响摘记库。
    if (!changed && !keys.some(key => {
      if (!key.startsWith('outline:') || !model.sources.has(key.replace(/^outline:/,'excerpts:'))) return false;
      const {oldValue:a,newValue:b} = changes[key];
      return a?.disabled !== b?.disabled || a?.rows?.length !== b?.rows?.length ||
        (Array.isArray(b?.rows) && b.rows.some((row,i) => {
          const old = a?.rows?.[i];
          return row?.text !== old?.text || row?.id !== old?.id || row?.hint !== old?.hint;
        }));
    })) return;
    revision++;
    if (changed || query || $('order').value === 'chat') {
      // 立刻失效旧结果，避免在合并更新的间隙重新导出已删除的摘记。
      loading = true;
      $('export').disabled = true;
      $('deleteCurrent').disabled = $('deleteSelected').disabled = true;
      for (const el of $('feed').querySelectorAll('.remove')) el.disabled = true;
      if (deletion.open && !deleting) {
        deletion.close();
        say(changedMessage);
      }
      if ($('formats').open) {
        $('formats').close();
        say(tr('摘记已更新，请核对选择后重新导出。','Excerpts changed. Review your selection and export again.'));
      }
    }
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(load,100);
  });
  window.addEventListener('languagechange',() => {
    if (document.documentElement.lang !== globalThis.RefinedChatGPTI18n.locale) location.reload();
  });
  render();
  load();
})();
