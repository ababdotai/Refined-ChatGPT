// 可选的真实 MV3 装载测试，仅用于现有 Chrome for Testing。所有页面均在请求发出前由 CDP 本地应答。
// 既不授予剪贴板权限也不点击复制，复制结果由标准回归的内存剪贴板核对。
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {checkInline} from './native.mjs';
import {checkMixedMV3} from './mixed-selection.mjs';
import {outlineControls} from './outline.mjs';

const routes={
  chatgpt:'https://chatgpt.com/c/demo-a',
  kimi:'https://www.kimi.com/chat/demo-a',
  deepseek:'https://chat.deepseek.com/a/chat/s/demo-a',
  gemini:'https://gemini.google.com/app/demo-a',
  claude:'https://claude.ai/chat/demo-a',
  outside:'https://claude.ai.example.invalid/chat/demo-a'
};
const documents=new Map(Object.entries(routes).map(([key,url])=>[url+'?site='+key,key]));
const entries=new Map(['kimi','deepseek','gemini','claude'].map(key=>[new URL('/settings',routes[key]).href,key]));
const nativePages=new Map([...entries,[routes.chatgpt.replace('demo-a','native'),'chatgpt']]);
const singles=new Map(['kimi','deepseek','gemini','claude'].map(key=>[routes[key].replace('demo-a','single')+'?site='+key+'&variant=single',key]));
// 延迟挂载的来源标签没有测试参数。只为这一条额外的纯净来源 URL 提供本地应答。
const delayedSource=routes.claude.replace('demo-a','single');
const slowScript='https://claude.ai/chat/offline-delay.js';
const seen=[];
const children=[];
const intercept={patterns:[{urlPattern:'http*',requestStage:'Request'}]};
export async function attachTab(send,{targetInfo,sessionId}) {
  const child=(method,params)=>send(method,params,sessionId);
  await child('Fetch.enable',intercept);
  await child('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await child('Runtime.runIfWaitingForDebugger');
  children.push({child,targetId:targetInfo.targetId});
}
export async function fulfill(send,{requestId,request,resourceType}) {
  if (request.url===slowScript && resourceType==='Script' && request.method==='GET') {
    await new Promise(resolve=>setTimeout(resolve,4400));
    return send('Fetch.fulfillRequest',{requestId,responseCode:200,
      responseHeaders:[{name:'Content-Type',value:'text/javascript'}],body:Buffer.from('void 0').toString('base64')});
  }
  const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
  const route=Object.entries({...routes,claudeSingle:delayedSource}).find(([,value])=>request.url===value);
  const fixture=Object.entries(routes).find(([,value])=>new URL('fixtures.js',value).href===request.url ||
    new URL('/fixtures.js',value).href===request.url);
  if (fixture && resourceType==='Script' && request.method==='GET') {
    // 页面脚本遵循合成页原有 CSP。扩展只能由清单注入，不在此提供扩展脚本或浏览器 API。
    const script='globalThis.lab={};\n'+read('fixtures.js').replaceAll("params.get('site')",JSON.stringify(fixture[0]));
    const timing=fixture[0]==='claude' ? `
      lab.times={};
      requestAnimationFrame(function sample(){
        if (!lab.times.text && document.querySelector('.passage')?.checkVisibility()) lab.times.text=performance.now();
        if (!lab.times.copy && document.querySelector('[data-refined-chatgpt-copy]')) lab.times.copy=performance.now();
        if (!lab.times.mark && CSS.highlights.get('refined-chatgpt-excerpt-highlight-green')?.size) lab.times.mark=performance.now();
        if (!lab.times.jump && CSS.highlights.get('refined-chatgpt-excerpt-jump-green')?.size) lab.times.jump=performance.now();
        if (!lab.times.jump && document.readyState==='loading') requestAnimationFrame(sample);
      });` : '';
    return send('Fetch.fulfillRequest',{requestId,responseCode:200,
      responseHeaders:[{name:'Content-Type',value:'text/javascript; charset=utf-8'}],body:Buffer.from(script+timing).toString('base64')});
  }
  if (request.method!=='GET' || resourceType!=='Document' || (!documents.has(request.url) && !nativePages.has(request.url) && !singles.has(request.url) && !route)) {
    await send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});
    if (!request.url.endsWith('/favicon.ico')) throw Error('夹具之外的请求已拒绝');
    return;
  }
  const doc=read('platforms.html')
    .replace('<link rel="stylesheet" href="excerpts.css">','<link rel="icon" href="data:,">')
    .replace('<script src="lab-api.js"></script>','')
    .replace('<script src="extension.js"></script>',request.url===routes.claude ? '<script src="'+slowScript+'"></script>':'');
  seen.push(documents.get(request.url) || nativePages.get(request.url) || singles.get(request.url) || route[0]);
  await send('Fetch.fulfillRequest',{requestId,responseCode:200,
    responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],body:Buffer.from(doc).toString('base64')});
}

