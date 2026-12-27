// 对抗性合成变体，只说明适配边界，不能作为在线站点结构的证据。
import {strict as assert} from 'node:assert';
import {outlineControls} from './outline.mjs';
import {prepareLab} from './lab.mjs';
import {checkTransitions} from './transitions.mjs';
import {checkRenderedReplies} from './rendered.mjs';
import {checkNative} from './native.mjs';
import {checkNotes} from './notes.mjs';
import {checkMixed} from './mixed-selection.mjs';
import {checkLoading} from './loading.mjs';

export async function checkEdges(send,run,dir,{nativeOnly,notesOnly,chatgptOnly} = {}) {
  const page=prepareLab(dir);
  await send('Page.enable');
  let sequence=0;
  const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{
    source:`if (location.pathname.endsWith("/platforms.html")) {
      if (!sessionStorage.keepForReload) sessionStorage.removeItem("labStore");
      sessionStorage.removeItem("keepForReload");
    }`
  });
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const settle=()=>run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
  const errors=[];
  const copies='document.querySelectorAll("[data-refined-chatgpt-copy]").length';
  const mark='CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")';
  const bookmark='[data-figure-kind=table]';
  const action='[data-refined-chatgpt-excerpt]';
  const keys=site=>'excerpts:v1:'+(site==='chatgpt'?'':site+':');
  const sites=['gemini','kimi','claude','deepseek','chatgpt'];
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  async function load(site) {
    const url=page+'?site='+site+'&edge='+(++sequence);
    await send('Page.navigate',{url});
    for (let i=0;i<80;i++) {
      if (await run('location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && !!globalThis.lab?.thread')) break;
      await wait(35);
    }
    await settle();
    assert.equal(await run(copies),3);
    await run(`
      const main=lab.main, thread=lab.thread, site=RefinedChatGPTPlatforms.key;
      const route=path=>{lab.route.href=new URL(path,lab.route).href;dispatchEvent(new PopStateEvent("popstate"))};
      const base=lab.route.href.split("demo-a")[0];
      const text=()=>getSelection().selectAllChildren(thread.querySelector(".passage"));
      const clear=()=>getSelection().removeAllRanges();
      // 同一容器、表格和文本节点都保留，分两帧换完回答。中途仍有旧正文时不能复制。
      const finishReply=(root,i=0)=>{
        const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
        let n=0;
        while(walk.nextNode()){
          const node=walk.currentNode;
          if(!node.parentElement.closest('.passage,button') && node.data.trim())
            node.data="新内容"+i+"-"+(++n);
        }
      };
      const saved=()=>lab.state()[${JSON.stringify(keys(site)+'demo-a')}]||[];
      const checked=()=>[...thread.querySelectorAll('[data-figure-kind=table]')].map(n=>n.ariaPressed);
    `);
    assert.equal(await run('saved().length'),0,'每个用例从空的合成摘记库开始');
  }
  async function test(site,label,fn) {
    try {
      await load(site);
      await fn();
      console.log('PASS 合成变体 '+site+' '+label);
    } catch (error) {
      console.log('FAIL 合成变体 '+site+' '+label+' '+error.message.slice(0,150));
      errors.push(site+' '+label+' '+error.stack);
    }
  }
  async function point(selector,click=true) {
    const pos=await run(`(()=>{const box=document.querySelector('${selector}')?.getBoundingClientRect();
      return box?.width && {x:box.left+box.width/2,y:box.top+box.height/2}})()`);
    assert.ok(pos,selector);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos});
    if(click) for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    await settle();
  }
  async function save() {
    await run('text()');
    await wait(200);
    await point(action);
    await run('clear()');
    await settle();
    assert.equal(await run('saved().length'),1);
  }
  async function table() {
    await point('table',false);
    await point(bookmark);
    assert.equal(await run('saved()[0]?.kind'),'table');
  }
  await checkMixed({send,run,settle,test,point,wait});
  if (!chatgptOnly) await checkNotes({send,run,settle,test,point,wait,sites,action,mark,keys});
  if (!notesOnly && !chatgptOnly) await checkNative({send,run,settle,test,point,wait});
  if (nativeOnly || notesOnly || chatgptOnly) {
    await send('Page.removeScriptToEvaluateOnNewDocument',{identifier});
    assert.equal(errors.length,0,errors.join('\n'));
    return;
  }
  await checkLoading({send,run,settle,wait,test,point,keys,page,action,copies,mark});
  await checkRenderedReplies({send,run,settle,wait,test,point,keys,page,action,copies,mark});
  await checkTransitions({send,run,settle,wait,test,point,keys,sites,action,bookmark,copies,mark});
  for (const site of sites) {
    for (const order of ['先换回答','先换地址','重建节点']) await test(site,'会话共用「继续」，提问先到 · '+order,async()=>{
      const prefix=keys(site).replace('excerpts','outline');
      const a=prefix+'overlap-a', b=prefix+'overlap-b';
      const foreign=keys(site==='kimi'?'deepseek':'kimi').replace('excerpts','outline')+'overlap-a';
      await run(`const ask=(next)=>{const q=thread.querySelectorAll(".question");
          q[0].firstChild.data="继续";q[1].firstChild.data=next};
        const redraw=()=>{lab.render();thread.lastElementChild.remove()};
        route(base+'overlap-a');redraw();ask('仅甲');
        lab.local.set({"${foreign}":{rows:[{text:'其他平台',top:1}]}})`);
      await wait(390);
      const initial=await run('lab.state()');
      assert.deepEqual(initial[a].rows.map(r=>r.text),['继续','仅甲']);
      await run(`const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)};
        if(${order==='重建节点'}) redraw();
        ask('仅乙');
        const updateAnswers=()=>thread.querySelectorAll('.reply').forEach((reply,i)=>{
          reply.querySelector('.passage').firstChild.data="乙回答"+i;
          finishReply(reply,i);
        })`);
      await settle();
      if(order==='先换地址') {
        await run('route(base+"overlap-b")');
        await settle();
      } else await wait(370);
      const stale=await run(copies);
      await run('updateAnswers()');
      await settle();
      if(order!=='先换地址') await run('route(base+"overlap-b")');
      await wait(440);
      const final=await run('lab.state()');
      assert.doesNotMatch(await run('JSON.stringify(writes.map(w=>w["'+a+'"]))'),/仅乙/,'共用短句不能给整批提问授权');
      assert.deepEqual(final[a],initial[a]);
      assert.deepEqual(final[foreign],initial[foreign]);
      assert.deepEqual(final[b]?.rows.map(r=>r.text),['继续','仅乙']);
      assert.deepEqual(await (await outlineControls(send,settle)).read('rows.map(r=>r.title)'),['继续','仅乙']);
      assert.equal(await run(copies),2);
      if(order==='先换地址') assert.equal(stale,0,'新会话不能先接管尚未变化的旧回答');
    });
    if (site==='chatgpt') continue;
    await test(site,'邻轮卸载重挂不影响原轮高亮，保留 UID 且不错标同文',async()=>{
      await run(`thread.lastElementChild.remove();
        const original=thread.firstElementChild, neighbor=thread.lastElementChild;
        const passage=original.querySelector(".passage"), cell=original.querySelector("table")`);
      await settle();
      await save();
      await point('table',false);
      await point(bookmark);
      const records=await run('saved()');
      assert.equal(records.length,2);
      const binding=()=>run(`(()=>{
        const h=${mark};
        return [h?.size||0,!!h?.size && passage.contains([...h][0].startContainer),
          passage===original.querySelector(".passage"),cell===original.querySelector("table"),...checked()]
      })()`);
      const both=[1,true,true,true,'true','false'];
      assert.deepEqual(await binding(),both);
      await run('neighbor.remove()');
      await settle();
      const alone=await binding();
      await run('thread.append(neighbor)');
      await settle();
      const restored=await binding();
      await run('original.remove()');
      await settle();
      const wrong=await binding();
      await run('thread.prepend(original)');
      await settle();
      assert.deepEqual({alone,restored,wrong,back:await binding()},{
        alone:[1,true,true,true,'true'],restored:both,wrong:[0,false,true,true,'false'],back:both});
      assert.deepEqual(await run('saved()'),records);
    });
    for (const isolated of [true,false]) await test(site,'原地复用提问和回答，重复选区与同表保留原 UID · '+(isolated?'单轮':'多轮'),async()=>{
      const prefix=keys(site);
      await run(`route(base+"reuse-both");lab.render();
        if (${isolated}) thread.replaceChildren(thread.firstElementChild);
        const question=thread.querySelector('.question'), answer=thread.querySelector('.reply');
        question.firstChild.data='继续';
        const records=()=>lab.state()["${prefix}reuse-both"]||[]`);
      await settle();
      await run('text()');
      await wait(200);
      await point(action);
      await run('clear()');
      await settle();
      await point('table',false);
      await point(bookmark);
      const previous=await run('records()');
      assert.equal(previous.length,2);
      assert.equal(await run(mark+'?.size'),1);
      assert.equal(await run('checked()[0]'),'true');
      // 复用同一对角色根节点、同一行号和坐标，回答里的短句与表格也完全相同。
      await run(`question.firstChild.data='继续';
        answer.querySelector('h2').firstChild.data='另一轮的结论'`);
      await settle();
      assert.ok(await run("question===thread.querySelector('.question') && answer===thread.querySelector('.reply')"));
      const active=await run('checked()[0]'), highlighted=await run(mark+'?.size || 0');
      await run('text()');
      await wait(200);
      const label=await run('document.querySelector("'+action+'").ariaLabel');
      await point(action);
      await run('clear()');
      await settle();
      await point('table',false);
      await point(bookmark);
      const next=await run('records()');
      assert.deepEqual({active,highlighted,label,count:next.length,kept:previous.every(r=>next.some(n=>n.uid===r.uid))},
        {active:'false',highlighted:0,label:'摘记',count:4,kept:true});
      assert.deepEqual(next.slice(2),previous);
      assert.equal(new Set(next.map(r=>r.uid)).size,4);
      // 仍允许重选新一轮删除，不能靠全局禁用删除规避。
      await point('table',false);
      await point(bookmark);
      await run('text()');
      await wait(210);
      assert.equal(await run('document.querySelector("'+action+'").ariaLabel'),'删除摘记');
      await point(action);
      assert.deepEqual(await run('records()'),previous);
    });
  }
  for (const site of sites) {
    await test(site,'临时标志晚于正文，取消普通会话的待写快照',async()=>{
      await wait(370);
      const key=keys(site).replace('excerpts','outline')+'demo-a';
      const before=await run('lab.state()["'+key+'"]');
      await run(`const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)};
        thread.lastElementChild.querySelector(".question").firstChild.data="PRIVATE_PENDING"`);
      await settle();
      await run('main.dataset.privateChat="true"');
      await settle();
      await wait(350);
      assert.doesNotMatch(await run('JSON.stringify(writes)'),/PRIVATE_PENDING/);
      assert.deepEqual(await run('lab.state()["'+key+'"]'),before);
    });
    await test(site,'旧回答只变状态文字，不能复活复制及书签',async()=>{
      await run(`const status=document.createElement("span");status.setAttribute("role","status");
        status.textContent="正在整理";thread.querySelector(".reply").append(status)`);
      await settle();
      await run('route(base+"status-only")');
      await settle();
      await run('status.firstChild.data="整理完成"');
      await settle();
      assert.equal(await run(copies),0);
      assert.equal(await run('thread.querySelectorAll("[data-figure-kind]").length'),0);
    });
    await test(site,'新建页只保留提问，正式会话挂载新回答后可保存',async()=>{
      await run(`route(site==='claude'?'/new':'/');lab.render();
        const first=thread.firstElementChild;
        thread.replaceChildren(first);
        const reply=first.querySelector(".reply").closest(RefinedChatGPTMessages.assistant);
        const panel=reply.parentNode;reply.remove()`);
      await settle();
      await run('route(base+"promoted")');
      await settle();
      await run('panel.append(reply.cloneNode(true))');
      await settle();
      await run('text()');
      await wait(200);
      await point(action);
      await wait(330);
      assert.equal(await run('lab.state()["'+keys(site)+'promoted"]?.length'),1);
      assert.equal(await run('lab.state()["'+keys(site).replace('excerpts','outline')+'promoted"]?.rows.length'),1);
    });
    await test(site,'首页提问和回答均未卸载，所属会话属性晚到',async()=>{
      const key=keys(site).replace('excerpts','outline')+'issued';
      await run(`route(site==='claude'?'/new':'/');lab.render();thread.replaceChildren(thread.firstElementChild)`);
      await settle();
      await run('route(base+"issued");thread.firstElementChild.dataset.conversationId="unrelated"');
      await wait(360);
      assert.equal(await run('lab.state()["'+key+'"]'),undefined);
      await run('thread.firstElementChild.dataset.conversationId="issued"');
      await wait(400);
      assert.equal(await run('lab.state()["'+key+'"]?.rows.length'),1);
      await run('text()');
      await wait(200);
      await point(action);
      assert.equal(await run('lab.state()["'+keys(site)+'issued"]?.length'),1);
    });
    await test(site,'会话路径尾斜杠与相对链接',async()=>{
      await run('route(base+"demo-a/?test=QUERY_SECRET#HASH_SECRET")');
      const output=await run(`(async()=>{
        const p=document.createElement('p');
        p.innerHTML='<a href="./docs">相对文档</a><a href="notes?q=1">笔记</a><a href="/public">公开页</a>';
        return Promise.all(['markdown','editable','visual'].map(mode=>RefinedChatGPTCopy.convert(p,{mode})));
      })()`);
      for (const {text,html} of output) {
        assert.match(text,/相对文档/);
        assert.match(text,/笔记/);
        assert.match(text,/https:\/\/[^/]+\/public/);
        assert.doesNotMatch(text+(html||''),/QUERY_SECRET|HASH_SECRET|demo-a/);
      }
    });
    for (const reuse of [false,true]) await test(site,'正文先换，URL 后换 · '+(reuse?'复用节点，关闭时刷新':'替换节点，超过写入周期'),async()=>{
      await wait(380);
      const key=keys(site).replace('excerpts','outline');
      const before=await run('lab.state()["'+key+'demo-a"]');
      assert.equal(before.rows.length,3);
      // 同一组位置和虚拟槽号，只有提问内容变了。短间隔可触发 close()，长间隔可触发定时写。
      await run(`
        const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)};
        if(!${reuse}) lab.render();
        thread.querySelectorAll(".question").forEach((q,i)=>q.firstChild.data="B_ONLY_"+i);
        thread.querySelectorAll(".passage").forEach((a,i)=>a.firstChild.data="B_ANSWER_"+i);
        thread.querySelectorAll(".reply").forEach(finishReply);
      `);
      await settle();
      if(!reuse) await wait(420);
      await run('route(base+"demo-b")');
      await wait(430);
      assert.doesNotMatch(await run('JSON.stringify(writes.map(w=>w["'+key+'demo-a"]))'),/B_ONLY/,'不能短暂写入后再回滚');
      assert.deepEqual(await run('lab.state()["'+key+'demo-a"]'),before);
      assert.deepEqual(await run('lab.state()["'+key+'demo-b"]?.rows.map(r=>r.text)'),['B_ONLY_0','B_ONLY_1','B_ONLY_2']);
      assert.equal(await run(copies),3);
      assert.deepEqual(await (await outlineControls(send,settle)).read('rows.map(r=>r.title)'),['B_ONLY_0','B_ONLY_1','B_ONLY_2']);
    });
    await test(site,'1 新建或临时首页到历史会话',async()=>{
      await run(`route(site==='claude'?'/new':site==='chatgpt'?'/?temporary-chat=true':'/');lab.render()`);
      await settle();
      await run('route(base+"history")');
      await wait(410);
      assert.equal(await run('lab.state()["'+keys(site).replace('excerpts','outline')+'history"]'),undefined,'旧首页提问落入历史缓存');
      await run('lab.render();thread.querySelector(".question").textContent="历史会话"');
      await wait(410);
      assert.equal(await run('lab.state()["'+keys(site).replace('excerpts','outline')+'history"].rows[0].text'),'历史会话');
    });
    await test(site,'2 同会话斜杠',async()=>{
      await run('route(base+"demo-a/")');
      await settle();
      assert.equal(await run(copies),3);
      assert.equal(await (await outlineControls(send,settle)).read('rows.length'),3);
    });
    await test(site,'3 原地更新正文和复用行号',async()=>{
      await run('route(base+"reused")');
      await settle();
      assert.equal(await run(copies),0);
      await run(`thread.querySelector(".question").firstChild.data="新话题";
        thread.querySelector(".passage").firstChild.data="只更新文本节点"`);
      await settle();
      assert.equal(await run(copies),0,'首个文本节点更新后仍有上一轮残留');
      await run('finishReply(thread.querySelector(".reply"))');
      await settle();
      assert.equal(await run(copies),1);
      const controls=await outlineControls(send,settle,'[data-refined-chatgpt-copy]');
      await controls.click('.markdown');
      assert.match(await run('lab.copies[0]?.text'),/只更新文本节点/);
      assert.deepEqual(await run('checked()'),['false']);
      await point('table',false);
      await point(bookmark);
      assert.equal(await run('lab.state()["'+keys(site)+'reused"]?.[0]?.kind'),'table');
    });
    await test(site,'先换提问，隔帧只更新回答，书签随复制恢复',async()=>{
      await run('route(base+"later")');
      await settle();
      await run('thread.querySelector(".question").firstChild.data="下一轮"');
      await settle();
      assert.equal(await run(copies),0);
      await run('thread.querySelector(".passage").firstChild.data="稍后到达的正文"');
      await settle();
      assert.equal(await run(copies),0);
      await run('finishReply(thread.querySelector(".reply"))');
      await settle();
      assert.equal(await run(copies),1);
      assert.deepEqual(await run('checked()'),['false']);
    });
    await test(site,'7 内链不暴露本页地址',async()=>{
      const output=await run(`(async()=>{
        const p=document.createElement('p');
        p.innerHTML='<a href="#part">本节</a><a href=" ?tab=1">详情</a><a href="https://example.org/doc#part">公开文档</a>';
        thread.append(p);
        return Promise.all(['markdown','editable','visual'].map(mode=>RefinedChatGPTCopy.convert(p,{mode})));
      })()`);
      for (const {text,html} of output) {
        assert.match(text,/本节/);
        assert.match(text,/https:\/\/example.org\/doc#part/);
        assert.doesNotMatch(text+(html||''),/QUERY_SECRET|HASH_SECRET|demo-a/);
      }
    });
    if(site==='chatgpt') continue;
    await test(site,'只复用孤立的同问提问，换回答后表格不能指向旧 UID',async()=>{
      await run(`route(base+"lonely");lab.render();
        thread.replaceChildren(thread.firstElementChild);
        thread.querySelector(".question").firstChild.data="继续";
        const records=()=>lab.state()["${keys(site)}lonely"]||[]`);
      await settle();
      await point('table',false);
      await point(bookmark);
      const first=await run('records()[0]');
      assert.ok(first?.uid);
      assert.deepEqual(await run('checked()'),['true']);
      await run(`const old=thread.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        const next=old.cloneNode(true);next.querySelectorAll("[data-figure-kind]").forEach(n=>n.remove());
        next.querySelector("h2").textContent="另一轮答复";old.replaceWith(next)`);
      await settle();
      const states=await run('checked()');
      await point('table',false);
      await point(bookmark);
      const after=await run('records()');
      assert.deepEqual({states,count:after.length,original:after[1]},{states:['false'],count:2,original:first});
    });
    await test(site,'逐字补全同一提问不新增目录行',async()=>{
      await run('route(base+"typing");lab.render();thread.querySelector(".question").firstChild.data="怎"');
      await settle();
      for(const ch of ['么','办','？']) {
        await run('thread.querySelector(".question").firstChild.appendData("'+ch+'")');
        await settle();
      }
      const ui=await outlineControls(send,settle);
      assert.equal(await ui.read('rows.length'),3);
      assert.equal(await ui.read('rows[0].title'),'怎么办？');
      await wait(360);
      assert.equal(await run('lab.state()["'+keys(site).replace('excerpts','outline')+'typing"].rows.length'),3);
    });
    await test(site,'同时挂载重复提问，文字和表格只跟随对应回答',async()=>{
      await run(`const both=()=>{lab.render();thread.querySelectorAll(".question").forEach(q=>q.firstChild.data='继续')};
        route(base+"both");both();const records=()=>lab.state()["${keys(site)}both"]||[]`);
      await settle();
      await run('text()');
      await wait(210);
      await point(action);
      await run('clear()');
      await settle();
      await point('table',false);
      await point(bookmark);
      const before=await run('records()');
      assert.equal(before.length,2);
      await run('both()');
      await settle();
      assert.equal(await run(mark+'?.size'),1);
      assert.ok(await run('thread.firstElementChild.contains([...'+mark+'][0].startContainer)'));
      assert.deepEqual(await run('checked()'),['true','false','false']);
      await run('thread.firstElementChild.remove()');
      await settle();
      assert.ok(!await run(mark+'?.size'));
      assert.deepEqual(await run('checked()'),['false','false']);
      await point('table',false);
      await point(bookmark);
      assert.equal(await run('records().length'),3);
      assert.deepEqual(await run('records().slice(1)'),before);
    });
    await test(site,'先后挂载的两轮都问继续，完全同文不沿用删除 UID',async()=>{
      await run(`
        route(base+"repeat");
        const repeat=()=>{lab.render();thread.lastElementChild.remove();thread.lastElementChild.remove();
          thread.querySelector(".question").firstChild.data="继续"};
        const records=()=>lab.state()["${keys(site)}repeat"]||[];
        repeat()`);
      await settle();
      await run('text()');
      await wait(200);
      await point(action);
      await run('clear()');
      await settle();
      const first=await run('records()[0]');
      assert.ok(first?.uid);
      assert.equal(await run(mark+'?.size'),1);
      await run('thread.replaceChildren()');
      await settle();
      await run('repeat()');
      await settle();
      await run('text()');
      await wait(210);
      const label=await run('document.querySelector("'+action+'").ariaLabel');
      const highlighted=await run(mark+'?.size || 0');
      await point(action);
      const after=await run('records()');
      assert.deepEqual({label,highlighted,count:after.length,preserved:after.some(r=>r.uid===first.uid)},
        {label:'摘记',highlighted:0,count:2,preserved:true});
      assert.deepEqual(after[1],first);
      assert.notEqual(after[0].uid,first.uid);
    });
    await test(site,'5 复用行号不能继承相同表格',async()=>{
      await table();
      await run(`thread.querySelector('.question').firstChild.data='另一条提问';`);
      await settle();
      assert.deepEqual(await run('checked()'),['false','false','false']);
      assert.equal(await run('saved().length'),1);
    });
    await test(site,'隐藏的旧容器与可见容器',async()=>{
      await run(`const old=thread.cloneNode(true);old.style.display='none';old.id='hiddenThread';main.prepend(old);lab.render()`);
      await settle();
      assert.equal(await run('thread.querySelectorAll("[data-refined-chatgpt-copy]").length'),3);
      assert.equal(await run('old.querySelectorAll("[data-refined-chatgpt-copy]").length'),0);
      // SPA 也可能只切换两个已挂载容器的可见性，消息本身不发生变化。
      await run('thread.style.display="none";old.style.display=""');
      await settle();
      assert.equal(await run('thread.querySelectorAll("[data-refined-chatgpt-copy]").length'),0);
      assert.equal(await run('old.querySelectorAll("[data-refined-chatgpt-copy]").length'),3);
    });
    await test(site,'显式临时模式标记',async()=>{
      await run(`main.setAttribute('data-temporary-chat','true');route(base+'private');lab.render()`);
      await wait(410);
      assert.equal(await run('lab.state()["'+keys(site).replace('excerpts','outline')+'private"]'),undefined);
    });
  }
  await test('kimi','4 卸载同文的第一轮后不误标或误删',async()=>{
    await save();
    const uid=await run('saved()[0].uid');
    await run('thread.firstElementChild.remove()');
    await settle();
    assert.ok(!await run(mark+'?.size'),'错误高亮另一轮相同短句');
    await run('text()');
    await wait(210);
    assert.equal(await run('document.querySelector("'+action+'").ariaLabel'),'摘记');
    await point(action);
    assert.equal(await run('saved().length'),2);
    assert.equal(await run('saved()[1].uid'),uid);
  });
  await test('kimi','5 无 ID 重排后只标记原轮表格',async()=>{
    await table();
    await run('thread.append(thread.firstElementChild)');
    await settle();
    assert.deepEqual(await run('checked()'),['false','false','true']);
  });
  await test('kimi','6 无 ID 的第二轮按提问可查',async()=>{
    await run('thread.querySelectorAll(".passage")[1].scrollIntoView({block:"center"})');
    await settle();
    await run('getSelection().selectAllChildren(thread.querySelectorAll(".passage")[1])');
    await wait(200);
    await point(action);
    await wait(340);
    const uid=await run('saved()[0].uid');
    await send('Page.navigate',{url:new URL('library.html',page).href});
    await wait(230);
    assert.match(await run('RefinedLibraryData.read().then(m=>m.notes.find(n=>n.uid==="'+uid+'").prompt)'),/为什么要保留/);
  });
  await test('kimi','同一回答的多个 segment 与独立流式类',async()=>{
    await run(`const first=thread.querySelector('.segment-assistant');
      const group=document.createElement('div');group.className='chat-content-item chat-content-item-assistant';
      first.before(group);group.append(first);
      group.insertAdjacentHTML('beforeend','<div class="segment-assistant streaming"><div class="segment-content"><h3>第二段</h3>末段内容</div></div>')`);
    await settle();
    assert.equal(await run(copies),2);
    await run('thread.querySelector(".streaming").classList.remove("streaming")');
    await settle();
    assert.equal(await run(copies),3);
    await (await outlineControls(send,settle,'[data-refined-chatgpt-copy]')).click('.markdown');
    assert.match(await run('lab.copies[0].text'),/先统一观测时间[\s\S]*末段内容/);
  });
  await test('kimi','只有外层 chat-content-item 时多段回答仍完整',async()=>{
    await run(`const first=thread.querySelector('.segment-assistant');
      const group=document.createElement('div'); group.className='chat-content-item';
      first.before(group);group.append(first);
      group.insertAdjacentHTML('beforeend','<div class="segment-assistant"><div class="segment-content"><h3>第二段</h3>第二段末尾</div></div>')`);
    await settle();
    assert.equal(await run(copies),3);
    await (await outlineControls(send,settle,'[data-refined-chatgpt-copy]')).click('.markdown');
    assert.match(await run('lab.copies[0].text'),/先统一观测时间[\s\S]*第二段末尾/);
  });
  await test('deepseek','嵌套的正文标记和流式类',async()=>{
    await run(`const answer=thread.querySelector('.ds-assistant-message-main-content');
      answer.classList.remove('ds-markdown');answer.innerHTML='<div><div class="ds-markdown">'+answer.innerHTML+'</div></div>';
      answer.closest('.ds-message').classList.add('ds-message--streaming')`);
    await settle();
    assert.equal(await run(copies),2);
    await run('thread.querySelector(".ds-message--streaming").classList.remove("ds-message--streaming")');
    await settle();
    assert.equal(await run(copies),3);
  });
  await test('claude','迟到的角色属性和流式行状态',async()=>{
    await run(`const answer=thread.querySelector('[data-testid=assistant-message]');delete answer.dataset.testid;`);
    await settle();
    assert.equal(await run(copies),2);
    await run(`answer.dataset.testid='assistant-message';answer.closest('[data-rs-index]').dataset.perfRowStreaming='true'`);
    await settle();
    assert.equal(await run(copies),2);
    await run(`answer.closest('[data-rs-index]').dataset.perfRowStreaming='false'`);
    await settle();
    assert.equal(await run(copies),3);
  });
  await test('claude','迟到的外层渲染标记',async()=>{
    await run(`const reply=thread.querySelector('.font-claude-response'), row=reply.closest('[data-rs-index]');
      delete reply.dataset.isStreaming;delete row.dataset.testid;delete row.dataset.rsIndex`);
    await settle();
    assert.equal(await run(copies),2);
    await run('row.dataset.testRenderCount="1"');
    await settle();
    assert.equal(await run(copies),3);
    assert.ok(await run('reply.nextElementSibling?.matches("[data-refined-chatgpt-copy]")'));
  });
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  assert.equal(errors.length,0,errors.join('\n'));
}
