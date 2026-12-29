import {strict as assert} from 'node:assert';
import {readFileSync, writeFileSync} from 'node:fs';
import {outlineControls} from './outline.mjs';

// 只访问本地合成页。刷新时重建隔离环境，用测试页的 sessionStorage 模拟跨刷新保留的扩展存储。
export async function checkCache(send, evaluate) {
  // 单跑 --suite=pages 时不会经过 edges。让测试驱动收到保留草稿后的离页确认事件。
  await send('Page.enable');
  const url = new URL('./turns.html', import.meta.url).href;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const {frameId} = await send('Page.navigate', {url});
  // 缓存菜单从浏览器默认样式开始，不继承上一个页面的媒体模拟设置。
  await send('Emulation.setEmulatedMedia', {features:[]});
  await send('Emulation.setDeviceMetricsOverride', {width:1380,height:820,deviceScaleFactor:1,mobile:false});
  let run;
  async function mount(count, reload = false) {
    if (reload) {
      await evaluate('window.beforeReload=true');
      await send('Page.reload');
    }
    for (let i=0; i<100; i++) {
      try {
        if (await evaluate(`location.href === ` + JSON.stringify(url) +
          ' && !window.beforeReload && document.readyState === "complete"')) break;
      } catch { /* 页面正在切换执行环境 */ }
      await wait(25);
    }
    const {executionContextId} = await send('Page.createIsolatedWorld',{frameId,worldName:'cache-test'});
    run = async expression => {
      const r = await send('Runtime.evaluate',{contextId:executionContextId,expression,awaitPromise:true,returnByValue:true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    await run(`
      const route = new URL('https://chatgpt.com/c/topic-a');
      const state = () => JSON.parse(sessionStorage.cacheTest || '{"feishuMode":"visual"}');
      const listeners = new Set();
      let pause = 0, rejectWrites = false, rejectReads = false;
      globalThis.chrome ??= {};
      Object.defineProperty(chrome,'i18n',{value:{getUILanguage:()=> 'zh-CN'}});
      Object.defineProperty(chrome,'storage',{value:{
        local:{
          async get(key){
            if (rejectReads) throw Error('Unavailable');
            const value = state()[key];
            if (pause) await new Promise(r=>setTimeout(r,pause));
            return {[key]:value};
          },
          async set(data){
            if (rejectWrites) throw Error(rejectWrites === true ? 'Quota exceeded' : rejectWrites);
            const key = Object.keys(data)[0];
            sessionStorage.cacheTest = JSON.stringify({...state(),...data});
            for (const fn of listeners) fn({[key]:{newValue:data[key]}},'local');
          }
        },
        onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}
      }});
      const main = document.querySelector('main');
      main.style.cssText='height:680px;overflow:auto';
      function visit(path, count, name='A') {
        route.href = 'https://chatgpt.com' + path;
        main.replaceChildren();
        const pad = document.createElement('div');
        pad.style.height = Math.max(0,8-count)*240+'px';
        main.append(pad);
        for (let i=8-count;i<8;i++) {
          const article = document.createElement('article');
          article.style.height='240px';
          const user = document.createElement('div');
          user.dataset.messageAuthorRole='user';
          user.dataset.messageId=name+'-'+i;
          user.textContent=name+' 提问 '+i+(i===0?'x'.repeat(180)+'TAIL_SECRET':'');
          const reply = document.createElement('div');
          reply.dataset.messageAuthorRole='assistant';
          reply.textContent='ASSISTANT_SECRET';
          article.append(user,reply);
          main.append(article);
        }
        main.scrollTop=main.scrollHeight;
      }
      visit('/c/topic-a',` + count + `);
    `);
    const css = readFileSync(new URL('../extension/excerpts.css',import.meta.url),'utf8');
    await run('document.head.appendChild(document.createElement("style")).textContent='+JSON.stringify(css));
    for (const file of ['search-input.js','platforms.js','context.js','i18n.js','raster.js','convert.js','message-roots.js','outline-cache.js','excerpt-style.js','save-guard.js','excerpt-notes.js','note-previews.js','block-excerpts.js','figure-excerpts.js','excerpts.js','outline.js']) {
      const code = readFileSync(new URL('../extension/'+file,import.meta.url),'utf8');
      await run('((location)=>{'+code+'\n})(route)');
    }
    await settle();
  }

  const view = async () => {
    await settle();
    const controls = await outlineControls(send,settle);
    await controls.click('.open');
    return controls;
  };
  await mount(8);
  let ui = await view();
  assert.equal(await ui.read('rows.length'),8);
  const width = () => ui.read('$("nav").offsetWidth');
  assert.equal(await width(),324);
  await ui.dragEdge(100,async () => {
    assert.equal(await width(),224);
    assert.equal(await run('state().outlineWidth'),undefined);
  });
  assert.equal(await run('state().outlineWidth'),224);
  // 页面脚本和扩展运行在不同的 JS 环境中，页面的捕获监听也不能收到搜索词。
  await evaluate(`
    const pageInput = document.createElement('textarea');
    document.body.append(pageInput);
    const redirect = e => {
      if (e.target.matches('[data-refined-chatgpt-outline]')) pageInput.focus();
    };
    window.addEventListener('beforeinput', redirect, true);
    document.addEventListener('input', redirect, true);
  `);
  await send('Input.insertText',{text:'SEARCH_SECRET'});
  assert.ok(await ui.read('this.activeElement === $(".search input") && $(".search input").value === "SEARCH_SECRET"'));
  await evaluate(`
    window.removeEventListener('beforeinput', redirect, true);
    document.removeEventListener('input', redirect, true);
    pageInput.remove();
  `);
  await wait(380);
  const cache = await run('state()');
  const stored = cache['outline:v1:topic-a'].rows;
  assert.equal(stored.length,8);
  assert.equal(stored[0].text.length,160);
  assert.doesNotMatch(JSON.stringify(cache),/ASSISTANT_SECRET|TAIL_SECRET|SEARCH_SECRET/);
  assert.equal(cache.feishuMode,'visual');
  console.log('PASS 本地目录只保存提问预览与定位字段，排除回答、长提问尾部和搜索词，保留复制偏好');

  await ui.click('.settings');
  const backgroundAlpha = () => ui.read(`(()=>{
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.fillStyle=getComputedStyle($('.panel')).backgroundColor;
    ctx.fillRect(0,0,1,1);
    return ctx.getImageData(0,0,1,1).data[3];
  })()`);
  assert.equal(await backgroundAlpha(),255);
  assert.equal(await ui.read('$(".transparency-value").textContent'),'0%');
  const sliderBox = await ui.read('$(".panel-transparency").getBoundingClientRect().toJSON()');
  const y = sliderBox.top + sliderBox.height/2;
  const middle = {x:sliderBox.left + sliderBox.width/2,y};
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:sliderBox.left+7,y,button:'left',buttons:1,clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...middle,button:'left',buttons:1});
  await settle();
  assert.equal(await ui.read('$(".transparency-value").textContent'),'50%');
  assert.ok(Math.abs(await backgroundAlpha()-128)<=1);
  assert.equal(await run('state().outlineTransparency'),undefined);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',...middle,button:'left',clickCount:1});
  await settle();
  assert.equal(await run('state().outlineTransparency'),50);
  assert.ok(await ui.read('!$(".settings-menu").hidden && getComputedStyle($(".panel")).opacity==="1" && getComputedStyle($(".panel")).backdropFilter==="none"'));
  await ui.read('$(".panel-transparency").focus()');
  for (const type of ['keyDown','keyUp']) {
    await send('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  }
  await settle();
  assert.equal(await run('state().outlineTransparency'),51);
  assert.equal(await ui.read('$(".panel-transparency").getAttribute("aria-valuetext")'),'51%');
  await ui.click('.jump-smooth');
  assert.equal(await run('state().outlineJumpMode'),'smooth');
  await mount(4,true);
  const top = await run('main.scrollTop');
  ui = await view();
  assert.equal(await width(),224);
  assert.ok(Math.abs(await backgroundAlpha()-125)<=1);
  await run('chrome.storage.local.set({outlineTransparency:100})');
  assert.equal(await backgroundAlpha(),0);
  await run('chrome.storage.local.set({outlineTransparency:-1})');
  assert.equal(await backgroundAlpha(),255);
  assert.equal(await ui.read('$(".panel-transparency").value'),'0');
  console.log('PASS 面板仅底色透明，拖动实时预览、松手保存、键盘微调、刷新恢复、跨页同步与异常值回退');
  assert.equal(await ui.read('rows.length'),8);
  assert.equal(await ui.read('rows[0].title'),stored[0].text);
  assert.equal(await run('main.scrollTop'),top);
  const previewCache = async suffix => {
    if (!process.env.OUTLINE_PREVIEW) return;
    const clip = await ui.read('(()=>{const r=$("nav").getBoundingClientRect();return {x:r.x-12,y:r.y-12,width:r.width+24,height:r.height+24,scale:2}})()');
    const {data} = await send('Page.captureScreenshot',{clip});
    writeFileSync(process.env.OUTLINE_PREVIEW + '-cache' + suffix + '.png',Buffer.from(data,'base64'));
  };
  await previewCache('');
  await ui.click('.settings');
  assert.ok(await ui.read('$(".jump-smooth").getAttribute("aria-pressed")==="true"'));
  assert.ok(await ui.read('!$(".search .settings") && $("header .settings").title==="目录设置" && !$(".settings-menu .cache").hidden && $(".settings-menu .jump-smooth")!==null'));
  await previewCache('-jump');
  await ui.click('.settings');
  await run(`
    main.addEventListener('scroll',function loadEarlier(){
      if(main.scrollTop>80) return;
      main.removeEventListener('scroll',loadEarlier);
      visit('/c/topic-a',8);
      main.scrollTop=0;
    });
  `);
  await ui.click('.item:first-child');
  await wait(850);
  assert.equal(await run('main.scrollTop'),0);
  assert.equal(await ui.read('$(".progress").textContent'),'1/8');
  assert.match(await ui.read('$(".item").title'),/TAIL_SECRET$/);
  await run("visit('/c/topic-b',2,'B')");
  ui = await view();
  assert.equal(await width(),224);
  assert.ok(await ui.read('$(".jump-smooth").getAttribute("aria-pressed")==="true"'));
  await run("chrome.storage.local.set({outlineJumpMode:'fast'})");
  assert.ok(await ui.read('$(".jump-fast").getAttribute("aria-pressed")==="true"'));
  console.log('PASS 跳转设置在刷新和话题切换后保留，跨标签页修改同步生效');
  await run('chrome.storage.local.set({outlineWidth:260})');
  await settle();
  assert.equal(await width(),260);
  assert.deepEqual(await ui.read('rows.map(b=>b.title)'),['B 提问 6','B 提问 7']);
  await run("visit('/g/project/c/topic-a',4)");
  ui = await view();
  assert.equal(await ui.read('rows.length'),8);
  assert.equal(await run("state()['outline:v1:topic-b'].rows.length"),2);
  await run("visit('/c/topic-a',8)");
  ui = await view();
  assert.equal(await ui.read('rows.length'),8);
  assert.match(await ui.read('rows[0].title'),/TAIL_SECRET$/);
  console.log('PASS 刷新后仅加载 4 轮仍恢复 8 条且不滚动，点击缓存条目加载并定位长提问，项目路径和话题切换不串目录');

  await run("pause=180; visit('/c/topic-b',1,'B')");
  await settle();
  await run("pause=0; visit('/c/topic-a',4)");
  ui = await view();
  await wait(250);
  assert.equal(await ui.read('rows.length'),8);
  assert.ok(await ui.read('rows.every(b=>b.title.startsWith("A "))'));
  const snapshot = () => run("state()['outline:v1:topic-a']");
  const before = await snapshot();
  assert.equal(await ui.read('$(".cache").dataset.state'),'on');
  await ui.click('.settings');
  assert.ok(await ui.read('!$(".settings-menu").hidden && $(".cache-switch").getAttribute("aria-checked")==="true"'));
  assert.match(await ui.read('$(".cache-status").textContent'),/8 条提问/);
  await previewCache('-menu');
  for (const type of ['keyDown','keyUp']) {
    await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  }
  assert.ok(await ui.read('$(".settings-menu").hidden && !$("nav").hidden && $(".settings").matches(":focus")'));
  await ui.click('.settings');
  await ui.click('header strong');
  assert.ok(await ui.read('$(".settings-menu").hidden'));
  await ui.click('.settings');
  await ui.click('.cache-clear');
  await ui.click('.cache-cancel');
  await ui.click('.settings');
  assert.ok(await ui.read('$(".settings-menu").hidden'));
  assert.deepEqual(await snapshot(),before);
  await ui.click('.settings');
  await ui.click('.cache-switch');
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  assert.deepEqual(await snapshot(),{disabled:true,rows:before.rows});
  await mount(4,true);
  ui = await view();
  assert.equal(await ui.read('rows.length'),4);
  await ui.click('.settings');
  assert.match(await ui.read('$(".cache-status").textContent'),/保留 8 条/);
  await previewCache('-paused');
  await ui.click('.cache-switch');
  assert.equal(await ui.read('rows.length'),8);
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache-clear');
  assert.deepEqual(await snapshot(),before);
  await ui.click('.cache-confirm');
  assert.ok(await ui.read('$(".settings-menu").hidden'));
  console.log('PASS 设置按钮只开关菜单，Esc、点外部和取消均不删除，暂停保留快照，恢复合并目录，单独确认后才清除');
  assert.deepEqual(await run("state()['outline:v1:topic-a']"),{disabled:true});
  await mount(4,true);
  ui = await view();
  assert.equal(await width(),260);
  await ui.click('.close');
  await ui.move('.open');
  assert.equal(await width(),260);
  await ui.dragEdge(-45);
  assert.equal(await run('state().outlineWidth'),305);
  await ui.click('.close');
  ui = await view();
  assert.equal(await width(),305);
  await ui.click('.resize',2);
  assert.equal(await width(),324);
  assert.equal(await run('state().outlineWidth'),null);
  console.log('PASS 拖动时仅预览，松手全局保存，刷新、话题切换、跨页更新、关闭单话题缓存、悬停与点击展开均共用宽度');
  assert.equal(await ui.read('rows.length'),4);
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  await ui.click('.settings');
  assert.ok(await ui.read('$(".cache-actions").hidden'));
  await ui.click('.cache-switch');
  assert.equal(await run("state()['outline:v1:topic-a'].rows.length"),4);
  assert.equal(await run("state()['outline:v1:topic-b'].rows.length"),2);
  console.log('PASS 快速切换忽略迟到的缓存，清除并关闭单话题缓存后刷新生效，重新开启不影响其他话题');

  await run("visit('/c/topic-a?temporary-chat=true',2,'Temp')");
  ui = await view();
  await ui.click('.settings');
  assert.ok(await ui.read('$(".cache").hidden && !$(".settings-menu").hidden && $(".jump-fast").getClientRects().length && rows.length===2'));
  await run("visit('/',1,'Home')");
  ui = await view();
  assert.ok(await ui.read('$(".cache").hidden && rows.length===1'));
  await wait(350);
  assert.doesNotMatch(await run('JSON.stringify(state())'), /Temp|Home/);
  await run("rejectWrites=true; visit('/c/blocked',3,'C')");
  ui = await view();
  await wait(400);
  assert.ok(await ui.read('$(".cache").classList.contains("failed") && rows.length===3'));
  await run('rejectWrites=false');
  await ui.click('.settings');
  assert.equal(await run("state()['outline:v1:blocked']"),undefined);
  assert.ok(await ui.read('$(".cache-switch").hidden && $(".cache-clear").hidden && !$(".cache-retry").hidden'));
  await previewCache('-error');
  await ui.click('.cache-retry');
  assert.equal(await run("state()['outline:v1:blocked'].rows.length"),3);
  await run("rejectReads=true; visit('/c/topic-a',1)");
  ui = await view();
  await wait(380);
  assert.ok(await ui.read('$(".cache").classList.contains("failed") && rows.length===1'));
  assert.equal(await run("state()['outline:v1:topic-a'].rows.length"),4);
  await run('rejectReads=false');
  await ui.click('.settings');
  assert.equal(await ui.read('rows.length'),1);
  await ui.click('.cache-retry');
  assert.equal(await ui.read('rows.length'),4);
  console.log('PASS 临时聊天和无话题 ID 的页面跳过缓存，读写失败时保留目录和旧缓存，点击重试后恢复');

  await run(`
    const keyA='outline:v1:topic-a';
    const latest=state()[keyA].rows;
    chrome.storage.local.set({[keyA]:{rows:[{id:'A-0',text:'A 提问 0',top:0},...latest]}});
  `);
  await settle();
  assert.equal(await ui.read('rows.length'),5);
  assert.equal(await ui.read('rows[0].title'),'A 提问 0');
  await run('chrome.storage.local.set({[keyA]:{rows:latest.slice(2)}})');
  await wait(400);
  assert.equal(await run('state()[keyA].rows.length'),5);
  await run("visit('/c/topic-a',8)");
  await settle();
  await run('chrome.storage.local.set({[keyA]:{disabled:true}})');
  await wait(380);
  assert.deepEqual(await run('state()[keyA]'),{disabled:true});
  assert.equal(await ui.read('$(".cache").dataset.state'),'off');
  console.log('PASS 模拟另一标签页补全目录、覆盖部分条目和关闭缓存，合并新提问并在关闭时取消待写入内容');

  // 在已有的隔离环境中测试实际双击、延迟出现的原生工具条、跨节点选区和虚拟重载。
  await mount(4,true);
  const ref = '[data-message-id="A-6"] + div';
  const save = '[data-refined-chatgpt-excerpt]';
  const marks = (name = 'refined-chatgpt-excerpt-highlight-green') =>
    run(`Array.from(CSS.highlights.get('${name}') || [], range => range.toString())`);
  const point = async selector => run(`(() => {
    const box=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  })()`);
  const press = async (selector,clickCount=1) => {
    const pos=await point(selector);
    for(const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount});
    }
    await settle();
  };
  await run(`
    const answer = document.querySelector('${ref}');
    answer.replaceChildren('Latency before ',document.createElement('b'),' and after');
    answer.querySelector('b').textContent='Latency';
    const native = document.createElement('div');
    native.style.cssText='position:fixed;display:flex;top:162px;left:340px;z-index:99;';
    const ask = document.createElement('button');
    ask.textContent='询问 ChatGPT';
    ask.style.cssText='font:14px/20px system-ui;padding:5px 10px';
    let asks=0;
    ask.addEventListener('click',()=>asks++);
    const side=document.createElement('button');
    side.textContent='在侧边聊天中提问';
    native.append(ask,side);
  `);
  await press(ref+' b',2);
  assert.equal((await run('getSelection().toString()')).trim(),'Latency');
  await run('document.body.append(native)');
  await wait(260);
  assert.deepEqual(await run('Array.from(native.children,el=>el.textContent)'),['摘记','笔记','询问 ChatGPT','在侧边聊天中提问']);
  assert.ok(await run('native.firstChild.querySelector("svg path")?.getTotalLength()>12 && !native.firstChild.querySelector("img")'));
  await run("native.firstChild.click()");
  assert.equal(await run("state()['excerpts:v1:topic-a']"),undefined);
  await press(save);
  assert.equal(await run('native.firstChild.textContent'),'已摘记');
  assert.ok(await run('native.firstChild.querySelector("svg path")?.getTotalLength()>12 && !native.firstChild.querySelector("img")'));
  assert.deepEqual(await marks(),['Latency']);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
  assert.equal((await run('getSelection().toString()')).trim(),'Latency');
  await press(save);
  const saved = await run("state()['excerpts:v1:topic-a']");
  assert.equal(saved.length,1);
  assert.equal(saved[0].text,'Latency');
  assert.ok(Number.isSafeInteger(saved[0].createdAt));
  assert.doesNotMatch(JSON.stringify(saved),/before|after|ASSISTANT_SECRET/);
  assert.equal(await run('asks'),0);
  await run("ask.id='native-ask'");
  await press('#native-ask');
  assert.equal(await run('asks'),1);

  // 第二个 Latency 已摘记。选中它的一部分或首个同名词时，不提供删除。
  await run("getSelection().setBaseAndExtent(answer.querySelector('b').firstChild,0,answer.querySelector('b').firstChild,4)");
  await settle();
  assert.equal(await run('native.firstChild.textContent'),'摘记');
  await run('getSelection().setBaseAndExtent(answer.firstChild,0,answer.firstChild,7)');
  await settle();
  assert.equal(await run('native.firstChild.textContent'),'摘记');
  await press(save);
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),2);
  await run('getSelection().removeAllRanges()');
  await settle();
  await run('getSelection().setBaseAndExtent(answer.firstChild,7,answer.firstChild,0)');
  await settle();
  assert.equal(await run('native.firstChild.textContent'),'删除摘记');
  assert.equal(await run('native.firstChild.getAttribute("aria-label")'),'删除摘记');
  await run('native.firstChild.click()');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),2);
  await press(save);
  assert.equal(await run('native.firstChild.textContent'),'已删除');
  await press(save);
  assert.deepEqual(await run("state()['excerpts:v1:topic-a']"),saved);
  assert.deepEqual(await marks(),['Latency']);
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer.parentElement === answer.querySelector('b')"));
  console.log('PASS 重选完整摘记显示删除，部分选区保留摘记入口，逆向选择、同词不同位置、脚本点击与快速连点不误删');

  await run('getSelection().removeAllRanges(); native.remove()');
  await settle();
  assert.equal(await run('native.childElementCount'),2);
  console.log('PASS 双击选词后在原生菜单前插入带 Logo 的摘记，保留选区，拒绝脚本点击，重复点击去重且只保存所选文字');

  await mount(4,true);
  await run(`
    const answer=document.querySelector('${ref}');
    const build = el => {
      const b=document.createElement('b');
      b.textContent='Latency';
      el.replaceChildren('Latency before ',b,' and after');
    };
    build(answer);
  `);
  await settle();
  assert.deepEqual(await marks(),['Latency']);
  await run("answer.firstChild.data='Changed before '; answer.querySelector('b').firstChild.data='Replaced'");
  await settle();
  assert.deepEqual(await marks(),[]);
  await run("answer.firstChild.data='Latency before '; answer.querySelector('b').firstChild.data='Latency'");
  await settle();
  assert.deepEqual(await marks(),['Latency']);
  ui=await outlineControls(send,settle);
  assert.equal(await ui.read('$(".excerpts span").textContent'),'1');
  await ui.move('.excerpts');
  assert.equal(await ui.read('$(".quote").textContent'),'Latency');
  await ui.click('.quote');
  await settle();
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer.parentElement === answer.querySelector('b')"));
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),['Latency']);
  await wait(820);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
  assert.deepEqual(await marks(),['Latency']);
  console.log('PASS 摘记随正文刷新和重绘恢复，跳转时只强调目标一次，结束后保留原文标记');
  await run('main.scrollTop=0');
  await settle();
  await ui.click('.excerpts');
  await ui.click('.settings');
  await ui.click('.jump-smooth');
  await run("const steps=[]; const record=()=>steps.push(main.scrollTop); main.addEventListener('scroll',record)");
  await ui.click('.quote');
  await wait(800);
  assert.ok(await run('steps.length>4 && main.scrollTop>1000'));
  await run("main.removeEventListener('scroll',record); chrome.storage.local.set({outlineJumpMode:'fast'})");
  console.log('PASS 摘记列表中的平滑设置生效，从页首连续滚动至摘记原文');
  await run("visit('/c/topic-b',3,'B')");
  await settle();
  assert.deepEqual(await marks(),[]);
  ui=await outlineControls(send,settle);
  assert.ok(await ui.read('$(".excerpts").hidden'));
  await run("visit('/c/topic-a',1)");
  await settle();
  assert.deepEqual(await marks(),[]);
  await run(`
    main.addEventListener('scroll',function reloadEarlier(){
      main.removeEventListener('scroll',reloadEarlier);
      visit('/c/topic-a',4);
      build(document.querySelector('${ref}'));
    });
  `);
  ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  await ui.click('.quote');
  await wait(480);
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer.parentElement === document.querySelector('"+ref+" b')"));
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 摘记按话题隔离，关闭目录缓存及刷新后仍能查看，点击后定位重复短语的正确一处并支持已卸载轮次');

  await run(`
    const restored=document.querySelector('${ref}');
    const start=document.createElement('p'), finish=document.createElement('p');
    start.textContent='Latency before';
    finish.append(restored.querySelector('b'),' and after');
    restored.replaceChildren(start,finish);
    getSelection().setBaseAndExtent(start.firstChild,8,finish.querySelector('b').firstChild,7);
  `);
  await wait(230);
  assert.ok(await run("!!document.querySelector('[data-refined-chatgpt-selection]:popover-open [data-refined-chatgpt-excerpt]')"));
  assert.ok(await run("document.querySelector('[data-refined-chatgpt-excerpt] svg path')?.getTotalLength()>12"));
  await press(save);
  await run('getSelection().removeAllRanges()');
  await settle();
  assert.deepEqual(await marks(),['beforeLatency','Latency']);
  await ui.click('.excerpts');
  assert.match(await ui.read('$(".quote").textContent'),/^before\s+Latency$/);
  await ui.click('.quote');
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),['beforeLatency']);
  assert.deepEqual(await marks(),['beforeLatency','Latency']);
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'before'});
  assert.equal(await ui.read('$(".count").textContent'),'1/2');
  await ui.click('.clear');
  await ui.click('.prompts-tab');
  assert.ok(await ui.read('!$(".list").hidden && $(".excerpts-list").hidden'));
  await ui.click('.excerpts-tab');
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),2);
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),1);
  assert.deepEqual(await marks(),['Latency']);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
  await ui.click('.remove');
  await ui.click('.remove');
  assert.equal(await run("state()['excerpts:v1:topic-a'].length"),0);
  assert.ok(await run("!CSS.highlights.has('refined-chatgpt-excerpt-highlight-green')"));
  assert.ok(await ui.read('$(".excerpts").hidden && !$(".list").hidden'));
  console.log('PASS 原生菜单缺席时独立摘记，支持跨节点选区、过滤、返回目录、二次确认删除与空列表收起');

  await run(`
    const question = document.querySelector('[data-message-id="A-6"]');
    getSelection().selectAllChildren(question);
  `);
  await wait(220);
  await press(save);
  await run('getSelection().removeAllRanges()');
  assert.deepEqual(await marks(),['A 提问 6']);
  await run("question.dataset.messageId='another'");
  await settle();
  assert.deepEqual(await marks(),[]);
  await run("question.dataset.messageId='A-6'");
  await settle();
  assert.deepEqual(await marks(),['A 提问 6']);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await ui.click('.excerpts');
  await ui.click('.quote');
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[]);
  assert.deepEqual(await marks(),['A 提问 6']);
  await send('Emulation.setEmulatedMedia',{features:[]});
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  assert.deepEqual(await marks(),[]);
  console.log('PASS 提问摘记跟随消息标识复用和跨页删除同步，减少动态效果时仅保留常驻标记');

  await run(`
    visit('/c/topic-a?temporary-chat=true',4,'T');
    const temp = document.querySelector('[data-message-id="T-6"] + div');
    temp.removeAttribute('data-message-author-role');
    temp.setAttribute('data-chatgpt-assistant-response','');
    temp.textContent='Temporary excerpt';
    const menu = document.createElement('div');
    menu.style.cssText='position:fixed;top:175px;left:325px;display:flex';
    const original=document.createElement('button');
    original.textContent='Ask ChatGPT';
    menu.append(original);
    document.body.append(menu);
  `);
  await settle();
  await run('getSelection().selectAllChildren(temp)');
  await wait(220);
  assert.equal(await run('menu.firstChild.textContent'),'摘记');
  await press(save);
  assert.equal(await run('menu.firstChild.textContent'),'仅本页，未入库');
  assert.doesNotMatch(await run('JSON.stringify(state())'),/Temporary excerpt/);
  await run('getSelection().removeAllRanges();menu.remove();temp.textContent="Replacement"');
  await settle();
  ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  await ui.click('.quote');
  await wait(1620);
  assert.ok(await ui.read('!$("nav").hidden && $(".quote").textContent==="Temporary excerpt" && this.querySelector("nav > div[role=status]:not([hidden])").textContent.includes("原文")'));
  await run("visit('/c/topic-a',4)");
  await settle();
  ui=await outlineControls(send,settle);
  assert.ok(await ui.read('$(".excerpts").hidden && !$(".quote")'));
  console.log('PASS 新版回复与英文选区菜单兼容，临时摘记不落盘，原文改变时保留摘记并提示，切换聊天后清空');

  // 真实悬停并连续选择两个属性，模拟扩展存储返回速度慢于操作。
  await mount(4,true);
  const storageRows = () => run("state()['excerpts:v1:topic-a']");
  const chooseStyles = async () => {
    await run("getSelection().selectAllChildren(document.querySelector('[data-message-id=reply6]'))");
    await wait(210);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
    await settle();
    return outlineControls(send,settle,'[data-refined-chatgpt-palette]');
  };
  await run(`
    const firstReply = document.querySelector('${ref}');
    firstReply.dataset.messageId='reply6';
    firstReply.textContent='Selected sentence';
    firstReply.parentElement.after(firstReply);
    firstReply.style.cssText='margin-top:-180px;height:180px';
  `);
  await settle();
  let picker = await chooseStyles();
  assert.equal(await picker.read('this.querySelectorAll("button[data-line],button[data-color]").length'),9);
  assert.equal(await picker.read('this.querySelectorAll("button").length'),9);
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt] + [data-refined-chatgpt-write-note]').textContent"),'笔记');
  for (const [value,expected] of [['light','rgb(255, 255, 255)'],['dark','rgb(50, 50, 52)']]) {
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value}]});
    await settle();
    assert.equal(await picker.read('getComputedStyle($(".ink-tools")).backgroundColor'),expected);
  }
  await send('Emulation.setEmulatedMedia',{features:[]});
  await picker.read('($("[data-line=wavy]").click(),true)');
  assert.deepEqual(await storageRows(),[]);
  await run('pause=100');
  await picker.click('[data-line=wavy]');
  await picker.click('[data-color=pink]');
  await wait(290);
  await run('pause=0');
  const [picked] = await storageRows();
  assert.deepEqual([picked.line,picked.color,picked.id,picked.chapter.id],['wavy','pink','reply6','A-6']);
  assert.doesNotMatch(JSON.stringify(picked),/A 提问|ASSISTANT_SECRET/);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-pink'),['Selected sentence']);
  await run('getSelection().removeAllRanges()');
  await settle();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:100});
  picker = await chooseStyles();
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'删除摘记');
  assert.ok(await picker.read('$("[data-line=wavy][aria-pressed=true]") && !!$("[data-color=pink][aria-pressed=true]")'));
  await picker.click('[data-color=blue]');
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'删除摘记');
  assert.equal((await storageRows()).length,1);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-pink'),[]);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-blue'),['Selected sentence']);
  console.log('PASS 悬停展开四种笔型五种颜色，脚本点击不保存，快速连点不丢样式，重选相同文字更新原记录');

  // 旧摘记没有样式或章节字段。提问与回答 ID 不同也能归入同一章节。
  await run(`
    getSelection().removeAllRanges();
    const excerptKey = 'excerpts:v1:topic-a';
    const legacy = i => ({id:'A-'+i,uid:'old'+i,text:'A 提问 '+i,top:i*240,offset:0,answer:false});
    chrome.storage.local.set({[excerptKey]:[...state()[excerptKey],legacy(6),legacy(5)]});
  `);
  await settle();
  ui = await outlineControls(send,settle);
  await ui.move('.excerpts');
  assert.deepEqual(await ui.read('Array.from(this.querySelectorAll(".chapter"),g=>[g.querySelector(".label").textContent,g.querySelectorAll(".quote").length])'),
    [['A 提问 6',2],['A 提问 5',1]]);
  assert.ok(await ui.read('$(".ink-edit").getBoundingClientRect().left > $(".chapter-title .number").getBoundingClientRect().left'));
  assert.ok(await ui.read('$(".quote span").getBoundingClientRect().left > $(".chapter-title .label").getBoundingClientRect().left'));
  assert.deepEqual(await marks(),['A 提问 6','A 提问 5']);
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'提问 6'});
  await settle();
  assert.equal(await ui.read('$(".count").textContent'),'2/3');
  await ui.click('.clear');
  await ui.click('.ink-edit');
  assert.ok(await ui.read('parseFloat(getComputedStyle($("[data-color=blue]"),"::before").width)>14'));
  for (const line of ['underline','strike','highlight','wavy']) {
    await ui.click('[data-line='+line+']');
    for (const color of ['green','pink','blue','yellow','purple']) {
      await ui.click('[data-color='+color+']');
      const row = (await storageRows())[0];
      assert.deepEqual([row.uid,row.line,row.color],[picked.uid,line,color]);
      assert.deepEqual((await marks('refined-chatgpt-excerpt-'+line+'-'+color))[0],'Selected sentence');
      assert.ok(await ui.read('!!$("[data-color='+color+'][aria-pressed=true]") && !!$("[data-line='+line+'][aria-pressed=true]")'));
      const css = await ui.read('$(".quote span").getAttribute("style")');
      assert.ok(css.includes('-'+color+')'));
      assert.ok(css.includes({underline:'underline',strike:'line-through',wavy:'wavy',highlight:'background-color'}[line]));
      if (line === 'underline' || line === 'wavy') {
        // 正文和摘记列表字号不同，检查实际绘制样式按各自字号留出下伸笔画的空间。
        const ratio = '(s => parseFloat(s.textUnderlineOffset) / parseFloat(s.fontSize))';
        const body = await run(ratio + '(getComputedStyle(firstReply,"::highlight(refined-chatgpt-excerpt-'+line+'-'+color+')"))');
        const list = await ui.read(ratio + '(getComputedStyle($(".quote span")))');
        assert.ok(Math.abs(body - .35) < .01 && Math.abs(list - body) < .01, '下划线间距不一致 '+line+' '+color);
      }
    }
  }
  await ui.click('.ink-edit');
  await ui.click('.quote');
  await wait(230);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-purple'),['Selected sentence']);
  await mount(4,true);
  await run(`
    const restoredReply = document.querySelector('${ref}');
    restoredReply.dataset.messageId='reply6';
    restoredReply.textContent='Selected sentence';
  `);
  await settle();
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-purple'),['Selected sentence']);
  ui=await outlineControls(send,settle);
  await ui.move('.excerpts');
  assert.match(await ui.read('$(".ink-edit").title'),/波浪线.*紫色/);
  await ui.click('.chapter:last-child .chapter-title');
  await wait(550);
  assert.ok(await ui.read('$("nav").hidden'));
  assert.ok(await run('main.scrollTop < main.scrollHeight-main.clientHeight'));
  console.log('PASS 20 种样式同步显示在原文和摘记列表，兼容旧摘记，按提问合并、搜索和跳转，刷新保留样式');

  await run("main.scrollTop=main.scrollHeight; restoredReply.prepend('Additional text ')");
  await settle();
  await run("const span=restoredReply.lastChild; getSelection().setBaseAndExtent(span,0,span,span.length); rejectWrites='Unavailable'");
  await wait(240);
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'删除摘记');
  await press(save);
  assert.equal((await storageRows()).length,3);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-purple'),['Selected sentence']);
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-excerpt]').textContent"),'重试删除');
  assert.match(await run("document.querySelector('[data-refined-chatgpt-excerpt-error]').textContent"),/删除失败.*重试/);
  await run('rejectWrites=false');
  await press(save);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-wavy-purple'),[]);
  assert.equal((await storageRows()).length,2);
  assert.equal(await ui.read('$(".excerpts span").textContent'),'2');
  console.log('PASS 重载后原文偏移仍能按当前标记删除，独立菜单删除失败保留摘记，重试成功后同步更新高亮和列表');

  // 预览只影响摘记列表，组合表情不拆开，搜索与定位仍使用完整选区。
  await mount(4,true);
  const prefix = '文'.repeat(29)+'👩‍💻';
  const excerpt = prefix+'段'.repeat(30)+'\n\n'+'落'.repeat(550)+'结尾关键词';
  const restorePassage = async () => {
    await run(`
      const passage = document.querySelector('${ref}');
      passage.dataset.messageId = 'preview';
      passage.textContent = ${JSON.stringify(excerpt)};
    `);
    await settle();
  };
  await restorePassage();
  await run(`chrome.storage.local.set({'excerpts:v1:topic-a':[
    {uid:'long',id:'preview',text:passage.textContent,answer:true,top:1440,offset:0},
    {uid:'exact',id:'other',text:${JSON.stringify(prefix)},answer:true,top:1680,offset:0}
  ]})`);
  await settle();
  ui = await outlineControls(send,settle);
  await ui.click('.excerpts');
  const preview = () => ui.read('$(".quote").textContent');
  assert.equal(await preview(),prefix+'段'.repeat(30)+'…');
  await ui.click('.settings');
  assert.equal(await ui.read('$(".excerpt-limit").selectedOptions[0].textContent'),'60 字');
  await ui.read('$(".excerpt-limit").focus()');
  await send('Input.dispatchKeyEvent',{type:'char',key:'3',text:'3'});
  await settle();
  assert.equal(await run('state().excerptPreviewLimit'),30);
  assert.deepEqual(await ui.read('Array.from(this.querySelectorAll(".quote"),el=>el.textContent)'),[prefix+'…',prefix]);
  assert.equal((await storageRows())[0].text,excerpt);
  const fullText = () => ui.read('$(".quote-full:popover-open")?.textContent');
  await ui.move('.quote');
  assert.equal(await fullText(),excerpt);
  assert.ok(await ui.read('$(".quote-full").getBoundingClientRect().right < $("nav").getBoundingClientRect().left'));
  await ui.move('.quote-full');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',...await ui.position('.quote-full'),deltaX:0,deltaY:95});
  await wait(250);
  assert.ok(await ui.read('$(".quote-full")?.scrollTop > 0'));
  await ui.move('.quote:not(.truncated)');
  await wait(250);
  assert.equal(await fullText(),undefined);
  await ui.move('.quote');
  await ui.click('.quote-full');
  assert.equal(await fullText(),undefined);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[excerpt]);
  await mount(4,true);
  await restorePassage();
  ui = await outlineControls(send,settle);
  await ui.click('.excerpts');
  assert.equal(await preview(),prefix+'…');
  await send('Input.insertText',{text:'关键词'});
  await settle();
  assert.equal(await ui.read('$(".quote mark").textContent'),'关键词');
  assert.match(await preview(),/^…落+结尾关键词$/);
  await send('Emulation.setDeviceMetricsOverride',{width:375,height:670,deviceScaleFactor:1,mobile:false});
  await settle();
  await ui.move('.quote');
  assert.equal(await fullText(),excerpt);
  assert.ok(await ui.read(`(() => {
    const popup = $(".quote-full").getBoundingClientRect(), row = $(".quote").getBoundingClientRect();
    return popup.left >= 0 && popup.right <= document.documentElement.clientWidth && popup.top >= 0 &&
      popup.bottom <= innerHeight && (popup.bottom < row.top || popup.top > row.bottom);
  })()`));
  await ui.click('.quote');
  assert.equal(await fullText(),undefined);
  assert.deepEqual(await marks('refined-chatgpt-excerpt-jump-green'),[excerpt]);
  await ui.click('.excerpts');
  await run('chrome.storage.local.set({excerptPreviewLimit:0})');
  await settle();
  assert.equal(await preview(),excerpt);
  assert.ok(await ui.read('!$(".quote.truncated")'));
  console.log('PASS 摘记预览按字数省略，悬停可滚动阅读全文，窄屏避开原按钮，点击浮层与搜索结果均跳转完整原文');

  await send('Emulation.setDeviceMetricsOverride',{width:1380,height:820,deviceScaleFactor:1,mobile:false});
  await mount(4,true);
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  await run(`
    const node = (tag,text='') => Object.assign(document.createElement(tag),{textContent:text});
    const reply = document.querySelector('${ref}');
    reply.removeAttribute('data-message-author-role');
    reply.dataset.turnResponse='answer';
    const line=node('p'), first=node('span','A final paragraph with '), bold=node('strong','emphasis');
    line.append(first,bold,'.');
    reply.replaceChildren(line);
    const pad=node('div'), other=node('div','Other message');
    pad.setAttribute('aria-hidden','true');
    other.dataset.messageAuthorRole='user';
    reply.after(node('button'),pad,other);
    const menu=node('div'), ask=node('button','Preguntar a ChatGPT');
    menu.dataset.selectionPopup='';
    ask.dataset.selectionShortcut='1';
    menu.style.cssText='position:fixed;display:flex;left:340px;top:210px';
    menu.append(ask);
    const buttons=()=>[...document.querySelectorAll('${save}')];
    const mode=()=>buttons().map(b=>b.closest('[data-refined-chatgpt-selection]:popover-open')?'floating':b.nextElementSibling?.matches('[data-refined-chatgpt-write-note]') && b.nextElementSibling.nextElementSibling===ask?'inline':'other');
    const select=(start,end)=>getSelection().setBaseAndExtent(start,0,end,0);
    const clear=()=>getSelection().removeAllRanges();
  `);
  await settle();
  const expectMode = async expected => {
    await settle();
    assert.deepEqual(await run('mode()'),expected ? [expected] : []);
  };
  // 宿主在自己的 rAF 内挂载菜单。只检查最终 DOM 会漏掉首帧缺少摘记的横向跳动。
  await run(`
    const shell=node('div'), layouts=[];
    shell.append(menu);
    const measure=new ResizeObserver(()=>{
      if (menu.offsetWidth) layouts.push([mode(),menu.offsetWidth,ask.offsetLeft]);
    });
    measure.observe(menu);
    function showOnRelease(hidden) {
      shell.hidden=hidden;
      layouts.length=0;
      document.addEventListener('pointerup',()=>requestAnimationFrame(()=>{
        document.body.append(shell);
        if (hidden) requestAnimationFrame(()=>{shell.hidden=false});
      }),{once:true});
    }
  `);
  for (const drag of [false,true]) {
    await run('showOnRelease('+drag+')');
    if (!drag) await press(ref+' strong',2);
    else {
      const pos=await point(ref+' strong');
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...pos,button:'left',clickCount:1});
      pos.x-=40;
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos,button:'left',buttons:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...pos,button:'left',clickCount:1});
    }
    await settle();
    await expectMode('inline');
    const stable=await run('[mode(),menu.offsetWidth,ask.offsetLeft]');
    assert.deepEqual(await run('layouts'),[stable]);
    await run('clear();shell.remove()');
    await settle();
  }
  await run('measure.disconnect();document.body.append(menu)');
  console.log('PASS 双击与拖选后原生菜单首次可见即带摘记，直接挂载和隐藏后显示均无二次扩宽');
  await press(ref+' strong',3);
  assert.ok(await run('getSelection().toString().trim()===line.textContent'));
  await expectMode('inline');
  // Chrome 三击最后一段后，终点可以落到操作行之后的 aria-hidden 占位上。
  await run('select(first.firstChild,pad)');
  await expectMode('inline');
  await press(save);
  const lastLine = await run('line.textContent');
  assert.equal((await storageRows())[0].text,lastLine);
  assert.ok(await run('getSelection().focusNode===pad && getSelection().focusOffset===0'));
  assert.deepEqual(await marks(),[lastLine]);
  await run('clear()');
  await settle();
  await run('select(pad,first.firstChild)');
  await expectMode('inline');
  assert.equal(await run('buttons()[0].textContent'),'删除摘记');
  await press(save);
  assert.deepEqual(await marks(),[]);
  assert.deepEqual(await storageRows(),[]);
  await run('select(first.firstChild,other.firstChild)');
  await expectMode('inline');
  await run('getSelection().extend(other.firstChild,1)');
  await wait(200);
  await expectMode(null);
  console.log('PASS 三击末段、正反向跨占位选区与外语单按钮菜单，保存、重选和删除精准，真实跨消息仍拒绝');

  await run('menu.remove(); getSelection().selectAllChildren(line)');
  await wait(200);
  await expectMode('floating');
  await run('const original=buttons()[0], before=original.getBoundingClientRect().top; main.scrollTop-=32');
  await expectMode('floating');
  assert.ok(await run('Math.abs(original.getBoundingClientRect().top-before-32)<1'));
  await run('layouts.length=0;measure.observe(menu);requestAnimationFrame(()=>document.body.append(menu))');
  await expectMode('inline');
  assert.deepEqual(await run('layouts.map(item=>item[0])'),[['inline']]);
  await run('measure.disconnect()');
  await send('Emulation.setDeviceMetricsOverride',{width:1160,height:765,deviceScaleFactor:1,mobile:false});
  await run('other.dispatchEvent(new Event("scroll")); main.scrollTop+=16');
  await expectMode('inline');
  await run('menu.hidden=true; menu.style.display="none"');
  await expectMode('floating');
  await run('menu.hidden=false; menu.style.display="flex"');
  await expectMode('inline');
  await run('menu.remove()');
  await expectMode('floating');
  assert.ok(await run('buttons()[0]===original'));
  await run('main.scrollTop=0');
  await expectMode(null);
  await run('main.scrollTop=main.scrollHeight');
  await expectMode('floating');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await run('main.scrollTop-=15;document.body.append(menu)');
  await expectMode(null);
  console.log('PASS 滚动和缩放后保留摘记，独立和原生菜单复用一个按钮，离屏隐藏、回屏恢复、Esc 后不重开');

  await run(`
    clear();
    menu.remove();
    reply.removeAttribute('data-turn-response');
    reply.dataset.markdownAnimated='';
    reply.style.display='contents';
    getSelection().selectAllChildren(line);
  `);
  await wait(200);
  await expectMode('floating');
  await press(save);
  assert.deepEqual(await marks(),[lastLine]);
  await run(`
    clear();
    const final=node('div',line.textContent);
    final.setAttribute('data-final-response','');
    const hiddenText=node('div',line.textContent);
    hiddenText.dataset.turnResponse='reasoning';
    final.prepend(hiddenText);
    reply.replaceWith(final);
  `);
  await settle();
  assert.deepEqual(await marks(),[lastLine]);
  assert.ok(await run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green'))[0].startContainer===final.lastChild"));
  await run('const selectFinal=()=>getSelection().setBaseAndExtent(final.lastChild,0,final.lastChild,final.lastChild.length);selectFinal()');
  await wait(200);
  await expectMode('floating');
  assert.equal(await run('buttons()[0].textContent'),'删除摘记');
  for (const attr of ['reasoning','analysis','tool']) {
    await run(`hiddenText.dataset.turnResponse='${attr}'; getSelection().selectAllChildren(hiddenText)`);
    await wait(170);
    await expectMode(null);
  }
  await run('final.contentEditable="true";selectFinal()');
  await wait(170);
  await expectMode(null);
  console.log('PASS 生成与最终正文均可摘记，高亮避开同文思考区，工具、分析及编辑框不提供摘记');

  // 展开前后的箭头都应指向样式面板，包括宿主菜单靠近视口边缘时的反向展开。
  await mount(4,true);
  const beforePalette = await storageRows();
  await run(`
    const passage = document.querySelector('${ref}');
    passage.textContent = 'Selected text';
    passage.style.cssText = 'position:fixed;top:300px;left:180px';
    const toolbar = document.createElement('div');
    toolbar.dataset.selectionPopup = '';
    toolbar.style.cssText = 'display:flex;position:fixed;top:330px;left:180px';
    const ask = document.createElement('button');
    ask.textContent = '询问 ChatGPT';
    ask.dataset.selectionShortcut = '1';
    toolbar.append(ask);
    document.body.append(toolbar);
    getSelection().selectAllChildren(passage);
    const direction = () => {
      const action = document.querySelector('${save}');
      const matrix = new DOMMatrix(getComputedStyle(action.lastElementChild).transform);
      const panel = document.querySelector('[data-refined-chatgpt-palette]');
      const rect = action.getBoundingClientRect(), box = panel?.getBoundingClientRect();
      return [matrix.a > 0 ? 'up' : 'down',!box ? null : box.bottom <= rect.top ? 'up' : box.top >= rect.bottom ? 'down' : 'overlap'];
    };
  `);
  const expectArrow = async (direction,expanded) => {
    await settle();
    assert.deepEqual(await run('direction()'),[direction,expanded ? direction : null]);
  };
  await expectArrow('down',false);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
  await expectArrow('down',true);
  await send('Emulation.setDeviceMetricsOverride',{width:960,height:380,deviceScaleFactor:1,mobile:false});
  await expectArrow('up',true);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await expectArrow('up',false);
  await run("passage.style.top='70px'; toolbar.style.top='30px'");
  await expectArrow('down',false);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
  await expectArrow('down',true);
  await run("toolbar.remove(); passage.style.top='200px'");
  await expectArrow('up',true);
  assert.equal(await run('getSelection().toString()'),'Selected text');
  assert.deepEqual(await storageRows(),beforePalette);
  console.log('PASS 摘记箭头随样式面板实际方向切换，覆盖上下边缘、窗口缩放、原生及独立按钮');

  // 图表和图片摘记共用文字摘记的章节、搜索、存储与跳转，同文图表按出现顺序区分。
  await send('Emulation.setDeviceMetricsOverride',{width:1380,height:820,deviceScaleFactor:1,mobile:false});
  await mount(4,true);
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  const bookmark = '[data-refined-chatgpt-figure]';
  const diagrams = `
    const reply = document.querySelector('${ref}');
    reply.dataset.messageId = 'answer-6';
    let optionsClicks = 0;
    function diagram(id,label) {
      const panel = document.createElement('div');
      panel.id = id;
      panel.dataset.chatgptMermaidPreview = '';
      const make = tag => document.createElementNS('http://www.w3.org/2000/svg',tag);
      const svg = make('svg'), group = make('g'), text = make('text');
      svg.setAttribute('width',250);
      svg.setAttribute('height',60);
      group.classList.add('node');
      text.setAttribute('y',32);
      text.textContent = '起点和终点';
      group.append(text);
      svg.append(group);
      const options = document.createElement('button');
      options.ariaLabel = label;
      options.textContent = '…';
      options.onclick = () => optionsClicks++;
      panel.append(svg,options,document.createElement('button'));
      return panel;
    }
    const chart1 = diagram('chart1','图表选项'), chart2 = diagram('chart2','Diagram options');
    reply.replaceChildren(chart1,chart2);
    const tool = diagram('tool','图表选项');
    tool.dataset.turnResponse = 'tool';
    reply.append(tool);
    tool.style.position='absolute';
    tool.style.left='0';
    const states = () => Array.from(document.querySelectorAll('${bookmark}'),b => b.ariaPressed);
  `;
  await run(diagrams);
  await settle();
  assert.deepEqual(await run('states()'),['false','false']);
  assert.equal(await run(`chart1.querySelector('${bookmark}').nextSibling.ariaLabel`),'图表选项');
  await press('#chart1 [aria-label="图表选项"]');
  assert.equal(await run('optionsClicks'),1);
  await run(`chart1.querySelector('${bookmark}').click()`);
  assert.deepEqual(await storageRows(),[]);
  await press('#chart2 '+bookmark);
  await settle();
  const [record] = await storageRows();
  assert.deepEqual([record.kind,record.chapter.id,record.offset],['diagram','A-6',1]);
  assert.ok(Number.isSafeInteger(record.createdAt));
  assert.match(record.preview,/^data:image\/webp;base64,/);
  assert.equal(await run('optionsClicks'),1);
  assert.deepEqual(await run('states()'),['false','true']);
  await press('#chart1 '+bookmark);
  await settle();
  assert.deepEqual(await run('states()'),['true','true']);
  await press('#chart1 '+bookmark);
  assert.deepEqual(await storageRows(),[record]);
  await mount(4,true);
  await run(diagrams);
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  assert.deepEqual(await marks(),[]);
  // 提示应在图表的裁剪区外完整显示，工具栏内不残留伪元素。
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point('#chart2 '+bookmark)});
  await settle();
  assert.equal(await run(`getComputedStyle(chart2.querySelector('${bookmark}:hover'),'::after').content`),'none');
  assert.equal(await run("document.querySelector('[data-refined-chatgpt-figure-tip]:popover-open')?.textContent"),'删除图表摘记');
  await run(`
    const nativeOptions = chart2.querySelector('[aria-label="Diagram options"]');
    nativeOptions.remove();
  `);
  await settle();
  assert.ok(await run('!!chart2.querySelector("[data-refined-chatgpt-figure=overlay]")'));
  await run(`
    chart2.removeAttribute('data-chatgpt-mermaid-preview');
    const toolbar = document.createElement('div');
    toolbar.append(nativeOptions,chart2.lastElementChild);
    chart2.append(toolbar);
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  assert.equal(await run('nativeOptions.previousElementSibling.ariaLabel'),'删除图表摘记');
  ui = await outlineControls(send,settle);
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'终点'});
  await settle();
  assert.equal(await ui.read('$(".figure mark").textContent'),'终点');
  assert.ok(await ui.read('$(".figure img").naturalWidth && !$(".ink-edit")'));
  await ui.click('.figure');
  await wait(350);
  assert.deepEqual(await run('[chart1,chart2].map(el=>el.querySelector("svg").getAnimations().length)'),[0,1]);
  await run("chart2.remove()");
  await settle();
  assert.deepEqual(await run('states()'),['false']);
  assert.deepEqual(await storageRows(),[record]);
  console.log('PASS 中英文图表选项与摘记相邻，同文多图分别保存、删除，刷新后按图中文字搜索并跳回原图');

  // 离屏图表只有带围栏源码的占位块，进入视口后整块替换。旧摘记只有同文序号和保存时的位置。
  const legacy = {...record};
  delete legacy.diagramIndex;
  await run(`
    const gap = height => {
      const div = document.createElement('div');
      div.style.height = height+'px';
      return div;
    };
    const pending = () => {
      const shell = gap(96), block = gap(96);
      block.dataset.markdownCopy = 'code-block';
      block.dataset.markdownCopyText = '~~~mermaid\\ngraph TD; A-->B\\n~~~';
      shell.append(block);
      return shell;
    };
    const lead = gap(2200), tail = gap(2400), slot = pending();
    const article = reply.closest('article');
    article.style.height = 'auto';
    main.style.overflowAnchor = 'none';
    reply.replaceChildren(chart1,lead,slot,tail);
    main.scrollTop = main.scrollHeight;
    let target;
    const observePreview = (placeholder,after) => {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry=>entry.isIntersecting)) return;
        observer.disconnect();
        setTimeout(()=>{
          target = diagram('target','图表选项');
          placeholder.replaceWith(target);
          after?.();
        },100);
      },{root:main});
      observer.observe(placeholder);
    };
    observePreview(slot,()=>setTimeout(()=>{
      lead.style.height = '3150px';
      const rebuilt = diagram('rebuilt','图表选项');
      target.replaceWith(rebuilt);
      target = rebuilt;
    },80));
    const centered = () => {
      const box = target?.querySelector('svg').getBoundingClientRect();
      return !!box && Math.abs(box.y+box.height/2-main.getBoundingClientRect().y-main.clientHeight/2)<2;
    };
    chrome.storage.local.set({'excerpts:v1:topic-a':[${JSON.stringify(legacy)}]});
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure img');
  assert.equal(await ui.read('$("nav > div[role=status]:not([hidden])").textContent'),'正在定位原图…');
  await wait(650);
  assert.ok(await run('centered()'),'图表懒加载并重排后应停在目标图，而非保存时的旧位置');
  assert.deepEqual(await run('[chart1,target].map(el=>el.querySelector("svg").getAnimations().length)'),[0,1]);
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 旧摘记从长回答底部点击缩略图，加载原位图表并在重排后对准重建的原图');

  // 保存时第一张图还没挂载，回访时恰好反过来。两图文字相同，不能把第一张当成目标。
  await run(`
    const firstSlot = pending();
    chart1.replaceWith(firstSlot);
  `);
  await settle();
  assert.deepEqual(await run('states()'),['true'],'前一张同名图卸载后，第二张的旧摘记仍应生效');
  await run(`
    article.dataset.virtualizedTurn = 'true';
    article.dataset.turnKey = 'turn-6';
    chrome.storage.local.set({'excerpts:v1:topic-a':[]});
  `);
  await settle();
  await press('#rebuilt '+bookmark);
  const [second] = await storageRows();
  assert.deepEqual([second.diagramIndex,second.offset],[1,0]);
  assert.doesNotMatch(JSON.stringify(second),/graph TD/);
  await run(`
    firstSlot.replaceWith(chart1);
    const secondSlot = pending();
    target.replaceWith(secondSlot);
    main.scrollTop = main.scrollHeight;
    observePreview(secondSlot);
    chrome.storage.local.set({outlineJumpMode:'smooth'});
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false']);
  await ui.click('.excerpts');
  await ui.click('.figure span');
  await wait(1050);
  assert.ok(await run('centered()'));
  assert.deepEqual(await run('states()'),['false','true']);
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 同文图表先后加载次序颠倒，点击标题平滑跳转至第二张，摘记按钮不串图');

  // 虚拟轮次收缩后，原图在回答内的偏移已超过整轮占位高度。
  await run(`
    const prompt = reply.previousElementSibling;
    const spacer = gap(5000);
    article.after(spacer);
    article.replaceChildren();
    article.style.height = '220px';
    main.scrollTop = main.scrollHeight;
    const showTurn = new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      showTurn.disconnect();
      article.style.height = 'auto';
      article.append(prompt,reply);
    },{root:main});
    showTurn.observe(article);
    chrome.storage.local.set({outlineJumpMode:'fast'});
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure');
  await wait(460);
  assert.ok(await run('reply.isConnected && centered()'),'先加载收缩的整轮占位，再定位回答深处的图');
  assert.ok(await ui.read('$("nav").hidden'));
  console.log('PASS 整轮卸载并收缩后重新载入，跳到回答深处的原图');

  await run(`
    spacer.remove();
    const late = pending();
    target.replaceWith(late);
    main.scrollTop = main.scrollHeight;
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:220,y:360,deltaX:0,deltaY:300});
  await settle();
  await run('const manual = main.scrollTop; target = diagram("late","图表选项"); late.replaceWith(target)');
  await wait(350);
  assert.ok(await run('main.scrollTop === manual && !centered() && !target.querySelector("svg").getAnimations().length'));
  assert.deepEqual(await storageRows(),[second]);
  await ui.click('.close');
  console.log('PASS 用户接管滚动后，迟到的图表不再抢回位置');

  // 原位置的图已被修改，其他回答及同一回答的另一张同名图均不能替代它。
  await run(`
    target.querySelector('text').textContent = '另一张图';
    const other = diagram('other-turn','图表选项');
    article.nextElementSibling.lastElementChild.append(other);
    main.scrollTop = main.scrollHeight;
    const beforeMissing = main.scrollTop;
  `);
  await settle();
  await ui.click('.excerpts');
  await ui.click('.figure');
  await wait(2650);
  assert.ok(await ui.read('$("nav > div[role=status]:not([hidden])").textContent.includes("原图未加载或已变更")'));
  assert.ok(await run('main.scrollTop === beforeMissing && [chart1,target,other].every(el => !el.querySelector("svg").getAnimations().length)'));
  assert.deepEqual(await storageRows(),[second]);
  await ui.click('.close');
  await run('other.remove()');
  console.log('PASS 原图已更改时不跳到同名图，返回原位置并保留摘记');

  await run(`
    article.removeAttribute('data-virtualized-turn');
    article.removeAttribute('data-turn-key');
    article.style.height = '240px';
    main.style.overflowAnchor = '';
    const img = new Image(), source = document.createElement('canvas');
    source.width = 400;
    source.height = 240;
    source.getContext('2d').fillRect(0,0,200,120);
    img.alt = '生成的图片';
    img.src = source.toDataURL() + '#SIGNED_SECRET';
    img.width = 200;
    const zoom = document.createElement('button');
    zoom.append(img);
    reply.replaceChildren(zoom);
    const user = reply.previousElementSibling;
    user.append(img.cloneNode());
    img.decode();
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false']);
  const imageBtn = await point(bookmark);
  assert.ok(await run(`img.getBoundingClientRect().right > ${imageBtn.x} && img.getBoundingClientRect().left < ${imageBtn.x} &&
    document.elementFromPoint(${imageBtn.x},${imageBtn.y}).matches('${bookmark}')`));
  await press(bookmark);
  const imageRows = await storageRows();
  assert.equal(imageRows[0].kind,'image');
  assert.match(imageRows[0].preview,/^data:image\/webp;base64,/);
  assert.doesNotMatch(JSON.stringify(imageRows),/SIGNED_SECRET|image\/png/);
  await run(`
    const canvasPanel = diagram('canvas-panel','图表选项');
    const canvas = document.createElement('canvas');
    canvas.ariaLabel = '暂无预览';
    canvas.width=240;
    canvas.height=90;
    canvasPanel.firstElementChild.replaceWith(canvas);
    reply.replaceChildren(canvasPanel);
    rejectWrites=true;
  `);
  await settle();
  await press(bookmark);
  assert.deepEqual(await storageRows(),imageRows);
  assert.deepEqual(await run('states()'),['false']);
  assert.match(await run(`document.querySelector('${bookmark}').dataset.figureStatus`),/未保存.*空间已满.*摘记列表/);
  await run('rejectWrites=false');
  await press(bookmark);
  assert.equal((await storageRows())[0].preview,null);
  await ui.click('.excerpts');
  assert.ok(await ui.read('$(".figure svg") && $(".figure").textContent.includes("暂无预览")'));
  await ui.click('.figure');
  await wait(360);
  assert.equal(await run('canvas.getAnimations().length'),1);
  await press(bookmark);
  assert.deepEqual(await storageRows(),imageRows);
  await run('visit("/c/topic-b",4,"B")');
  await settle();
  assert.deepEqual(await run('states()'),[]);
  assert.deepEqual(await storageRows(),imageRows);
  console.log('PASS 生成图片入口避开放大按钮与用户上传图，不存原始地址，写入失败可重试，无缩略图仍可定位');

  // 整表测试。水平滚动区和操作行并列，原生复制、展开和文字摘记各自独立。
  await mount(4,true);
  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  const tables = `
    const reply = document.querySelector('${ref}');
    reply.dataset.messageId='answer-6';
    reply.parentElement.style.height='auto';
    let copied=0;
    const fixture=trustedTypes.createPolicy('test-table',{createHTML:html=>html});
    function makeTable(id,name) {
      const panel=document.createElement('div');
      panel.id=id;
      panel.setAttribute('data-markdown-table','');
      panel.style.cssText='position:relative;padding-top:42px;margin-bottom:8px';
      panel.innerHTML=fixture.createHTML('<div data-horizontal-scroll style="overflow-x:auto"><table style="min-width:800px;text-align:left">'+
        '<thead><tr><th>指标</th><th>上海</th><th>北京</th><th>杭州</th></tr></thead>'+
        '<tbody><tr><td>延迟</td><td>20 ms</td><td>18 ms</td><td>16 ms</td></tr>'+
        '<tr><td>请求数</td><td>120</td><td>95</td><td>84</td></tr>'+
        '<tr><td>状态</td><td>正常</td><td>正常</td><td>跨区域网络监控的最新结果为<code>'+name+'</code><span hidden>SECRET</span></td></tr></tbody></table></div>'+
        '<div data-block-actions data-markdown-copy style="position:absolute;right:0;top:0;display:flex">'+
        '<div style="display:flex"><button aria-label="复制表格">复制</button><button aria-label="展开表格">展开</button></div></div>');
      panel.querySelector('button').onclick=()=>copied++;
      return panel;
    }
    const first=makeTable('north','正常'),second=makeTable('south','待复查');
    reply.replaceChildren(first,second);
    second.firstChild.scrollLeft=30;
    main.scrollTop=main.scrollHeight;
    const states=()=>Array.from(reply.querySelectorAll('${bookmark}'),b=>b.ariaPressed);
  `;
  const tableBtn = '#south '+bookmark;
  await run(tables);
  await settle();
  assert.deepEqual(await run('states()'),['false','false']);
  assert.ok(await run(`second.querySelector('[data-block-actions] ${bookmark}').nextSibling.ariaLabel==='复制表格' &&
    !second.querySelector('table ${bookmark}') && second.firstChild.scrollLeft===30`));
  await press('#south [aria-label="复制表格"]');
  assert.equal(await run('copied'),1);
  await press(tableBtn);
  assert.deepEqual(await run('states()'),['false','true']);
  const [savedTable] = await storageRows();
  assert.deepEqual([savedTable.kind,savedTable.chapter.id],['table','A-6']);
  assert.match(savedTable.text,/表格 · 4 × 4\n指标\t上海\t北京\t杭州[\s\S]*待复查$/);
  assert.equal(await run('copied'),1);
  await mount(4,true);
  await run(tables);
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  // 操作行延迟重建时保留书签，随后迁入原位置。
  await run("const tools=second.lastChild; tools.remove()");
  await settle();
  assert.ok(await run("!!second.querySelector('[data-refined-chatgpt-figure=overlay]')"));
  await run("second.append(tools);main.scrollTop=0");
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  assert.equal(await ui.read('$(".table-preview").children.length'),3);
  await send('Input.insertText',{text:'待复查'});
  await settle();
  assert.equal(await ui.read('$(".table-preview mark").textContent'),'待复查');
  assert.ok(await ui.read('$(".table-preview mark").parentElement.textContent.startsWith("…")'));
  assert.ok(await ui.read('$(".table-preview").textContent.includes("杭州")'));
  await ui.move('.quote.table');
  assert.equal(await ui.read('$(".quote-full .table-preview").children.length'),4);
  assert.ok(await ui.read('$(".quote-full mark").parentElement.textContent.startsWith("跨区域")'));
  await ui.click('.quote.table');
  await wait(480);
  assert.deepEqual(await run('[first,second].map(p=>p.querySelector("table").getAnimations().length)'),[0,1]);
  await run('getSelection().selectAllChildren(second.querySelector("code"))');
  await wait(240);
  await press(save);
  await run('getSelection().removeAllRanges()');
  await settle();
  assert.deepEqual(await marks(),['待复查']);
  await press(tableBtn);
  assert.deepEqual(await run('states()'),['false','false']);
  assert.deepEqual((await storageRows()).map(r=>r.text),['待复查']);
  assert.deepEqual(await marks(),['待复查']);
  console.log('PASS 横向表格、工具栏重建、跨刷新搜索末行末列、悬停完整表格、跳回原表及独立保存单元格文字');

  await run('reply.dataset.streaming="true"');
  await press(tableBtn);
  await run(`
    const body=second.querySelector('tbody');
    body.append(body.rows[0].cloneNode(true));
    delete reply.dataset.streaming;
    second.replaceWith(second.cloneNode(true));
    main.scrollTop=main.scrollHeight;
  `);
  await settle();
  assert.deepEqual(await run('states()'),['false','true']);
  assert.equal((await storageRows())[0].text,savedTable.text);
  await press(tableBtn);
  assert.deepEqual(await run('states()'),['false','false']);
  console.log('PASS 生成时摘记整表，追加表格行及节点重建后仍匹配原表，保存的快照不被改写');

  await run("chrome.storage.local.set({'excerpts:v1:topic-a':[]})");
  await run(`
    reply.innerHTML=fixture.createHTML(
      '<div data-code-block data-markdown-copy="code-block" data-language="json" style="overflow:clip;border-radius:24px;border:1px solid #ddd;background:#eee">'+
      '<div style="position:sticky;top:0;height:48px;display:flex;align-items:center;justify-content:flex-end;padding-right:6px">'+
      '<div data-code-block-controls style="display:flex;gap:1px">'+
      '<button style="width:36px;height:36px" aria-label="Wrap">↵</button>'+
      '<button style="width:36px;height:36px" aria-label="Copy code">⧉</button></div></div>'+
      '<code>{\\n  "hits": 12\\n}</code></div>'+
      '<div data-math-display="true" data-math-source="x+y" style="text-align:center;padding:10px">'+
      '<span class="katex-display"><span class="katex"><math display="block"><mi>x</mi><mo>+</mo><mi>y</mi></math></span></span></div>'+
      '<div><a download="summary.csv" href="sandbox:/mnt/data/summary.csv?secret=TOKEN">下载</a></div>'+
      '<div><audio aria-label="朗读" controls></audio></div>'+
      '<div><video aria-label="演示" controls width="220" height="90"></video></div>'+
      '<div><canvas width="180" height="80" aria-label="访问量"></canvas></div>'+
      '<div><svg role="img" width="180" height="80"><title>趋势</title><rect width="80" height="60"/></svg></div>'+
      '<a href="https://example.test">普通链接</a><code>inline</code><span data-math-display="false">x</span>'+
      '<span data-testid="chatgpt-citation"><a download href="https://example.test"><svg role="img" width="98" height="98"></svg></a></span>'+
      '<div data-code-block><div class="cm-content"><div class="cm-line">partial</div><div class="cm-gap"></div></div></div>'+
      '<button><svg role="img" width="98" height="98"></svg></button>');
    reply.querySelector('canvas').getContext('2d').fillRect(0,0,48,48);
    main.scrollTop=main.scrollHeight;
  `);
  await settle();
  assert.deepEqual(await run(`Array.from(reply.querySelectorAll('${bookmark}'),b=>b.dataset.figureKind)`),
    ['code','formula','file','audio','video','chart','chart']);
  assert.ok(await run(`reply.querySelector('[data-code-block-controls] ${bookmark}').nextSibling.ariaLabel==='Copy code'`));
  const codeBtn = '[data-figure-kind=code]';
  const hoverTool = async selector => {
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(selector)});
    await settle();
  };
  await run(`
    const codeButton=reply.querySelector('${codeBtn}');
    const codePanel=codeButton.closest('[data-code-block]');
    const toolTip=()=>document.querySelector('[data-refined-chatgpt-figure-tip]:popover-open');
    codePanel.scrollIntoView({block:'center'});
  `);
  await settle();
  await hoverTool(codeBtn);
  assert.equal(await run('toolTip()?.textContent'),'摘记代码块');
  assert.ok(await run(`toolTip().getBoundingClientRect().bottom <= codePanel.getBoundingClientRect().top &&
    getComputedStyle(toolTip()).pointerEvents==='none' && !codePanel.contains(toolTip()) &&
    [...codeButton.parentElement.children].every(b=>b.offsetHeight===36 && b.offsetWidth===36)`));
  // 在气泡的内边距命中实际绘制层，避免矩形尺寸正常但整段文字被宿主裁掉。
  const tipPoint=await run('(()=>{const r=toolTip().getBoundingClientRect();return {x:Math.round(r.left+8),y:Math.round(r.top+r.height/2)}})()');
  const {backendNodeId}=await send('DOM.getNodeForLocation',{...tipPoint,ignorePointerEventsNone:true});
  assert.ok((await send('DOM.describeNode',{backendNodeId})).node.attributes.includes('data-refined-chatgpt-figure-tip'));
  await hoverTool('[aria-label="Wrap"]');
  assert.equal(await run('toolTip()'),null);
  await run('codePanel.scrollIntoView({block:"start"});codeButton.previousElementSibling.focus()');
  await settle();
  for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await settle();
  assert.ok(await run(`document.activeElement===codeButton && toolTip()?.getBoundingClientRect().top >=
    codeButton.getBoundingClientRect().bottom && toolTip().getBoundingClientRect().right <= main.getBoundingClientRect().right`));
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  assert.equal(await run('toolTip()'),null);
  console.log('PASS 代码块裁剪区外绘制完整提示，原生操作不受阻，键盘聚焦时避让顶部，移开和 Esc 关闭');
  const blockButtons = ['[data-figure-kind=code]','[data-math-display=true]','a[download]','audio','video','canvas','svg[role=img]'];
  for (const selector of blockButtons) {
    const button = selector===blockButtons[0] ? selector : selector+' + '+bookmark;
    await run(`reply.querySelector('${selector}').scrollIntoView({block:'center'})`);
    await settle();
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(selector)});
    await settle();
    const {x,y} = await point(button);
    assert.ok(await run(`document.elementFromPoint(${x},${y})===document.querySelector('${button}')`),selector);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await press(button);
    await settle();
    if (selector === codeBtn) assert.equal(await run('toolTip()?.textContent'),'已摘记');
  }
  const blockRows = await storageRows();
  assert.deepEqual(blockRows.map(row=>row.kind),['chart','chart','video','audio','file','formula','code']);
  assert.equal(blockRows.at(-1).text,'代码块 · json\n{\n  "hits": 12\n}');
  assert.equal(blockRows[5].text,'公式\nx+y');
  assert.equal(blockRows[4].text,'文件 · summary.csv');
  assert.doesNotMatch(JSON.stringify(blockRows),/TOKEN|sandbox:|partial|普通链接/);
  assert.deepEqual(await run('states()'),Array(7).fill('true'));
  await ui.click('.excerpts');
  await send('Input.insertText',{text:'访问量'});
  await settle();
  assert.equal(await ui.read('$(".figure mark").textContent'),'访问量');
  await ui.click('.figure');
  await wait(380);
  assert.deepEqual(await run('["canvas","svg[role=img]"].map(s=>reply.querySelector(s).getAnimations().length)'),[1,0]);
  console.log('PASS 独立公式、代码块、音视频、生成文件和两种绘图分别保存，跳转不串图，排除行内、图标、引用和部分加载的代码');

  // 同一段跨标题、引用和列表的选区，分别验证临时失败、空间不足与失效标签页。
  await mount(4,true);
  await run(`
    chrome.storage.local.set({'excerpts:v1:topic-a':[]});
    const answer=document.querySelector('${ref}');
    const html=trustedTypes.createPolicy('test-error',{createHTML:v=>v});
    answer.innerHTML=html.createHTML('<h3>2.1 行动预测</h3><p>优先回答</p><blockquote>选择工具</blockquote><ul><li>第一项</li><li>第二项</li></ul>');
    const selectAnswer=()=>getSelection().selectAllChildren(answer);
    const button=()=>document.querySelector('${save}');
    const errorTip=()=>document.querySelector('[data-refined-chatgpt-excerpt-error]');
    const native=document.createElement('div');
    native.style.cssText='position:fixed;display:flex;left:250px;top:'+(answer.getBoundingClientRect().top-36)+'px';
    native.append(document.createElement('button'));
    native.firstChild.textContent='询问 ChatGPT';
    document.body.append(native);
    rejectWrites='Unavailable';
    selectAnswer();
  `);
  await wait(210);
  const pickStyle = async selector => {
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...await point(save)});
    await settle();
    await (await outlineControls(send,settle,'[data-refined-chatgpt-palette]')).click(selector);
  };
  const original = await run('getSelection().toString()');
  await pickStyle('[data-line=wavy]');
  assert.ok(await run(`native.firstChild===button() && button().textContent==='重试' &&
    errorTip().matches(':popover-open') && errorTip().getBoundingClientRect().bottom <= button().getBoundingClientRect().top`));
  assert.match(await run('errorTip().textContent'),/未保存.*选区和样式/);
  assert.equal(await run('getSelection().toString()'),original);
  assert.deepEqual(await storageRows(),[]);
  await press(save);
  assert.match(await run('errorTip().textContent'),/仍失败.*刷新/);
  await run('rejectWrites=false');
  await press(save);
  assert.ok(await run("!errorTip() && button().textContent==='已摘记'"));
  assert.deepEqual((await storageRows()).map(row=>[row.text,row.line]),[[original,'wavy']]);
  await run('getSelection().removeAllRanges();native.remove()');
  await settle();
  await run("rejectWrites='Resource::kQuotaBytes quota exceeded'; selectAnswer()");
  await wait(200);
  await pickStyle('[data-color=pink]');
  assert.match(await run('errorTip().textContent'),/样式未保存.*空间已满/);
  assert.equal((await storageRows())[0].color,'green');
  await run('rejectWrites=false');
  await press(save);
  assert.deepEqual((await storageRows()).map(row=>[row.line,row.color]),[['wavy','pink']]);
  assert.ok(await run("!errorTip() && button().textContent==='样式已保存'"));
  await press(save,2);
  assert.equal((await storageRows()).length,1);
  console.log('PASS 原生菜单跨段摘记失败保留选区和笔型，连续失败提示升级，独立菜单重试改色不会误删');

  await run(`
    getSelection().removeAllRanges();
    chrome.i18n.getUILanguage=()=> 'en';
    window.dispatchEvent(new Event('languagechange'));
    let attempts=0;
    chrome.storage.local.get=()=>{attempts++; throw Error('Extension context invalidated.')};
  `);
  await settle();
  await run("getSelection().selectAllChildren(answer.querySelector('h3'))");
  await wait(200);
  await press(save);
  assert.match(await run('button().ariaLabel'),/disconnected.*drafts.*refresh this tab/i);
  assert.ok(await run("button().ariaDisabled==='true' && errorTip().getAttribute('role')==='alert'"));
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});
  await send('Emulation.setDeviceMetricsOverride',{width:310,height:520,deviceScaleFactor:1,mobile:false});
  await settle();
  assert.ok(await run(`(()=>{
    const tip=errorTip(),box=tip.getBoundingClientRect(),control=button().getBoundingClientRect();
    return box.left>=0 && box.right<=innerWidth && box.top>=0 && box.bottom<=innerHeight &&
      (box.bottom<=control.top || box.top>=control.bottom) && tip.scrollWidth<=tip.clientWidth &&
      getComputedStyle(tip).backgroundColor==='rgb(50, 50, 52)';
  })()`));
  const attemptsBefore=await run('attempts');
  await press(save);
  assert.equal(await run('attempts'),attemptsBefore);
  assert.equal((await storageRows()).length,1);
  await run('getSelection().removeAllRanges()');
  await settle();
  assert.ok(await run('!button() && !errorTip()'));
  await send('Emulation.setEmulatedMedia',{features:[]});
  await send('Emulation.setDeviceMetricsOverride',{width:1380,height:820,deviceScaleFactor:1,mobile:false});
  console.log('PASS 扩展失效的旧标签提示保留草稿并刷新当前页，不重复写入，取消选区后提示消失');

  // 新版首轮思考。动画结束时可见的说明保留 Markdown 属性，正式回答开始后折叠。
  await mount(1,true);
  await run(`
    const buildTurn=()=>{
      visit('/c/first-turn',1);
      const article=main.querySelector('article');
      article.style.height='auto';
      article.dataset.turnKey='first';
      article.dataset.talvtTurnState='in_progress';
      const fixture=trustedTypes.createPolicy('think',{createHTML:v=>v});
      article.innerHTML=fixture.createHTML('<div data-turn-transcript><div data-chatgpt-user-message>比较两种方案</div>'+
        '<div id="history"><div data-transcript-key="chatgpt-reasoning-group-0-1">'+
        '<div data-selected-text-overlay-target data-markdown-text-style="assistant-message"><p id="thought">比较两个指标</p></div></div></div>'+
        '<div data-turn-response="delegated"><p id="tool">正在搜索 14 个网站</p></div>'+
        '<button data-turn-disclosure-button aria-expanded="false">思考了 20 秒</button>'+
        '<div data-turn-response="answer"><div data-chatgpt-assistant-response><p id="body">比较两个指标</p></div></div></div>');
      main.scrollTop=main.scrollHeight;
      const history=article.querySelector('#history'), disclosure=article.querySelector('button');
      const toggle=open=>{
        history.dataset.historySection='recap:initial';
        history.dataset.open=String(open);
        history.inert=!open;
        history.ariaHidden=String(!open);
        history.style.display=open?'block':'none';
        disclosure.ariaExpanded=String(open);
      };
      disclosure.onclick=()=>{opens++;setTimeout(()=>toggle(true),70)};
      return toggle;
    };
    let opens=0;
    const toggle=buildTurn();
    const select=id=>getSelection().selectAllChildren(document.getElementById(id));
    const ask=document.createElement('button');
    const menu=document.createElement('div');
    menu.dataset.selectionPopup='';
    menu.style.cssText='display:flex;position:fixed;left:340px;top:'+(document.querySelector('#thought').getBoundingClientRect().top-35)+'px';
    ask.textContent='询问 ChatGPT';
    menu.append(ask);
    document.body.append(menu);
    select('thought');
  `);
  await wait(220);
  assert.ok(await run("ask.previousElementSibling?.textContent==='笔记' && ask.previousElementSibling.previousElementSibling?.textContent==='摘记'"));
  await press(save);
  const thoughtRows = () => run("state()['excerpts:v1:first-turn']");
  const [thinking] = await thoughtRows();
  assert.equal(thinking.text,'比较两个指标');
  assert.equal(thinking.thought,1);
  assert.doesNotMatch(JSON.stringify(thinking),/正在搜索/);
  const markedIds = () => run("Array.from(CSS.highlights.get('refined-chatgpt-excerpt-highlight-green')||[],r=>r.startContainer.parentElement.id)");
  assert.deepEqual(await markedIds(),['thought']);
  await run("menu.remove();select('tool')");
  await wait(190);
  assert.equal(await run(`!!document.querySelector('${save}')`),false);
  await run(`
    toggle(false);
    getSelection().removeAllRanges();
    document.querySelector('[data-transcript-key]').dataset.transcriptKey='chatgpt-reasoning-group-0';
    main.querySelector('article').dataset.talvtTurnState='complete';
  `);
  await settle();
  assert.deepEqual(await markedIds(),[]);
  assert.equal(await run('opens'),0);
  await run("select('body')");
  await wait(190);
  assert.equal(await run(`document.querySelector('${save}').textContent`),'摘记');
  await press(save);
  assert.equal((await thoughtRows()).length,2);
  await run('getSelection().removeAllRanges()');
  await settle();
  ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  assert.equal(await ui.read('$(".quote .thought").textContent'),'思考');
  await send('Input.insertText',{text:'思考'});
  await settle();
  assert.equal(await ui.read('$(".count").textContent'),'1/2');
  await ui.click('.quote');
  await wait(650);
  assert.equal(await run('opens'),1);
  assert.deepEqual((await markedIds()).sort(),['body','thought']);
  await run("select('thought')");
  await wait(190);
  assert.equal(await run(`document.querySelector('${save}').textContent`),'删除摘记');
  await press(save);
  assert.deepEqual(await markedIds(),['body']);
  assert.equal((await thoughtRows()).length,1);
  console.log('PASS 思考说明可从原生菜单摘记，折叠后保留并按需展开，搜索和删除不影响同文正式回答');
}