export async function checkUnpacked(send,evaluate) {
  await send('Fetch.enable',intercept);
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const settle=()=>evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  async function until(expr) {
    for(let i=0;i<100;i++) {
      if(await evaluate(expr)) return;
      await wait(40);
    }
    throw Error('MV3 夹具未就绪 '+expr);
  }
  const button='[data-refined-chatgpt-excerpt]';
  const previews='[data-refined-chatgpt-note-previews]';
  const count='document.querySelectorAll("[data-refined-chatgpt-copy]").length';
  // 在启动时确认真实的扩展来源。逐站等待侧栏收起延时后，空闲的 MV3 worker 可能已休眠。
  let worker;
  for (let i=0;i<100 && !worker;i++) {
    const {targetInfos}=await send('Target.getTargets');
    worker=targetInfos.find(t=>t.url.startsWith('chrome-extension://') && t.url.endsWith('/library-worker.js'));
    if (!worker) await wait(40);
  }
  assert.ok(worker,'需要支持 --load-extension 的 Chrome for Testing');
  for (const [url,site] of documents) {
    const {errorText}=await send('Page.navigate',{url});
    assert.ok(!errorText,errorText);
    await until('location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && !!globalThis.lab?.thread');
    assert.equal(seen.at(-1),site);
    assert.match(await evaluate('document.querySelector("meta[http-equiv]").content'),/connect-src 'none'/);
    assert.equal(await evaluate('typeof RefinedChatGPTPlatforms'),'undefined');
    if (site==='outside') {
      await wait(250);
      assert.equal(await evaluate(count),0);
      assert.equal(await evaluate('!!document.querySelector("[data-refined-chatgpt-outline]")'),false);
      console.log('PASS MV3 · 相似域名无注入');
      continue;
    }
    await until(count+'===3 && !!document.querySelector("[data-refined-chatgpt-outline]")');
    const ui=await outlineControls(send,settle);
    assert.equal(await ui.read('rows.length'),3);
    assert.ok(await ui.read('$(".excerpts").hidden'));
    await evaluate('getSelection().selectAllChildren(document.querySelector(".passage"))');
    await until('!!document.querySelector("'+button+'")');
    const peer=button+' + [data-refined-chatgpt-write-note]';
    await until('!!document.querySelector("'+peer+'")');
    const pos=await evaluate(`(()=>{const r=document.querySelector('${peer}').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    await until('!!document.querySelector("[data-refined-chatgpt-note]:popover-open")');
    const draft=await outlineControls(send,settle,'[data-refined-chatgpt-note]');
    assert.ok(await draft.read('!this.querySelector(":modal") && this.activeElement===$("textarea")'));
    assert.ok(await evaluate('document.activeElement.matches("[data-refined-chatgpt-note]") && document.activeElement.isContentEditable'));
    assert.ok(await ui.read('$(".excerpts").hidden'));
    await send('Input.insertText',{text:'MV3 个人想法'});
    await draft.click('.save');
    await until('!document.querySelector("[data-refined-chatgpt-note]")');
    await settle();
    assert.equal(await ui.read('$(".excerpts span").textContent'),'1');
    const inline=await outlineControls(send,settle,previews);
    assert.ok(await inline.read('$("button svg") && $("button").offsetWidth>0 && $("span").textContent==="MV3 个人想法"'));
    assert.ok(await evaluate(`!document.body.innerText.includes('MV3 个人想法') && !document.querySelector('${previews}').shadowRoot`));
    await evaluate('getSelection().removeAllRanges()');
    await settle();
    await ui.move('.excerpts');
    await ui.move('.write-note');
    await ui.click('.write-note');
    const editor = await outlineControls(send,settle,'[data-refined-chatgpt-note]');
    await editor.move('textarea');
    await wait(300);
    assert.ok(await ui.read('!$("nav").hidden && !$(".excerpts-list").hidden && !$(".dock").hidden'));
    const panel=await ui.read('$("nav").getBoundingClientRect().left');
    assert.ok(await editor.read('this.host.getBoundingClientRect().right<'+panel+' && this.host.isContentEditable'));
    assert.equal(await editor.read('$("textarea").value'),'MV3 个人想法');
    await send('Input.insertText',{text:' · '+site});
    await editor.click('.save');
    await until('!document.querySelector("[data-refined-chatgpt-note]")');
    assert.ok(await ui.read('!$("nav").hidden && !$(".excerpts-list").hidden'));
    // 真实 pushState，先保留旧 DOM，再切换正文。
    await evaluate('history.pushState(null,"",location.pathname.replace("demo-a","demo-b"))');
    await settle();
    assert.equal(await evaluate('!!document.querySelector("[data-refined-chatgpt-outline]")'),false);
    assert.equal(await evaluate(`!!document.querySelector('${previews}')`),false);
    await evaluate('lab.visit("b")');
    await settle();
    const next=await outlineControls(send,settle);
    assert.ok(await next.read('$(".excerpts").hidden'));
    await evaluate('history.replaceState(null,"",'+JSON.stringify(url)+');lab.visit("a")');
    await settle();
    const restored=await outlineControls(send,settle);
    assert.equal(await restored.read('$(".excerpts span").textContent'),'1');
    assert.equal(await (await outlineControls(send,settle,previews)).read('$("span").textContent'),'MV3 个人想法 · '+site);
    await restored.click('.excerpts');
    assert.equal(await restored.read('$(".note-preview span").textContent'),'MV3 个人想法 · '+site);
    assert.ok(await restored.read(`(()=>{
      const r=s=>$(s).getBoundingClientRect(),del=r('.remove'),write=r('.write-note');
      return !$('.write-note').textContent && !!$('.write-note').ariaLabel &&
        Math.abs(del.left+del.right-write.left-write.right)<1 && write.top>del.bottom &&
        r('.note-preview').top>=r('.quote').bottom;
    })()`));
    await restored.click('.close');
    console.log('PASS MV3 本地响应 · '+site+' 注入、脚本隔离、逐轮目录、摘记、pushState 与 replaceState');
    // 让定时保存有机会执行，随后再换 URL。最后通过独立扩展页读真实 storage.local。
    await wait(390);
    await evaluate(`lab.render();
      document.querySelectorAll('.question').forEach((q,i)=>q.firstChild.data='MV3_NEXT_'+i);
      document.querySelectorAll('.passage').forEach((a,i)=>a.firstChild.data='MV3_ANSWER_'+i)`);
    await wait(420);
    await evaluate('history.pushState(null,"",location.pathname.replace("demo-a","mv3-after"))');
    await wait(430);
    assert.equal(await evaluate(count),3);
    assert.deepEqual(await (await outlineControls(send,settle)).read('rows.map(r=>r.title)'),['MV3_NEXT_0','MV3_NEXT_1','MV3_NEXT_2']);
    await evaluate('document.querySelector(".question").firstChild.data="MV3_PRIVATE_PENDING"');
    await settle();
    await evaluate(site==='gemini' ? 'lab.main.classList.add("temporary-chat")' :
      'document.querySelector("main").dataset.privateChat="true"');
    await wait(370);
    // 复用两对根节点和第一条短句，第二条提问先替换，URL 后改，回答最后到。
    await evaluate(`delete lab.main.dataset.privateChat;lab.main.classList.remove('temporary-chat');
      history.pushState(null,"",location.pathname.replace("mv3-after","overlap-a"));
      lab.render();lab.thread.lastElementChild.remove();
      const prompts=lab.thread.querySelectorAll('.question');
      prompts[0].firstChild.data="继续";prompts[1].firstChild.data="只在甲";
      lab.thread.querySelectorAll('.passage').forEach((p,i)=>p.firstChild.data="原回答"+i)`);
    await wait(410);
    await evaluate('prompts[1].firstChild.data="只在乙"');
    await wait(400);
    await evaluate('history.pushState(null,"",location.pathname.replace("overlap-a","overlap-b"))');
    await settle();
    await evaluate('getSelection().selectAllChildren(document.querySelector(".passage"))');
    await wait(170);
    assert.equal(await evaluate(count),0);
    assert.equal(await evaluate('!!document.querySelector("'+button+'")'),false);
    await evaluate(`getSelection().removeAllRanges();
      lab.thread.querySelectorAll('.reply').forEach((el,i)=>el.textContent='已更新'+i)`);
    await until(count+'===2');
    await wait(400);
    // 与替换现有提问不同，真实追加第四轮在普通会话必须能触发缓存写入。
    for (const privacy of [false,true]) {
      const id=privacy?'queued-private':'queued-normal';
      await evaluate(`history.pushState(null,"",location.pathname.replace(/[^/]+$/,"${id}"));
        lab.render();lab.thread.querySelectorAll('.question').forEach((q,i)=>q.firstChild.data='BASE'+i)`);
      await wait(410);
      await evaluate(`(()=>{
        const pair=lab.pair(1,'<p>NEW ANSWER</p>');
        pair.querySelector('.question').firstChild.data="APPEND";
        const article=pair.querySelector('article');
        if(article) {
          article.dataset.testid='conversation-turn-4';
          article.querySelector('[data-message-author-role=user]').dataset.messageId='q4';
          article.querySelector('[data-message-author-role=assistant]').dataset.messageId='a4';
        }
        lab.thread.append(pair);
      })()`);
      await settle();
      assert.deepEqual(await (await outlineControls(send,settle)).read('rows.map(r=>r.title)'),['BASE0','BASE1','BASE2','APPEND']);
      if(privacy) await evaluate('lab.main.dataset.privateChat="true"');
      await wait(410);
    }
  }
  assert.deepEqual(seen,Object.keys(routes));
  for (const [entry,site] of entries) {
    await send('Page.navigate',{url:entry});
    await until('location.href==='+JSON.stringify(entry)+' && document.readyState==="complete" && !!globalThis.lab?.thread');
    await settle();
    assert.equal(await evaluate(count),0);
    assert.equal(await evaluate('!!document.querySelector("[data-refined-chatgpt-outline]")'),false);
    await evaluate('history.pushState(null,"",'+JSON.stringify(routes[site])+')');
    await until(count+'===3 && !!document.querySelector("[data-refined-chatgpt-outline]")');
    console.log('PASS MV3 合成入口 · '+site+' 非会话路径无控件，SPA 进入会话后免刷新挂载');
  }
  await send('Page.navigate',{url:new URL('library.html',worker.url).href});
  await until('document.querySelectorAll(".card").length===5');
  const keys=await evaluate('chrome.storage.local.getKeys()');
  for (const key of ['','kimi:','deepseek:','gemini:','claude:']) {
    assert.ok(keys.includes('excerpts:v1:'+key+'demo-a'));
    const noteKey = 'excerpts:v1:'+key+'demo-a';
    const entries = (await evaluate('chrome.storage.local.get('+JSON.stringify(noteKey)+')'))[noteKey];
    assert.equal(entries.length,1);
    assert.equal(entries[0].note,'MV3 个人想法 · '+(key.slice(0,-1)||'chatgpt'));
    const prefix='outline:v1:'+key;
    const stored=await evaluate('chrome.storage.local.get('+JSON.stringify([prefix+'demo-a',prefix+'mv3-after'])+')');
    assert.deepEqual(stored[prefix+'demo-a'].rows.map(r=>r.text),['A · 怎样比较两个样地的温度？','A · 为什么要保留每天的记录？','A · 能否把测量方法写成清单？']);
    assert.deepEqual(stored[prefix+'mv3-after'].rows.map(r=>r.text),['MV3_NEXT_0','MV3_NEXT_1','MV3_NEXT_2']);
    assert.doesNotMatch(JSON.stringify(stored),/MV3_PRIVATE_PENDING/);
    const queue=await evaluate('chrome.storage.local.get('+JSON.stringify([prefix+'queued-normal',prefix+'queued-private'])+')');
    assert.deepEqual(queue[prefix+'queued-normal'].rows.map(r=>r.text),['BASE0','BASE1','BASE2','APPEND']);
    assert.deepEqual(queue[prefix+'queued-private'].rows.map(r=>r.text),['BASE0','BASE1','BASE2']);
    console.log('PASS MV3 真实存储 · '+(key.slice(0,-1)||'chatgpt')+' 正常追加写入，晚到隐私标记取消同一追加');
    console.log('PASS MV3 临时配置 · '+(key.slice(0,-1)||'chatgpt')+' 正文先切、延迟 pushState、晚到隐私标记与真实缓存内容');
    const pair=await evaluate('chrome.storage.local.get('+JSON.stringify([prefix+'overlap-a',prefix+'overlap-b'])+')');
    assert.deepEqual(pair[prefix+'overlap-a'].rows.map(r=>r.text),['继续','只在甲']);
    assert.deepEqual(pair[prefix+'overlap-b'].rows.map(r=>r.text),['继续','只在乙']);
    assert.ok(!keys.includes('excerpts:v1:'+key+'overlap-b'));
    console.log('PASS MV3 临时配置 · '+(key.slice(0,-1)||'chatgpt')+' 同问、先换提问再换 URL 和回答，原文操作及 A/B 缓存隔离');
  }
  assert.deepEqual(await evaluate('RefinedLibraryData.read().then(m=>m.notes.map(n=>n.url).sort())'),Object.values(routes).slice(0,5).sort());
  await checkLibraryIcons(evaluate,until);
  await checkSourceTabs(send,evaluate,until,wait);
  // 模拟旧版无日期、无笔型的记录。只在本次创建的全新浏览器配置中写入。
  const legacy={uid:'legacy',answer:true,id:'a1',top:50,offset:8,text:'每天八点同时读数',extra:42};
  const oldKey='excerpts:v1:demo-a';
  await evaluate('chrome.storage.local.set('+JSON.stringify({[oldKey]:[legacy],feishuMode:'visual'})+')');
  await send('Page.navigate',{url:routes.chatgpt+'?site=chatgpt'});
  await until('document.querySelector("[data-refined-chatgpt-outline]")!==null');
  const active=await outlineControls(send,settle);
  assert.equal(await active.read('$(".excerpts span").textContent'),'1');
  await send('Page.navigate',{url:new URL('library.html',worker.url).href});
  await until('document.querySelectorAll(".card").length===5');
  assert.deepEqual(await evaluate('chrome.storage.local.get(["excerpts:v1:demo-a","feishuMode"])'),{[oldKey]:[legacy],feishuMode:'visual'});
  console.log('PASS MV3 临时配置 · 旧摘记和偏好原键回读，保留扩展字段');
  console.log('PASS MV3 临时配置 · 真实 storage.local、五站摘记库和来源链接。未联网，未验证真站。');
  for (const [url,site] of singles) {
    const mounted='location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && '+count+
      '===1 && !!document.querySelector("[data-refined-chatgpt-outline]")';
    await send('Page.navigate',{url});
    await until(mounted);
    await evaluate('getSelection().selectAllChildren(document.querySelector(".passage"))');
    await until('!!document.querySelector("'+button+'")');
    const pos=await evaluate(`(()=>{const r=document.querySelector('${button}').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    assert.equal(await evaluate('!!document.querySelector("[data-refined-chatgpt-note]")'),false);
    const marked='CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")?.size===1';
    await until(marked);
    await wait(390);
    const old=await evaluate('performance.timeOrigin');
    await send('Page.reload',{ignoreCache:true});
    await until('performance.timeOrigin!=='+old+' && '+mounted);
    await until(marked);
    assert.equal(await evaluate('[...CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")][0].toString()'),'A blue kite crosses a lake.');
    const ui=await outlineControls(send,settle);
    assert.equal(await ui.read('$(".excerpts span").textContent'),'1');
    await evaluate('lab.main.scrollTop=lab.main.scrollHeight');
    await settle();
    assert.ok(await evaluate('lab.main.scrollTop>700'));
    await ui.click('.excerpts');
    await ui.click('.quote');
    await until('lab.main.scrollTop<200 && CSS.highlights.get("refined-chatgpt-excerpt-jump-green")?.size===1');
    await evaluate('lab.render()');
    await settle();
    assert.equal(await evaluate(marked),false);
    await send('Page.navigate',{url:new URL('library.html',worker.url).href});
    await until('location.protocol==="chrome-extension:" && document.readyState==="complete"');
    const key='excerpts:v1:'+site+':single';
    const stored=(await evaluate('chrome.storage.local.get('+JSON.stringify(key)+')'))[key];
    assert.equal(stored.length,1);
    assert.ok(stored[0].uid && !stored[0].id && stored[0].text==='A blue kite crosses a lake.');
    console.log('PASS MV3 合成单轮 · '+site+' 重载后高亮、列表落点、同文重挂隔离和真实存储');
    if (site==='claude') {
      await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true,filter:[{type:'page'}]},null);
      const link='document.querySelector('+JSON.stringify('[data-note="'+key+':'+stored[0].uid+'"] .open')+')';
      await until('!!'+link);
      await evaluate(link+'.click()');
      for(let i=0;i<80 && !children.length;i++) await wait(40);
      assert.equal(children.length,1);
      const {child,targetId}=children.shift();
      const read=async expression=>(await child('Runtime.evaluate',{expression,returnByValue:true})).result.value;
      for(let i=0;i<90;i++) {
        if(await read('!!globalThis.lab?.finish && !!document.querySelector("[data-refined-chatgpt-outline]")')) break;
        await wait(40);
      }
      assert.equal(await read('location.href'),delayedSource);
      assert.equal(await read('typeof lab.finish'),'function');
      await wait(2470);
      assert.equal(await read(count),0);
      await read('lab.main.scrollTop=lab.main.scrollHeight;lab.finish();true');
      const landed='lab.main.scrollTop<200 && CSS.highlights.get("refined-chatgpt-excerpt-jump-green")?.size===1';
      for(let i=0;i<85 && !await read(landed);i++) await wait(40);
      assert.ok(await read(landed),'回链应在正文迟到时完成定位和闪烁');
      assert.equal(await read('[...CSS.highlights.get("refined-chatgpt-excerpt-jump-green")][0].toString()'),stored[0].text);
      assert.equal(await read(count),1);
      await wait(810);
      assert.ok(await read(marked));
      await send('Target.closeTarget',{targetId},null);
      await send('Target.setAutoAttach',{autoAttach:false,waitForDebuggerOnStart:false,flatten:true},null);
      assert.deepEqual((await evaluate('chrome.storage.local.get('+JSON.stringify(key)+')'))[key],stored);
      console.log('PASS MV3 合成回链 · Claude 新标签先挂提问，延后 2470 ms 挂回答，定位、高亮、复制入口及原记录');
    }
  }
  // 上面的存储和回链检查完成后，再用五个独立键测试宿主操作，不污染任何旧记录。
  for (const [url,site] of nativePages) {
    await send('Page.navigate',{url});
    await until('location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && !!globalThis.lab?.thread');
    await evaluate('history.pushState(null,"",'+JSON.stringify(routes[site].replace('demo-a','native'))+')');
    await until(count+'===3 && !!document.querySelector("[data-refined-chatgpt-outline]")');
    const point=async selector=>{
      const pos=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});
        const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
      await settle();
    };
    await checkInline({site,send,run:evaluate,settle,point,wait});
    await send('Page.navigate',{url:new URL('library.html',worker.url).href});
    await until('location.protocol==="chrome-extension:" && document.readyState==="complete"');
    const key='excerpts:v1:'+(site==='chatgpt'?'':site+':')+'native';
    const rows=(await evaluate('chrome.storage.local.get('+JSON.stringify(key)+')'))[key];
    assert.equal(rows.length,1);
    assert.ok(rows[0].uid && rows[0].text==='每天八点同时读数');
    console.log('PASS MV3 合成操作区 · '+site+' 菜单、回答、代码行重挂与原生点击，真实扩展存储保存选文');
    if (site==='chatgpt') {
      await checkMixedMV3({send,run:evaluate,settle,point,until,url});
      await send('Page.navigate',{url:new URL('library.html',worker.url).href});
      await until('location.protocol==="chrome-extension:" && document.readyState==="complete"');
      const all=(await evaluate('chrome.storage.local.get('+JSON.stringify(key)+')'))[key];
      assert.equal(all.length,3);
      assert.deepEqual(all.find(row=>row.uid===rows[0].uid),rows[0]);
      assert.equal(all.find(row=>row.mixed && row.note)?.note,'公式笔记');
      console.log('PASS MV3 合成 ChatGPT · 混排摘记和笔记、重载与列表回跳，真实存储保留原记录');
    }
  }
}

