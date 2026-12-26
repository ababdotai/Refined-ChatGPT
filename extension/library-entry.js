// 入口只负责打开扩展页。跨对话的记录不进 ChatGPT 的 DOM。
(() => {
  'use strict';
  const {expired,incognito} = globalThis.RefinedChatGPTContext;
  const {t} = globalThis.RefinedChatGPTI18n;
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.sendMessage || incognito) return;

  async function open() {
    try {
      if (!expired() && await runtime.sendMessage({type:'open-library'})) return true;
    } catch { /* 更新后旧页面的运行环境可能已失效。 */ }
    return false;
  }

  // 只接受来自本扩展摘记库的定位请求，不用网页可读的地址片段传递摘记。
  let userInControl = false;
  for (const type of ['pointerdown','keydown','wheel','touchstart']) {
    window.addEventListener(type,e => { if (e.isTrusted) userInControl = true; },{capture:true,passive:true,once:true});
  }
  function listen(signal, locate) {
    if (expired()) return;
    const page = runtime.getURL('library.html');
    const listener = (message,sender,respond) => {
      if (sender.id !== runtime.id || sender.url !== page || message?.type !== 'locate-excerpt') return;
      if (userInControl || locate(message.key,message.uid)) respond(true);
    };
    runtime.onMessage.addListener(listener);
    signal.addEventListener('abort',() => {
      if (!expired()) runtime.onMessage.removeListener(listener);
    },{once:true});
  }
  globalThis.RefinedChatGPTLibrary = Object.freeze({open,listen});
  if (globalThis.RefinedChatGPTPlatforms.adapter) return;

  const marker = '[data-refined-chatgpt-library]';
  const list = '[data-sidebar-nav-list]';
  const primary = '[data-sidebar-primary-navigation]';
  const more = '[data-initial-home-action="explore"],[data-initial-home-action="explore-rail"]';
  const mounted = new WeakSet();
  let warning;
  async function clicked(event) {
    event.stopPropagation();
    if (!event.isTrusted || await open()) return;
    warning?.remove();
    const message = warning = document.createElement('div');
    message.dataset.refinedLibraryError = '';
    message.setAttribute('role','alert');
    message.popover = 'manual';
    message.textContent = t('libraryUnavailable');
    document.body.append(message);
    message.showPopover();
    setTimeout(() => message.remove(),6000);
  }

  function mount(group,reference,rail) {
    const current = group.querySelector(':scope > '+marker);
    if (mounted.has(current) && current.dataset.refinedChatgptLibrary === String(rail) && current.title === t('library')) {
      if (current !== group.lastElementChild) group.append(current);
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.refinedChatgptLibrary = String(rail);
    button.title = t('library');
    button.setAttribute('aria-label',button.title);
    // 沿用宿主行高、圆角和悬停色，不复制原生菜单的 ID、状态或事件。
    if (reference?.matches('.sidebar-item')) button.className = reference.className;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(ns,'path');
    path.setAttribute('d','M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.5L5 21zM9 8h6m-6 3.5h4');
    svg.append(path);
    button.append(svg);
    if (!rail) button.append(t('library'));
    button.addEventListener('click',clicked);
    mounted.add(button);
    if (current) current.replaceWith(button);
    else group.append(button);
  }

  function update() {
    if (expired()) return;
    // 两套导航可以同时挂载，折叠时也可能只切换可见性。不要追加到历史对话列表。
    const groups = new Map();
    for (const el of document.querySelectorAll(primary+' '+list+','+more)) {
      const nav = el.closest('nav');
      const anchor = el.matches(more) ? el : null;
      const group = el.closest(list);
      if (!nav || !group || (!anchor && groups.get(nav)?.anchor)) continue;
      groups.set(nav,{anchor,group});
    }
    for (const [nav,{anchor,group}] of groups) {
      const rail = anchor?.dataset.initialHomeAction === 'explore-rail' || nav.classList.contains('group/sidebar-rail');
      mount(group,anchor,rail);
    }
    for (const el of document.querySelectorAll(marker)) {
      if (el.parentElement !== groups.get(el.closest('nav'))?.group || !mounted.has(el)) el.remove();
    }
  }
  const relevant = [primary,list,more,marker].join(',');
  const observer = new MutationObserver(records => {
    if (expired()) return observer.disconnect();
    if (records.some(record => record.type === 'attributes' || record.target.matches(list+','+primary) ||
        [...record.addedNodes,...record.removedNodes].some(el => el.nodeType === 1 &&
          (el.matches(relevant) || el.querySelector(relevant))))) update();
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributeFilter:['data-initial-home-action','data-sidebar-primary-navigation','data-sidebar-nav-list']});
  window.addEventListener('languagechange',update);
  update();
})();
