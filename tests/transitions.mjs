// 只操作本地合成节点，通过实际点击、存储记录及剪贴板内容核对归属。
import {strict as assert} from 'node:assert';
import {outlineControls} from './outline.mjs';
import {checkTiming} from './timing.mjs';

export async function checkTransitions({send,run,settle,wait,test,point,keys,sites,action,bookmark,copies,mark}) {
  const copy=async(selector='.markdown')=>{
    const ui=await outlineControls(send,settle,'[data-refined-chatgpt-copy]');
    await ui.click(selector);
    await settle();
  };
  const clickNote=async()=>{
    await run('text()');
    await wait(200);
    if (await run('!!document.querySelector("'+action+'")')) await point(action);
    await run('clear()');
    await settle();
  };
  for (const site of sites) {
    const prefix=keys(site), outline=prefix.replace('excerpts','outline');
    const state=key=>run('lab.state()['+JSON.stringify(key)+']');
    await checkTiming({site,run,settle,wait,test,point,action,copies,mark,copy,clickNote,prefix,outline,state});
    await test(site,'首页单个无归属提问，冲突首答不能授权，目标首答可恢复',async()=>{
      await run(`route(site==='claude'?'/new':'/');lab.render();
        const pair=thread.firstElementChild;thread.replaceChildren(pair);
        const q=pair.querySelector('.question').closest(RefinedChatGPTMessages.prompt);
        const answer=pair.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        const panel=answer.parentNode;answer.remove();
        const writes=[],original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`);
      await settle();
      assert.ok(await run('!q.closest("[data-conversation-id],[data-chat-id]")'));
      await run('route(base+"target")');
      await settle();
      await run(`const foreign=answer.cloneNode(true);foreign.dataset.conversationId='other';
        foreign.querySelector('.passage').textContent='OTHERONLY';panel.append(foreign)`);
      await settle();
      await wait(380);
      const controls=await run(copies);
      if (controls) await copy();
      await clickNote();
      const attempt=await run(`writes.filter(w=>w['${outline}target']||w['${prefix}target'])`);
      await run(`answer.dataset.conversationId="target";
        answer.querySelector('.passage').textContent='TARGETONLY';foreign.replaceWith(answer)`);
      await settle();
      await wait(390);
      await copy();
      await clickNote();
      assert.equal(controls,0);
      assert.deepEqual(await run('lab.copies.map(c=>c.text.includes("OTHERONLY"))'),[false]);
      assert.match(await run('lab.copies[0].text'),/TARGETONLY/);
      assert.deepEqual((await state(prefix+'target'))?.map(r=>r.text),['TARGETONLY']);
      assert.equal((await state(outline+'target'))?.rows.length,1);
      assert.deepEqual(attempt,[]);
    });
    await test(site,'切页后 innerHTML 重建两个段落，旧段不可复制和保存',async()=>{
      await run(`thread.replaceChildren(thread.firstElementChild);
        const reply=thread.querySelector('.reply'),root=reply.closest(RefinedChatGPTMessages.assistant);
        reply.innerHTML='<p>old opening</p><p class="passage">STALEPRIVATEBODY</p>';
        const old=reply.lastChild.firstChild;
        const writes=[],original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`);
      await settle();
      await run('route(base+"mixed")');
      await settle();
      await run('thread.querySelector(".question").firstChild.data="新问题"');
      await settle();
      await run(`reply.innerHTML='<p>FRESHOPENING</p><p class="passage">STALEPRIVATEBODY</p>'`);
      await settle();
      assert.ok(await run('root.isConnected && !old.isConnected && old!==reply.lastChild.firstChild'));
      const controls=await run(copies);
      if (controls) await copy();
      await clickNote();
      const attempt={controls,copied:await run('lab.copies.map(c=>c.text)'),
        saved:(await state(prefix+'mixed')||[]).map(r=>[r.uid,r.id,r.text])};
      await run(`reply.innerHTML='<p>FRESHOPENING</p><p class="passage">FRESHEND</p>'`);
      await settle();
      await copy();await clickNote();
      assert.match(await run('lab.copies.at(-1).text'),/FRESHOPENING[\s\S]*FRESHEND/);
      console.log('合成重建段落',site,JSON.stringify(attempt));
      assert.deepEqual(attempt,{controls:0,copied:[],saved:[]});
      assert.doesNotMatch(await run('JSON.stringify(writes)'),/STALEPRIVATEBODY/);
      assert.deepEqual((await state(prefix+'mixed'))?.map(r=>r.text),['FRESHEND']);
    });
    for (const savedA of [false,true]) await test(site,'同帧先换提问并克隆 A 回答，延迟切到 target 后隔离复制和摘记 · '+(savedA?'已有 A 摘记':'空库'),async()=>{
      // 默认夹具启动时已展示过三轮。单独建立从未加载过其他轮次的 A。
      await run('route(base+"setup");thread.replaceChildren()');
      await settle();
      await run(`sessionStorage.removeItem('labStore');route(base+'demo-a');lab.render();
        thread.replaceChildren(thread.firstElementChild);
        const old=thread.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        old.dataset.messageId='answer-a';old.dataset.conversationId='demo-a';
        old.querySelector('.passage').textContent='SECRET_A'`);
      await settle();
      await wait(350);
      const oldOutline=await state(outline+'demo-a');
      assert.equal(oldOutline.rows.length,1);
      assert.equal(await run(copies),1);
      if (savedA) await clickNote();
      const source=await state(prefix+'demo-a');
      if (savedA) {
        assert.deepEqual(source?.map(r=>[r.id,r.text]),[['answer-a','SECRET_A']]);
        assert.ok(source[0].uid);
      } else assert.equal(source,undefined);
      await run(`const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)};
        thread.querySelector('.question').firstChild.data='B-ONLY';
        const clone=old.cloneNode(true);old.replaceWith(clone)`);
      await settle();
      assert.deepEqual(await run('[lab.route.pathname.endsWith("/demo-a"),old.isConnected,clone.isConnected,clone.dataset.messageId,clone.dataset.conversationId]'),
        [true,false,true,'answer-a','demo-a']);
      await run('route(base+"target")');
      await settle();
      await wait(340);
      const controls=await run(copies);
      if (controls) await copy();
      await clickNote();
      const clipboard=await run('lab.copies.map(c=>c.text)');
      const wrong=await state(prefix+'target');
      assert.deepEqual(await state(prefix+'demo-a'),source);
      const titles=(await state(outline+'target'))?.rows.map(r=>r.text);
      await run(`const fresh=clone.cloneNode(true);
        fresh.dataset.messageId='answer-b';fresh.dataset.conversationId='target';
        fresh.querySelector('.passage').textContent='TARGETONLY';
        clone.replaceWith(fresh)`);
      await settle();
      await copy();
      await clickNote();
      const final=await state(prefix+'target');
      assert.match(await run('lab.copies.at(-1).text'),/TARGETONLY/);
      assert.deepEqual(titles,['B-ONLY']);
      assert.deepEqual(await state(outline+'demo-a'),oldOutline);
      assert.deepEqual(await state(prefix+'demo-a'),source);
      assert.ok(final?.[0]?.uid);
      if (savedA) assert.notEqual(final[0].uid,source[0].uid);
      if (savedA || wrong) console.log('合成 UID 核对',site,JSON.stringify({a:source?.[0]?.uid,
        before:wrong?.map(r=>[r.uid,r.id,r.text])||[],after:final.map(r=>[r.uid,r.id,r.text])}));
      assert.deepEqual({controls,oldCopied:clipboard.some(s=>s.replaceAll('\\','').includes('SECRET_A')),
        wrong:wrong?.map(r=>r.text),final:final?.map(r=>r.text)},
        {controls:0,oldCopied:false,wrong:undefined,final:['TARGETONLY']});
      assert.deepEqual(clipboard,[]);
      assert.deepEqual(final.map(r=>[r.id,r.text]),[['answer-b','TARGETONLY']]);
      const mutations=await run(`writes.filter(w=>w['${prefix}demo-a']||w['${prefix}target'])`);
      assert.deepEqual(mutations,[{[prefix+'target']:final}]);
      assert.doesNotMatch(await run('JSON.stringify(writes)'),/SECRET_A/);
    });
    for (const attr of ['data-conversation-id','data-chat-id']) await test(site,'重建回答根仍声明 A，不能复制或保存到 B · '+attr,async()=>{
      const keyA=prefix+'demo-a', keyB=prefix+'demo-b';
      await run(`const assistant=RefinedChatGPTMessages.assistant, prompt=RefinedChatGPTMessages.prompt;
        const mount=(questionId,answerId,body)=>{
          const pair=lab.pair(1,'<p class="passage">'+body+'</p><table><tr><td>cell'+body+'</td></tr></table>');
          const q=pair.querySelector('.question').closest(prompt);
          q.dataset.messageId='question-'+questionId;
          q.dataset.conversationId=questionId;
          q.querySelector('.question').firstChild.data='提问'+questionId;
          const root=pair.querySelector('.reply').closest(assistant);
          root.dataset.messageId='answer-'+answerId;
          let owner=root;
          if ('${attr}'==='data-chat-id') {
            owner=document.createElement('div');root.replaceWith(owner);owner.append(root);
          }
          owner.setAttribute('${attr}',answerId);
          thread.replaceChildren(pair);
          return root;
        };
        route(base+'demo-a');main.dataset.conversationId='demo-a';
        const first=mount('demo-a','demo-a','ALPHAONLY')`);
      await settle();
      await clickNote();
      const aText=await state(keyA);
      assert.deepEqual(aText?.map(r=>r.text),['ALPHAONLY']);
      await point('table',false);await point(bookmark);
      const a=await state(keyA);
      assert.deepEqual(a.slice(1),aText);
      assert.deepEqual(a.map(r=>[r.kind||'text',r.id]),[['table','answer-demo-a'],['text','answer-demo-a']]);
      assert.match(a[0].text,/cellALPHAONLY/);
      assert.ok(a.every(r=>r.uid));
      assert.notEqual(a[0].uid,a[1].uid);
      await run(`const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)};
        route(base+'demo-b');main.dataset.conversationId='demo-b';
        const rebuilt=mount('demo-b','demo-a','ALPHAONLY')`);
      await settle();
      assert.ok(await run('rebuilt!==first && !first.isConnected && rebuilt.isConnected'));
      assert.equal(await run(`rebuilt.closest('[${attr}]').getAttribute('${attr}')`),'demo-a');
      const controls=await run(copies);
      if (controls) await copy();
      await clickNote();
      await point('table',false);
      const tables=await run('thread.querySelectorAll("[data-figure-kind=table]").length');
      if (tables) await point(bookmark);
      const intruders=await state(keyB);
      assert.deepEqual(await state(keyA),a);
      const attempt={
        controls, copied:await run('lab.copies.map(c=>c.text)'),
        b:(intruders||[]).map(r=>r.text),tables,
        writes:await run(`writes.filter(w=>w["${keyA}"]||w["${keyB}"]).length`)
      };
      await run(`mount('demo-b','demo-b','BETAONLY')`);
      await settle();
      await copy();
      await clickNote();
      assert.match(await run('lab.copies.at(-1).text'),/BETAONLY/);
      assert.match(await run('lab.copies.at(-1).text'),/cellBETAONLY/);
      assert.doesNotMatch(await run('lab.copies.at(-1).text'),/ALPHAONLY/);
      const bText=await state(keyB);
      await point('table',false);await point(bookmark);
      const b=await state(keyB);
      const describe=rows=>rows?.map(r=>[r.uid,r.id,r.text])||[];
      console.log('合成表格与文字核对',site,attr,JSON.stringify({a:describe(a),wrong:describe(intruders),
        copied:attempt.copied,b:describe(b)}));
      assert.deepEqual(await state(keyA),a);
      assert.deepEqual(attempt,{controls:0,copied:[],b:[],writes:0,tables:0});
      assert.equal(intruders,undefined);
      assert.deepEqual(bText?.map(r=>r.text),['BETAONLY']);
      assert.deepEqual(b.slice(1),bText);
      assert.deepEqual(b.map(r=>[r.kind||'text',r.id]),[['table','answer-demo-b'],['text','answer-demo-b']]);
      assert.match(b[0].text,/cellBETAONLY/);
      assert.ok(b.every(r=>r.uid));
      assert.equal(new Set([...a,...b].map(r=>r.uid)).size,4);
      assert.deepEqual(await run(`writes.filter(w=>w["${keyA}"]||w["${keyB}"])`),[{[keyB]:bText},{[keyB]:b}]);
      await point('table',false);await point(bookmark);
      assert.deepEqual(await state(keyB),bText);
      assert.deepEqual(await state(keyA),a);
      assert.deepEqual((await state(outline+'demo-b'))?.rows.map(r=>r.text),['提问demo-b']);
    });
    await test(site,'仅提问先到，旧回答有独立 ID 仍不可写入 B',async()=>{
      await run(`thread.replaceChildren(thread.firstElementChild);
        const assistant=thread.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        assistant.dataset.messageId='stable-old';
        const old=thread.querySelector('.passage');old.firstChild.data='AREPLYONLY';
        const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`);
      await settle();
      await run('thread.querySelector(".question").firstChild.data="仅乙提问"');
      await settle();
      await run('route(base+"delayed")');
      await settle();
      const stale=await run(copies);
      await clickNote();
      if(stale) await copy();
      const attempt=await run('JSON.stringify([writes,lab.copies])');
      await run(`assistant.dataset.messageId='fresh-b';
        thread.querySelector(".reply").innerHTML='<p class="passage">BREPLYONLY</p>'`);
      await settle();
      await clickNote();
      await copy();
      assert.doesNotMatch(attempt,/AREPLYONLY/);
      assert.equal(stale,0);
      assert.deepEqual((await state(prefix+'delayed'))?.map(r=>r.text),['BREPLYONLY']);
      assert.match(await run('lab.copies.at(-1).text'),/BREPLYONLY/);
    });
    await test(site,'首页明确属于 other，首答不应覆盖冲突，ID 纠正可恢复',async()=>{
      await run(`route(site==='claude'?'/new':'/');lab.render();
        const pair=thread.firstElementChild;thread.replaceChildren(pair);
        const q=pair.querySelector('.question').closest(RefinedChatGPTMessages.prompt);
        q.dataset.conversationId='other';
        const a=pair.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        const panel=a.parentNode;a.remove();
        const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`);
      await settle();
      await run('route(base+"target")');
      await settle();
      await run('panel.append(a.cloneNode(true))');
      await wait(410);
      const before=await run('writes.filter(w=>w["'+outline+'target"])');
      await run('q.dataset.conversationId="target"');
      await wait(410);
      assert.deepEqual(before,[]);
      assert.equal((await state(outline+'target'))?.rows.length,1);
    });
    for (const back of [false,true]) await test(site,'同表轮流可见 · '+(back?'直接切回原表重选删除':'只删新表，保留首表 UID'),async()=>{
      await run(`const reply=thread.querySelector('.reply'),first=reply.querySelector('table');
        const second=first.cloneNode(true);second.hidden=true;first.after(second);
        const writes=[],original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`);
      await settle();
      await point('table',false);await point(bookmark);
      const source=await run('saved()');
      assert.equal(source.length,1);
      assert.ok(source[0].uid);
      assert.equal(source[0].kind,'table');
      await run('first.hidden=true;second.hidden=false');
      await settle();
      await point('table:not([hidden])',false);
      await settle();
      assert.ok(await run('first.isConnected && second.isConnected && first.hidden && !second.hidden'));
      const pressed=await run('reply.querySelector("[data-figure-kind=table]").ariaPressed');
      if (back) {
        await run('second.hidden=true;first.hidden=false');
        await settle();
        await point('table:not([hidden])',false);
        assert.equal(await run('reply.querySelector("[data-figure-kind=table]").ariaPressed'),'true');
      }
      await point(bookmark);await settle();
      const after=await run('saved()');
      console.log('合成同表 UID',site,back?'切回第一张':'点击第二张',JSON.stringify({first:source[0].uid,pressed,after:after.map(r=>r.uid)}));
      assert.equal(pressed,'false');
      if (back) {
        assert.deepEqual(after,[]);
      } else {
        assert.equal(after.length,2);
        assert.deepEqual(after[1],source[0]);
        assert.ok(after[0].uid && after[0].uid!==source[0].uid);
        assert.equal(after[0].text,source[0].text);
        assert.equal(await run('reply.querySelector("[data-figure-kind=table]").ariaPressed'),'true');
        await point('table:not([hidden])',false);await point(bookmark);
        assert.deepEqual(await run('saved()'),source);
      }
      const history=await run(`writes.filter(w=>w["${prefix}demo-a"]).map(w=>w["${prefix}demo-a"].map(r=>r.uid))`);
      const first=source[0].uid;
      assert.deepEqual(history,back?[[first],[]]:[[first],[after[0].uid,first],[first]]);
    });
    await test(site,'同一回答两张相同表格，卸载第一张后不能删除第一条',async()=>{
      await run(`const reply=thread.querySelector('.reply'), first=reply.querySelector('table');
        const second=first.cloneNode(true);first.after(second);
        const tableState=()=>[...reply.querySelectorAll('[data-figure-kind=table]')].map(n=>n.ariaPressed);
        const writes=[], original=lab.local.set;
        lab.local.set=data=>{writes.push(structuredClone(data));return original(data)}`);
      await settle();
      await point('table',false);await point(bookmark);
      const firstRow=await run('saved()[0]');
      assert.ok(firstRow?.uid);
      assert.deepEqual(await run('tableState()'),['true','false']);
      await run('first.remove()');
      await settle();
      const status=await run('tableState()');
      await point('table',false);await point(bookmark);
      const both=await run('saved()');
      assert.deepEqual({status,count:both.length,old:both[1]?.uid},{status:['false'],count:2,old:firstRow.uid});
      assert.deepEqual(both[1],firstRow);
      assert.notEqual(both[0].uid,firstRow.uid);
      assert.deepEqual(await run('tableState()'),['true']);
      await point('table',false);await point(bookmark);
      assert.deepEqual(await run('saved()'),[firstRow]);
      assert.ok(await run('writes.filter(w=>w["'+prefix+'demo-a"]).every(w=>w["'+prefix+'demo-a"].some(row=>row.uid==="'+firstRow.uid+'"))'));
    });
    async function scrollWindow() {
      await run('main.scrollTop=main.scrollHeight');
      await settle();
      assert.ok(await run('main.scrollTop>0'));
      await wait(360);
      await run(`lab.render();main.scrollTop=0;thread.querySelectorAll('.question').forEach((q,i)=>{
          q.firstChild.data="虚拟提问"+i;
          q.closest(RefinedChatGPTMessages.prompt).dataset.messageId="fresh-q-"+i;
        });
        thread.querySelectorAll('.passage').forEach((p,i)=>{
          p.firstChild.data="滚动后摘记"+i;
          p.closest(RefinedChatGPTMessages.assistant).dataset.messageId="fresh-a-"+i;
        })`);
      await settle();
    }
    await test(site,'同会话非重叠窗口有明确归属与新消息 ID，摘记实际落盘',async()=>{
      await run('main.dataset.conversationId="demo-a"');
      await scrollWindow();
      await clickNote();
      await wait(370);
      assert.deepEqual(await run('saved().map(r=>r.text)'),['滚动后摘记0']);
      assert.equal((await state(outline+'demo-a')).rows.length,6);
    });
    await test(site,'非重叠窗口仅有陌生消息 ID，临时摘记不写旧键，URL 确认后再保存',async()=>{
      await wait(410);
      const old=await state(outline+'demo-a');
      assert.equal(old.rows.length,3);
      await scrollWindow();
      await clickNote();
      assert.equal(await run(mark+'?.size'),1);
      assert.deepEqual(await run('saved()'),[]);
      assert.deepEqual(await state(outline+'demo-a'),old);
      await run('route(base+"window-b")');
      await settle();
      assert.ok(!await run(mark+'?.size'));
      await clickNote();
      assert.deepEqual((await state(prefix+'window-b'))?.map(r=>r.text),['滚动后摘记0']);
      assert.deepEqual(await run('saved()'),[]);
      assert.deepEqual(await state(outline+'demo-a'),old);
    });
    await test(site,'同路径异步复制转换更换消息 ID，不写旧快照，下一次可复制',async()=>{
      await run(`const root=thread.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        root.dataset.messageId='old-copy';
        const math=thread.querySelector('.katex');math.classList.add('katex-display');
        math.removeAttribute('data-tex');math.querySelector('annotation').remove();
        let rasterStarted=false;
        const raster=RefinedChatGPTRaster;
        globalThis.RefinedChatGPTRaster={...raster,async formula(){
          rasterStarted=true;
          await new Promise(done=>setTimeout(done,20));
          root.dataset.messageId='new-copy';
          return null;
        }}`);
      await settle();
      await copy('.feishu');
      await wait(120);
      assert.equal(await run('rasterStarted'),true);
      assert.equal(await run('lab.copies.length'),0);
      await run('thread.querySelector(".passage").firstChild.data="新回答可复制"');
      await copy();
      assert.match(await run('lab.copies[0].text'),/新回答可复制/);
    });
    await test(site,'只替换一个回答片段时不能复制其余旧正文，完整更新后可复制',async()=>{
      await run(`thread.replaceChildren(thread.firstElementChild);
        const reply=thread.querySelector('.reply');
        reply.innerHTML='<p>old opening</p><p>STALEPRIVATEBODY</p>'`);
      await settle();
      await run('route(base+"mixed")');
      await settle();
      await run(`thread.querySelector(".question").firstChild.data="新问题";
        reply.firstChild.firstChild.data="FRESHOPENING"`);
      await settle();
      if(await run(copies)) await copy();
      const attempt=await run('JSON.stringify(lab.copies)');
      await run('reply.lastChild.firstChild.data="FRESHEND"');
      await settle();
      await copy();
      assert.doesNotMatch(attempt,/STALEPRIVATEBODY/);
      assert.match(await run('lab.copies.at(-1).text'),/FRESHOPENING[\s\S]*FRESHEND/);
    });
    if(site==='chatgpt') continue;
    await test(site,'滚动窗口同问跨过保留轮次，不合并、不移植原标记',async()=>{
      await run(`route(base+"slide");lab.render();thread.lastElementChild.remove();
        const old=thread.firstElementChild,other=thread.lastElementChild;
        old.querySelector(".question").firstChild.data="继续";
        other.querySelector(".question").firstChild.data="其他问题"`);
      await settle();
      await clickNote();
      const before=await state(prefix+'slide');
      assert.equal(before.length,1);
      await run(`const next=old.cloneNode(true);next.querySelectorAll('[data-figure-kind],[data-refined-chatgpt-copy]').forEach(n=>n.remove());
        old.remove();thread.append(next)`);
      await settle();
      await wait(380);
      const ui=await outlineControls(send,settle);
      assert.deepEqual(await ui.read('rows.map(r=>r.title)'),['继续','其他问题','继续']);
      assert.deepEqual((await state(outline+'slide')).rows.map(r=>r.text),['继续','其他问题','继续']);
      assert.ok(!await run(mark+'?.size'));
      assert.deepEqual(await state(prefix+'slide'),before);
    });
    await test(site,'单轮整段覆盖为前缀相同的新提问不能污染旧会话',async()=>{
      await run(`route(base+"short");lab.render();thread.replaceChildren(thread.firstElementChild);
        const q=thread.querySelector('.question');q.firstChild.data='继续'`);
      await wait(390);
      const before=await state(outline+'short');
      await run('q.firstChild.data="继续补充"');
      await wait(390);
      await run('route(base+"longer")');
      await wait(390);
      assert.deepEqual(await state(outline+'short'),before);
      assert.deepEqual((await state(outline+'longer'))?.rows.map(r=>r.text),['继续补充']);
    });
  }
}