async function checkLibraryIcons(evaluate,until) {
  const saved=await evaluate('chrome.storage.local.get(null)');
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  await click('[data-mode=list]');
  for (const [site,name] of Object.entries({chatgpt:'ChatGPT',kimi:'Kimi',deepseek:'DeepSeek',gemini:'Gemini',claude:'Claude'})) {
    const key='excerpts:v1:'+(site==='chatgpt'?'':site+':')+'demo-a';
    await click('[data-platform='+site+']');
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#feed.compact .card")].map(c=>c.dataset.note)'),
      [key+':'+saved[key][0].uid]);
    await click('.read');
    await until('document.querySelector("#reader").open && [...document.querySelectorAll(".platform-icon")].every(i=>i.naturalWidth>0)');
    const icons=await evaluate(`[...document.querySelectorAll('#platforms [aria-pressed=true] img,#chats img,.origin img,#metadata img')]
      .map(i=>[i.src===new URL('icons/${site}.svg',location.href).href,i.offsetWidth>0&&i.offsetHeight>0])`);
    assert.deepEqual(icons,Array(4).fill([true,true]));
    assert.ok((await evaluate('document.querySelector("#metadata").textContent')).startsWith(name+' · '));
    assert.equal(await evaluate('document.querySelector("#full").textContent'),saved[key][0].text);
    assert.equal(await evaluate('document.querySelector("#annotation p").textContent'),'MV3 个人想法 · '+site);
    console.log('PASS MV3 个人想法 · '+site+' 模拟对话中添加、SPA 返回、真实 storage.local 和扩展页详情');
    await click('#reader .dismiss');
    console.log('PASS MV3 合成摘记库 · '+site+' 扩展内置图标、准确筛选、列表与详情原文');
  }
  await click('[data-platform=claude]');
  await click('[data-mode=grid]');
  assert.equal(await evaluate('document.querySelectorAll(".card").length'),5);
  assert.deepEqual(await evaluate('chrome.storage.local.get(null)'),saved);
}

