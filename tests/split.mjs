import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync} from 'node:fs';
import {outlineControls} from './outline.mjs';

// 主聊天和侧边聊天可能共用同一个 main，各自有完整的轮次标记和滚动区。
export async function checkSplit(send,evaluate,language,manifest) {
  const url = new URL('./answer-outline.html',import.meta.url).href;
  await send('Page.navigate',{url});
  for (let i=0;i<100;i++) {
    if (await evaluate('location.href === '+JSON.stringify(url)+' && document.readyState === "complete"')) break;
    await new Promise(r=>setTimeout(r,20));
  }
  const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
  const run = async code => {await evaluate(code);await settle();};
  const resize = async (width,height=820,deviceScaleFactor=1) => {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false});
    await settle();
  };
  const shot = async name => {
    if (!process.env.SPLIT_PREVIEW) return;
    const {data} = await send('Page.captureScreenshot');
    writeFileSync(process.env.SPLIT_PREVIEW+'-'+name+'.png',Buffer.from(data,'base64'));
  };
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await resize(1540);
  await language('zh-CN');
  await evaluate(`
    const route=new URL('https://chatgpt.com/c/split-test'), store={}, listeners=new Set();
    const css=document.createElement('link');
    css.rel='stylesheet';
    css.href='../extension/excerpts.css';
    document.head.append(css);
    const copied=[];
    Object.defineProperty(navigator,'clipboard',{value:Object.freeze({async writeText(text){copied.push(text)}})});
    // 使用本地扩展图标，话题键仅用于测试存储。
    globalThis.chrome ??= {};
    const messagesToWorker=[],receivers=new Set();
    Object.defineProperty(chrome,'runtime',{value:{
      id:'test',getURL:path=>new URL('../extension/'+path,location.href).href,
      async sendMessage(message){messagesToWorker.push(message);return true},
      onMessage:{addListener(fn){receivers.add(fn)},removeListener(fn){receivers.delete(fn)}}
    }});
    Object.defineProperty(chrome,'storage',{value:{
      local:{async get(k){return {[k]:store[k]}},async set(data){
        Object.assign(store,data);
        const changes=Object.fromEntries(Object.entries(data).map(([k,newValue])=>[k,{newValue}]));
        for (const fn of listeners) fn(changes,'local');
      }},
      onChanged:{addListener(fn){listeners.add(fn)},removeListener(fn){listeners.delete(fn)}}
    }});
    const shell=document.querySelector('main'), thread=document.createElement('div');
    document.head.appendChild(document.createElement('style')).textContent=
      'main{display:flex;margin-left:52px;padding:0;overflow:hidden;border-left:1px solid #8883}'+
      'main>div{padding:0 28px 56px;min-width:0;overflow:auto;flex:1}'+
      '#side{border-left:1px solid #8884;flex:none;width:44%}';
    thread.append(...shell.children);
    thread.dataset.appShellMainPane='';
    thread.dataset.mcpAppScrollHost='true';
    thread.className='thread-scroll-container';
    shell.append(thread);
    const last=thread.lastElementChild.lastElementChild;
    last.insertAdjacentHTML('afterbegin','<h2>复测结果</h2>');
    last.prepend(thread.querySelector('table').cloneNode(true));
    const side=document.createElement('div');
    side.id='side';
    side.dataset.mcpAppScrollHost='true';
    side.innerHTML='<article data-virtualized-turn data-turn-key="first"><div class="user" data-chatgpt-user-message>侧边提问</div>'+
      '<div data-turn-response="answer" data-message-author-role="assistant"><h2>侧边回答</h2>'+
      '<p>先查看浏览器的网络记录，比较缓存命中情况。</p><h3>缓存策略</h3>'+
      '<p style="height:1200px">两次请求的响应头有什么不同？</p></div></article>';
    shell.append(side);
    const rect=e=>e.getBoundingClientRect();
    const inside=e=>rect(e).width>0 && rect(e).left>=rect(thread).left &&
      rect(e).right<=rect(thread).left+thread.clientWidth+.5;
  `);
  for (const file of manifest.content_scripts[0].js) {
    const code=readFileSync(new URL('../extension/'+file,import.meta.url),'utf8');
    await evaluate('((location)=>{'+code+'\n})(route)');
  }
  await settle();
  const host='[data-refined-chatgpt-answer-outline]';
  const left=await outlineControls(send,settle,host);
  const right=await outlineControls(send,settle);
  const labels=()=>left.read('rows.map(row=>row.title)');
  const progress=()=>right.read('$(".progress").textContent');
  await run('thread.scrollTop=thread.scrollHeight');
  await shot('bottom');
  assert.ok(await evaluate(`[...thread.querySelectorAll('table')].every(table=>{
    const button=table.nextElementSibling;
    return button?.matches('[data-figure-kind=table]') &&
      Math.abs(rect(button).top-rect(table).top)<1 && Math.abs(rect(button).right-rect(table).right)<1;
  }) && document.documentElement.scrollHeight<=innerHeight`),'无工具栏时多个书签各自对齐原表，不撑出外层滚动条');
  assert.deepEqual(await labels(),['复测结果']);
  assert.equal(await progress(),'3/3');
  await run('window.dispatchEvent(new Event("pagehide"))');
  assert.deepEqual(await evaluate('store["outline:v1:split-test"].rows.map(r=>r.text)'),
    await evaluate('[...thread.querySelectorAll(".user")].map(n=>n.textContent)'));
  const fits=async () => {
    assert.ok(await right.read('inside($(".dock")) && ($("nav").hidden || inside($("nav")))'));
    assert.ok(await left.read('inside($("nav").hidden ? $(".open") : $("nav"))'));
  };
  await fits();
  assert.ok(await left.read('$("nav").hidden && rect($(".open")).right<=rect(last).left'));
  assert.ok(await right.read('rect($(".open")).left>=rect(last).right && inside($(".prev")) && inside($(".next"))'));
  assert.equal(await evaluate('side.querySelectorAll("[data-refined-chatgpt-copy]").length'),1);
  await run(`
    const previous=thread.scrollTop;
    side.scrollTop=245;
    side.insertAdjacentHTML('beforeend','<article data-talvt-turn-state="streaming"><div data-turn="user">侧边追问</div>'+
      '<div data-turn="assistant"><h2>新生成的标题</h2></div></article>');
  `);
  assert.deepEqual(await labels(),['复测结果']);
  assert.equal(await progress(),'3/3');
  assert.equal(await evaluate('thread.scrollTop===previous'),true);
  await run('const endTitle=last.querySelector("h2");endTitle.remove()');
  assert.equal(await evaluate('document.querySelectorAll("'+host+'").length'),0);
  await run('last.append(endTitle)');
  await right.move('.open');
  await fits();
  assert.deepEqual(await right.read('rows.map(row=>row.title)'),await evaluate('[...thread.querySelectorAll(".user")].map(n=>n.textContent)'));
  await right.click('.item');
  assert.equal(await progress(),'1/3');
  assert.equal((await labels())[0],'网页加载性能排查指南');
  await left.click('.open');
  await left.click('li:nth-child(4) button');
  assert.ok(Math.abs(await evaluate('rect(thread.querySelectorAll("h3")[1]).top-rect(thread).top')-88)<2);
  assert.equal(await evaluate('side.scrollTop'),245);
  console.log('PASS 主栏末屏排除侧聊提问、同键轮次和流式标题，主栏无标题时隐藏，缓存、双向滚动与点击跳转独立');

  await right.move('.open');
  await right.click('.pin');
  await right.dragEdge(-248);
  const width=()=>right.read('$("nav").offsetWidth');
  const chosen=await width();
  assert.equal(chosen,540);
  for (const size of [460,320,275,510,1020]) {
    await run('side.style.width=(shell.clientWidth-'+size+')+"px"');
    await fits();
    assert.ok(await right.read('$(".pin").ariaPressed==="true" && $("nav").scrollWidth<=$("nav").clientWidth'));
    assert.equal(await evaluate('store.outlineWidth'),chosen);
    if (size<540) assert.ok(await width()<size);
  }
  assert.equal(await width(),chosen);
  await right.click('.close');
  await run('side.style.width=""');
  await resize(1080,680,2);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});
  await run('document.documentElement.classList.add("dark")');
  await language('en-US');
  await right.move('.open');
  await fits();
  assert.ok(await right.read('$("nav").scrollWidth<=$("nav").clientWidth'));
  await right.click('.close');
  await left.click('.collapse');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await run('document.documentElement.classList.remove("dark")');
  await language('zh-CN');
  await resize(1540);
  await run('side.remove()');
  assert.ok(await right.read('rect($(".dock")).right>innerWidth-50'));
  assert.ok(await left.read('$("nav").hidden'));
  await left.click('.open');
  assert.ok(await left.read('!$("nav").classList.contains("popup") && rect($("nav")).right<rect(last).left'));
  await run('shell.append(side)');
  await fits();
  assert.ok(await left.read('$("nav").classList.contains("popup") && !$("nav").hidden'));
  assert.equal(await evaluate('document.querySelectorAll("[data-refined-chatgpt-outline]").length'),1);
  assert.equal(await evaluate('document.querySelectorAll("'+host+'").length'),1);
  console.log('PASS 分隔线调宽、窄栏浮层、双倍像素密度、中英文切换与关闭重开均限制在主栏，保留宽度和手动开合状态');

  await left.click('.collapse');
  await run(`
    side.style.width='310px';
    side.scrollTop=side.scrollHeight;
    thread.scrollTop=thread.scrollHeight;
  `);
  const copy=await outlineControls(send,settle,'#side [data-refined-chatgpt-copy]');
  await shot('thin');
  assert.ok(await evaluate('side.scrollWidth<=side.clientWidth'),'侧栏复制按钮不能导致横向滚动');
  await copy.click('.options');
  assert.ok(await copy.read('rect($(".menu")).left>=rect(side).left && rect($(".menu")).right<=rect(side).left+side.clientWidth'));
  await copy.click('.options');
  await copy.click('.markdown');
  assert.ok(await evaluate('copied.length===1 && copied[0].includes("缓存策略") && !copied[0].includes("复测结果")'));
  await run(`
    side.style.width=(shell.clientWidth-320)+'px';
    last.querySelector('p').style.textAlign='right';
    thread.scrollTop=thread.scrollHeight;
    const selectEnd=p=>{
      const sel=getSelection(),range=new Range();
      range.setStart(p.firstChild,p.firstChild.length-3);
      range.setEnd(p.firstChild,p.firstChild.length);
      sel.removeAllRanges();sel.addRange(range);
    };
    selectEnd(last.querySelector('p'));
  `);
  const waitMenu=()=>new Promise(r=>setTimeout(r,200));
  await waitMenu();
  const action='[data-refined-chatgpt-excerpt]', palette='[data-refined-chatgpt-palette]';
  const pos=await evaluate('(()=>{const b=rect(document.querySelector("'+action+'"));return {x:b.left+b.width/2,y:b.top+b.height/2}})()');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos});
  await waitMenu();
  await shot('palette');
  assert.ok(await evaluate('inside(document.querySelector("'+action+'")) && inside(document.querySelector("'+palette+'"))'));
  await run('side.scrollTop=0; selectEnd(side.querySelector("p"))');
  await waitMenu();
  assert.equal(await evaluate('document.querySelector("'+action+'")===null'),true);
  console.log('PASS 窄侧栏可打开本栏的复制菜单并单独复制，主栏选区及样式面板不过界，侧栏不会误写主话题摘记');

  await run(`
    getSelection().removeAllRanges();
    side.style.width='44%';
    thread.style.display='none';
  `);
  assert.ok(await evaluate('![...document.querySelectorAll("[data-refined-chatgpt-answer-outline],[data-refined-chatgpt-outline]")].some(e=>e.offsetWidth)'));
  await run('thread.style.display=""; thread.scrollTop=thread.scrollHeight');
  await fits();
  // 旧版页没有 shell 标记。两条普通滚动区在同一 main 中，面板重排不改变节点身份。
  await run(`
    thread.removeAttribute('data-app-shell-main-pane');
    thread.removeAttribute('data-mcp-app-scroll-host');
    thread.className='';
    side.removeAttribute('data-mcp-app-scroll-host');
    shell.append(side);
    thread.scrollTop=thread.scrollHeight;
  `);
  assert.deepEqual(await labels(),['复测结果']);
  assert.equal(await progress(),'3/3');
  await fits();
  await run(`
    const wrapper=document.createElement('aside');
    wrapper.style.cssText='width:44%;display:flex;overflow:hidden';
    wrapper.append(side);shell.prepend(wrapper);side.style.width='100%';
    side.style.overflowY='auto';
    thread.replaceChildren(thread.lastElementChild);
  `);
  await fits();
  assert.deepEqual(await labels(),['复测结果']);
  assert.equal(await progress(),'3/3');
  console.log('PASS 主栏隐藏与恢复、旧版无标记的双滚动区、侧栏先挂载、主栏内容不足一屏');
  await run(`
    shell.before(wrapper);
    wrapper.style.cssText='position:fixed;right:0;top:56px;bottom:0;width:44%;display:flex';
    shell.style.cssText='height:auto;overflow:visible;margin-right:44%;display:block';
    thread.style.cssText='overflow:visible;min-height:1200px';
    window.scrollTo(0,0);
  `);
  await fits();
  await run('shell.style.marginRight=wrapper.style.width="52%"');
  await fits();
  assert.ok(await right.read('rect($(".dock")).right>rect(shell).right-40'));
  console.log('PASS 整页滚动与固定侧栏共存时跟随主栏宽度，分隔线移动不依赖窗口缩放');
  // 侧聊的原生按钮组和滚动区是同一面板内的两条分支。先有回答，按钮组可晚到。
  await resize(1480,820);
  await run(`
    window.scrollTo(0,0);
    shell.style.cssText='';
    thread.dataset.appShellMainPane='';
    thread.dataset.mcpAppScrollHost='true';
    thread.style.cssText='overflow:auto;padding-inline:72px';
    shell.append(wrapper);
    wrapper.dataset.appShellFocusArea='right-panel';
    wrapper.style.cssText='width:43%;position:relative;overflow:hidden';
    const pane=document.createElement('div'), chat=document.createElement('div');
    const mainListeners=listeners.size, sideId='11111111-2222-4333-a444-555555555555';
    pane.dataset.tabId='sidechat:work:local-chatgpt:'+sideId;
    pane.dataset.appShellPaneContentViewport='';
    pane.style.cssText='position:relative;overflow:hidden;height:100%';
    chat.dataset.workSideChat='true';
    chat.style.height='100%';
    wrapper.append(pane);
    pane.append(chat);
    chat.append(side);
    side.dataset.mcpAppScrollHost='true';
    side.style.cssText='width:100%;height:100%;overflow:auto;padding:54px 28px;scrollbar-width:none';
    const assistant=side.querySelector('[data-turn-response]');
    assistant.innerHTML='<h2>如何验证缓存是否生效</h2>'+
      '<p>先记录首次加载的请求，再用相同的网络条件访问一次。</p>'+
      '<h3>1. 查看请求头</h3><p>在开发者工具的网络面板中选择要检查的资源。</p>'+
      '<h3>2. 检查响应状态</h3><p>比较两次请求的状态码与实际传输量。</p>'+
      '<h4>命中本地缓存</h4><p>查看资源是否直接来自内存或磁盘。</p>'+
      '<h4>向服务器验证</h4><p>检查服务器是否返回 304。</p>'+
      '<h3>3. 对比加载耗时</h3><p style="height:920px">记录第二次访问节省的时间。</p>';
    side.scrollTop=thread.scrollTop=0;
    const actions=document.createElement('div');
    actions.dataset.threadFloatingChatActions='';
    actions.style.cssText='pointer-events:none;position:absolute;display:flex;top:8px;right:8px;z-index:30';
    document.head.appendChild(document.createElement('style')).textContent=
      '[data-control-group]{position:relative;isolation:isolate;pointer-events:auto;display:flex;align-items:center;gap:8px;padding:2px;border-radius:99px;background:white;color:#0d0d0d;box-shadow:0 0 0 1px #0001,0 4px 16px #0001}'+
      '[data-control-group]>button{display:flex;align-items:center;justify-content:center;border:0;width:36px;height:36px;background:none;color:inherit}'+
      'html.dark [data-control-group]{background:#292929;color:white}';
    actions.innerHTML='<div data-control-group data-menu-overlay-surface>'+
      '<button aria-label="聊天操作"><svg width="20" height="20" fill="currentColor"><circle cx="4" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="16" cy="10" r="1.5"/></svg></button>'+
      '<button data-thread-summary-panel-toggle aria-label="摘要"><svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="5" cy="6" r="2.3"/><circle cx="5" cy="14" r="2.3"/><path d="M10 6h8m-8 8h8"/></svg></button></div>';
    const nativeButtons=[...actions.querySelectorAll('button')];
    const sideHost='[data-refined-chatgpt-side-answer-outline]';
    const midY=el=>rect(el).top+rect(el).height/2;
  `);
  const sideSelector='[data-refined-chatgpt-side-answer-outline]';
  const dockSelector='[data-refined-chatgpt-side-outline]';
  const dock=await outlineControls(send,settle,dockSelector);
  const atTurn=()=>dock.read('[$(".progress").textContent,$(".prev").disabled,$(".next").disabled]');
  const sideOutline=await outlineControls(send,settle,sideSelector);
  const aligned=async (native=true)=>{
    const mainTop=await left.read('midY($(".open"))');
    const sideTop=native ? await evaluate('midY(pane.querySelector("[data-control-group] button"))') : await sideOutline.read('midY($(".open"))');
    const mainDock=await right.read('midY($(".dock"))');
    const sideDock=await dock.read('midY($(".dock"))');
    assert.ok(mainTop>0 && Math.abs(mainTop-sideTop)<.5,'顶部按钮未对齐 '+[mainTop,sideTop]);
    assert.ok(mainDock>0 && Math.abs(mainDock-sideDock)<.5,'跳转栏未对齐 '+[mainDock,sideDock]);
  };
  const sideTitles=()=>sideOutline.read('rows.map(row=>row.title)');
  const primary=await evaluate('[thread.scrollTop,document.scrollingElement.scrollTop]');
  const mainLabels=await labels(), initialProgress=await progress();
  assert.deepEqual(await sideTitles(),await evaluate('[...assistant.querySelectorAll("h2,h3,h4")].map(el=>el.textContent)'));
  assert.ok(await sideOutline.read('$("nav").hidden && rect($(".open")).left>rect(side).left'));
  await aligned(false);
  // 同一批更新先改写注释，再插入表格。两栏都应立即挂载摘记按钮。
  await run(`
    const streamedBlocks=[last,assistant].map(reply=>{
      const block=document.createElement('div');
      block.append(document.createComment('pending'));
      reply.append(block);
      return block;
    });
  `);
  await run(`
    for (const block of streamedBlocks) {
      block.firstChild.data='ready';
      block.insertAdjacentHTML('beforeend','<table><tr><td>完成</td></tr></table>');
    }
  `);
  assert.deepEqual(await evaluate('streamedBlocks.map(block=>block.querySelectorAll("[data-figure-kind=table]").length)'),[1,1]);
  await run('streamedBlocks.forEach(block=>block.remove())');
  console.log('PASS 主栏与侧聊的注释变化不打断同批表格的摘记按钮挂载');
  await run(`
    pane.append(actions);
    const originalButtons=()=>nativeButtons.map(button=>[button.outerHTML,rect(button).toJSON()]);
    const beforeMount=originalButtons();
  `);
  assert.deepEqual(await evaluate('originalButtons()'),await evaluate('beforeMount'),'接入目录时原生按钮位置、尺寸及属性不变');
  assert.ok(await evaluate('actions.querySelector("[data-control-group]").firstElementChild===document.querySelector(sideHost)'));
  assert.ok(await sideOutline.read('rect($(".open")).height===36 && rect($(".open")).top===rect(nativeButtons[0]).top'));
  assert.ok(await left.read('rect($(".open")).height===40 && rect($(".open svg")).width===20'));
  await aligned();
  await run('actions.firstElementChild.style.paddingTop="6px";wrapper.style.paddingTop="16px"');
  await resize(2070,1117,1.25);
  await aligned();
  assert.ok(await right.read('Math.abs(midY($(".dock")) - innerHeight * .48) < .5'),'保留主对话原有的跳转位置');
  assert.ok(await sideOutline.read('midY($(".open"))===midY(nativeButtons[0])'));
  const centers='[".prev",".open",".next"].map(s=>midY($(s)))';
  assert.deepEqual(await right.read(centers),await dock.read(centers));
  await shot('aligned');
  await run('actions.firstElementChild.style.paddingTop="";wrapper.style.paddingTop=""');
  await resize(1480,820);
  await shot('native');
  assert.deepEqual(await atTurn(),['1/2',true,false]);
  await dock.click('.next');
  assert.deepEqual(await atTurn(),['2/2',false,true]);
  assert.deepEqual(await sideTitles(),['新生成的标题']);
  await dock.click('.prev');
  assert.deepEqual(await atTurn(),['1/2',true,false]);
  await dock.move('.open');
  assert.deepEqual(await dock.read('rows.map(row=>row.title)'),['侧边提问','侧边追问']);
  assert.ok(await dock.read('!$("nav").hidden && rect($("nav")).left>=rect(side).left && $("nav").ariaLabel==="侧聊目录"'));
  await shot('side-prompts');
  await dock.click('.item:nth-child(2)');
  assert.ok(await evaluate('side.scrollTop>0'));
  assert.deepEqual(await atTurn(),['2/2',false,true]);
  await dock.move(null);
  await run('side.scrollTop=0;window.dispatchEvent(new Event("pagehide"))');
  assert.deepEqual(await evaluate('store["outline:v1:side:"+sideId].rows.map(r=>r.text)'),['侧边提问','侧边追问']);
  assert.equal(await evaluate('store["outline:v1:split-test"].rows.length'),3);
  assert.deepEqual(await evaluate('[thread.scrollTop,document.scrollingElement.scrollTop]'),primary);
  assert.equal(await progress(),initialProgress);
  console.log('PASS 侧聊上一问、下一问、悬停目录、点击跳转及本地缓存独立，回答目录随轮次切换');
  await sideOutline.click('.open');
  const sideFits=()=>sideOutline.read('!$("nav").hidden && rect($("nav")).left>=rect(side).left && rect($("nav")).right<=rect(document.querySelector("[data-refined-chatgpt-side-outline]")).left && rect($("nav")).top>rect(pane.querySelector("[data-thread-floating-chat-actions]")).bottom && rect($("nav")).bottom<rect(side).bottom');
  assert.ok(await sideFits());
  await shot('side-open');
  await sideOutline.click('li:nth-child(5) button');
  assert.ok(Math.abs(await evaluate('rect(assistant.querySelectorAll("h4")[1]).top-rect(side).top')-88)<2);
  assert.equal(await sideOutline.read('$(".item[aria-current]").title'),'向服务器验证');
  assert.deepEqual(await evaluate('[thread.scrollTop,document.scrollingElement.scrollTop]'),primary);
  assert.deepEqual(await labels(),mainLabels);
  assert.equal(await progress(),initialProgress);
  assert.ok(await sideFits());
  assert.ok(await evaluate('nativeButtons.every((node,i)=>actions.querySelectorAll("button")[i]===node)'));
  await sideOutline.click('.open');
  assert.ok(await sideOutline.read('$("nav").hidden'));
  console.log('PASS 侧聊目录从独立入口迁入原生操作组，原按钮不变，标题、跳转和高亮与主栏隔离');

  const press=async selector=>{
    const pos=await evaluate('(()=>{const b=rect(document.querySelector('+JSON.stringify(selector)+'));return {x:b.left+b.width/2,y:b.top+b.height/2}})()');
    for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    await settle();
  };
  const markPanes=()=>evaluate('Array.from(CSS.highlights.get("refined-chatgpt-excerpt-highlight-green") || [], r=>side.contains(r.startContainer)?"side":"main").sort()');
  for (const node of ['thread.querySelector("p")','assistant.querySelector("p")']) {
    await run('side.scrollTop=thread.scrollTop=0; getSelection().selectAllChildren('+node+')');
    await waitMenu();
    assert.equal(await evaluate('document.querySelectorAll("'+action+'").length'),1);
    await press(action);
    await run('getSelection().removeAllRanges()');
    await aligned();
  }
  assert.deepEqual(await markPanes(),['main','side']);
  assert.ok(await evaluate('store["excerpts:v1:split-test"][0].text===thread.querySelector("p").textContent && store["excerpts:v1:side:"+sideId][0].text===assistant.querySelector("p").textContent'));
  assert.equal(await evaluate('store["excerpts:v1:side:"+sideId][0].parentId'),'split-test');
  assert.equal(await dock.read('$(".excerpts span").textContent'),'1');
  await dock.move('.excerpts');
  assert.ok(await dock.read('$(".quote").textContent===assistant.querySelector("p").textContent && $(".chapter-title").title==="侧边提问"'));
  await shot('side-excerpts');
  await dock.click('.excerpts');
  assert.equal(await dock.read('$(".library").textContent'),'打开摘记库');
  await dock.click('.library');
  assert.deepEqual(await evaluate('messagesToWorker'),[{type:'open-library'}]);
  await run('side.scrollTop=side.scrollHeight');
  await dock.click('.quote');
  assert.ok(await evaluate('side.scrollTop<100 && thread.scrollTop===0'));
  await dock.move(null);
  assert.deepEqual(await markPanes(),['main','side']);
  console.log('PASS 主栏和侧聊在同键轮次保存同色摘记，标记共存、分栏展示、回跳原文');

  await run(`const sideKey="excerpts:v1:side:"+sideId, originalSide=store[sideKey];
    chrome.storage.local.set({[sideKey]:[{...originalSide[0],note:"只在侧聊出现"}]})`);
  const sideNotes = await outlineControls(send,settle,'[data-refined-chatgpt-note-previews]');
  const insideSide = `(()=>{
    const p=rect($("button")),area=rect(side);
    return $("span").textContent==="只在侧聊出现" && p.width>0 && p.left>=area.left && p.right<=area.right &&
      p.top>=area.top && p.bottom<=area.bottom;
  })()`;
  assert.ok(await sideNotes.read(insideSide));
  await run('wrapper.style.width="300px"');
  assert.ok(await sideNotes.read(insideSide));
  await run('side.scrollTop=side.scrollHeight');
  assert.ok(await sideNotes.read('$("button").hidden'));
  await run('side.scrollTop=0;wrapper.style.width="52%";chrome.storage.local.set({[sideKey]:originalSide})');
  assert.ok(await evaluate('!document.querySelector("[data-refined-chatgpt-note-previews]")'));
  console.log('PASS 侧聊笔记浮签随分栏宽度、滚动与删除更新');

  await run(`
    const sideChart=document.createElement('div');
    sideChart.dataset.chatgptMermaidPreview='';
    sideChart.innerHTML='<svg width="128" height="40"><g class="node"><text y="25">命中缓存</text></g></svg><button aria-label="图表选项">…</button>';
    assistant.querySelector('p').after(sideChart);
  `);
  const bookmark='#side [data-refined-chatgpt-figure]';
  await press(bookmark);
  for(let i=0;i<30 && !await evaluate('store["excerpts:v1:side:"+sideId].length===2');i++) await settle();
  assert.ok(await evaluate('store["excerpts:v1:side:"+sideId][0].kind==="diagram" && store["excerpts:v1:split-test"].length===1'));
  await run('side.scrollTop=side.scrollHeight');
  await dock.click('.excerpts');
  await dock.click('.figure');
  assert.ok(await evaluate('rect(sideChart).top>=rect(side).top && rect(sideChart).bottom<=rect(side).bottom && thread.scrollTop===0'));
  await press(bookmark);
  assert.equal(await dock.read('$(".excerpts span").textContent'),'1');
  await run('sideChart.remove()');
  console.log('PASS 侧聊图表摘记、缩略图入口跳转和取消摘记不影响主栏');

  await run(`
    const sideTable=document.createElement('div');
    sideTable.dataset.markdownTable='';
    sideTable.innerHTML='<table><tr><th>地区</th><th>延迟</th></tr><tr><td>广州</td><td>19 ms</td></tr></table>'+
      '<div data-block-actions><button aria-label="Copy table">Copy</button></div>';
    assistant.querySelector('p').after(sideTable);
    side.scrollTop=0;
  `);
  await press(bookmark);
  assert.ok(await evaluate('store["excerpts:v1:side:"+sideId][0].kind==="table" && store["excerpts:v1:split-test"].length===1'));
  assert.ok(await evaluate(`(()=>{
    const tip=document.querySelector('[data-refined-chatgpt-figure-tip]:popover-open');
    return tip && rect(tip).left>=rect(side).left && rect(tip).right<=rect(side).right;
  })()`),'侧聊的表格摘记反馈不跨栏');
  await run('side.scrollTop=side.scrollHeight');
  assert.ok(await evaluate('!document.querySelector("[data-refined-chatgpt-figure-tip]:popover-open")'));
  await dock.click('.excerpts');
  assert.ok(await dock.read('$(".table-preview").textContent.includes("广州")'));
  await dock.click('.table');
  assert.ok(await evaluate('rect(sideTable).top>=rect(side).top && rect(sideTable).bottom<=rect(side).bottom && thread.scrollTop===0'));
  await press(bookmark);
  assert.equal(await dock.read('$(".excerpts span").textContent'),'1');
  await run('sideTable.remove()');
  console.log('PASS 侧聊单独保存、预览、跳回和取消整表，不滚动主栏或混入主栏摘记');

  await run(`
    side.scrollTop=0;
    const extra=document.createElement('section');
    extra.innerHTML='<div style="height:1200px"></div><h3>复测建议</h3><div style="height:900px"></div>';
    last.append(extra);
  `);
  await right.click('.open');
  await right.click('.settings');
  await right.click('.panel-transparency');
  assert.equal(await dock.read('$(".panel-transparency").value'),'50');
  assert.equal(await dock.read('$(".transparency-value").textContent'),'50%');
  await right.click('.jump-smooth');
  assert.equal(await dock.read('$(".jump-smooth").ariaPressed'),'true');
  await right.click('.close');
  await left.click('.open');
  await sideOutline.click('.open');
  await left.click('li:last-child button');
  await sideOutline.click('li:nth-child(6) button');
  assert.ok(await evaluate('thread.scrollTop>0 && side.scrollTop>0'));
  const bothLanded = 'Math.abs(rect(extra.querySelector("h3")).top-rect(thread).top-88)<2 && '+
    'Math.abs(rect(assistant.querySelectorAll("h3")[2]).top-rect(side).top-88)<2';
  for (let i=0;i<30 && !await evaluate(bothLanded);i++) await settle();
  assert.ok(await evaluate(bothLanded));
  await sideOutline.click('.collapse');
  await left.click('.collapse');
  await right.click('.open');
  await right.click('.settings');
  await right.click('.jump-fast');
  await right.click('.close');
  await run('extra.remove();thread.scrollTop=0');
  console.log('PASS 两栏可同时平滑跳转，复用动画设置，互不取消');

  await run('wrapper.style.width="266px"; side.scrollTop=0; assistant.querySelector("h3").textContent="检查资源类型"');
  assert.ok(await dock.read('[".prev",".open",".progress",".excerpts",".next"].every(s=>rect($(s)).width>0 && rect($(s)).right<=rect(side).right)'));
  for (const [ui,key] of [[right,'excerpts:v1:split-test'],[dock,'excerpts:v1:side:'+await evaluate('sideId')]]) {
    const sizes=[];
    let origin;
    for (const n of [1,10,100,1000,1]) {
      await run(`chrome.storage.local.set({["${key}"]:[store["${key}"][0], ...Array.from({length:${n-1}},(_,i)=>
        ({uid:'badge-'+i,id:'unmounted-'+i,text:'摘记',answer:true,top:20,offset:0}))]})`);
      const badge=await ui.read(`(()=>{
        const el=$(".excerpts span"), box=rect(el), style=getComputedStyle(el);
        const range=document.createRange();
        range.selectNodeContents(el);
        const text=rect(range);
        return {value:el.textContent, size:parseFloat(style.fontSize), origin:[box.x,box.y],
          circle:box.width===17 && box.height===17 && style.borderRadius==="50%",
          fits:text.width<=box.width && Math.abs(text.left+text.width/2-box.left-box.width/2)<1};
      })()`);
      assert.equal(badge.value,String(n));
      assert.ok(badge.circle && badge.fits);
      origin ??= badge.origin;
      assert.deepEqual(badge.origin,origin);
      sizes.push(badge.size);
    }
    assert.ok(sizes[0]>sizes[1] && sizes[1]>sizes[2] && sizes[2]>sizes[3] && sizes[4]===sizes[0]);
  }
  console.log('PASS 主栏和窄侧聊的摘记角标跨位数缩放并恢复，数字居中，圆形和位置固定');
  await dock.move('.excerpts');
  assert.ok(await dock.read('rect($("nav")).left>=rect(side).left && rect($("nav")).right<=rect(side).right'));
  await dock.move(null);
  await waitMenu();
  assert.equal((await sideTitles())[1],'检查资源类型');
  await sideOutline.click('.open');
  assert.ok(await sideFits());
  await language('en-US');
  assert.equal(await sideOutline.read('$("nav").ariaLabel'),'Answer outline');
  await run(`
    const replacement=actions.cloneNode(true);
    replacement.querySelector(sideHost)?.remove();
    actions.replaceWith(replacement);
    document.documentElement.classList.add("dark");
  `);
  assert.ok(await evaluate('replacement.contains(document.querySelector(sideHost)) && document.querySelectorAll(sideHost).length===1'));
  await aligned();
  assert.ok(await sideFits());
  await shot('side-thin');
  await sideOutline.click('li:nth-child(6) button');
  assert.ok(await sideOutline.read('rect(assistant.querySelectorAll("h3")[2]).top>rect($("nav")).bottom && !$("nav").hidden'));
  assert.equal(await sideOutline.read('$(".item[aria-current]").title'),'3. 对比加载耗时');
  await run('side.scrollTop=side.scrollHeight');
  assert.deepEqual(await sideTitles(),['新生成的标题']);
  await run('side.lastElementChild.querySelector("h2").textContent+="更新"');
  assert.deepEqual(await sideTitles(),['新生成的标题更新']);
  assert.deepEqual(await labels(),mainLabels);
  await sideOutline.click('.collapse');
  await run('side.lastElementChild.remove(); assistant.innerHTML="<p>没有标题的回答</p>"');
  assert.equal(await evaluate('document.querySelector(sideHost)'),null);
  await aligned();
  await resize(2070,1117,1.25);
  await aligned();
  await shot('no-headings');
  await resize(1480,820);
  console.log('PASS 顶部目录与侧聊操作组中点对齐，缩放、窄栏、单侧摘记和无标题时两组跳转按钮保持同高');
  await run('assistant.innerHTML="<h2>恢复后的标题</h2>"');
  assert.deepEqual(await sideTitles(),['恢复后的标题']);
  await run('chat.remove()');
  assert.equal(await evaluate('document.querySelectorAll(sideHost).length'),0);
  assert.equal(await evaluate('document.querySelectorAll("'+dockSelector+'").length'),0);
  assert.deepEqual(await markPanes(),['main']);
  assert.ok(await evaluate('listeners.size===mainListeners'));
  await run('pane.prepend(chat)');
  assert.equal(await evaluate('replacement.querySelectorAll(sideHost).length'),1);
  const reopened=await outlineControls(send,settle,dockSelector);
  assert.equal(await reopened.read('$(".excerpts span").textContent'),'1');
  await run('const nextId=crypto.randomUUID();pane.dataset.tabId="sidechat:work:local-chatgpt:"+nextId');
  await run('window.dispatchEvent(new Event("pagehide"))');
  assert.ok(await evaluate('!store["outline:v1:side:"+nextId]'),'不能将上一侧聊尚未卸载的提问写入新标签');
  await run('side.querySelector(".user").textContent="新的侧聊"');
  const fresh=await outlineControls(send,settle,dockSelector);
  assert.ok(await fresh.read('$(".excerpts").hidden && $(".progress").textContent==="1/1" && rows[0].title==="新的侧聊"'));
  await run('delete pane.dataset.tabId;side.scrollTop=0');
  const ephemeral=await outlineControls(send,settle,dockSelector);
  await run('const previousEntries=JSON.stringify(Object.entries(store).filter(([k])=>k.startsWith("excerpts:")));getSelection().selectAllChildren(side.querySelector(".user"))');
  await waitMenu();
  await press(action);
  await run('getSelection().removeAllRanges()');
  assert.ok(await ephemeral.read('$(".cache").hidden && !$(".excerpts").hidden && $(".excerpts span").textContent==="1"'));
  assert.ok(await evaluate('previousEntries===JSON.stringify(Object.entries(store).filter(([k])=>k.startsWith("excerpts:")))'));
  console.log('PASS 缺少侧聊标识时可以摘记提问，只保留在当前侧聊内，不写入主话题或其他侧聊');
  await run(`
    for (let i=2;i<=10;i++) {
      const question=document.createElement('div');
      question.dataset.chatgptUserMessage='';
      question.style.height='160px';
      question.textContent='侧聊提问 '+i;
      side.append(question);
    }
    side.scrollTop=side.scrollHeight;
  `);
  assert.equal(await ephemeral.read('$(".progress").textContent'),'10/10');
  assert.ok(await ephemeral.read(`[".prev",".open",".next"].every(s=>rect($(s)).width===26) &&
    rect($(".progress")).width<rect($(".open")).width`),'紧凑侧聊的两位数计数应完整显示在等宽按钮内');
  await run('wrapper.remove(); document.documentElement.classList.remove("dark")');
  assert.ok(await evaluate('listeners.size===mainListeners'));
  assert.equal(await evaluate('document.querySelectorAll(sideHost).length'),0);
  assert.deepEqual(await labels(),mainLabels);
  console.log('PASS 侧聊窄屏、语言切换、按钮组重建、标题更新与侧聊移除重挂没有重复或残留');

  // 宿主保留非活动页面，地址先改变，过几帧只改活动属性，不重新插入提问。
  await run(`
    const cachedPage=document.createElement("div");
    cachedPage.innerHTML='<main><div data-mcp-app-scroll-host><div data-chatgpt-user-message>切回的提问</div></div></main>';
    document.head.appendChild(document.createElement("style")).textContent='[data-app-shell-active-page=false]{display:none}';
    cachedPage.dataset.appShellActivePage="false";
    shell.dataset.appShellActivePage="true";
    document.body.append(cachedPage);
    route.pathname="/c/return";
  `);
  const dockCount=()=>evaluate('document.querySelectorAll("[data-refined-chatgpt-outline]").length');
  assert.equal(await dockCount(),0);
  await run('shell.dataset.appShellActivePage="false"; cachedPage.dataset.appShellActivePage="true"');
  assert.equal(await dockCount(),1);
  assert.deepEqual(await right.read('rows.map(row=>row.title)'),['切回的提问']);
  console.log('PASS 后挂载的活动页面只切换属性，右侧目录恢复且不混入隐藏话题');

  // Chrome 重载扩展不会卸载旧标签的页面脚本。这里同步抛错，有别于 Promise 拒绝。
  await run(`
    window.dispatchEvent(new Event("pagehide"));
    const oldData=JSON.stringify(store);
    const invalid=()=>{throw Error("Extension context invalidated.")};
    chrome.storage.local.get=chrome.storage.local.set=invalid;
    chrome.storage.onChanged.addListener=chrome.storage.onChanged.removeListener=invalid;
    route.pathname="/settings/usage";
    cachedPage.querySelector("main").replaceChildren();
  `);
  assert.equal(await dockCount(),0);
  await run(`
    delete chrome.runtime.id;
    route.pathname="/c/reconnected";
    cachedPage.querySelector("main").innerHTML='<div data-mcp-app-scroll-host><div data-chatgpt-user-message>主栏新提问</div></div>';
    cachedPage.append(wrapper);
    pane.dataset.tabId="sidechat:"+sideId;
    window.dispatchEvent(new Event("languagechange"));
  `);
  assert.equal(await dockCount(),1);
  assert.deepEqual(await right.read('rows.map(row=>row.title)'),['主栏新提问']);
  const offlineSide=await outlineControls(send,settle,dockSelector);
  assert.equal(await offlineSide.read('rows.length'),10);
  await right.click('.open');
  await right.click('.settings');
  assert.ok(await right.read('$(".cache-retry").hidden && $(".cache-switch").hidden && /刷新|Refresh/.test($(".cache-status").textContent)'));
  await run('wrapper.remove(); window.dispatchEvent(new Event("pagehide"))');
  assert.ok(await evaluate('JSON.stringify(store)===oldData'));
  console.log('PASS 扩展失效后同步抛错，主栏和新侧聊仍显示提问，提示刷新，保留原有数据');
  await send('Emulation.setEmulatedMedia',{features:[]});
  await resize(1220,840);
}
