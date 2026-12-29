import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';
import {prepareLab} from './lab.mjs';
import {outlineControls} from './outline.mjs';

export async function checkPlatforms(send,evaluate,dir) {
  const page=prepareLab(dir);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const settle=()=>evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
  async function until(expr) {
    for (let i=0;i<80;i++) {
      if (await evaluate(expr)) return;
      await wait(30);
    }
    throw Error('等待超时 '+expr+' '+JSON.stringify(await evaluate('[location.href,document.body.innerText.slice(0,120),globalThis.lab?.copies.length]')));
  }
  async function load(url) {
    await send('Page.navigate',{url});
    await until('location.href==='+JSON.stringify(url)+' && document.readyState==="complete"');
    await settle();
  }
  async function mouse(selector,click=true) {
    const pos=await evaluate(`(()=>{
      const el=document.querySelector(${JSON.stringify(selector)}), r=el?.getBoundingClientRect();
      return r?.width ? {x:r.left+r.width/2,y:r.top+r.height/2} : null;
    })()`);
    assert.ok(pos,selector);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos});
    if (click) for (const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    }
    await settle();
  }
  const copyHost='[data-refined-chatgpt-copy]';
  const saveButton='[data-refined-chatgpt-excerpt]';
  const mark='CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")';
  async function select(selector) {
    await evaluate(`getSelection().selectAllChildren(document.querySelector(${JSON.stringify(selector)}))`);
    await until('!!document.querySelector("'+saveButton+'")');
    await settle();
  }
  async function saveText() {
    await select('.passage');
    await evaluate('document.querySelector("'+saveButton+'").click()');
    assert.equal(await evaluate('!!'+mark),false,'脚本点击不应保存');
    await mouse(saveButton);
    await until(mark+'?.size===1');
    await evaluate('getSelection().removeAllRanges()');
    await settle();
  }
  const width=width=>send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
  const count='document.querySelectorAll("'+copyHost+'").length';
  const labels='rows.map(r=>r.title)';
  const answerHost='[data-refined-chatgpt-answer-outline]';
  const routes={chatgpt:'https://chatgpt.com/c/',kimi:'https://www.kimi.com/chat/',
    deepseek:'https://chat.deepseek.com/a/chat/s/',gemini:'https://gemini.google.com/app/',claude:'https://claude.ai/chat/'};
  const previous={};
  for (const [site,base] of Object.entries(routes)) {
    console.log('合成夹具 '+site+' · 真实站点未验证');
    const prefix=site==='chatgpt'?'':site+':';
    const outline='outline:v1:'+prefix+'demo-a', key='excerpts:v1:'+prefix+'demo-a';
    const notes='lab.state()['+JSON.stringify(key)+']';
    await width(1440);
    await load(page+'?site='+site);
    assert.equal(await evaluate('RefinedChatGPTPlatforms.key'),site);
    assert.equal(await evaluate('RefinedChatGPTPlatforms.keyFor(lab.route)'),outline);
    assert.equal(await evaluate('RefinedChatGPTPlatforms.sourceURL(RefinedChatGPTPlatforms.key,"demo-a")'),base+'demo-a');
    assert.equal(await evaluate(count),3);
    assert.equal(await evaluate('document.querySelectorAll("[data-figure-kind=table]").length'),3);
    assert.equal(await evaluate('document.querySelectorAll("[data-figure-kind=code]").length'),3);
    const left=await outlineControls(send,settle,answerHost);
    assert.deepEqual(await left.read(labels),['先统一观测时间','计算温差']);
    const ui=await outlineControls(send,settle);
    await ui.click('.open');
    assert.deepEqual(await ui.read(labels),['A · 怎样比较两个样地的温度？','A · 为什么要保留每天的记录？','A · 能否把测量方法写成清单？']);
    if (process.env.PLATFORM_PREVIEW) {
      const {data}=await send('Page.captureScreenshot');
      writeFileSync(process.env.PLATFORM_PREVIEW+'-'+site+'.png',Buffer.from(data,'base64'));
    }
    await ui.click('.search input');
    await send('Input.insertText',{text:'清单'});
    await settle();
    assert.equal(await ui.read('rows.length'),1);
    await ui.click('.clear');
    await ui.click('.item:nth-child(2)');
    await until('lab.main.scrollTop>300');
    await settle();
    assert.equal(await left.read('rows[0].title'),'按天记录差异');
    await left.click('li:nth-child(2) button');
    await until('document.querySelectorAll("h3:not(.sr-only)")[1].getBoundingClientRect().top<250');
    await evaluate('lab.main.scrollTop=0');
    await settle();
    const tools=await outlineControls(send,settle,copyHost);
    await tools.click('.markdown');
    await until('lab.copies.length===1');
    const md=await evaluate('lab.copies[0].text');
    for (const text of ['## 先统一观测时间','林缘','18 °C','const delta','x^2']) assert.ok(md.includes(text),md);
    assert.doesNotMatch(md,/NOISE|为什么|现场记录清单|按天记录差异/);
    await tools.click('.feishu');
    await until('lab.copies.length===2');
    assert.match(await evaluate('lab.copies[1].html'),/<table/);
    await select('.passage');
    await tools.click('.markdown');
    assert.equal(await evaluate('lab.copies[2]?.text.trim()'),'每天八点同时读数');
    await evaluate('getSelection().removeAllRanges()');
    await settle();
    await mouse('.katex math',false);
    await tools.click('.source button');
    assert.equal(await evaluate('lab.copies[3]?.text'),'x^2');
    await mouse('table',false);
    await mouse('[data-figure-kind=table]');
    await until(notes+'?.[0].kind==="table"');
    assert.match(await evaluate(notes+'[0].text'),/林缘/);
    await saveText();
    assert.equal(await evaluate(notes+'.length'),2);
    assert.equal(await evaluate(notes+'[0].text'),'每天八点同时读数');
    await mouse('#redraw');
    assert.equal(await evaluate(count),3);
    assert.equal(await evaluate(mark+'?.size'),1);
    assert.equal(await evaluate('document.querySelectorAll("[data-figure-kind=table][aria-pressed=true]").length'),1);
    await evaluate('lab.main.scrollTop=lab.main.scrollHeight');
    await settle();
    await ui.click('.excerpts');
    await ui.click('.quote');
    await until('lab.main.scrollTop<200');
    assert.ok(await evaluate('document.querySelector(".passage").getBoundingClientRect().top>0'));
    console.log('PASS '+site+' · 双目录、搜索和跳转、整条与选区 Markdown、富文本、悬停 TeX、表格与文字摘记、重绘恢复和回跳');
    await evaluate('lab.main.scrollTop=0; void lab.stream(220)');
    await until('document.querySelector(".reply h2")?.textContent==="先统一"');
    await settle();
    const live=await outlineControls(send,settle,answerHost);
    assert.equal(await live.read('Boolean($("nav[aria-busy=true]"))'),true);
    assert.deepEqual(await live.read(labels),['先统一']);
    await until('document.querySelector(".reply h2")?.textContent==="先统一观测时间"');
    await settle();
    assert.equal(await live.read('$("nav").ariaBusy'),'true');
    assert.deepEqual(await live.read(labels),['先统一观测时间']);
    await until('!!document.querySelector(".reply")?.querySelector("h3")');
    await settle();
    assert.equal(await live.read('$("nav").ariaBusy'),'true');
    assert.deepEqual(await live.read(labels),['先统一观测时间','计算温差']);
    // ChatGPT 的旧版角色容器在流式时保留复制，其他适配站等待生成结束。
    assert.equal(await evaluate(count),site==='chatgpt'?3:2);
    await until('document.querySelector("#status").textContent.includes("生成结束")');
    await settle();
    assert.deepEqual(await live.read(labels),['先统一观测时间','计算温差']);
    assert.equal(await live.read('$("nav").ariaBusy'),'false');
    assert.equal(await evaluate(count),3);
    assert.equal(await evaluate(mark+'?.size'),1);
    if (site!=='chatgpt') {
      await evaluate('void lab.stream(220,true)');
      await until(count+'===2');
      await until('document.querySelector(".reply h2")?.textContent==="先统一"');
      await settle();
      assert.equal(await live.read('$("nav").ariaBusy'),'true');
      assert.deepEqual(await live.read(labels),['先统一']);
      await until('document.querySelector(".reply h2")?.textContent==="先统一观测时间"');
      await settle();
      assert.equal(await live.read('$("nav").ariaBusy'),'true');
      assert.deepEqual(await live.read(labels),['先统一观测时间']);
      assert.equal(await evaluate(count),2);
      await until('!!document.querySelector(".reply")?.querySelector("h3")');
      await settle();
      assert.equal(await live.read('$("nav").ariaBusy'),'true');
      assert.deepEqual(await live.read(labels),['先统一观测时间','计算温差']);
      await until('document.querySelector("#status").textContent.includes("生成结束")');
      await settle();
      assert.equal(await evaluate(count),3);
      assert.equal(await evaluate(mark+'?.size'),1);
      assert.deepEqual(await live.read(labels),['先统一观测时间','计算温差']);
      assert.equal(await live.read('$("nav").ariaBusy'),'false');
    }
    await ui.click('.open');
    await ui.click('.settings');
    await ui.click('.panel-transparency');
    assert.equal(await evaluate('lab.state()['+JSON.stringify(prefix+'outlineTransparency')+']'),50);
    await ui.click('.jump-smooth');
    assert.equal(await evaluate('lab.state()['+JSON.stringify(prefix+'outlineJumpMode')+']'),'smooth');
    const saved=await evaluate('lab.state()');
    assert.equal(saved[outline].rows.length,3);
    assert.doesNotMatch(JSON.stringify(saved[outline]),/QUERY_SECRET|HASH_SECRET|NOISE|同时读数|delta/);
    assert.doesNotMatch(JSON.stringify(saved[key]),/QUERY_SECRET|HASH_SECRET|NOISE|delta|https:/);
    for (const [k,value] of Object.entries(previous)) assert.deepEqual(saved[k],value);
    await evaluate('lab.visit("b",520)');
    await settle();
    assert.equal(await evaluate('!!'+mark),false);
    assert.equal(await evaluate('!!document.querySelector("[data-refined-chatgpt-outline]")'),false);
    assert.equal(await evaluate(count),0,'旧回答不能继续复制');
    assert.equal(await evaluate('document.querySelectorAll("[data-figure-kind]").length'),0);
    await evaluate('getSelection().selectAllChildren(document.querySelector(".passage"))');
    await wait(160);
    assert.equal(await evaluate('!!document.querySelector("'+saveButton+'")'),false,'旧选区不能写进新对话');
    await evaluate('getSelection().removeAllRanges()');
    await wait(230);
    assert.equal(await evaluate('lab.state()['+JSON.stringify(outline.slice(0,-1)+'b')+']'),undefined);
    await until('document.querySelector(".question").textContent.startsWith("B")');
    await settle();
    const second=await outlineControls(send,settle);
    assert.equal(await second.read('$(".excerpts").hidden'),true);
    await second.click('.open');
    assert.ok((await second.read(labels)).every(label=>label.startsWith('B · ')));
    await evaluate('lab.visit("temp")');
    await settle();
    const before=await evaluate('lab.state()');
    await saveText();
    await wait(320);
    assert.deepEqual(await evaluate('lab.state()'),before);
    if (site==='gemini') {
      await evaluate('lab.main.classList.add("temporary-chat");lab.visit("b")');
      await settle();
      await saveText();
      await wait(380);
      assert.deepEqual(await evaluate('lab.state()'),before);
      await evaluate('lab.main.classList.remove("temporary-chat")');
      console.log('PASS Gemini · 对话历史带临时标记，只在页面内保留选区摘记');
    }
    await evaluate('lab.delay=180;lab.visit("b")');
    await settle();
    await evaluate('lab.delay=0;lab.visit("a")');
    await wait(250);
    assert.equal(await evaluate(mark+'?.size'),1);
    const final=await outlineControls(send,settle);
    assert.equal(await final.read('$(".excerpts span").textContent'),'2');
    assert.ok((await evaluate('lab.reads')).filter(k=>/^(outline|excerpts):/.test(k)).every(k=>k.startsWith('outline:v1:'+prefix+'demo-') || k.startsWith('excerpts:v1:'+prefix+'demo-')));
    await width(470);
    await settle();
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth && lab.main.scrollWidth<=lab.main.clientWidth'),true);
    await width(1440);
    await settle();
    if (site!=='chatgpt') {
      // 不是新问答的宿主节点不应产生目录、导出或按钮。故意混入其他平台标记。
      await evaluate(`{
        const noise=document.createElement('div');
        noise.id='noise';
        noise.innerHTML='<div class="markdown"><h1>NOISE</h1></div><div class="ds-message">STATUS</div>'+
          '<div data-message-author-role="user">CROSS_SITE</div><div data-message-author-role="assistant">CROSS_SITE</div>';
        for (const tag of ['form','nav','aside','dialog','div']) {
          const wrapper=document.createElement(tag);
          if (tag==='div') wrapper.setAttribute('contenteditable','true');
          wrapper.append(lab.pair(1,'<h1>NOISE</h1><table><tr><td>noise</td></tr></table>'));
          noise.append(wrapper);
        }
        lab.thread.append(noise);
      }`);
      await settle();
      assert.equal(await evaluate(count),3);
      assert.equal(await evaluate('document.querySelectorAll("#noise [data-figure-kind]").length'),0);
      assert.equal(await final.read('rows.length'),3);
      await evaluate('document.querySelector("#noise").remove()');
      // 新建页先出现第一轮，随后 URL 获得正式 ID，DOM 保持原样。
      await evaluate(`lab.route.pathname=${JSON.stringify(site==='claude'?'/new':site==='gemini'?'/app':'/')}; lab.render(); dispatchEvent(new PopStateEvent("popstate"))`);
      await settle();
      assert.equal(await evaluate(count),3);
      await evaluate(`lab.route.href=${JSON.stringify(base+'promoted')};dispatchEvent(new PopStateEvent("popstate"))`);
      await settle();
      assert.equal(await evaluate(count),3);
      assert.equal(await (await outlineControls(send,settle)).read('rows.length'),3);
      await evaluate('lab.route.pathname="/settings";dispatchEvent(new PopStateEvent("popstate"))');
      await settle();
      assert.equal(await evaluate(count),0);
      assert.equal(await evaluate('!!document.querySelector("[data-refined-chatgpt-outline]")'),false);
    }
    Object.assign(previous,await evaluate('lab.state()'));
    console.log('PASS '+site+' · 流式标题、无重复控件、延迟卸载和迟到读、同 ID 会话与偏好隔离、临时聊天、窄屏、存储最小化');
  }
  await checkLibraryAndRoutes({page,previous,load,evaluate,mouse,until,settle,routes});
}