async function checkSourceTabs(send,evaluate,until,wait) {
  // 第二个 UID 对应第三轮的同一句话。只有新标签收到精确的定位请求，才会从页首滚到第三轮。
  await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true,filter:[{type:'page'}]},null);
  for (const [site,url] of Object.entries(routes).slice(0,5)) {
    const key='excerpts:v1:'+(site==='chatgpt'?'':site+':')+'demo-a';
    const uid=site+'-third';
    const card='[data-note="'+key+':'+uid+'"] .open';
    await evaluate(`(async()=>{
      const key=${JSON.stringify(key)}, outline=key.replace('excerpts:','outline:');
      const data=await chrome.storage.local.get([key,outline]);
      const row=data[key][0], {id,hint,anchor,top}=data[outline].rows[2];
      const other={...row,uid:${JSON.stringify(uid)},id:row.id?'a3':undefined,
        hint:row.hint?'7':undefined,chapter:{id,hint,anchor,top},top:top+100};
      await chrome.storage.local.set({[key]:[row,other]});
    })()`);
    await until('!!document.querySelector('+JSON.stringify(card)+')');
    const pos=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(card)});el.scrollIntoView({block:'center'});
      const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    for(let i=0;i<80 && !children.length;i++) await wait(40);
    assert.equal(children.length,1,'应使用 tabs.create 打开一个本地响应标签');
    const {child,targetId}=children.shift();
    let destination;
    for(let i=0;i<120;i++) {
      await wait(50);
      const response=await child('Runtime.evaluate',{returnByValue:true,expression:`(()=>{
        const target=document.querySelectorAll('.passage')[2], main=document.querySelector('main');
        if(!target || main.scrollTop<500) return;
        const box=target.getBoundingClientRect(), viewport=main.getBoundingClientRect();
        if (box.top>=viewport.top && box.bottom<=viewport.bottom) return location.href;
      })()`});
      if ((destination=response.result.value)) break;
    }
    assert.equal(destination,url,site+' 回链应落到第三轮，地址中不得带有 UID 或私有参数');
    if (site==='claude') {
      await wait(125);
      const times=(await child('Runtime.evaluate',{returnByValue:true,expression:'({...lab.times,state:document.readyState})'})).result.value;
      console.log('MV3 慢文档时间 ms',JSON.stringify(times));
      assert.equal(times.state,'loading');
      assert.ok(times.text && times.copy-times.text<500 && times.mark-times.text<500 && times.jump-times.text<1250);
      await wait(4450);
      const final=(await child('Runtime.evaluate',{returnByValue:true,expression:`[document.readyState,
        document.querySelectorAll('[data-refined-chatgpt-copy]').length,CSS.highlights.get('refined-chatgpt-excerpt-highlight-green')?.size,
        CSS.highlights.get('refined-chatgpt-excerpt-jump-green')?.size||0]`})).result.value;
      assert.deepEqual(final,['complete',3,2,0]);
      console.log('PASS MV3 合成回链 · Claude 模拟文档尾部阻塞 4400ms，提前恢复复制、高亮和来源跳转，解析后不重复');
    }
    await send('Target.closeTarget',{targetId},null);
    await evaluate(`(async()=>{const key=${JSON.stringify(key)}, rows=(await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({[key]:rows.slice(0,1)});})()`);
    await until('document.querySelectorAll(".card").length===5');
    console.log('PASS MV3 合成回链 · '+site+' 真实 tabs.create、同文第二个 UID、第三轮视口落点和纯净 URL');
  }
  await send('Target.setAutoAttach',{autoAttach:false,waitForDebuggerOnStart:false,flatten:true},null);
}
