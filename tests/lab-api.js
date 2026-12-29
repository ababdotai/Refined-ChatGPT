// 仅供 tests/lab.mjs 生成的 file: 页面。所有浏览器能力都指向当前测试标签。
(() => {
  'use strict';
  if (location.protocol !== 'file:') throw Error('仅限离线测试');
  // 边界用例切换场景时清空模拟库，真实重载则保留摘记和目录缓存。
  if (new URLSearchParams(location.search).has('edge') &&
      performance.getEntriesByType('navigation')[0]?.type !== 'reload') {
    sessionStorage.removeItem('labStore');
  }
  const listeners = new Set(), receivers = new Set();
  const reads = [], copies = [];
  const state = () => JSON.parse(sessionStorage.labStore || '{}');
  const local = {
    async getKeys() {return Object.keys(state());},
    async get(keys) {
      const all = state();
      const names = keys == null ? Object.keys(all) : [keys].flat();
      reads.push(...names);
      if (lab.delay) await new Promise(resolve => setTimeout(resolve,lab.delay));
      return Object.fromEntries(names.map(name=>[name,all[name]]));
    },
    async set(data) {
      const all = state();
      const changes = Object.fromEntries(Object.entries(data).map(([key,newValue])=>[key,{oldValue:all[key],newValue}]));
      sessionStorage.labStore = JSON.stringify({...all,...data});
      for (const listen of listeners) listen(changes,'local');
    }
  };
  function record(copy) {
    copies.push(copy);
    const button = document.querySelector('#clipboard');
    if (button) button.textContent = '模拟剪贴板 · '+copies.length;
  }
  Object.defineProperty(navigator,'clipboard',{value:Object.freeze({
    async writeText(text){record({text});},
    async write([item]){
      const text = await (await item.getType('text/plain')).text();
      const html = await (await item.getType('text/html')).text();
      record({text,html});
    }
  })});
  const event = set => ({addListener:fn=>set.add(fn),removeListener:fn=>set.delete(fn)});
  const getURL = path => new URL(path,location.href).href;
  const runtime = {id:'offline',getURL,onMessage:event(receivers),async sendMessage(msg) {
    if (msg.type !== 'open-library') return false;
    location.href='library.html';
    return true;
  }};
  const tabs = {
    async create({url}) {return {url,id:1};},
    async sendMessage(id,message) {
      // 回链只映射到合成会话，不打开网站。
      const [, ,namespace,topic] = message.key.split(':');
      const name = topic ? namespace : 'chatgpt';
      const chat = (topic || namespace) === 'demo-b' ? 'b' : 'a';
      sessionStorage.locate = JSON.stringify(message);
      location.href = 'platforms.html?site='+encodeURIComponent(name)+'&chat='+chat;
      return true;
    }
  };
  globalThis.lab = {local,state,reads,copies,receivers,delay:0};
  globalThis.chrome ??= {};
  for (const [key,value] of Object.entries({storage:{local,onChanged:event(listeners)},runtime,tabs,
    i18n:{getUILanguage:()=> 'zh-CN'},extension:{inIncognitoContext:location.search.includes('incognito=1')}})) {
    Object.defineProperty(chrome,key,{value});
  }
  window.addEventListener('load',()=>{
    if (location.pathname.endsWith('/library.html')) {
      const back = document.createElement('button');
      back.textContent='返回合成页 · 真站未验证';
      back.onclick=()=>location.href='platforms.html?site='+(sessionStorage.lastSite || 'chatgpt');
      document.querySelector('.filters').prepend(back);
      return;
    }
    if (!sessionStorage.locate) return;
    const msg = JSON.parse(sessionStorage.locate);
    delete sessionStorage.locate;
    let attempts = 0;
    const timer = setInterval(()=>{
      for (const receive of receivers) receive(msg,{id:runtime.id,url:getURL('library.html')},()=>clearInterval(timer));
      if (++attempts > 15) clearInterval(timer);
    },100);
  });
})();
