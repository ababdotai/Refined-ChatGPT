// 个人想法附在原摘记上。thought 是 ChatGPT 思考段的定位信息，与用户的文字无关。
(() => {
  'use strict';
  const i18n = globalThis.RefinedChatGPTI18n;
  const {t} = i18n;
  const {expired,disconnected} = globalThis.RefinedChatGPTContext;
  const guard = globalThis.RefinedChatGPTSaveGuard;
  const text = row => typeof row?.note === 'string' ? row.note : '';
  // 侧脸的后脑留白由斜放的笔补齐，窄按钮中也能分辨两条轮廓。
  const pen = 'M7.5 21.4v-3.6H6a2 2 0 0 1-2-2v-2.1l-2-.9L4.3 9a7.3 7.3 0 0 1 14.2-1.9M11.5 21.1l.9-3.8 6-6a2.05 2.05 0 1 1 2.9 2.9l-6 6Z';
  class Changed extends Error {}

  // 编辑期间其他标签可能改过颜色、追加了摘记或修改了同一条想法。
  function update(rows,original,value) {
    const matches = rows?.filter(row => row?.uid === original.uid);
    const old = matches?.[0];
    if (matches?.length !== 1 || old.text !== original.text || text(old) !== text(original)) throw new Changed();
    const edited = {...old};
    if (value) {
      // 给已有摘记补写笔记时，单独记下首次落笔时间，后续编辑不改变排序。
      if (!text(old)) edited.noteCreatedAt = Date.now();
      edited.note = value;
    } else {
      delete edited.note;
      delete edited.noteCreatedAt;
    }
    return rows.map(row => row === old ? edited : row);
  }

  const ink = globalThis.RefinedChatGPTExcerptStyle;
  const css = ink.css + `
    :host{color-scheme:var(--refined-chatgpt-scheme,light dark);direction:ltr}
    :host-context(html.dark){color-scheme:var(--refined-chatgpt-scheme,dark)}
    :host-context(html.light){color-scheme:var(--refined-chatgpt-scheme,light)}
    :host::backdrop{background:transparent;pointer-events:none}
    .bubble{--fg:light-dark(#1c2128,#f4f4f5);--muted:light-dark(#686e76,#b8bdc6);
      --line:light-dark(#dee1e6,#4b4c51);--soft:light-dark(#f3f5f7,#343537);
      --danger:light-dark(#b8312d,#ffa399);--accent:light-dark(#195ccb,#93baff);
      --paper:light-dark(white,#242528);--ink:var(--fg);--hover:var(--soft);
      box-sizing:border-box;width:100%;max-height:var(--room,calc(100dvh - 20px));overflow:auto;
      padding:12px 13px 10px;border:1px solid var(--line);border-radius:16px;
      background:var(--paper);color:var(--fg);text-align:start;letter-spacing:normal;
      font:14px/1.5 system-ui,sans-serif;box-shadow:0 5px 24px #0002,0 1px 4px #0001;
      overscroll-behavior:contain;scrollbar-width:thin;overflow-wrap:anywhere}
    .bubble::before{content:"";position:absolute;left:var(--tip);width:10px;height:10px;
      background:var(--paper);border:1px solid var(--line);border-width:1px 0 0 1px;
      top:-5px;transform:rotate(45deg);pointer-events:none}
    :host([data-side=above]) .bubble::before{top:auto;bottom:-5px;transform:rotate(225deg)}
    :host([data-side=left]) .bubble::before{top:var(--tip);left:auto;right:-5px;transform:rotate(135deg)}
    :host([data-away]) .bubble::before{display:none}
    blockquote{margin:0;padding-inline:9px 0;border-inline-start:3px solid var(--mark);
      color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    textarea{display:block;resize:none;box-sizing:border-box;width:100%;height:62px;max-height:25dvh;
      margin:7px 0 6px;padding:3px 0;font:inherit;font-size:15px;color:inherit;background:none;
      border:none;outline:0;scrollbar-width:thin}
    textarea::placeholder,small{color:var(--muted)}
    small:not([hidden]){display:block;font-size:12px;margin-bottom:6px}
    [role=alert]:not(:empty){margin-bottom:8px;color:var(--danger);font-size:13px}
    footer{display:flex;gap:5px;align-items:center;justify-content:flex-end;flex-wrap:wrap}
    button{border:0;background:transparent;border-radius:18px;font:inherit;font-weight:540;
      min-height:31px;padding:4px 12px;color:inherit;cursor:pointer}
    button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    button:enabled:hover{background:var(--soft)}
    button.save{background:var(--fg);color:light-dark(white,#1c2128)}
    button.save:enabled:hover{background:color-mix(in srgb,var(--fg) 85%,var(--paper))}
    .delete{color:var(--danger);margin-right:auto;padding-inline:4px}
    button:disabled{opacity:.42;cursor:default}
    .ink-edit{display:flex;align-items:center;gap:4px;margin-right:auto;padding:3px 7px}
    .ink-edit::after{content:"";width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;
      transform:translateY(-1px) rotate(45deg);opacity:.65}
    .ink-edit[aria-expanded=true]{background:var(--soft)}
    .ink-edit svg{width:22px;height:22px}
    .ink-tools[hidden]{display:none}
    .ink-tools{margin-top:8px;--size:clamp(23px,8vw,30px);padding:4px}
    @media(max-width:380px){button{padding-inline:8px}.bubble{padding:10px}}
  `;

  // 不用模态遮罩。选区用 Range，列表和摘记库用触发按钮作为锚点。
  function place(host,anchor,bounds,panel) {
    const view=window.visualViewport;
    const events=new AbortController();
    const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
    let frame, last;
    function position() {
      frame=null;
      const rect=anchor.getBoundingClientRect();
      if (rect.width || rect.height) last=rect;
      const box=last || rect;
      const area=bounds?.();
      const x=view?.offsetLeft || 0, y=view?.offsetTop || 0;
      let left=x, top=y, right=x+(view?.width || innerWidth), bottom=y+(view?.height || innerHeight);
      if (area && area.width>=240) {
        left=Math.max(left,area.left);
        right=Math.min(right,area.right);
        if (area.bottom-area.top>220) {
          top=Math.max(top,area.top);
          bottom=Math.min(bottom,area.bottom);
        }
      }
      const width=Math.min(338,right-left-16);
      host.style.width=width+'px';
      host.style.setProperty('--room',Math.max(80,bottom-top-20)+'px');
      const height=host.offsetHeight;
      // 从列表编辑时给原面板留出空间。窄屏仍沿用锚点上方或下方的气泡。
      const edge=panel?.getBoundingClientRect().left;
      if (edge>=left+width+20 && rect.height) {
        const center=(box.top+box.bottom)/2;
        const y=clamp(center-height/2,top+9,bottom-height-9);
        host.dataset.side='left';
        host.removeAttribute('data-away');
        host.style.setProperty('--tip',clamp(center-y-5,17,height-27)+'px');
        host.style.left=edge-width-12+'px';
        host.style.top=y+'px';
        return;
      }
      const target=(box.left+box.right)/2;
      const start=clamp(target-width/2,left+8,right-width-8);
      const below=bottom-box.bottom, above=box.top-top;
      const up=below<height+18 && above>below;
      const ideal=up ? box.top-height-11 : box.bottom+11;
      const pos=clamp(ideal,top+9,bottom-height-9);
      host.dataset.side=up ? 'above' : 'below';
      host.toggleAttribute('data-away',Math.abs(pos-ideal)>5 || !rect.height);
      host.style.setProperty('--tip',clamp(target-start-5,17,width-27)+'px');
      host.style.left=start+'px';
      host.style.top=pos+'px';
    }
    const schedule=()=>{frame ??= requestAnimationFrame(position);};
    const resize=new ResizeObserver(schedule);
    resize.observe(host);
    const source=anchor.commonAncestorContainer || anchor;
    const element=source.nodeType===1 ? source : source.parentElement;
    if (element) resize.observe(element);
    const options={capture:true,passive:true,signal:events.signal};
    if (panel) {
      resize.observe(panel);
      panel.addEventListener('scroll',schedule,options);
    }
    for (const type of ['scroll','resize']) {
      window.addEventListener(type,schedule,options);
      view?.addEventListener(type,schedule,options);
    }
    position();
    return ()=>{
      events.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }

  let active;
  function ready() {
    if (!active) return true;
    if (!active.host.isConnected || active.canClose()) active.close();
    else active.focus();
    return !active;
  }

  function open(row,commit,{anchor,bounds,notice,preview,panel}) {
    if (!ready()) return;
    const original = text(row);
    const host = document.createElement('div');
    host.lang = i18n.locale;
    host.setAttribute('data-refined-chatgpt-note','');
    host.popover = 'manual';
    host.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;max-width:none;max-height:none';
    const root = host.attachShadow({mode:'closed'});
    function add(parent,tag,value,cls) {
      const el = document.createElement(tag);
      if (value) el.textContent = value;
      if (cls) el.className = cls;
      parent.append(el);
      return el;
    }
    add(root,'style',css);
    const dialog = add(root,'div','','bubble');
    // 宿主向快捷键扩展声明可编辑，真正可以输入的仍然只有 textarea。
    dialog.contentEditable = 'false';
    dialog.setAttribute('role','dialog');
    dialog.setAttribute('aria-label',t(original ? 'editNote' : 'writeNote'));
    const quote = add(dialog,'blockquote',row.text);
    quote.dir = 'auto';
    const style = ink.styleOf(row.ink || row);
    quote.style.setProperty('--mark',ink.colors[style.color]);
    const input = add(dialog,'textarea');
    input.dir = 'auto';
    input.value = original;
    input.placeholder = t('noteHint');
    input.setAttribute('aria-label',t('myNote'));
    const shortcut = /Mac/.test(navigator.platform) ? '⌘ Enter' : 'Ctrl + Enter';
    const hint = add(dialog,'small');
    const message = add(dialog,'div');
    message.setAttribute('role','alert');
    const actions = add(dialog,'footer');
    const edit = preview && add(actions,'button','','ink-edit');
    const remove = original && add(actions,'button',t('noteDelete'),'delete');
    const cancel = add(actions,'button',t('noteCancel'),'cancel');
    const save = add(actions,'button',t('noteSave'),'save');
    let busy = false, confirming, failed = false;
    if (edit) {
      const draw = () => {
        edit.replaceChildren();
        ink.decorate(style,edit);
        preview(style);
        quote.style.setProperty('--mark',ink.colors[style.color]);
      };
      draw();
      const picker = ink.picker(style,patch => {
        if (busy) return;
        Object.assign(style,patch);
        draw();
      });
      picker.hidden = true;
      dialog.append(picker);
      edit.setAttribute('aria-expanded','false');
      edit.onclick = e => {
        if (!e.isTrusted || busy) return;
        picker.hidden = !picker.hidden;
        edit.setAttribute('aria-expanded',String(!picker.hidden));
        input.focus({preventScroll:true});
      };
    }
    function refresh(mode) {
      confirming = mode;
      const offline = expired();
      hint.hidden = !offline && !notice;
      hint.textContent = offline ? t('lostConnection') : notice ? t(notice) : '';
      save.title = offline ? hint.textContent : t('noteSave')+' · '+shortcut+' · '+t(notice || 'noteLocal');
      const value = input.value.trim();
      input.readOnly = busy;
      save.disabled = offline || busy || !value || value === original;
      cancel.disabled = busy;
      cancel.textContent = t(mode === 'discard' ? 'noteDiscard' : 'noteCancel');
      if (remove) {
        remove.disabled = offline || busy;
        remove.textContent = t(mode === 'delete' ? 'noteConfirm' : 'noteDelete');
      }
      message.textContent = mode === 'delete' ? t('noteKeepQuote') : '';
      guard.edit(input.value !== original ? {text:row.text,note:input.value,failed} : null);
    }
    const onDisconnect = () => refresh();
    disconnected.addEventListener('abort',onDisconnect,{once:true});
    async function submit(value) {
      if (expired() || busy || (value && save.disabled)) return;
      busy = true;
      refresh();
      try {
        await commit(value,style);
        close();
      } catch (error) {
        busy = false;
        failed = true;
        refresh();
        message.textContent = error instanceof Changed ? t('noteChanged') : i18n.excerptFailure(error,'noteError').message;
        input.focus();
      }
    }
    function dismiss() {
      if (busy) return;
      if (confirming === 'delete') return refresh();
      if (input.value !== original && confirming !== 'discard') return refresh('discard');
      close();
    }
    function key(e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!save.disabled) submit(input.value.trim());
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) dismiss();
      }
    }
    if (remove) remove.onclick = e => {
      if (e.isTrusted) confirming === 'delete' ? submit('') : refresh('delete');
    };
    save.onclick = e => { if (e.isTrusted && !save.disabled) submit(input.value.trim()); };
    cancel.onclick = e => { if (e.isTrusted) dismiss(); };
    // 与目录搜索共用 document_start 的输入保护，避免站点快捷键截获按键和粘贴。
    globalThis.RefinedChatGPTSearch?.(host,input,key,() => refresh());
    input.oninput = () => refresh();
    dialog.onkeydown = e => { e.stopPropagation(); if (e.isTrusted) key(e); };
    for (const type of ['pointerdown','mousedown','click']) dialog.addEventListener(type,e => e.stopPropagation());
    refresh();
    const parent = anchor.closest?.('dialog[open]') || document.body;
    parent.append(host);
    host.showPopover();
    const cleanup = place(host,anchor,bounds,panel);
    const canClose = () => !busy && input.value === original;
    let pointing = false;
    const outside = e => {
      pointing = true;
      setTimeout(() => { pointing = false; },0);
      if (e.target !== host && canClose()) close();
    };
    // Vimium 若先捕获 Esc，会吞掉按键并对宿主调用 blur()。仅处理焦点落回
    // 本页 body 的情况，鼠标、Tab 和切换窗口照常。失焦本身绝不能丢弃草稿。
    if (globalThis.RefinedChatGPTSearch) input.addEventListener('blur', e => {
      if (e.relatedTarget || pointing || busy || !document.hasFocus()) return;
      queueMicrotask(() => {
        if (active?.host !== host || !document.hasFocus() || document.activeElement !== document.body) return;
        if (canClose()) close();
        else {
          refresh('discard');
          active.focus();
        }
      });
    });
    function close() {
      if (active?.close !== close) return;
      active = null;
      disconnected.removeEventListener('abort',onDisconnect);
      guard.edit(null);
      document.removeEventListener('pointerdown',outside,true);
      cleanup();
      preview?.(null);
      host.remove();
    }
    active = {host,panel,close,canClose,focus:()=>input.focus({preventScroll:true})};
    document.addEventListener('pointerdown',outside,true);
    host.ontoggle = () => { if (!host.matches(':popover-open')) close(); };
    active.focus();
    input.setSelectionRange(original.length,original.length);
  }
  const editing = (panel,{dirtyOnly=false}={}) =>
    active?.host.isConnected && active.panel === panel && (!dirtyOnly || !active.canClose());
  globalThis.RefinedChatGPTNotes = Object.freeze({text,pen,Changed,update,ready,open,editing});
})();
