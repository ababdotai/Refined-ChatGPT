// 页面和独立摘记库共用一份站点、会话路径及来源白名单。绝不从记录或页面取跳转 URL。
(() => {
  'use strict';
  const sites = {
    chatgpt: {name:'ChatGPT', origin:'https://chatgpt.com', path:'/c/'},
    kimi: {name:'Kimi', origin:'https://www.kimi.com', path:'/chat/', home:['/','/chat'],
      prompt:'.segment-user,.chat-content-item-user',
      assistant:'.segment-assistant,.chat-content-item-assistant,'+
        '.chat-content-item:not(.chat-content-item-user):not(:has(.segment-user)):has(.segment-assistant,.markdown)',
      thread:'.chat-content-list,.chat-content',
      exclude:'.chat-recommend-prompt,.segment-think,.segment-thinking,.segment-reasoning,.segment-tool,.segment-search,'+
        '.thinking-content,.segment-actions,.segment-assistant-actions-content,.table-action-btn,.segment-footer,'+
        '.segment-avatar,canvas.avatar-rive-canvas,.markdown-table .table-buttons,.segment-code-header .icon-button',
      streaming:'.segment-assistant.streaming,.segment-assistant.loading,.segment-assistant.generating'},
    deepseek: {name:'DeepSeek', origin:'https://chat.deepseek.com', path:'/a/chat/s/', home:['/','/a/chat'],
      // 不把所有尚未出现 Markdown 的 .ds-message 都视作提问。思考和状态行也可能是空壳。
      prompt:'._9663006 .ds-message,._9663006 .fbb737a4,.ds-message:has(.fbb737a4),.fbb737a4 > .ds-collapsible-text,'+
        '.ds-message[data-role="user"],.ds-message--user,'+
        '[data-virtual-list-item-key] .ds-message.d29f3d7d:not(:has(.ds-markdown,.ds-assistant-message-main-content,.ds-think-content))',
      assistant:'.ds-assistant-message-main-content,.ds-message:not(:has(.ds-assistant-message-main-content)) .ds-markdown',
      thread:'.ds-virtual-list-visible-items,.ds-virtual-list',
      exclude:'.ds-think-content,.ds-think-header,.ds-think,.ds-markdown-thinking,.ds-message-actions,.ds-icon-button,.md-code-block-banner',
      streaming:'.ds-message--streaming,.ds-markdown--streaming'},
    claude: {name:'Claude', origin:'https://claude.ai', path:'/chat/', home:['/','/new'],
      prompt:'[data-testid="user-message"],[data-testid="user-human-turn"] .font-user-message',
      assistant:'[data-testid="assistant-message"],[data-is-streaming] .font-claude-response,.font-claude-response[data-is-streaming],'+
        ':is([data-testid="transcript-row"],[data-test-render-count],[data-rs-index]) .font-claude-response',
      thread:'[data-autoscroll-container],[data-testid="pane-scroller"]',
      exclude:'[data-testid="message-actions"],[data-testid="user-message-actions"],[data-testid*="thinking"],'+
        '[data-testid*="tool-use"],[data-testid*="artifact"],[data-testid="failed-send-status-region"],time',
      streaming:'[data-perf-row-streaming="true"]'}
  };
  const validId = id => typeof id === 'string' && /^[\w-]+$/.test(id);
  const excludedIds = /^(?:new|share|temporary|incognito|undefined|null)$/i;
  function platform(url) {
    if (url.protocol !== 'https:' || url.username || url.password) return;
    if (url.origin === 'https://chat.openai.com') return 'chatgpt';
    return Object.keys(sites).find(key => url.origin === sites[key].origin);
  }
  function chatId(url) {
    const key = platform(url);
    if (!key) return;
    if (key === 'chatgpt') return url.pathname.match(/\/c\/([\w-]+)\/?$/)?.[1];
    const path = sites[key].path;
    if (!url.pathname.startsWith(path)) return;
    const id = url.pathname.slice(path.length).replace(/\/$/,'');
    if (validId(id) && id.length <= 128 && !excludedIds.test(id)) return id;
  }
  const privacyAttributes = ['data-temporary-chat','data-incognito','data-private-chat'];
  const privateRoot = privacyAttributes.map(attr=>':is(html,body,main,[role="main"])['+attr+'="true"]').join(',');
  function temporary(url) {
    if (url === location && document.querySelector(privateRoot)) return true;
    return [...new URLSearchParams(url.search)].some(([key,value]) =>
      /^(temporary-chat|temporary|incognito|private)$/i.test(key) && !/^(false|0)$/i.test(value));
  }
  function keyFor(url,sideTab) {
    const key = platform(url);
    if (!key || temporary(url)) return null;
    if (sideTab !== undefined) {
      const id = key === 'chatgpt' && sideTab.match(/^sidechat:(?:[\w-]+:)*([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i)?.[1];
      return id ? 'outline:v1:side:' + id : null;
    }
    const id = chatId(url);
    return id ? 'outline:v1:' + (key === 'chatgpt' ? '' : key + ':') + id : null;
  }
  function sourceURL(key,id) {
    if (!Object.hasOwn(sites,key) || !validId(id)) return '';
    const site = sites[key];
    const url = new URL(site.path + id,site.origin);
    return chatId(url) === id ? url.href : '';
  }
  const key = platform(location);
  const site = sites[key];
  const adapter = site?.prompt ? site : null;
  // 页面内身份也区分同一路径的临时模式。查询参数本身不进入键、记录或链接。
  function session() {
    const id = chatId(location);
    // 项目页和普通 ChatGPT 页共用存储 ID，但布局与目录面板需要重新初始化。
    const path = id ? location.pathname.replace(/\/$/,'') : location.pathname;
    return path + (temporary(location) ? '#temporary' : '');
  }
  const home = path => adapter ? site.home.includes(path.replace(/\/$/,'') || '/') : !/\/(?:c|share)\//.test(path);
  function active() {
    return !!site && (!adapter || !!chatId(location) || home(location.pathname));
  }
  globalThis.RefinedChatGPTPlatforms = Object.freeze({
    key,adapter,session,home,active,chatId,keyFor,sourceURL,platform,privacyAttributes,
    isPrivate:()=>temporary(location),name:key => sites[key]?.name,
    excerptKey:/^excerpts:v1:(?:(side|kimi|deepseek|claude):)?([\w-]+)$/
  });
})();
