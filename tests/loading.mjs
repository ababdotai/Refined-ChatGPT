// 真正的浏览器选区、整页刷新和布局变化，页面、消息、存储和剪贴板均为合成。
import {strict as assert} from 'node:assert';
import {outlineControls} from './outline.mjs';

export async function checkLoading({send,run,settle,wait,test,point,keys,page,action,copies,mark}) {
  const tools=()=>outlineControls(send,settle,'[data-refined-chatgpt-copy]');
  const answer=()=>outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
  const titles='rows.map(r=>r.title)';
  const tick='```';
  const panel=(code,lang='text')=>'<div class="segment-code"><div class="sticky-release">'+
    '<div class="sticky-release-rail"><div class="sticky-release-header"><header class="segment-code-header">'+
    '<div class="segment-code-header-content"><span class="segment-code-lang">Text</span></div></header></div></div></div>'+
    '<div class="syntax-highlighter light segment-code-content"><pre class="language-'+lang+'"><code class="language-'+lang+'">'+
    code+'</code></pre></div></div>';
  for (const mode of ['整条','仅标签','空代码','首字符前','首字符','围栏语言不同']) {
    await test('kimi','吸顶代码栏 · '+mode,async()=>{
      const code=mode==='空代码'?'':'launch(1)';
      const lang=mode==='围栏语言不同'?'js':'text';
      const html='<p>Text</p><p>Keep</p>'+panel(code,lang);
      await run('const root=thread.querySelector(".reply");root.innerHTML='+JSON.stringify(html));
      await settle();
      // 宿主正文原样保留。已有的书签按钮及其锚点由扩展挂载，另比对点击前后的完整 DOM。
      const before=await run('root.innerHTML');
      assert.equal(await run(`(()=>{
        const clone=root.cloneNode(true);
        clone.querySelectorAll('[data-refined-chatgpt-figure]').forEach(el=>el.remove());
        clone.querySelectorAll('[data-refined-figure-anchor]').forEach(el=>el.removeAttribute('data-refined-figure-anchor'));
        return clone.innerHTML;
      })()`),html);
      const tag='root.querySelector(".segment-code-lang")';
      const count=mode==='首字符前'?0:mode==='首字符'?1:null;
      if (mode==='仅标签') {
        assert.equal(await run('getSelection().selectAllChildren('+tag+');getSelection().toString()'),'Text');
      } else if (count!==null) {
        assert.deepEqual(await run(`(()=>{
          const r=new Range(), c=root.querySelector("code");
          r.setStart(root.querySelectorAll("p")[1].firstChild,0);
          r.setEnd(c.firstChild,`+count+`);
          getSelection().removeAllRanges();getSelection().addRange(r);
          return [r.intersectsNode(c),getSelection().toString().replace(/\\s/g,"")];
        })()`),[true,'KeepText'+code.slice(0,count)]);
      }
      await (await tools()).click('.markdown');
      const expected={
        '整条':'Text\n\nKeep\n\n'+tick+'text\nlaunch(1)\n'+tick,
        '仅标签':'Text','空代码':'Text\n\nKeep\n\nText','首字符前':'Keep\n\nText',
        '首字符':'Keep\n\n'+tick+'text\nl\n'+tick,
        '围栏语言不同':'Text\n\nKeep\n\nText\n\n'+tick+'js\nlaunch(1)\n'+tick
      };
      assert.equal(await run('lab.copies[0]?.text.trim()'),expected[mode]);
      assert.equal(await run('root.innerHTML'),before);
    });
  }

  const key=keys('claude')+'demo-a';
  const records='lab.state()["'+key+'"]';
  const highlighted='('+mark+'?.size||0)';
  const jump='CSS.highlights.get("refined-chatgpt-excerpt-jump-green")';
  const reply='lab.thread.querySelector("[data-testid=assistant-message]")';
  const outline='!!document.querySelector("[data-refined-chatgpt-outline]")';
  async function until(expr) {
    for (let i=0;i<90;i++) {
      if (await run(expr)) return;
      await wait(35);
    }
    assert.fail('等待超时 '+expr);
  }
  async function open(phase) {
    const url=page+'?site=claude&variant=single&phase='+phase;
    await send('Page.navigate',{url});
    await until('location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && '+copies+'===1 && '+outline);
    await settle();
  }
  async function staged(phase) {
    await open(phase);
    await run('getSelection().selectAllChildren(document.querySelector(".passage"))');
    await wait(220);
    await point(action);
    await run('getSelection().removeAllRanges()');
    await wait(370);
    const rows=await run(records);
    assert.equal(rows.length,1);
    if (phase==='css-ids') {
      assert.ok(rows[0].uid && rows[0].chapter.anchor);
      assert.equal(rows[0].id,'old-answer');
      assert.equal(rows[0].chapter.id,'old-user');
      assert.equal(rows[0].chapter.reply,undefined);
    } else assert.ok(rows[0].uid && rows[0].chapter.reply);
    assert.equal(await run(highlighted),1);
    const time=await run('sessionStorage.keepForReload="yes";performance.timeOrigin');
    await send('Page.reload',{ignoreCache:true});
    await until('performance.timeOrigin!=='+time+' && document.readyState==="complete" && !!globalThis.lab?.finish && '+
      (phase==='css-whole'?'true':outline));
    await settle();
    if (phase==='css-whole') {
      assert.equal(await run(outline),false);
      assert.equal(await run(highlighted),0);
      return {rows};
    }
    const ui=await outlineControls(send,settle);
    assert.equal(await ui.read('$(".excerpts span").textContent'),'1');
    assert.equal(await run(highlighted),0);
    return {ui,rows};
  }
  // C10 追加评估。耗尽两次 CSSOM 检查，保留原节点和两个原始标题。
  for (const mode of ['同任务回挂','微任务回挂','原位更新 ID']) {
    await test('claude','短暂卸载与身份变更 · '+mode,async()=>{
      const {rows}=await staged('css-ids');
      const changed=mode==='原位更新 ID';
      await wait(2444);
      await run(`(async()=>{
        const pair=lab.thread.firstElementChild, q=pair.querySelector('[data-testid=user-message]');
        const a=pair.querySelector('[data-testid=assistant-message]');
        lab.headings=[...a.querySelectorAll('h2')];
        if (${changed}) {
          q.dataset.messageId='new-user';q.querySelector('.question').firstChild.data='New question';
          a.dataset.messageId='new-answer';a.querySelector('.tail').textContent='Different context.';
        } else {
          pair.remove();
          if (${mode==='微任务回挂'}) await Promise.resolve();
          lab.thread.append(pair);
        }
      })()`);
      await wait(360);
      assert.deepEqual(await run('['+copies+','+highlighted+',lab.headings.every(h=>h.isConnected)]'),[0,0,true]);
      await run('lab.finish()');
      await wait(2300);
      assert.deepEqual(await run('['+copies+','+highlighted+',lab.main.scrollTop]'),[1,changed?0:1,0]);
      assert.deepEqual(await (await answer()).read(titles),['Section A','Section B']);
      assert.deepEqual(await run(records),rows);
      await (await tools()).click('.markdown');
      assert.equal((await run('lab.copies[0].text')).includes('Different context.'),changed);
    });
  }
  for (const mode of ['ready','late-message','late-stream','early-stream','late-role','css-visible']) await test('claude','模拟来源到达 '+mode,async()=>{
    const {rows}=await staged(mode==='css-visible'?'css-answer':'remount');
    const msg={type:'locate-excerpt',key,uid:rows[0].uid};
    const result=await run(`(async()=>{
      const mode=${JSON.stringify(mode)};
      const until=t=>new Promise(r=>setTimeout(r,Math.max(0,t-performance.now())));
      const time=()=>Math.round(performance.now()*10)/10;
      const out={mode,start:time(),flashes:[],inputs:0,accepted:false};
      const input=()=>out.inputs++;
      for(const e of ['wheel','mousemove','pointerdown','keydown']) window.addEventListener(e,input,true);
      const set=CSS.highlights.set;
      CSS.highlights.set=function(name,v) {
        if(name==='refined-chatgpt-excerpt-jump-green')out.flashes.push(time());
        return set.call(this,name,v);
      };
      const request=()=>{
        out.sent=time();
        for (const fn of lab.receivers) fn(${JSON.stringify(msg)},{id:chrome.runtime.id,url:chrome.runtime.getURL("library.html")},v=>{out.accepted=v});
      };
      let done=false;
      function sample(){
        if(done)return;
        if(!out.copy && ${copies}) out.copy=time();
        if(!out.highlight && ${highlighted}) out.highlight=time();
        if(!out.flashText && ${jump}?.size)out.flashText=[...${jump}][0].toString();
        if(!out.copy || !out.highlight || !out.flashText) requestAnimationFrame(sample);
      }
      sample();
      if(mode!=='late-message'){await until(430);request()}
      await until(1157);
      lab.finish();
      const a=lab.thread.querySelector('[data-testid=assistant-message]');
      if(mode.endsWith('stream')) a.dataset.isStreaming='true';
      if(mode==='late-role'){delete a.dataset.testid;a.classList.remove('font-claude-response')}
      out.visible=time();
      out.textVisible=a.querySelector('.passage').checkVisibility({visibilityProperty:true,contentVisibilityAuto:true});
      if(mode==='early-stream') {await until(1510);a.dataset.isStreaming='false';out.release=time()}
      await until(3850);
      out.interim=[${copies},${highlighted},out.flashes.length];
      await until(5580);
      if(mode==='late-message')request();
      if(mode==='late-stream') {a.dataset.isStreaming='false';out.release=time()}
      if(mode==='late-role'){a.dataset.testid='assistant-message';out.release=time()}
      await until(7460);
      done=true;
      out.final=[${copies},${highlighted},${jump}?.size||0];
      out.persistent=[...(${mark}||[])].map(r=>r.toString());
      const r=a.querySelector('.passage').getBoundingClientRect(), box=lab.main.getBoundingClientRect();
      out.inView=r.top>=box.top && r.bottom<=box.bottom;
      return out;
    })()`);
    console.log('SOURCE '+JSON.stringify(result));
    assert.ok(result.accepted && result.textVisible && result.inView);
    assert.equal(result.inputs,0);
    const available=result.release ?? result.visible;
    if (mode!=='css-visible') assert.ok(result.copy-available<500 && result.highlight-available<500,JSON.stringify(result));
    assert.equal(result.flashes.length,1);
    assert.ok(result.flashes[0]-Math.max(result.sent,available)<500 || mode==='css-visible');
    assert.equal(result.flashText,rows[0].text);
    assert.deepEqual(result.persistent,[rows[0].text]);
    assert.deepEqual(result.final,[1,1,0]);
    assert.deepEqual(result.interim,mode==='late-message'?[1,1,0]:mode.startsWith('late-')?[0,0,0]:[1,1,1]);
    assert.deepEqual(await run(records),rows);
  });
  // 同一会话的真实卸载与普通 class 重扫不同。CSSOM 变更不改 DOM 和布局尺寸。
  for (const mode of ['到期后原节点','到期前原节点','到期后克隆','重插换身份','原位换身份','页面恢复']) {
    await test('claude','重挂可见性 · '+mode,async()=>{
      const {rows}=await staged('css-answer');
      const changed=mode.includes('换身份');
      const state=await run(`(async()=>{
        const mode=${JSON.stringify(mode)}, early=mode==='到期前原节点', start=performance.now();
        const until=t=>new Promise(resolve=>setTimeout(resolve,Math.max(0,t-(performance.now()-start))));
        const pair=lab.thread.firstElementChild;
        const counts=()=>[${copies},${highlighted}];
        const box=()=>[${reply}.offsetWidth,${reply}.offsetHeight];
        const at=[];
        await until(early?440:2464);
        const hidden=counts();
        const show=mode==='页面恢复', replace=mode==='原位换身份';
        if (show) dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
        else if (!replace) pair.remove();
        at.push(Math.round(performance.now()-start));
        await until(early?710:2735);
        const removed=!pair.isConnected;
        if (${changed}) {
          const q=pair.querySelector('[data-testid=user-message]'), answer=pair.querySelector('[data-testid=assistant-message]');
          q.dataset.messageId='new-user';
          q.querySelector('.question').firstChild.data='Different question';
          answer.dataset.messageId='new-answer';
          answer.querySelector('.tail').textContent='Different context.';
        }
        if (show) dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
        else if (!replace) lab.thread.append(mode==='到期后克隆'?pair.cloneNode(true):pair);
        at.push(Math.round(performance.now()-start));
        await until(early?1010:3048);
        const before=box(), pending=counts();
        lab.finish();
        at.push(Math.round(performance.now()-start));
        const after=box();
        await until(early?3300:5341);
        const auto=counts(), top=lab.main.scrollTop;
        const still=lab.thread.firstElementChild===pair;
        const text=[...(${mark}||[])].map(r=>r.toString());
        lab.main.scrollTop=210;
        await new Promise(r=>setTimeout(r,360));
        return {hidden,removed,pending,before,after,at,auto,top,still,text,scrolled:counts()};
      })()`);
      console.log('remount',mode,JSON.stringify(state));
      assert.equal(state.removed,!['页面恢复','原位换身份'].includes(mode));
      assert.equal(state.still,mode!=='到期后克隆');
      assert.ok(state.before.every(v=>v>0));
      assert.deepEqual(state.before,state.after);
      assert.deepEqual(state.hidden,[0,0]);
      assert.deepEqual(state.pending,[0,0]);
      assert.equal(state.top,0);
      assert.deepEqual(state.scrolled,[1,changed?0:1]);
      assert.deepEqual(await run(records),rows);
      assert.deepEqual(state.auto,[1,changed?0:1]);
      assert.deepEqual(state.text,changed?[]:[rows[0].text]);
      await (await tools()).click('.markdown');
      const copy=await run('lab.copies[0].text');
      assert.ok(copy.includes(rows[0].text));
      assert.equal(copy.includes('Different context.'),changed);
    });
  }
  for (const mode of ['1203ms','2702ms','用户接管','中途换会话']) {
    await test('claude','迟回链可见性 · '+mode,async()=>{
      const {rows}=await staged('css-answer');
      // 保证点击回链本身不触发滚动。另有可滚动的来源、主动接管及超时用例。
      await run('lab.thread.firstElementChild.style.minHeight="0px"');
      await settle();
      assert.equal(await run('lab.main.scrollHeight===lab.main.clientHeight'),true);
      const msg={type:'locate-excerpt',key,uid:rows[0].uid};
      const accepted=await run(`(()=>{
        const set=CSS.highlights.set;
        lab.flashes=[];
        lab.start=performance.now();
        CSS.highlights.set=function(name,value) {
          if(name==='refined-chatgpt-excerpt-jump-green') lab.flashes.push(Math.round(performance.now()-lab.start));
          return set.call(this,name,value);
        };
        let accepted=false;
        for(const fn of lab.receivers) fn(${JSON.stringify(msg)},{id:chrome.runtime.id,url:chrome.runtime.getURL("library.html")},()=>accepted=true);
        return accepted;
      })()`);
      assert.equal(accepted,true);
      if (mode==='用户接管') await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:500,y:340,deltaY:120,deltaX:0});
      const state=await run(`(async()=>{
        const until=t=>new Promise(resolve=>setTimeout(resolve,Math.max(0,t-(performance.now()-lab.start))));
        const counts=()=>[${copies},${highlighted},${jump}?.size||0];
        const change=${mode==='中途换会话'};
        await until(${mode==='1203ms'?1203:2702});
        const hidden=counts();
        if(change) {
          lab.route.href=lab.route.href.replace('demo-a','demo-b');
          dispatchEvent(new PopStateEvent('popstate'));
          lab.visit('b');
        }
        lab.finish();
        const ready=Math.round(performance.now()-lab.start);
        await until(${mode==='1203ms'?2440:6345});
        const hit=counts(), selected=[...(${jump}||[])].map(r=>r.toString());
        await until(10570);
        const stable=counts(), top=lab.main.scrollTop;
        const text=[...(${mark}||[])].map(r=>r.toString());
        if (!change) {
          lab.thread.firstElementChild.style.minHeight='1750px';
          lab.main.scrollTop=210;
          await new Promise(r=>setTimeout(r,350));
        }
        return {hidden,ready,hit,selected,stable,text,top,flashes:lab.flashes,after:counts()};
      })()`);
      console.log('late link',mode,JSON.stringify(state));
      const cancelled=mode==='用户接管'||mode==='中途换会话';
      assert.deepEqual(state.hidden,[0,0,0]);
      assert.equal(state.top,0);
      assert.deepEqual(await run(records),rows);
      assert.equal(await run('lab.state()["'+keys('claude')+'demo-b"]'),undefined);
      assert.deepEqual(state.selected,cancelled?[]:[rows[0].text]);
      assert.equal(state.flashes.length,cancelled?0:1);
      if (cancelled) {
        assert.equal(state.hit[2],0);
        assert.deepEqual(state.stable.slice(1),[0,0]);
      } else {
        assert.deepEqual(state.hit,[1,1,1]);
        assert.deepEqual(state.stable,[1,1,0]);
        assert.deepEqual(state.text,[rows[0].text]);
        assert.deepEqual(state.after,[1,1,0]);
      }
    });
  }
  for (const phase of ['css-whole','css-answer']) {
    await test('claude','纯 CSSOM 恢复 · '+phase,async()=>{
      const {rows}=await staged(phase);
      const counts='[Number('+outline+'),'+copies+','+highlighted+']';
      const size='['+reply+'.offsetWidth,'+reply+'.offsetHeight]';
      assert.deepEqual(await run(counts),[phase==='css-whole'?0:1,0,0]);
      const before=await run(size);
      assert.ok(before.every(n=>n>0));
      await wait(590);
      assert.deepEqual(await run('lab.finish();'+size),before);
      await wait(2100);
      assert.equal(await run('lab.main.scrollTop'),0);
      const auto=await run(counts);
      const titlesReady=await run('!!document.querySelector("[data-refined-chatgpt-answer-outline]")');
      await run('lab.main.scrollTop=210');
      await wait(380);
      const scrolled=await run(counts);
      console.log('CSSOM',phase,'auto',auto,'after scroll',scrolled);
      assert.deepEqual(auto,[1,1,1]);
      assert.ok(titlesReady);
      assert.deepEqual(scrolled,[1,1,1]);
      assert.equal(await run('[...'+mark+'][0].toString()'),rows[0].text);
      assert.deepEqual(await run(records),rows);
    });
  }
  for (const [order,delay] of [['同时隐藏',0],['首轮未到期',1640],['首轮已到期',2440]]) {
    await test('claude','纯 CSSOM 恢复 · 两轮窗口 · '+order,async()=>{
      await open('css-pair');
      const result='[first,second].map(n=>n.querySelectorAll("[data-refined-chatgpt-copy]").length)';
      await run(`const first=lab.pair(3,"<p>FIRST</p>"),second=lab.pair(1,"<p>SECOND</p>");
        const css=new CSSStyleSheet();
        const rule='.pair:first-child [data-testid=assistant-message]{visibility:hidden}';
        css.replaceSync(rule+'.pair:nth-child(2) [data-testid=assistant-message]{visibility:hidden}');
        document.adoptedStyleSheets=[css];
        lab.thread.replaceChildren(first);
        if (${!delay}) lab.thread.append(second)`);
      await settle();
      assert.equal(await run('first.querySelector("[data-testid=assistant-message]").checkVisibility({visibilityProperty:true})'),false);
      assert.equal(await run(copies),0);
      if (delay) {
        await wait(delay);
        await run('lab.thread.append(second)');
        await settle();
      }
      assert.deepEqual(await run(result),[0,0]);
      await wait(590);
      await run('css.replaceSync(rule)');
      await wait(1200);
      const late=await run(result);
      console.log('CSSOM pair',order,late);
      assert.deepEqual(late,[0,1],'旧轮仍隐藏，新轮独立恢复');
      assert.equal(await run('lab.main.scrollTop'),0);
      assert.equal(await run('first.querySelector("[data-testid=assistant-message]").checkVisibility({visibilityProperty:true})'),false);
    });
  }
  await test('claude','纯 CSSOM 恢复 · 备用检查有限，页面离开后释放',async()=>{
    const {rows}=await staged('css-idle');
    await wait(240);
    const stats='[lab.scans,lab.checks,lab.listening()]';
    const [scans,checks,watching]=await run(stats);
    assert.ok(watching>0);
    await wait(2350);
    const last=await run(stats);
    assert.equal(last[0],scans);
    assert.equal(last[1]-checks,2,'仅在待显示的回答上补两次检查');
    await wait(950);
    assert.deepEqual(await run(stats),last);
    await run('lab.thread.classList.add("rescan")');
    await wait(300);
    const expired=await run(stats);
    assert.ok(expired[0]>last[0]);
    await wait(2260);
    assert.deepEqual(await run(stats),expired,'到期后普通重扫不能重置同一隐藏节点的窗口');
    await run('dispatchEvent(new PageTransitionEvent("pagehide"));lab.finish()');
    await wait(280);
    const disposed=await run(stats);
    console.log('CSSOM checks before/after/expired/disposed',[scans,checks,watching],last,expired,disposed);
    assert.deepEqual(disposed,[expired[0],expired[1],0]);
    await run('dispatchEvent(new PageTransitionEvent("pageshow"))');
    await until(copies+'===1 && '+highlighted+'===1');
    assert.deepEqual(await run(records),rows);
  });
  for (const phase of ['stream','busy','layout','headings','remount','scroll','attribute','hidden','class']) {
    await test('claude','异步重载 · '+phase,async()=>{
      const {rows}=await staged(phase);
      if (phase!=='headings') assert.equal(await run(copies),0);
      if (phase==='scroll') {
        await wait(240);
        const count=await run('lab.scans');
        await run('for(let i=0;i<20;i++) lab.main.dispatchEvent(new Event("scrollend"))');
        await wait(250);
        assert.equal(await run('lab.scans'),count,'等待可见时没有持续整栏扫描');
      }
      await run('lab.finish()');
      await settle();
      await wait(280);
      assert.equal(await run('lab.main.scrollTop'),phase==='scroll'?22:0);
      const state=await run('['+copies+','+highlighted+']');
      assert.deepEqual(state,[1,1],'无需点击或滚动就恢复复制和常驻高亮');
      if (['headings','scroll','attribute','hidden','class'].includes(phase))
        assert.deepEqual(await (await answer()).read(titles),['Section A','Section B']);
      assert.equal(await run('[...'+mark+'][0].toString()'),rows[0].text);
      await (await tools()).click('.markdown');
      assert.ok((await run('lab.copies[0].text')).includes(rows[0].text));
      await run('const content=lab.thread.querySelector(".standard-markdown");content.innerHTML=content.innerHTML');
      await settle();
      assert.deepEqual(await run('['+copies+','+highlighted+']'),[1,1]);
      assert.deepEqual(await run(records),rows);
      if (phase==='scroll') {
        await wait(250);
        assert.equal(await run('lab.listening()'),0);
        const count=await run('lab.scans');
        await wait(300);
        assert.equal(await run('lab.scans'),count,'已恢复后没有自触发扫描');
      }
    });
  }
  await test('claude','异步重载 · 忙碌操作条与真实生成状态分别处理',async()=>{
    await open('actions');
    await run(`const a=`+reply+`, row=a.closest("article");a.querySelector('[data-testid=message-actions]').ariaBusy="true";
      a.querySelector('.reply').insertAdjacentHTML('afterbegin','<h2>Section A</h2><h2>Section B</h2>')`);
    await settle();
    assert.equal(await run(copies),1);
    const ui=await answer();
    assert.equal(await ui.read('$("nav").ariaBusy'),'false');
    assert.deepEqual(await ui.read(titles),['Section A','Section B']);
    for (const expr of ['a.dataset.isStreaming','row.dataset.perfRowStreaming','a.ariaBusy']) {
      await run(expr+'="true"');
      await settle();
      assert.equal(await run(copies),0);
      assert.equal(await ui.read('$("nav").ariaBusy'),'true');
      await run(expr+'="false"');
      await settle();
      assert.equal(await run(copies),1);
      assert.equal(await ui.read('$("nav").ariaBusy'),'false');
    }
  });
  await test('claude','异步重载 · 初扫空壳、分批到达的标题、完成态与可点击复制',async()=>{
    await open('late');
    await run(`const a=${reply}, block=a.querySelector('.reply');
      a.dataset.isStreaming="true";block.style.minHeight="80px";block.replaceChildren()`);
    await settle();
    const ui=await answer();
    assert.equal(await run(copies),0);
    assert.equal(await ui.read('$("nav").ariaBusy'),'true');
    assert.deepEqual(await ui.read(titles),[]);
    await run('block.innerHTML="<h2>Section A</h2><p>First</p>"');
    await settle();
    assert.deepEqual(await ui.read(titles),['Section A']);
    await run(`block.insertAdjacentHTML('beforeend','<h2>Section B</h2><p>Last</p>');
      a.querySelector('[data-testid=message-actions]').innerHTML='<button aria-busy="true">CONTROL_NOISE</button>';
      a.dataset.isStreaming='false'`);
    await settle();
    assert.equal(await ui.read('$("nav").ariaBusy'),'false');
    assert.deepEqual(await ui.read(titles),['Section A','Section B']);
    assert.equal(await run(copies),1);
    await (await tools()).click('.markdown');
    assert.equal(await run('lab.copies[0].text.trim()'),'## Section A\n\nFirst\n\n## Section B\n\nLast');
    await ui.click('li:nth-child(2) button');
    await until('lab.main.scrollTop>0');
    assert.ok(await run('block.querySelectorAll("h2")[1].getBoundingClientRect().top<240'));
  });

  const note='this.querySelector("nav > div[role=status]:not(.empty):not([hidden])")?.textContent||""';
  for (const mode of ['640ms 挂载','2470ms 挂载','用户接管','切换会话','同文复用','超时后挂载',
    '纯 CSSOM 恢复前用户接管','纯 CSSOM 恢复前切页']) await test('claude','来源定位 · '+mode,async()=>{
    const timely=mode.endsWith('ms 挂载');
    const css=mode.startsWith('纯 CSSOM');
    const {ui,rows}=await staged(css?'css-answer':mode==='同文复用'?'reuse':'delayed');
    await run('lab.main.scrollTop=lab.main.scrollHeight');
    await settle();
    const msg={type:'locate-excerpt',key,uid:rows[0].uid};
    const accepted=await run(`(()=>{
      let accepted=false;
      for(const fn of lab.receivers) fn(`+JSON.stringify(msg)+`,{id:chrome.runtime.id,url:chrome.runtime.getURL("library.html")},()=>accepted=true);
      return accepted;
    })()`);
    assert.ok(accepted);
    if (css) {
      const takeover=mode.endsWith('接管');
      if (takeover) {
        await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:500,y:340,deltaY:120,deltaX:0});
      } else {
        await wait(2300); // A 已耗尽两次检查，B 仍复用同一回答节点。
        await run(`const a=${reply},q=lab.thread.querySelector('[data-testid=user-message]');
          lab.route.href=lab.route.href.replace("demo-a","demo-b");
          a.dataset.conversationId=q.dataset.conversationId="demo-b";
          a.dataset.messageId='b-message';
          q.querySelector(".question").firstChild.data="B · Other question";
          a.querySelector(".tail").textContent="South.";
          dispatchEvent(new PopStateEvent("popstate"))`);
      }
      await settle();
      await run('lab.main.scrollTop=lab.main.scrollHeight');
      await wait(590);
      await run('lab.finish()');
      await wait(2100);
      assert.ok(await run('lab.main.scrollTop>700'));
      assert.equal(await run(jump+'?.size||0'),0);
      assert.deepEqual(await run('['+copies+','+highlighted+']'),[1,takeover?1:0]);
      assert.deepEqual(await run(records),rows);
      assert.equal(await run('lab.state()["'+keys('claude')+'demo-b"]'),undefined);
      return;
    }
    if (mode==='同文复用') {
      await wait(640);
      const b='lab.state()["'+keys('claude')+'demo-b"]';
      await run(`const q=lab.thread.querySelector('[data-testid=user-message]'), a=${reply};
        q.dataset.conversationId=a.dataset.conversationId='demo-a';
        lab.route.href=lab.route.href.replace('demo-a','demo-b');
        dispatchEvent(new PopStateEvent('popstate'))`);
      await settle();
      assert.equal(await run('lab.listening()'),0);
      await run('lab.finish();lab.main.scrollTop=lab.main.scrollHeight');
      await settle();
      assert.deepEqual(await run('['+copies+','+highlighted+']'),[0,0],'A 旧节点重现时拒绝绑定');
      await run(`q.dataset.conversationId=a.dataset.conversationId='demo-b';
        q.querySelector('.question').firstChild.data='B · Other question';
        a.querySelector('.tail').textContent='South.';
        a.dataset.messageId='answer-b'`);
      await settle();
      await wait(720);
      assert.deepEqual(await run('['+copies+','+highlighted+']'),[1,0]);
      assert.equal(await run(jump+'?.size||0'),0);
      assert.ok(await run('lab.main.scrollTop>700'));
      assert.equal(await run(b),undefined);
      await run('lab.main.scrollTop=0;getSelection().selectAllChildren(a.querySelector(".passage"))');
      await wait(240);
      await point(action);
      await settle();
      const other=await run(b);
      assert.equal(other.length,1);
      assert.equal(other[0].id,'answer-b');
      assert.equal(other[0].text,rows[0].text);
      assert.ok(other[0].uid && other[0].uid!==rows[0].uid);
      assert.deepEqual(await run(records),rows);
      return;
    }
    if (mode==='用户接管') {
      await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:500,y:340,deltaY:120,deltaX:0});
      await settle();
    } else if (mode==='切换会话') {
      await run('lab.visit("b");lab.finish()');
      await settle();
    }
    if (mode==='超时后挂载') {
      for(let i=0;i<110 && !/滚动/.test(await ui.read(note));i++) await wait(100);
      assert.match(await ui.read(note),/滚动/);
      await run('lab.main.scrollTop=lab.main.scrollHeight');
    } else await wait(timely?parseInt(mode,10):480);
    if (mode==='切换会话') {
      assert.equal(await run(highlighted),0);
      assert.equal(await run(jump+'?.size||0'),0);
      assert.deepEqual(await run(records),rows);
      return;
    }
    if (mode==='用户接管') await run('lab.main.scrollTop=lab.main.scrollHeight');
    if (timely) assert.doesNotMatch(await ui.read(note),/未加载或已变更|暂未定位/);
    await run('lab.finish()');
    await settle();
    if (timely) {
      await until(jump+'?.size===1');
      assert.equal(await run('[...'+jump+'][0].toString()'),rows[0].text);
      assert.ok(await run('lab.main.scrollTop<200'));
    } else {
      await wait(380);
      assert.ok(await run('lab.main.scrollTop>700'));
      assert.equal(await run(jump+'?.size||0'),0);
    }
    await wait(800);
    assert.equal(await run(highlighted),1);
    assert.equal(await ui.read(note),'');
    assert.deepEqual(await run(records),rows);
  });
  await test('claude','异步重载 · 隐藏辅助面板不参与收集或恢复',async()=>{
    const {rows}=await staged('remount');
    await run(`const panel=document.createElement('aside');
      panel.hidden=true;
      panel.append(lab.pair(2,'<h2>HIDDEN</h2><p class="passage">A blue kite crosses a lake.</p>'));
      panel.querySelector('.question').firstChild.data="PANEL_ONLY";
      lab.thread.prepend(panel)`);
    await settle();
    await run('panel.hidden=false');
    await wait(360);
    assert.deepEqual(await run('['+copies+','+highlighted+']'),[0,0]);
    assert.equal(await run('JSON.stringify(lab.state()).includes("PANEL_ONLY")'),false);
    await run('panel.hidden=true;lab.finish()');
    await settle();
    await until(highlighted+'===1');
    assert.deepEqual(await run('['+copies+',panel.querySelectorAll("[data-refined-chatgpt-copy]").length]'),[1,0]);
    assert.equal(await run('panel.contains([...'+mark+'][0].startContainer)'),false);
    assert.deepEqual(await run(records),rows);
  });
}
