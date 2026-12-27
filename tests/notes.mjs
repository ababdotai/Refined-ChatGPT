// 离线夹具使用真实鼠标、键盘和关闭的 Shadow DOM，单独核对原文与个人想法。
import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {outlineControls} from './outline.mjs';

const editor = '[data-refined-chatgpt-note]';
const write = '[data-refined-chatgpt-write-note]';
const palette = '[data-refined-chatgpt-palette]';
export async function checkNotes({send,run,settle,test,point,wait,sites,action,mark,keys}) {
  const ui = selector => outlineControls(send,settle,selector);
  const insert = async text => { await send('Input.insertText',{text}); await settle(); };
  const key = async (key,modifiers = 0) => {
    for (const type of ['keyDown','keyUp']) {
      await send('Input.dispatchKeyEvent',{type,key,code:key,modifiers,windowsVirtualKeyCode:{Escape:27,Tab:9,Enter:13}[key],
        text:type==='keyDown' && key==='Enter' && !modifiers ? '\r' : ''});
    }
    await settle();
  };
  const shot = async name => {
    if (!process.env.NATIVE_PREVIEW) return;
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,'note-'+name+'.png'),Buffer.from(data,'base64'));
  };
  const resize = width => send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
  const aligned=`(()=>{
    const rect=s=>$(s).getBoundingClientRect();
    const del=rect('.remove'),write=rect('.write-note'),quote=rect('.quote');
    const bin=rect('.remove svg'),pen=rect('.write-note svg');
    return write.width>=24 && write.height>=24 && write.top>del.bottom && write.left>=quote.right &&
      Math.abs(bin.left+bin.right-pen.left-pen.right)<1 && !$('.write-note').textContent &&
      (!$('.note-preview') || rect('.note-preview').top>=Math.max(quote.bottom,write.bottom));
  })()`;
  async function selectNote() {
    await run('text()');
    await wait(180);
    await point(write);
  }
  async function hover() {
    await run('text()');
    await wait(180);
    await point(action,false);
    return ui(palette);
  }
  for (const [i,site] of sites.entries()) await test(site,'写想法、新建、改写、重挂、搜索和只删想法',async()=>{
    try {
      const narrow = i%2 === 1;
      await resize(narrow ? 360 : 1160);
      await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:narrow?'dark':'light'}]});
      await run(`lab.nativeDemo();text();lab.menu();
        window.leaked=[];
        for(const type of ['keydown','input','beforeinput']) window.addEventListener(type,e=>leaked.push(e.type),true)`);
      await settle();
      const glyph = await run(`(() => {
        const note=document.querySelector('${write}'), svg=note.querySelector('svg'), path=svg.querySelector('path'), box=path.getBBox();
        const row=document.querySelector('.demo-options');
        return {d:path.getAttribute('d'),width:svg.getBoundingClientRect().width,
          firstLevel:row.firstElementChild.matches('${action}') && row.firstElementChild.nextElementSibling===note &&
            note.ariaLabel==='写想法' && document.querySelectorAll('${write}').length===1 &&
            !document.querySelector('${palette}') && note.getBoundingClientRect().right<=innerWidth,
          fits:box.x>=1 && box.y>=1 && box.x+box.width<=23 && box.y+box.height<=23};
      })()`);
      assert.ok(glyph.firstLevel && glyph.fits && glyph.width>=17 && glyph.d===await run('RefinedChatGPTNotes.pen'),JSON.stringify(glyph));
      await shot(site+'-tools');
      if (process.env.NATIVE_PREVIEW && ['claude','kimi'].includes(site)) {
        const clip = await run(`(() => {
          const b=document.querySelector('.demo-pop').getBoundingClientRect();
          const x=Math.max(0,Math.floor(b.left-20)),y=Math.max(0,Math.floor(b.top-16));
          return {x,y,width:Math.min(innerWidth-x,Math.ceil(b.right+20-x)),height:Math.ceil(b.bottom+54-y),scale:2};
        })()`);
        const {data}=await send('Page.captureScreenshot',{clip});
        writeFileSync(join(process.env.NATIVE_PREVIEW,'note-'+site+'-detail.png'),Buffer.from(data,'base64'));
      }
      if (process.env.NATIVE_PREVIEW && site==='claude') {
        const clip = await run(`(() => {
          const r=document.querySelector('.demo-row').getBoundingClientRect();
          return {x:Math.floor(r.left)-14,y:Math.floor(r.top)-10,width:430,height:Math.ceil(r.height)+20,scale:2};
        })()`);
        const {data}=await send('Page.captureScreenshot',{clip});
        writeFileSync(join(process.env.NATIVE_PREVIEW,'note-claude-row.png'),Buffer.from(data,'base64'));
      }
      await point(write);
      const bubble = await ui(editor);
      assert.deepEqual(await bubble.read(`[this.activeElement?.tagName,$('blockquote').textContent,
        $('.save').disabled,$('.bubble').scrollWidth<=$('.bubble').clientWidth]`),['TEXTAREA','每天八点同时读数',true,true]);
      assert.ok(await bubble.read(`(()=>{
        const b=this.host.getBoundingClientRect(), p=document.querySelector('.passage').getBoundingClientRect();
        return this.host.matches(':popover-open') && !this.querySelector(':modal') &&
          !document.querySelector(':modal') && document.elementFromPoint(4,4)!==this.host &&
          b.height<=185 && b.width<=340 && b.left>=0 && b.right<=innerWidth &&
          (b.bottom<p.top || b.top>p.bottom);
      })()`));
      assert.deepEqual(await run('saved()'),[]);
      const value = '固定读数时间，才能比较两个样地。\n下次还要记录天气。';
      await insert(value);
      await run('document.querySelector(".demo-pop")?.remove()');
      await shot(site+'-editor');
      await key('Enter',i%2 ? 4 : 2);
      assert.deepEqual(await run('leaked'),[]);
      const [saved] = await run('saved()');
      assert.equal(saved?.note,value);
      assert.equal(saved.text,'每天八点同时读数');
      assert.ok(saved.uid && saved.createdAt && !saved.thought);
      assert.equal(await run(mark+'?.size'),1);
      // nativeDemo 在代码块上方加了可见的语言标签。重建同一回答时也要保留它。
      await run('clear();lab.render();lab.nativeDemo()');
      await settle();
      assert.equal(await run(mark+'?.size'),1);
      await run('text()');
      await wait(180);
      assert.equal(await run(`document.querySelector('${write}').textContent`),'编辑想法');
      await point(write);
      const second = await ui(editor);
      assert.equal(await second.read('$("textarea").value'),value);
      await insert(' 🌤');
      await second.click('.save');
      assert.deepEqual(await run('saved()'),[{...saved,note:value+' 🌤'}]);
      const sidebar = await ui();
      await sidebar.click('.excerpts');
      await sidebar.click('input');
      await insert('记录天气');
      assert.ok(await sidebar.read(aligned));
      assert.equal(await sidebar.read('$(".write-note").ariaLabel'),'编辑想法');
      assert.equal(await sidebar.read('$(".note-preview mark")?.textContent'),'记录天气');
      assert.equal(await sidebar.read('$(".write-note path").getAttribute("d")'),glyph.d);
      await shot(site+'-list');
      await sidebar.click('.write-note');
      const third = await ui(editor);
      await third.click('.delete');
      await third.click('.cancel');
      assert.equal(await run('saved()[0].note'),value+' 🌤');
      await third.click('.delete');
      await third.click('.delete');
      const {note,...original} = saved;
      assert.deepEqual(await run('saved()'),[original]);
      assert.equal(await run(mark+'?.size'),1);
    } finally {
      await resize(1440);
      await send('Emulation.setEmulatedMedia',{features:[]});
    }
  });
  // 模拟比扩展更早注册的 Vimium 捕获监听。要让它看得见正在编辑，也要处理
  // 它吞掉 Esc 并调用宿主 blur() 的路径。单用 Input.insertText 会绕过键盘冲突。
  const early = await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.intercepted=[];
    window.addEventListener('keydown',e=>{
      const focus=document.activeElement;
      if (e.key==='Escape' && focus.matches('[data-refined-chatgpt-note]')) focus.blur();
      else if (!['f','j','k','g'].includes(e.key) || focus.isContentEditable || focus.matches('input,textarea')) return;
      intercepted.push(e.key);
      e.preventDefault();
      e.stopImmediatePropagation();
    },true)`});
  try {
    await test('chatgpt','提前捕获快捷键、Esc 失焦、保留草稿及退出后归还按键',async()=>{
      const type = async letters => {
        for (const k of letters) for (const type of ['keyDown','keyUp']) {
          await send('Input.dispatchKeyEvent',{type,key:k,code:'Key'+k.toUpperCase(),text:type==='keyDown'?k:''});
        }
        await settle();
      };
      await selectNote();
      const bubble=await ui(editor);
      await type('fjkg');
      assert.deepEqual(await run('intercepted'),[]);
      const other=await send('Target.createTarget',{url:'about:blank'});
      try {
        await send('Target.activateTarget',other);
        for (let i=0;i<20 && await run('document.hasFocus()');i++) await wait(25);
        assert.ok(await run('!document.hasFocus()'));
      } finally {
        await send('Page.bringToFront');
        await send('Target.closeTarget',other);
      }
      await settle();
      assert.ok(await bubble.read(`this.activeElement===$('textarea') && this.host.isContentEditable &&
        $('.cancel').textContent==='取消'`));
      await key('Escape');
      assert.ok(await bubble.read(`this.activeElement===$('textarea') && $('textarea').value==='fjkg' &&
        $('.cancel').textContent==='放弃修改'`));
      await key('Tab');
      assert.ok(await bubble.read(`this.activeElement!==$('textarea') && !this.host.isContentEditable`));
      await bubble.click('textarea');
      await type('g');
      await key('Enter',2);
      assert.equal(await run('saved()[0]?.note'),'fjkgg');
      await run('clear()');
      const list=await ui();
      await list.move('.excerpts');
      await list.click('.note-preview');
      const edit=await ui(editor);
      await edit.move('textarea');
      await wait(300);
      await key('Escape');
      assert.ok(await run(`!document.querySelector('${editor}')`));
      assert.ok(await list.read('!$("nav").hidden && !$(".excerpts-list").hidden'));
      await type('f');
      assert.deepEqual(await run('intercepted'),['Escape','Escape','f']);
    });
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument',early);
  }
  await test('chatgpt','长摘记右侧写想法图标、悬停提示、下方预览与点击编辑',async()=>{
    await run(`chrome.i18n.getUILanguage=()=>'en';dispatchEvent(new Event('languagechange'));
      thread.querySelector('.passage').textContent='比较两块样地的温度时，每天在同一时间读数，并记录当天的天气、光照和风速，便于判断差异的来源。';
      text()`);
    await wait(180);
    await point(action);
    await run('clear()');
    await settle();
    const list=await ui();
    await list.click('.excerpts');
    const capture=async name=>{
      if (!process.env.NATIVE_PREVIEW) return;
      await wait(180);
      const clip=await list.read(`(()=>{
        const r=$('.excerpt').getBoundingClientRect();
        return {x:Math.floor(r.left),y:Math.floor(r.top)-4,width:Math.ceil(r.width),height:Math.ceil(r.height)+8,scale:3};
      })()`);
      const {data}=await send('Page.captureScreenshot',{clip});
      writeFileSync(join(process.env.NATIVE_PREVIEW,'note-actions-'+name+'.png'),Buffer.from(data,'base64'));
    };
    const tip=`getComputedStyle($('.write-note'),'::after').content`;
    await list.move('strong');
    assert.ok(await list.read(aligned));
    assert.ok(await list.read(`!$('.note-preview') && $('.write-note').ariaLabel==='Add note'`));
    assert.equal(await list.read(tip),'none');
    await capture('empty');
    await list.move('.write-note');
    assert.equal(await list.read(tip),'"Add note"');
    await capture('hover');
    await list.click('.write-note');
    await insert('下一次再比较阴天和晴天的读数。');
    await (await ui(editor)).click('.save');
    await list.move('strong');
    assert.ok(await list.read(aligned));
    assert.equal(await list.read(tip),'none');
    assert.equal(await list.read('$(".note-preview").textContent'),await run('saved()[0].note'));
    await capture('filled');
    await list.move('.write-note');
    assert.equal(await list.read(tip),'"Edit note"');
    await list.click('.note-preview');
    const bubble=await ui(editor);
    assert.equal(await bubble.read('$("textarea").value'),'下一次再比较阴天和晴天的读数。');
    await bubble.click('.cancel');
    await list.click('input');
    await list.move('strong');
    for (let i=0;i<8 && !await list.read("this.activeElement===$('.write-note')");i++) await key('Tab');
    assert.ok(await list.read("$('.write-note').matches(':focus-visible')"));
    assert.equal(await list.read(tip),'"Edit note"');
    await key('Enter');
    assert.equal(await (await ui(editor)).read('$("textarea").value'),'下一次再比较阴天和晴天的读数。');
    await key('Escape');
    assert.ok(await run(`!document.querySelector('${editor}')`));
    assert.equal(await run('saved().length'),1);
  });
  await test('claude','一级入口选笔型与颜色，随滚动上下翻转，保存一次，下一段沿用当前样式',async()=>{
    await run(`lab.nativeDemo();
      const target=thread.querySelectorAll('.passage')[1];
      target.scrollIntoView({block:'end'});
      main.scrollTop+=54;
      getSelection().selectAllChildren(target);`);
    await wait(180);
    await point(write);
    const bubble=await ui(editor);
    const side=()=>bubble.read(`(()=>{
      const r=this.host.getBoundingClientRect(), p=document.querySelectorAll('.passage')[1].getBoundingClientRect();
      return r.bottom<p.top ? 'above' : r.top>p.bottom ? 'below' : 'overlap';
    })()`);
    assert.equal(await side(),'above');
    await insert('换个时间再测一次。');
    await bubble.click('.ink-edit');
    await bubble.click('[data-line=wavy]');
    await bubble.click('[data-color=purple]');
    assert.deepEqual(await run('saved()'),[]);
    await shot('above-ink');
    await run("target.scrollIntoView({block:'start'});main.scrollTop-=80");
    await settle();
    assert.equal(await side(),'below');
    assert.equal(await bubble.read('$("textarea").value'),'换个时间再测一次。');
    await bubble.click('.save');
    const [first]=await run('saved()');
    assert.deepEqual([first.note,first.line,first.color],['换个时间再测一次。','wavy','purple']);
    const painted='CSS.highlights.get("refined-chatgpt-excerpt-wavy-purple")?.size';
    assert.equal(await run(painted),1);
    await run('main.scrollTop=0');
    await settle();
    await selectNote();
    const second=await ui(editor);
    await second.click('.ink-edit');
    assert.ok(await second.read('!!$("[data-line=wavy][aria-pressed=true]") && !!$("[data-color=purple][aria-pressed=true]")'));
    await second.click('[data-color=pink]');
    await second.click('.cancel');
    assert.deepEqual(await run('saved()'),[first]);
    assert.equal(await run(painted),1);
    assert.equal(await run('CSS.highlights.has("refined-chatgpt-excerpt-wavy-pink")'),false);
    await selectNote();
    await insert('新一段沿用紫色波浪线。');
    await key('Enter',2);
    const rows=await run('saved()');
    assert.equal(rows.length,2);
    assert.deepEqual(rows[1],first);
    assert.deepEqual([rows[0].line,rows[0].color],['wavy','purple']);
    assert.equal(await run(painted),2);
    await shot('saved');
  });
  await test('claude','取消、空白、写入失败重试、样式保留及并发冲突',async()=>{
    const open = async () => {
      await run('clear()');
      await settle();
      await selectNote();
      return ui(editor);
    };
    const first = await open();
    await insert('   ');
    assert.equal(await first.read('$(".save").disabled'),true);
    await insert('草稿');
    await key('Escape');
    assert.equal(await first.read('$(".cancel").textContent'),'放弃修改');
    await key('Escape');
    assert.deepEqual(await run('saved()'),[]);
    const bar = await hover();
    await bar.click('[data-color=blue]');
    await point(write);
    const bubble = await ui(editor);
    await insert('重试不丢失');
    await run(`const set=lab.local.set;lab.local.set=async data=>{
      if (Object.keys(data).some(k=>k.startsWith('excerpts:'))) throw Error('QUOTA_BYTES');
      return set(data);
    }`);
    await bubble.click('.save');
    assert.match(await bubble.read('$("[role=alert]").textContent'),/空间已满/);
    assert.equal(await bubble.read('$("textarea").value'),'重试不丢失');
    const [before] = await run('saved()');
    assert.ok(before.color==='blue' && !before.note);
    await run('lab.local.set=set');
    await bubble.click('.save');
    assert.deepEqual(await run('saved()'),[{...before,note:'重试不丢失'}]);
    const conflict = await open();
    await insert(' 不覆盖');
    await run(`set({'${keys('claude')}demo-a':[{...saved()[0],note:'另一标签的修改'}]})`);
    await conflict.click('.save');
    assert.match(await conflict.read('$("[role=alert]").textContent'),/变更/);
    assert.equal(await run('saved()[0].note'),'另一标签的修改');
    await conflict.click('.cancel');
    await conflict.click('.cancel');
  });
  await test('chatgpt','写想法时切换对话不串写',async()=>{
    await selectNote();
    const bubble = await ui(editor);
    await insert('留在原对话');
    await run('lab.visit("b")');
    await settle();
    await bubble.click('.save');
    assert.match(await bubble.read('$("[role=alert]").textContent'),/变更/);
    assert.equal(await run('JSON.stringify(lab.state()).includes("留在原对话")'),false);
  });
  await test('kimi','临时对话与中文输入法，组合输入不能提交或落盘',async()=>{
    await run('lab.visit("temp")');
    await settle();
    const before = await run('lab.state()');
    await selectNote();
    const bubble = await ui(editor);
    assert.match(await bubble.read('$("small").textContent'),/仅在本页/);
    await insert('未完成');
    await send('Input.imeSetComposition',{text:'xiangfa',selectionStart:7,selectionEnd:7});
    await key('Enter',2);
    assert.equal(await bubble.read('this.host.matches(":popover-open")'),true);
    await insert('想法');
    await bubble.click('.save');
    assert.equal(await run(mark+'?.size'),1);
    const list = await ui();
    await list.click('.excerpts');
    assert.match(await list.read('$(".note-preview span").textContent'),/想法/);
    await run('lab.visit("a")');
    await settle();
    assert.ok(await (await ui()).read('$(".excerpts").hidden'));
    assert.deepEqual(await run('lab.state()'),before);
  });
  await test('claude','同文不同轮独立、保留颜色和删除确认，原文变化不误绑',async()=>{
    await run('lab.nativeDemo()');
    await selectNote();
    await insert('第一轮');
    await (await ui(editor)).click('.save');
    const [original] = await run('saved()');
    await run(`window.confirm=msg=>{window.warning=msg;return false}`);
    await hover();
    await point(action);
    assert.match(await run('window.warning'),/想法/);
    assert.deepEqual(await run('saved()'),[original]);
    await run('clear();const other=thread.querySelectorAll(".passage")[2];other.scrollIntoView({block:"center"})');
    await settle();
    await run('getSelection().selectAllChildren(other)');
    await wait(200);
    await point(action,false);
    const bar = await ui(palette);
    assert.equal(await run(`document.querySelector('${write}').textContent`),'写想法');
    await bar.click('[data-color=blue]');
    await point(write);
    await insert('第三轮');
    await (await ui(editor)).click('.save');
    const [third,first] = await run('saved()');
    assert.deepEqual(first,original);
    assert.ok(first.uid!==third.uid && first.text===third.text && third.note==='第三轮' && third.color==='blue');
    await run('clear();lab.render();thread.querySelector(".reply h2").textContent="已替换的回答";main.scrollTop=0');
    await settle();
    assert.equal(await run('('+mark+'?.size || 0)'),0);
    assert.deepEqual(await run('saved()'),[third,first]);
  });
  await test('gemini','英文窄屏与站点独立深浅色，点击箭头展开、切换主题保留输入',async()=>{
    try {
      await resize(320);
      await run(`chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event("languagechange"));
        document.body.classList.add('dark-theme')`);
      await run('text()');
      await wait(180);
      await point(action+' > span:last-child');
      const bar = await ui(palette);
      assert.equal(await run(`document.querySelector('${write}').textContent`),'Add note');
      assert.equal(await bar.read('this.querySelectorAll("button").length'),9);
      await point(write);
      const bubble = await ui(editor);
      await insert('Personal draft');
      assert.equal(await bubble.read('getComputedStyle($(".bubble")).backgroundColor'),'rgb(36, 37, 40)');
      await run("document.body.className='light-theme'");
      await settle();
      assert.equal(await bubble.read('getComputedStyle($(".bubble")).backgroundColor'),'rgb(255, 255, 255)');
      assert.ok(await bubble.read(`$('textarea').value==='Personal draft' && $('.bubble').scrollWidth<=$('.bubble').clientWidth`));
      await bubble.click('.save');
      assert.equal(await run('saved()[0].note'),'Personal draft');
    } finally { await resize(1440); }
  });
}
