// 扩展重载后，已打开标签里的脚本仍能操作 DOM，但旧的 Chrome API 会同步抛错。
(() => {
  'use strict';
  const api = globalThis.chrome;
  const id = api?.runtime?.id;
  // 更新扩展后，旧脚本不会重新获得连接。运行时标识消失、同步抛错和异步拒绝
  // 都通知同一页的主聊、侧聊和笔记编辑器。普通配额/读写错误仍允许重试。
  const disconnect = new AbortController();
  function expired(error) {
    if (!disconnect.signal.aborted) {
      let lost = /Extension context invalidated/i.test(error?.message);
      try { lost ||= !!id && api.runtime?.id !== id; }
      catch { lost = true; }
      if (lost) disconnect.abort();
    }
    return disconnect.signal.aborted;
  }
  if (id) {
    const check = () => expired();
    const options = {capture:true,signal:disconnect.signal};
    for (const type of ['focus','pageshow','pointerdown']) window.addEventListener(type,check,options);
    document.addEventListener('visibilitychange',check,options);
  }
  function storageFailure(error) {
    if (expired(error)) return 'excerptDisconnected';
    if (error?.name === 'QuotaExceededError' || /QUOTA_BYTES|quota (?:has been )?exceeded|exceeded.*quota/i.test(error?.message)) {
      return 'excerptFull';
    }
  }
  const area = api?.storage;

  // 可选能力失效时继续使用页面功能。存储读写则必须明确失败，不能把读失败当成空数据。
  function optional(call) {
    if (expired()) return;
    try { return call(); }
    catch (error) {
      if (!expired(error)) throw error;
    }
  }
  // ChatGPT 继续使用原偏好键。会话键由站点路由生成，摘记库在扩展页汇总各来源。
  const site = globalThis.RefinedChatGPTPlatforms;
  // Gemini 可独立于系统切换主题。只传递给扩展的普通 DOM、顶层弹窗和 Shadow DOM，
  // 不改写宿主的 color-scheme，也不缓存成用户偏好。
  if (site.key==='gemini') {
    const root=document.documentElement;
    const shells='chat-app,chat-window,.chat-history';
    const attr='data-refined-chatgpt-theme';
    let frame,chat;
    function updateTheme() {
      frame=0;
      chat=document.querySelector('chat-window .chat-history') ||
        document.querySelector('chat-window,.chat-history') || document.querySelector('chat-app') || document.body;
      let scheme,background,preferred;
      for (let el=chat;el;el=el.parentElement) {
        const value=el.dataset.theme || el.dataset.mode || el.dataset.colorScheme;
        if (value==='dark' || value==='light') {scheme=value;break}
        if (el.matches('.dark-theme,.theme-dark,.dark')) {scheme='dark';break}
        if (el.matches('.light-theme,.theme-light,.light')) {scheme='light';break}
        if (background) continue;
        const css=getComputedStyle(el);
        const rgb=css.backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        if (rgb) background=(rgb[1]*.213+rgb[2]*.715+rgb[3]*.072)<128 ? 'dark' : 'light';
        else if (['dark','light'].includes(css.colorScheme)) preferred ||= css.colorScheme;
      }
      scheme ||= background || preferred;
      if (root.getAttribute(attr)===(scheme || null)) return;
      if (scheme) root.setAttribute(attr,scheme);
      else root.removeAttribute(attr);
    }
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(updateTheme)};
    new MutationObserver(records=>{
      if (frame) return;
      // 忽略正文内的流式更新，只检查聊天栏和它上面的主题容器。
      if (!chat?.isConnected || records.some(r=>r.target.contains(chat) &&
          (r.type==='attributes' || [...r.addedNodes].some(n=>n.nodeType===1 &&
            (n.contains(chat) || n.matches(shells) || n.querySelector(shells)))))) schedule();
    }).observe(root,{subtree:true,childList:true,attributeFilter:['class','style','data-theme','data-mode','data-color-scheme']});
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change',schedule);
    updateTheme();
  }
  const prefix = site.adapter ? site.key + ':' : '';
  const preferences = ['feishuMode','outlineWidth','outlineTransparency','outlineJumpMode','excerptPreviewLimit'];
  const stored = key => preferences.includes(key) ? prefix + key : key;
  const invalidated = () => Error('Extension context invalidated.');
  async function access(call) {
    if (expired()) throw invalidated();
    // 扩展在写入期间更新时，旧回调可能永远不会到达。只在等待期间复查连接。
    const {signal} = disconnect;
    let cancel;
    const timer = id && setInterval(() => expired(),1000);
    try {
      return await new Promise((resolve,reject) => {
        cancel = () => reject(invalidated());
        signal.addEventListener('abort',cancel,{once:true});
        Promise.resolve(call()).then(resolve,reject);
      });
    } catch (error) {
      expired(error);
      throw error;
    } finally {
      clearInterval(timer);
      signal.removeEventListener('abort',cancel);
    }
  }
  const storage = area?.local && Object.freeze({
    async get(key) {
      const name = stored(key);
      return (await access(() => area.local.get(name)))[name];
    },
    async set(data) {
      await access(() => area.local.set(Object.fromEntries(Object.entries(data).map(([key,value]) => [stored(key),value]))));
    },
    watch(listener) {
      const receive = prefix ? (changes,area) => {
        const scoped = {};
        for (const key of preferences) if (changes[stored(key)]) scoped[key] = changes[stored(key)];
        for (const key of Object.keys(changes)) {
          if (key.startsWith('outline:v1:'+prefix) || key.startsWith('excerpts:v1:'+prefix)) scoped[key] = changes[key];
        }
        if (Object.keys(scoped).length) listener(scoped,area);
      } : listener;
      optional(() => area.onChanged?.addListener(receive));
      return () => optional(() => area.onChanged?.removeListener(receive));
    }
  });
  globalThis.RefinedChatGPTContext = Object.freeze({
    // Claude 的正文可能在 HTML 解析完成前就可见。等到 body 存在即可启动，
    // 不等页面末尾脚本、DOMContentLoaded 或 load。
    whenBody(start) {
      const observer = new MutationObserver(() => {
        if (!document.body) return;
        observer.disconnect();
        start();
      });
      observer.observe(document,{childList:true,subtree:true});
    },
    storage, expired, storageFailure, disconnected:disconnect.signal,
    incognito: !!api?.extension?.inIncognitoContext,
    language: () => optional(() => api?.i18n?.getUILanguage?.())
  });
})();
