// 旧标签无法调用新扩展的存储。只在隔离脚本内保留当前页的文字，
// 不写入站点的 Web Storage，也不把原文放进提示条或地址栏。
(() => {
  'use strict';
  const {t} = globalThis.RefinedChatGPTI18n;
  const {disconnected,expired} = globalThis.RefinedChatGPTContext;
  const pages = new Map();
  let draft, pending = 0, revision = 0, copied = -1, status, notice;
  const hasText = () => !!draft || pages.size > 0;
  function warn(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  function protect() {
    if (pending || (hasText() && copied !== revision)) window.addEventListener('beforeunload',warn);
    else window.removeEventListener('beforeunload',warn);
  }
  function backup() {
    const rows = [...pages.values()].flat();
    if (draft) rows.push(draft);
    return rows.map(({text,note}) => '> ' + text.replace(/\n/g,'\n> ') + (note ? '\n\n'+note : '')).join('\n\n---\n\n');
  }
  async function copy() {
    const start = revision;
    try {
      await navigator.clipboard.writeText(backup());
      if (start !== revision) return;
      copied = start;
      status = 'copiedBackup';
    } catch {
      if (start !== revision) return;
      status = 'failedBackup';
    }
    render();
  }
  function download() {
    try {
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([backup()],{type:'text/plain;charset=utf-8'}));
      setTimeout(() => URL.revokeObjectURL(url),30000);
      link.href = url;
      link.download = 'Refined-ChatGPT-backup.txt';
      link.click();
      // 浏览器可能会取消或阻止下载，不能据此解除离开提醒。
      status = 'checkBackup';
    } catch { status = 'failedDownload'; }
    render();
  }
  function create() {
    const host = document.createElement('div');
    host.setAttribute('data-refined-chatgpt-save-guard','');
    host.style.cssText = 'all:initial;position:fixed;bottom:14px;left:14px;z-index:2147483647;width:min(346px,calc(100vw - 28px))';
    const root = host.attachShadow({mode:'closed'});
    const style = document.createElement('style');
    style.textContent = `
      section{color-scheme:var(--refined-chatgpt-scheme,light dark);box-sizing:border-box;
        background:light-dark(#fff,#262626);color:light-dark(#262626,#fafafa);
        border:1px solid light-dark(#e5d5ba,#63543d);border-radius:14px;padding:12px 14px;
        font:13px/1.5 system-ui,sans-serif;box-shadow:0 4px 18px #0002;overflow-wrap:anywhere}
      strong{display:block;font-weight:600}
      button.toggle{display:flex;gap:10px;align-items:center;justify-content:space-between;
        padding:0;text-align:start;background:transparent;width:100%}
      .toggle::after{content:"";width:6px;height:6px;flex:none;margin:0 5px;
        border:solid currentColor;border-width:1.5px 1.5px 0 0;transform:rotate(-45deg)}
      .toggle[aria-expanded=false]::after{transform:rotate(135deg)}
      [hidden]{display:none}
      p{margin:3px 0 0;color:light-dark(#645948,#dbcdb7)}
      footer{display:flex;gap:8px;flex-wrap:wrap;margin-top:9px}
      button{border:0;border-radius:8px;font:inherit;padding:5px 10px;cursor:pointer;
        background:light-dark(#f1efeb,#43413f);color:inherit}
      .copy,.refresh{background:light-dark(#282828,#eee);color:light-dark(white,#222)}
      button:hover{filter:brightness(.88)}
    `;
    const card = document.createElement('section');
    const toggle = document.createElement('button');
    toggle.className = 'toggle';
    toggle.setAttribute('aria-expanded','true');
    const heading = document.createElement('strong');
    const detail = document.createElement('p');
    const footer = document.createElement('footer');
    heading.setAttribute('role','alert');
    detail.setAttribute('role','status');
    toggle.append(heading);
    toggle.onclick = event => {
      if (!event.isTrusted) return;
      detail.hidden = footer.hidden = !detail.hidden;
      toggle.setAttribute('aria-expanded',String(!detail.hidden));
    };
    card.append(toggle,detail,footer);
    root.append(style,card);
    function button(cls,key,fn) {
      const el = document.createElement('button');
      el.className = cls;
      el.textContent = t(key);
      el.onclick = event => { if (event.isTrusted) fn(); };
      footer.append(el);
      return el;
    }
    const copyButton = button('copy','copyBackup',copy);
    const downloadButton = button('download','downloadBackup',download);
    const refresh = button('refresh','reloadTab',() => {
      if (!hasText() && !pending && disconnected.aborted) location.reload();
    });
    return {host,heading,detail,copyButton,downloadButton,refresh,footer,toggle};
  }
  function render() {
    protect();
    const offline = disconnected.aborted;
    // 正常编辑仅保护草稿，无需常驻提醒。
    if (!offline && !pages.size && !draft?.failed) {
      notice?.host.remove();
      notice = null;
      return;
    }
    if (!document.body) return;
    notice ??= create();
    const {host,heading,detail,copyButton,downloadButton,refresh} = notice;
    const dirty = hasText();
    const title = t(offline ? 'lostConnection' : 'unsavedText');
    const description = t(status || (dirty ? 'backupHint' : 'reloadHint'));
    if (heading.textContent !== title || (dirty && copyButton.hidden)) {
      detail.hidden = notice.footer.hidden = false;
      notice.toggle.setAttribute('aria-expanded','true');
    }
    if (heading.textContent !== title) heading.textContent = title;
    if (detail.textContent !== description) detail.textContent = description;
    copyButton.hidden = downloadButton.hidden = !dirty;
    refresh.hidden = dirty || !!pending;
    if (!host.isConnected) document.body.append(host);
  }
  function changed() {
    revision++;
    status = null;
    render();
  }
  disconnected.addEventListener('abort',render,{once:true});
  if (!document.body) document.addEventListener('DOMContentLoaded',render,{once:true});
  if (expired()) render();
  globalThis.RefinedChatGPTSaveGuard = Object.freeze({
    // 主聊和侧聊各持有自己的临时摘记。切走时清除，不能自动归到新会话。
    hold(owner,rows) {
      if (rows.length) pages.set(owner,rows.map(({text,note})=>({text,note})));
      else if (!pages.delete(owner)) return;
      changed();
    },
    edit(row) {
      if (!row && !draft) return;
      if (row && draft && row.text === draft.text && row.note === draft.note && row.failed === draft.failed) return;
      draft = row;
      changed();
    },
    async writing(task) {
      pending++;
      protect();
      try { return await task(); }
      finally { pending--; render(); }
    }
  });
})();
