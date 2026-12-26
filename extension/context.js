// 扩展重载后，已打开标签里的脚本仍能操作 DOM，但旧的 Chrome API 会同步抛错。
(() => {
  'use strict';
  const api = globalThis.chrome;
  const id = api?.runtime?.id;
  const expired = error => (!!id && api.runtime?.id !== id) || /Extension context invalidated/i.test(error?.message);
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
  const prefix = site.adapter ? site.key + ':' : '';
  const preferences = ['feishuMode','outlineWidth','outlineJumpMode','excerptPreviewLimit'];
  const stored = key => preferences.includes(key) ? prefix + key : key;
  const storage = area?.local && Object.freeze({
    async get(key) {
      const name = stored(key);
      return (await area.local.get(name))[name];
    },
    async set(data) {
      await area.local.set(Object.fromEntries(Object.entries(data).map(([key,value]) => [stored(key),value])));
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
    storage, expired, storageFailure,
    incognito: !!api?.extension?.inIncognitoContext,
    language: () => optional(() => api?.i18n?.getUILanguage?.()),
    logoURL: optional(() => api?.runtime?.getURL?.('icons/icon-48.png')) ||
      (document.location.protocol === 'file:' ? '../extension/icons/icon-48.png' : '')
  });
})();