async function checkLibraryAndRoutes({page,previous,load,evaluate,mouse,until,settle,routes}) {
  await mouse('#library');
  await until('document.querySelectorAll(".card").length===10');
  assert.deepEqual(await evaluate('lab.state()'),previous);
  await until('[...document.querySelectorAll(".platform-icon")].every(img=>img.naturalWidth>0)');
  assert.equal(await evaluate('document.querySelectorAll("#platforms button").length'),5);
  assert.equal(await evaluate('document.querySelectorAll("#chats .platform-icon").length'),5);
  assert.equal(await evaluate('document.querySelectorAll(".origin .platform-icon").length'),10);
  const data=await evaluate('RefinedLibraryData.read().then(m=>m.notes.map(n=>[n.source.platform,n.url,n.source.name]))');
  for (const [site,base] of Object.entries(routes)) {
    const group=data.filter(([p])=>p===site);
    assert.equal(group.length,2);
    assert.ok(group.every(([,url,name])=>url===base+'demo-a' && name.toLowerCase().startsWith(site)));
    const filter='[data-platform='+site+']', key='excerpts:v1:'+(site==='chatgpt'?'':site+':')+'demo-a';
    await mouse(filter);
    assert.deepEqual(await evaluate('[...document.querySelectorAll("#chats button")].map(b=>b.dataset.source)'),[key]);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".card")].map(c=>c.dataset.note)'),
      previous[key].map(n=>key+':'+n.uid));
    const icon='icons/'+site+'.svg';
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#platforms [aria-pressed=true] img,#chats img,.origin img')]
      .map(i=>i.getAttribute('src'))`),Array(4).fill(icon));
    await mouse('.read');
    assert.equal(await evaluate('document.querySelector("#full").textContent'),'每天八点同时读数');
    await mouse('#next');
    assert.match(await evaluate('document.querySelector("#full table").textContent'),/林缘/);
    assert.equal(await evaluate('document.querySelector("#metadata img").getAttribute("src")'),icon);
    assert.ok(await evaluate('document.querySelector("#metadata").textContent.startsWith('+JSON.stringify(group[0][2])+')'));
    await mouse('#reader .dismiss');
    console.log('PASS 摘记库 · '+site+' 本地来源图标、平台筛选、同名对话、全文与整表切换');
  }
  await mouse('[data-platform=claude]');
  assert.equal(await evaluate('document.querySelectorAll(".card").length'),10);
  assert.deepEqual(await evaluate('lab.state()'),previous);
  const exports=await evaluate(`(async()=>{
    const {notes}=await RefinedLibraryData.read();
    for(const links of [true,false]) await RefinedLibraryExport.copy('json',notes,links);
    await RefinedLibraryExport.copy('md',notes,true);
    await RefinedLibraryExport.copy('html',notes,false);
    return lab.copies;
  })()`);
  for (const [platform,base] of Object.entries(routes)) {
    const rows=JSON.parse(exports[0].text).excerpts.filter(row=>row.source.platform===platform);
    assert.equal(rows.length,2);
    assert.ok(rows.every(row=>row.source.url===base+'demo-a'));
    assert.ok(exports[2].text.includes(base+'demo-a'));
  }
  assert.doesNotMatch(exports[1].text+exports[3].html,/https:|QUERY_SECRET|HASH_SECRET|为什么|chatTitle|chapter|\buid\b|\bplatform\b/);
  await evaluate(`document.querySelector("#query").value="deepseek";document.querySelector("#query").dispatchEvent(new Event("input"))`);
  await until('document.querySelectorAll(".card").length===2');
  assert.ok(await evaluate('[...document.querySelectorAll(".card")].every(n=>n.dataset.note.startsWith("excerpts:v1:deepseek:"))'));
  await mouse('.card .open');
  await until('location.search==="?site=deepseek&chat=a" && !!globalThis.lab?.thread');
  await settle();
  assert.ok(await evaluate('CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")?.size===1'));
  console.log('PASS 跨平台摘记库 · 同名来源、平台检索、官方回链、返回合成页、JSON 与 Markdown 带来源导出、HTML 和 JSON 关闭来源');
  await load(new URL('library.html',page).href);
  const legacy={uid:'same',text:'旧版片段',top:12,offset:4,answer:true,custom:{preserve:true}};
  const old={
    'excerpts:v1:legacy':[legacy],
    'excerpts:v1:side:old':[{...legacy,parentId:'parent'}],
    'excerpts:v1:kimi:legacy':[legacy],
    'excerpts:v1:claude:legacy':[{...legacy,text:'旧版片段提到 Kimi',platform:'kimi'}],
    'excerpts:v1:deepseek:legacy':[legacy],
    'excerpts:v1:other:legacy':[legacy],
    'excerpts:v1:kimi:evil/xyz':[legacy],
    'excerpts:v1:side:broken':[{...legacy,parentId:'//example.invalid'}],
    'outline:v1:legacy':{rows:[{text:'旧索引',id:'old'}]},feishuMode:'visual'
  };
  await evaluate('sessionStorage.labStore='+JSON.stringify(JSON.stringify(old)));
  await load(new URL('library.html?legacy',page).href);
  await until('document.querySelectorAll(".card").length===6');
  await mouse('[data-platform=chatgpt]');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".card")].map(c=>c.dataset.note).sort()'),
    ['excerpts:v1:legacy:same','excerpts:v1:side:broken:same','excerpts:v1:side:old:same']);
  await mouse('[data-source="excerpts:v1:side:old"]');
  assert.equal(await evaluate('document.querySelector(".chip img").getAttribute("src")'),'icons/chatgpt.svg');
  await mouse('[data-platform=kimi]');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".card")].map(c=>c.dataset.note)'),['excerpts:v1:kimi:legacy:same']);
  await evaluate('document.querySelector("#query").value="Kimi";document.querySelector("#query").dispatchEvent(new Event("input"))');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".card")].map(c=>c.dataset.note)'),['excerpts:v1:kimi:legacy:same']);
  await evaluate('document.querySelector("#query").value="";document.querySelector("#query").dispatchEvent(new Event("input"))');
  assert.equal(await evaluate('document.querySelectorAll(".chip").length'),0);
  await mouse('#export');
  assert.equal(await evaluate('document.querySelector("#scope").textContent'),'筛选结果 · 1 条摘记');
  await mouse('#choices input[value=json]');
  await mouse('#copyExport');
  assert.deepEqual(await evaluate('JSON.parse(lab.copies.at(-1).text).excerpts.map(e=>e.source.platform)'),['kimi']);
  console.log('PASS 摘记库 · 旧主会话与侧聊、跨平台同 UID、切换平台后清除冲突会话、只导出当前平台');
  assert.deepEqual(await evaluate('RefinedLibraryData.read().then(m=>m.notes.map(n=>n.url))'),
    ['https://chatgpt.com/c/legacy','https://chatgpt.com/c/parent',routes.kimi+'legacy',routes.claude+'legacy',routes.deepseek+'legacy','']);
  assert.deepEqual(await evaluate('lab.state()'),old,'旧数据原位可读，不重写');
  await evaluate(`(async()=>{
    const {notes}=await RefinedLibraryData.read();
    return RefinedLibraryData.remove(notes.filter(n=>['kimi','deepseek'].includes(n.source.platform)),()=>true);
  })()`);
  await until('!document.querySelector("#empty").hidden && document.querySelector("#export").disabled');
  assert.equal(await evaluate('document.querySelector("#platforms [aria-pressed=true]").dataset.platform'),'kimi');
  await mouse('[data-kind=""]');
  assert.equal(await evaluate('document.querySelectorAll(".card").length'),4);
  assert.deepEqual(await evaluate('lab.state()'),{...old,'excerpts:v1:kimi:legacy':[],'excerpts:v1:deepseek:legacy':[]});
  const scoped='https://gemini.google.com/u/2/app/demo-a';
  assert.equal(await evaluate('RefinedChatGPTPlatforms.keyFor(new URL("'+scoped+'?source=test#x"))'),'outline:v1:gemini:u2.demo-a');
  assert.equal(await evaluate('RefinedChatGPTPlatforms.sourceURL("gemini","u2.demo-a")'),scoped);
  assert.ok(await evaluate('!RefinedChatGPTPlatforms.sourceURL("gemini","u2../settings")'));
  assert.equal(await evaluate('RefinedLibraryData.collect({"excerpts:v1:gemini:u2.demo-a":[{uid:"one",text:"example"}]}).notes[0].url'),scoped);
  const invalid=['https://gemini.google.com/share/alpha','https://gemini.google.com.example.invalid/app/alpha',
    'https://gemini.google.com/app/settings','https://gemini.google.com/app/temporary','https://gemini.google.com/app/alpha/nested',
    'https://gemini.google.com/u/name/app/alpha','https://gemini.google.com/u/1/app/a%2Fb','http://chatgpt.com/c/x','https://www.kimi.com.example.invalid/chat/x','https://claude.ai:9443/chat/x',
    'https://www.kimi.com/chat/new','https://claude.ai/project/x','https://chat.deepseek.com/share/x',
    'https://chat.deepseek.com/a/chat/s/a%2Fb','https://www.kimi.com/chat/x/y','https://chatgpt.com/share/alpha'];
  for (const base of Object.values(routes)) {
    for (const suffix of ['','a?temporary-chat=true','a?incognito=1','a?private=true','a?temporary=true','a?temporary=false&temporary=1']) invalid.push(base+suffix);
  }
  assert.ok(await evaluate(JSON.stringify(invalid)+'.every(s=>RefinedChatGPTPlatforms.keyFor(new URL(s))===null)'));
  assert.equal(await evaluate('RefinedChatGPTPlatforms.keyFor(new URL("https://chat.openai.com/g/project/c/alpha/"))'),'outline:v1:alpha');
  assert.ok(await evaluate('["unknown","__proto__","toString"].every(key=>!RefinedChatGPTPlatforms.sourceURL(key,"x"))'));
  console.log('PASS 原键兼容旧主会话和侧聊 · 异常来源、旧字段、跨平台同 UID 定向批删、无效域名/路径/私密模式');
  for (const site of Object.keys(routes)) {
    await load(page+'?site='+site+'&incognito=1');
    assert.ok(await evaluate('RefinedChatGPTContext.incognito'));
    await evaluate('getSelection().selectAllChildren(document.querySelector(".passage"))');
    await until('!!document.querySelector("[data-refined-chatgpt-excerpt]")');
    await mouse('[data-refined-chatgpt-excerpt]');
    await until('CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")?.size===1');
    await new Promise(resolve=>setTimeout(resolve,330));
    assert.deepEqual(await evaluate('lab.state()'),{...old,'excerpts:v1:kimi:legacy':[],'excerpts:v1:deepseek:legacy':[]});
    assert.ok(await evaluate('lab.reads.every(k=>!k.includes(":v1:"))'));
  }
  console.log('PASS 五平台模拟无痕 · 标记可用，未读写会话缓存或摘记');
}
