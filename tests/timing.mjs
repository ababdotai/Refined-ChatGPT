// 每个场景使用独立的合成存储，检查真正排入队列的写入及最终记录。
import {strict as assert} from 'node:assert';
export async function checkTiming({site,run,settle,wait,test,point,action,copies,mark,copy,clickNote,prefix,outline,state}) {
  const key=outline+'demo-a', notes=prefix+'demo-a';
  const helpers=`
    const {assistant,prompt}=RefinedChatGPTMessages;
    const append=(title="QUEUED")=>{
      const pair=lab.pair(1,'<p class="passage">NEWNOTE</p>');
      const q=pair.querySelector(prompt);
      pair.querySelector('.question').firstChild.data=title;
      q.dataset.messageId="q4";
      if(q.closest('article')) q.closest('article').dataset.testid='conversation-turn-4';
      pair.querySelector(assistant).dataset.messageId="a4";
      thread.append(pair);
    };
    const writes=[], original=lab.local.set;
    lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`;
  for (const mode of ['定时','显式刷新','关闭']) for (const privacy of [false,true]) {
    await test(site,'追加一轮目录 · '+mode+(privacy?' · 临时':' · 普通'),async()=>{
      await wait(690);
      const before=await state(key);
      assert.equal(before.rows.length,3);
      // 以真实 300ms 定时器登记为界。待 update 写入 pending 后立即记录前置状态，
      // 不依赖三帧渲染是否短于 300ms，不改变定时器间隔或手动调用回调。
      const trigger=mode==='关闭'?'route(base+"closed")':mode==='显式刷新'?
        'dispatchEvent(new PageTransitionEvent("pagehide"))':'';
      // 定时路径只改变模拟 URL 参数，不触发导航和 DOM 监听。
      const flag=mode==='定时'?'lab.route.searchParams.set("temporary-chat","true")':'main.dataset.privateChat="true"';
      const queued=await run(helpers+`;
        const schedule=window.setTimeout;
        let armed=0,fired=0;
        let record;
        const pending=new Promise(resolve=>{record=resolve});
        window.setTimeout=(fn,ms,...args)=>{
          if(fn.name!=='flush'||ms!==300)return schedule(fn,ms,...args);
          armed++;
          if (armed===1) queueMicrotask(()=>{
            const before=[armed,fired,writes.length];
            ${privacy?flag:''};
            ${trigger};
            record(before);
          });
          return schedule(()=>{fired++;fn(...args)},ms);
        };
        append();pending`);
      assert.deepEqual(queued,[1,0,0]);
      const check=async()=>{
        const events=await run('writes');
        assert.equal(events.length,privacy?0:1);
        const final=await state(key);
        if (privacy) assert.deepEqual(final,before);
        else {
          assert.deepEqual(events,[{[key]:final}]);
          assert.deepEqual(final.rows.map(r=>r.text),[...before.rows.map(r=>r.text),'QUEUED']);
        }
      };
      if (mode!=='定时') {
        if(mode==='关闭') await settle();
        assert.equal(await run('fired'),0);
        await check();
      }
      await wait(390);
      assert.equal(await run('armed'),1);
      assert.equal(await run('fired'),mode==='定时'?1:0);
      await check();
    });
  }
  for (const privacy of [false,true]) await test(site,'新增轮次摘记延迟读 · '+(privacy?'临时':'普通'),async()=>{
    await run(helpers+';append()');
    await wait(430);
    assert.equal((await state(key)).rows.at(-1).text,'QUEUED');
    await run(`writes.length=0;
      const get=lab.local.get;
      let release;
      lab.local.get=async k=>{
        const data=await get(k);
        if (k==='${notes}') await new Promise(resolve=>{release=resolve});
        return data;
      };
      const p=thread.lastElementChild.querySelector('.passage');
      p.scrollIntoView({block:'center'});getSelection().selectAllChildren(p)`);
    await wait(210);
    await point(action);
    assert.deepEqual(await run('[typeof release,writes.length]'),['function',0]);
    await run((privacy?'main.dataset.privateChat="true";':'')+'release()');
    await settle();await wait(350);
    const saved=await state(notes);
    if (privacy) {
      assert.equal(saved,undefined);
      assert.deepEqual(await run('writes'),[]);
    } else {
      assert.deepEqual(saved?.map(r=>[r.text,r.id]),[['NEWNOTE','a4']]);
      assert.ok(saved[0].uid);
      assert.deepEqual(await run('writes'),[{[notes]:saved}]);
    }
  });
  for (const proof of ['新回答声明','消息 ID 更新','同会话局部重绘']) await test(site,'保留重复短段 · '+proof,async()=>{
    await run(`thread.replaceChildren(thread.firstElementChild);
      const reply=thread.querySelector('.reply'),root=reply.closest(RefinedChatGPTMessages.assistant);
      root.dataset.messageId='old-reply';
      reply.innerHTML='<h2>旧标题</h2><p>好的</p><p class="passage">相同短段</p>'`);
    await settle();
    const moved=proof!=='同会话局部重绘';
    if(moved) {
      await run('route(base+"legit")');await settle();
      await run('thread.querySelector(".question").firstChild.data="乙问题"');await settle();
    }
    await run(`reply.innerHTML='<h2>新标题</h2><p>好的</p><p class="passage">相同短段</p>';
      ${proof==='新回答声明'?'root.dataset.conversationId="legit"':proof==='消息 ID 更新'?'root.dataset.messageId="new-reply"':''}`);
    await settle();
    assert.equal(await run(copies),1);
    await copy();await clickNote();
    const text=await run('lab.copies[0].text');
    for (const word of ['新标题','好的','相同短段']) assert.ok(text.includes(word));
    assert.doesNotMatch(text,/旧标题/);
    const id=moved?'legit':'demo-a';
    assert.equal((await state(outline+id)).rows[0].text,moved?'乙问题':'A · 怎样比较两个样地的温度？');
    assert.deepEqual((await state(prefix+id)).map(r=>r.text),['相同短段']);
    if(moved) assert.equal(await state(notes),undefined);
  });
  await test(site,'单句后正常追加新提问，地址不变时可保存目录和摘记',async()=>{
    await run(helpers+`;route(base+'normal');lab.render();thread.replaceChildren(thread.firstElementChild);
      thread.querySelector('.question').firstChild.data="继续"`);
    await wait(380);
    await run('append("BNEW")');
    await wait(750);
    assert.deepEqual((await state(outline+'normal'))?.rows.map(r=>r.text),['继续','BNEW']);
    await clickNote();
    assert.deepEqual((await state(prefix+'normal'))?.map(r=>r.text),['每天八点同时读数']);
  });
  for(const delay of [80,390]) await test(site,'仅保留单句继续后先追加 BNEW，延迟切换不能写入旧键 · '+delay,async()=>{
    await run(helpers+`;route(base+'short-a');lab.render();thread.replaceChildren(thread.firstElementChild);
      thread.querySelector('.question').firstChild.data="继续"`);
    await wait(380);
    const a=await state(outline+'short-a');
    assert.deepEqual(a.rows.map(r=>r.text),['继续']);
    await run('writes.length=0;append("BNEW")');
    await wait(delay);
    const prior=await run(`writes.filter(w=>w['${outline}short-a'])`);
    await run('route(base+"short-b")');
    await wait(390);
    assert.deepEqual(prior,[]);
    assert.deepEqual(await state(outline+'short-a'),a);
    assert.deepEqual((await state(outline+'short-b'))?.rows.map(r=>r.text),['继续','BNEW']);
  });
  await test(site,'稳定消息 ID 保留两轮滚动窗口，新增摘记仍写入原键',async()=>{
    await run(helpers+`;route(base+'sliding');lab.render();
      [...thread.children].forEach((row,i)=>{
        row.querySelector(prompt).dataset.messageId='q'+(i+1);
        row.querySelector(assistant).dataset.messageId='a'+(i+1)
      })`);
    await wait(380);
    await run('main.scrollTop=main.scrollHeight');
    await settle();
    await run('thread.firstElementChild.remove();append();main.scrollTop=0');
    await settle();
    await clickNote();
    await wait(360);
    assert.deepEqual((await state(prefix+'sliding'))?.map(r=>[r.id,r.text]),[['a2','每天八点同时读数']]);
    assert.equal((await state(outline+'sliding')).rows.length,4);
  });
  await test(site,'无消息 ID 异步转换换正文，不提交旧副本，下一次正常复制',async()=>{
    await run(`const reply=thread.querySelector('.reply'),root=reply.closest(RefinedChatGPTMessages.assistant);
      root.removeAttribute('data-message-id');
      reply.querySelector('.passage').textContent='SYNCOLD';
      const math=reply.querySelector('.katex');math.classList.add('katex-display');
      math.removeAttribute('data-tex');math.querySelector('annotation').remove();
      let rasterStarted=false;
      globalThis.RefinedChatGPTRaster={...RefinedChatGPTRaster,async formula(){
        rasterStarted=true;await new Promise(done=>setTimeout(done,20));
        reply.querySelector('.passage').textContent='SYNCNEW';return null;
      }}`);
    await settle();
    assert.equal(await run('RefinedChatGPTMessages.identity(root).id'),undefined);
    await copy('.feishu');await wait(120);
    assert.equal(await run('rasterStarted'),true);
    const first=await run('lab.copies.map(c=>c.text)');
    await copy();
    assert.match(await run('lab.copies.at(-1).text'),/SYNCNEW/);
    assert.deepEqual(first,[]);
  });
  for (const mode of ['原段末尾追加','换提问与整答','换提问且回答同前缀']) await test(site,'无回答 ID 异步复制 · '+mode,async()=>{
    await run(`const reply=thread.querySelector('.reply'),root=reply.closest(RefinedChatGPTMessages.assistant);
      const question=thread.querySelector('.question'),owner=question.closest(RefinedChatGPTMessages.prompt);
      owner.dataset.messageId='prompt-old';root.removeAttribute('data-message-id');
      const passage=reply.querySelector('.passage');
      passage.textContent='SYNCOLD';
      const math=reply.querySelector('.katex');math.classList.add('katex-display');
      math.removeAttribute('data-tex');math.querySelector('annotation').remove();
      let rasterStarted=false;
      globalThis.RefinedChatGPTRaster={...RefinedChatGPTRaster,async formula(){
        rasterStarted=true;await new Promise(done=>setTimeout(done,20));
        if ('${mode}'!=='原段末尾追加') {
          owner.dataset.messageId='prompt-new';question.firstChild.data='新一轮';
        }
        if ('${mode}'==='换提问与整答') reply.innerHTML='<p class="passage">SYNCNEW</p>';
        else passage.textContent+='SYNCNEW';
        return null;
      }}`);
    await settle();
    assert.equal(await run('RefinedChatGPTMessages.identity(root).id'),undefined);
    await copy('.feishu');await wait(120);
    assert.ok(await run('rasterStarted && root.isConnected && reply.isConnected'));
    const first=await run('lab.copies');
    await copy();
    assert.match(await run('lab.copies.at(-1).text'),/SYNCNEW/);
    if (mode==='原段末尾追加') {
      assert.equal(first.length,1);
      for (const payload of [first[0].text,first[0].html]) {
        assert.match(payload,/SYNCOLD/);
        assert.doesNotMatch(payload,/SYNCNEW/);
      }
    } else assert.deepEqual(first,[]);
  });
  if (site==='chatgpt') return;
  await test(site,'单轮增长问号且 URL 不变时可保存',async()=>{
    await run(`route(base+'growing');lab.render();thread.replaceChildren(thread.firstElementChild);
      const q=thread.querySelector('.question');q.firstChild.data='继续'`);
    await wait(380);
    await run('q.firstChild.data="继续?"');await wait(750);
    assert.deepEqual((await state(outline+'growing'))?.rows.map(r=>r.text),['继续?']);
    await clickNote();
    assert.equal((await state(prefix+'growing'))?.length,1);
  });
  await test(site,'单轮一次只增长问号也不能污染旧键',async()=>{
    await run(`route(base+'prefix-a');lab.render();thread.replaceChildren(thread.firstElementChild);
      const q=thread.querySelector('.question');q.firstChild.data='继续'`);
    await wait(380);
    const before=await state(outline+'prefix-a');
    assert.deepEqual(before.rows.map(r=>r.text),['继续']);
    await run('q.firstChild.data="继续?"');await wait(390);
    await run('route(base+"prefix-b")');await wait(390);
    assert.deepEqual(await state(outline+'prefix-a'),before);
    assert.deepEqual((await state(outline+'prefix-b'))?.rows.map(r=>r.text),['继续?']);
  });
  await test(site,'无 ID 流式中保存，追加段落后仍能重选同一 UID',async()=>{
    await run(`const reply=thread.querySelector('.reply'),root=reply.closest(RefinedChatGPTMessages.assistant);
      root.dataset.isStreaming='true'`);
    await settle();
    assert.equal(await run('RefinedChatGPTMessages.identity(root).id'),undefined);
    await clickNote();
    const source=await state(notes);
    assert.ok(source[0].uid);
    assert.equal(await run(mark+'?.size'),1);
    await run('const tail=document.createElement("p");tail.textContent="续写";reply.append(tail)');
    await settle();
    const during=await run(mark+'?.size||0');
    await run('tail.firstChild.appendData("完成");root.dataset.isStreaming="false"');
    await settle();
    const after=await run(mark+'?.size||0');
    await run('text()');await wait(210);
    const label=await run('document.querySelector("'+action+'").ariaLabel');
    await point(action);
    assert.deepEqual({during,after,label,rows:await state(notes)},{during:1,after:1,label:'删除摘记',rows:[]});
  });
}
