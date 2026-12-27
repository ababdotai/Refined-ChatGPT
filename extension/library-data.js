// 沿用各个话题的已有记录，不迁移、不建立第二份摘记库。
(() => {
  'use strict';
  const i18n = globalThis.RefinedChatGPTI18n;
  const {styleOf} = globalThis.RefinedChatGPTExcerptStyle;
  const notesAPI = globalThis.RefinedChatGPTNotes;
  const tr = (zh,en) => i18n.locale === 'en' ? en : zh;
  const sites = globalThis.RefinedChatGPTPlatforms;
  const keyPattern = sites.excerptKey;
  const blocks = ['table','code','formula','image','diagram','chart','file','audio','video'];
  const types = ['text','thought',...blocks];
  function typeName(kind) {
    if (kind === 'text') return tr('文字','Text');
    if (kind === 'diagram') return tr('流程图','Diagram');
    return i18n.t(kind+'Label');
  }
  const nonempty = s => typeof s === 'string' && s.trim();
  const thumbnail = s => typeof s === 'string' && s.length <= 90000 && /^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(s);

  async function read() {
    const local = chrome.storage.local;
    if (!local.getKeys) return collect(await local.get(null));
    // 不加载没有摘记的对话目录，也不读取无关的用户设置。
    const keys = (await local.getKeys()).filter(key => keyPattern.test(key));
    const values = await local.get(keys);
    const outlines = keys.filter(key => values[key]?.length).map(key => key.replace(/^excerpts:/,'outline:'));
    return collect({...values,...await local.get(outlines)});
  }

  // 列表是展示用的快照。按原存储键重新读取，完整保留未选记录及旧版字段。
  async function remove(notes,stillCurrent) {
    const groups = new Map();
    for (const note of notes) {
      const key = note.source.key;
      if (!keyPattern.test(key)) return false;
      if (!groups.has(key)) groups.set(key,new Map());
      const targets = groups.get(key);
      if (targets.has(note.uid)) return false;
      targets.set(note.uid,note);
    }
    const local = chrome.storage.local;
    const values = await local.get([...groups.keys()]);
    const updates = {};
    for (const [key,targets] of groups) {
      const rows = values[key];
      if (!Array.isArray(rows)) return false;
      const found = new Set(), kept = [];
      for (const row of rows) {
        const target = targets.get(row?.uid);
        if (!target) kept.push(row);
        else {
          if (found.has(row.uid) || row.text !== target.text || notesAPI.text(row) !== notesAPI.text(target)) return false;
          found.add(row.uid);
        }
      }
      if (found.size !== targets.size) return false;
      updates[key] = kept;
    }
    if (!stillCurrent()) return false;
    await local.set(updates);
    return true;
  }

  async function saveNote(original,value) {
    const {key} = original.source;
    if (!keyPattern.test(key)) throw new notesAPI.Changed();
    const local = chrome.storage.local;
    const rows = (await local.get([key]))[key];
    await local.set({[key]:notesAPI.update(rows,original,value)});
  }

  function collect(data) {
    const notes = [], sources = new Map();
    let skipped = 0;
    for (const [key,rows] of Object.entries(data)) {
      const match = key.match(keyPattern);
      if (!match) continue;
      if (!Array.isArray(rows)) { skipped++; continue; }
      if (!rows.length) continue;
      const side = match[1] === 'side', id = match[2];
      const platform = side || !match[1] ? 'chatgpt' : match[1];
      const brand = sites.name(platform);
      const cache = data[key.replace(/^excerpts:/,'outline:')];
      const prompts = !cache?.disabled && Array.isArray(cache?.rows)
        ? cache.rows.filter(item => nonempty(item?.text)) : [];
      const title = rows.find(row => nonempty(row?.chatTitle))?.chatTitle;
      const fallback = (side ? tr('侧聊','Side chat') : tr('对话','Chat'))+' · '+id.slice(-8);
      // 目录预览仅用于本地查找和显示，不作为摘记内容或标题写入导出文件。
      const name = title || prompts[0]?.text;
      const source = {key,side,id,platform,title:title || fallback,
        name:brand+' · '+(name ? (side ? tr('侧聊 · ','Side chat · ') : '')+name : fallback),
        count:0,latest:0};
      const byId = new Map(), byHint = new Map(), byAnchor = new Map();
      for (const prompt of prompts) {
        if (prompt.id) byId.set(prompt.id,prompt);
        if (prompt.hint) byHint.set(prompt.hint,prompt);
        if (prompt.anchor) byAnchor.set(prompt.anchor,byAnchor.has(prompt.anchor) ? null : prompt);
      }
      for (const row of rows) {
        if (!nonempty(row?.text) || !nonempty(row.uid)) { skipped++; continue; }
        const createdAt = Number.isSafeInteger(row.createdAt) && row.createdAt > 0 && row.createdAt <= 8640000000000000
          ? row.createdAt : null;
        const chapter = row.chapter || row;
        const prompt = chapter.id ? byId.get(chapter.id) : chapter.anchor ? byAnchor.get(chapter.anchor) :
          platform === 'chatgpt' ? byHint.get(chapter.hint) : undefined;
        const kind = blocks.includes(row.kind) ? row.kind : row.thought ? 'thought' : 'text';
        const ink = kind === 'text' || kind === 'thought' ? styleOf(row) : null;
        const url = sites.sourceURL(platform,side ? row.parentId : id);
        const {text,uid} = row;
        const split = ['code','formula','table'].includes(kind) ? text.indexOf('\n') : -1;
        const body = split > 0 ? text.slice(split+1) : text;
        const caption = split > 0 ? text.slice(0,split) : '';
        const label = typeName(kind);
        const note = notesAPI.text(row);
        const search = [text,note,source.name,prompt?.text,label,ink && i18n.t(ink.color),ink && i18n.t(ink.line)]
          .filter(Boolean).join('\n').toLowerCase();
        const preview = !ink && thumbnail(row.preview) ? row.preview : '';
        notes.push({id:key+':'+uid,uid,source,url,createdAt,kind,label,ink,body,caption,
          prompt:prompt?.text || '',text,note,preview,search});
        source.latest = Math.max(source.latest,createdAt || 0);
        source.count++;
      }
      if (source.count) sources.set(key,source);
    }
    return {notes,sources,skipped};
  }

  function sort(notes,order) {
    // 旧版只记录了各会话内的逆序。未知日期始终放在已知日期之后，不用滚动位置推断时间。
    return notes.toSorted((a,b) => {
      if (order === 'chat') {
        const difference = a.source.name.localeCompare(b.source.name,i18n.locale) || a.source.key.localeCompare(b.source.key);
        if (difference) return difference;
      }
      if (Boolean(a.createdAt) !== Boolean(b.createdAt)) return a.createdAt ? -1 : 1;
      return order === 'oldest' ? a.createdAt-b.createdAt : b.createdAt-a.createdAt;
    });
  }

  globalThis.RefinedLibraryData = Object.freeze({read,remove,saveNote,collect,sort,keyPattern,types,typeName,tr});
})();
