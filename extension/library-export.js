// 导出器只接收确认过的摘记快照，不查询 storage、当前页或选择状态。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const {tr} = globalThis.RefinedLibraryData;
  const iso = note => note.createdAt ? new Date(note.createdAt).toISOString() : null;
  const day = stamp => {
    const date = new Date(stamp);
    return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(n => String(n).padStart(2,'0')).join('-');
  };
  const source = note => note.source.side && note.url ?
    note.source.title+' · '+tr('主对话','Parent chat') : note.source.title;
  const style = ({ink}) => ink ? t(ink.color)+' · '+t(ink.line) : '';
  const description = note => [note.label,note.caption.split(' · ')[1],style(note),note.createdAt && day(note.createdAt)].filter(Boolean).join(' · ');
  const tableRows = note => note.body.split('\n').map(line => line.split('\t'));
  const escapeMD = value => value.replace(/[\\`*_\[\]<>|~$]/g,'\\$&').replace(/&/g,'&amp;');

  function markdownBody(note) {
    if (note.kind === 'table' && note.caption) {
      const rows = tableRows(note);
      const columns = rows.reduce((max,row) => Math.max(max,row.length),0);
      const lines = rows.map(row => '| '+Array.from({length:columns},(_,i) => escapeMD(row[i] || '')).join(' | ')+' |');
      lines.splice(1,0,'| '+Array(columns).fill('---').join(' | ')+' |');
      return lines.join('\n');
    }
    if (note.kind === 'formula' && note.caption && !note.body.includes('$$')) {
      return '$$\n'+note.body+'\n$$';
    }
    if (note.kind === 'code' || note.kind === 'formula') {
      const language = note.kind === 'formula' ? 'tex' : note.caption.match(/ · ([\w#+.-]+)$/)?.[1] || '';
      const length = (note.body.match(/`+/g) || []).reduce((n,run) => Math.max(n,run.length+1),3);
      const fence = '`'.repeat(length);
      return fence+language+'\n'+note.body+'\n'+fence;
    }
    return escapeMD(note.body).split('\n').map(line =>
      '> '+line.replace(/^(\s*)([-+#])(?=\s)/,'$1\\$2').replace(/^(\s*\d+)([.)])(?=\s)/,'$1\\$2')).join('  \n');
  }
  function markdown(notes,links) {
    return '# '+t('library')+'\n\n'+notes.map(note => {
      const name = escapeMD(source(note)).replace(/\s+/g,' ');
      const link = note.url ? '['+name+']('+note.url+')' : name;
      const annotation = note.note ? '\n\n**'+t('myNote')+'**\n\n'+markdownBody({body:note.note}) : '';
      return '## '+escapeMD(description(note))+'\n\n'+markdownBody(note)+annotation+(links ? '\n\n'+link : '');
    }).join('\n\n')+'\n';
  }
  function plain(notes,links) {
    return notes.map(note => [description(note),note.text,note.note && t('myNote')+'\n'+note.note,links && source(note),links && note.url]
      .filter(Boolean).join('\n')).join('\n\n')+'\n';
  }
  function csv(notes,links) {
    const header = [tr('保存时间','Saved at'),tr('类型','Type'),tr('内容','Content'),tr('颜色','Color'),tr('笔型','Style')];
    const annotated = notes.some(note => note.note);
    if (annotated) header.push(t('myNote'));
    if (links) header.push(tr('来源对话','Chat'),tr('链接','URL'));
    const values = notes.map(note => {
      const row = [iso(note),note.label,note.text,note.ink && t(note.ink.color),note.ink && t(note.ink.line)];
      if (annotated) row.push(note.note);
      if (links) row.push(source(note),note.url);
      return row;
    });
    function field(value) {
      const text = String(value ?? '');
      // 引号并不能防止电子表格执行公式。只在 CSV 中保护可能被解释为指令的单元格。
      const prefix = /^[\s\0]*[=+@\-＝＋＠－\t\r\n]/.test(text) ? "'" : '';
      return '"'+prefix+text.replaceAll('"','""')+'"';
    }
    return '\uFEFF'+[header,...values].map(row => row.map(field).join(',')).join('\r\n')+'\r\n';
  }
  function json(notes,links) {
    return JSON.stringify({version:1,excerpts:notes.map(note => ({
      kind:note.kind,text:note.text,note:note.note || undefined,createdAt:iso(note),...note.ink,preview:note.preview || undefined,
      source:links ? {platform:note.source.platform,id:note.source.id,side:note.source.side,title:note.source.title,url:note.url || null} : undefined
    }))},null,2)+'\n';
  }

  // HTML 和打印共用同一份只含文本、表格、代码和本地预览的文档。
  const paperCSS = `
    .paper{max-width:780px;margin:auto;padding:24px;color:#202124;background:white;
      font:16px/1.7 system-ui,sans-serif;overflow-wrap:anywhere;print-color-adjust:exact}
    .paper h1{font-size:26px}.paper article{padding:16px 0;border-top:1px solid #ddd;break-inside:avoid}
    .paper h2,.paper footer{margin:0;color:#5b626d;font-size:13px}.paper p{white-space:pre-wrap}
    .paper a{color:#165acf}.paper table{width:100%;border-collapse:collapse;margin:12px 0;font-size:14px}
    .paper th,.paper td{padding:6px;text-align:start;border:1px solid #ddd}
    .paper th,.paper pre{background:#f5f6f8}.paper pre{white-space:pre-wrap;padding:12px;font-size:14px}
    .paper img{display:block;max-width:100%;max-height:360px;margin:12px auto}
    @media print{.paper{padding:0}.paper tr{break-inside:avoid}}
  `;
  function paper(notes,links) {
    const root = document.createElement('div');
    root.className = 'paper';
    const add = (parent,tag,text) => {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      parent.append(el);
      return el;
    };
    add(root,'h1',t('library'));
    const rules = getComputedStyle(document.documentElement);
    for (const note of notes) {
      const article = add(root,'article');
      article.dir = 'auto';
      add(article,'h2',description(note));
      if (note.preview) {
        const image = add(article,'img');
        image.alt = note.label;
        image.src = note.preview;
      }
      if (note.kind === 'table' && note.caption) {
        const table = add(article,'table');
        tableRows(note).forEach((cells,index) => {
          const row = table.insertRow();
          for (const cell of cells) add(row,index ? 'td' : 'th',cell);
        });
      } else if (['code','formula'].includes(note.kind)) {
        add(add(article,'pre'),'code',note.body);
      } else {
        const content = add(add(article,'p'),'span',note.text);
        if (note.ink) {
          const {color,line} = note.ink;
          const pigment = rules.getPropertyValue('--refined-chatgpt-'+(line === 'highlight' ? 'fill-' : 'ink-')+color);
          if (line === 'highlight') content.style.backgroundColor = pigment;
          else {
            content.style.textDecoration = (line === 'strike' ? 'line-through' : line === 'wavy' ? 'underline wavy' : 'underline')+' '+pigment;
            content.style.textUnderlineOffset = '.3em';
          }
        }
      }
      if (note.note) {
        add(article,'strong',t('myNote'));
        add(article,'p',note.note).dir = 'auto';
      }
      if (links) {
        const credit = add(article,'footer');
        if (note.url) add(credit,'a',source(note)).href = note.url;
        else credit.textContent = source(note);
      }
    }
    return root;
  }
  function html(notes,links) {
    const doc = document.implementation.createHTMLDocument(t('library'));
    doc.documentElement.lang = globalThis.RefinedChatGPTI18n.locale;
    const charset = doc.createElement('meta');
    charset.setAttribute('charset','utf-8');
    const policy = doc.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'";
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width,initial-scale=1';
    const css = doc.createElement('style');
    css.textContent = paperCSS;
    doc.head.prepend(charset,policy,viewport);
    doc.head.append(css);
    doc.body.append(paper(notes,links));
    return '<!doctype html>\n'+doc.documentElement.outerHTML;
  }

  const formats = {
    md:['text/markdown',markdown], txt:['text/plain',plain], csv:['text/csv',csv],
    json:['application/json',json], html:['text/html',html]
  };
  function copy(format,notes,links) {
    const text = formats[format][1](notes,links);
    if (format !== 'html') return navigator.clipboard.writeText(text.replace(/^\uFEFF/,''));
    // 目标编辑器可任选富文本或纯文本。两者必须来自同一次确认，且遵循相同的来源选项。
    return navigator.clipboard.write([new ClipboardItem({
      'text/html':new Blob([text],{type:'text/html'}),
      'text/plain':new Blob([plain(notes,links)],{type:'text/plain'})
    })]);
  }
  function download(format,notes,links) {
    const [mime,render] = formats[format];
    const blob = new Blob([render(notes,links)],{type:mime+';charset=utf-8'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Refined-'+t('library').replaceAll(' ','-')+'-'+day(Date.now())+'.'+format;
    try { a.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(a.href),30000); }
  }
  globalThis.RefinedLibraryExport = Object.freeze({download,copy,markdownBody,paper,paperCSS});
})();
