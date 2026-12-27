// 真实浏览器操作，原生菜单、操作行、选文和对话均为离线夹具。
import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {outlineControls} from './outline.mjs';

const copy='[data-refined-chatgpt-copy]', action='[data-refined-chatgpt-excerpt]';
const mark='CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")';
const geometry=`(()=>{
  const box=s=>document.querySelector(s)?.getBoundingClientRect();
  const contained=(s,p)=>{
    const node=document.querySelector(s),r=box(s),b=box(p);
    return !!(node?.closest(p) && b && r.width && r.left>=b.left-1 && r.right<=b.right+1 &&
      Math.abs(r.top+r.bottom-b.top-b.bottom)<5 && r.left>=0 && r.right<=innerWidth &&
      node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)));
  };
  return [contained('.demo-row ${copy}', '.demo-row'),contained('${action}', '.demo-options'),
    contained('.demo-code-actions [data-figure-kind=code]', '.demo-code-actions'),
    document.querySelectorAll('.pair:first-child ${copy}').length,
    document.querySelectorAll('${action}').length,
    document.querySelectorAll('.pair:first-child [data-figure-kind=code]').length];
})()`;
export async function checkInline({site,send,run,settle,point,wait,preview}) {
  const firstItem=async()=>{
    assert.ok(await run(`(()=>{
      const row=document.querySelector('.demo-options'), first=row.firstElementChild;
      const original=row.querySelector('[data-original=s0]');
      const family=getComputedStyle(original).fontFamily;
      return first.matches('${action}') && !first.querySelector('img') && first.querySelector('svg path')?.getTotalLength()>12 &&
        first.nextElementSibling?.matches('[data-refined-chatgpt-write-note]') &&
        [first,first.nextElementSibling].every(el=>getComputedStyle(el).fontFamily===family &&
          el.querySelector('span').offsetWidth>0 && el.innerText.trim()===el.ariaLabel && el.scrollWidth<=el.clientWidth+1) &&
        document.querySelectorAll('[data-refined-chatgpt-write-note]').length===1 &&
        first.getBoundingClientRect().right<=first.nextElementSibling.getBoundingClientRect().left+1 &&
        first.nextElementSibling.getBoundingClientRect().right<=original.getBoundingClientRect().left+1;
    })()`),site+' 摘记带图标且排第一，两个入口沿用原生菜单字体');
  };
  await run('lab.nativeDemo()');
  await settle();
  await run('getSelection().selectAllChildren(document.querySelector(".passage"))');
  await wait(210);
  assert.ok(await run('!!document.querySelector("[data-refined-chatgpt-selection]:popover-open '+action+'")'));
  assert.ok(await run('document.querySelector("'+action+' svg path")?.getTotalLength()>12'),site+' 独立摘记保留图标');
  if (preview==='light' && process.env.NATIVE_PREVIEW && ['kimi','gemini','deepseek'].includes(site)) {
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,site+'-without-popup.png'),Buffer.from(data,'base64'));
  }
  await run('lab.menu()');
  await settle();
  assert.deepEqual(await run(geometry),[true,true,true,1,1,1],site+' 首次合并');
  await firstItem();
  if (preview==='narrow-dark' && site==='gemini') {
    const left=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
    assert.ok(await left.read(`(()=>{
      const r=$('.open').getBoundingClientRect();
      return r.width>=28 && r.bottom<document.querySelector('.reply h2').getBoundingClientRect().top;
    })()`),'窄屏目录入口应可点击并避开标题');
    const right=await outlineControls(send,settle);
    assert.ok(await right.read(`(()=>{
      const b=$('.dock').getBoundingClientRect(), t=document.querySelector('.reply table').getBoundingClientRect();
      return b.width>0 && (b.top>=t.bottom || b.bottom<=t.top || b.left>=t.right);
    })()`),'窄屏提问入口避开表格');
  }
  const originals=['0','1','2','3'];
  if (site==='kimi' || site==='deepseek' || site==='gemini') originals.push('4','5');
  assert.ok(await run(`(()=>{
    const copy=document.querySelector('.demo-row ${copy}').getBoundingClientRect();
    const buttons=[...document.querySelectorAll('.demo-row [data-original]')];
    return buttons.length===${originals.length} && buttons.every(el=>{
      const r=el.getBoundingClientRect();
      return r.right<=copy.left+1 && Math.abs(r.top+r.bottom-copy.top-copy.bottom)<5;
    }) && (!document.querySelector('.demo-notice') || document.querySelector('.demo-notice').getBoundingClientRect().bottom<=copy.top);
  })()`),site+' 复制与所有原按钮在第一行');
  const rowTools=await outlineControls(send,settle,'.demo-row '+copy);
  if (preview!=='narrow-dark') await checkControlFonts({site,send,run,settle,rowTools});
  assert.ok(await rowTools.read(String.raw`['.markdown','.feishu'].every(s=>{
    const el=$(s), icon=el.querySelector('svg'), css=getComputedStyle(el);
    const name=s==='.markdown' ? /Markdown/ : /飞书|Feishu/;
    const paint=getComputedStyle(icon.querySelector('path'));
    const mono=s==='.feishu' ? paint.fill===css.color && paint.stroke==='none' :
      paint.stroke===css.color && paint.fill==='none';
    return !el.querySelector('img') && icon?.getBoundingClientRect().width>=16 &&
      mono && css.borderLeftWidth==='0px' &&
      css.color===getComputedStyle(this.host.closest('.demo-row')).color &&
      el.offsetHeight>=28 && el.offsetHeight<=36 && name.test(el.ariaLabel) && !!el.title &&
      (innerWidth<=480 ? (name.test(el.innerText) || (s==='.markdown' && el.innerText==='MD')) :
        el.innerText===el.ariaLabel);
  })`),site+' Markdown 线框和飞书单色标志沿用原行颜色，保留格式名和完整提示');
  if (preview && process.env.NATIVE_PREVIEW) {
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
    await wait(150);
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,site+'-'+preview+'.png'),Buffer.from(data,'base64'));
  }
  await run(`for(const sel of ['.demo-row','.demo-options','.demo-code-actions']) {
    const el=document.querySelector(sel), next=el.cloneNode(true);
    // 对所有站点模拟克隆选区菜单，检查两个入口都能恢复真实监听器。
    if (${site==='chatgpt'}) next.querySelectorAll('[data-refined-chatgpt-copy],[data-refined-chatgpt-figure]').forEach(n=>n.remove());
    el.replaceWith(next);
  }`);
  await settle();
  assert.deepEqual(await run(geometry),[true,true,true,1,1,1],site+' 克隆后');
  await firstItem();
  await run("document.querySelector('[data-refined-chatgpt-write-note]').remove()");
  await settle();
  await firstItem();
  for (const id of ['s0','s1']) await point('[data-original='+id+']');
  assert.equal(await run('getSelection().toString()'),'每天八点同时读数');
  await point(action);
  await wait(160);
  assert.deepEqual(await run('[...('+mark+'||[])].map(r=>r.toString())'),['每天八点同时读数']);
  await run('getSelection().removeAllRanges();document.querySelector(".demo-pop").remove()');
  await settle();
  assert.equal(await run('document.querySelectorAll("'+action+'").length'),0);
  for (const id of ['code',...originals]) await point('[data-original="'+id+'"]');
  assert.deepEqual(await run('lab.events'),['s0','s1','code',...originals]);
  assert.ok(await run('!!document.querySelector(".demo-row '+copy+'")'));
  if (!preview && site==='deepseek') await checkDeepSeekRow({send,run,settle,point},'split');
  if (!preview && ['deepseek','kimi'].includes(site)) await checkRail({send,run,settle,point},site);
  if (!preview && site==='gemini') {
    await checkGeminiNavigation({send,run,settle,point});
    await checkGeminiHost({send,run,settle,point,wait});
  }
}

// 五站离线与 MV3 共用。只改变外层字体，避免页面本身的 system-ui 掩盖错误继承。
async function checkControlFonts({site,send,run,settle,rowTools}) {
  const left=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
  const right=await outlineControls(send,settle);
  const elements='[document.body,document.querySelector("main")]';
  const original=await run(elements+'.map(el=>el.style.fontFamily)');
  try {
    await run(elements+'.forEach((el,i)=>el.style.fontFamily=i?"system-ui,sans-serif":"serif")');
    await settle();
    const [outer,chat]=await run(elements+'.map(el=>getComputedStyle(el).fontFamily)');
    assert.notEqual(outer,chat);
    const expected=site==='chatgpt' ? outer : chat;
    assert.equal(await left.read('getComputedStyle($(".item")).fontFamily'),expected,site+' 回答目录字体');
    assert.equal(await right.read('getComputedStyle($(".progress")).fontFamily'),expected,site+' 导航数字字体');
    const family=await rowTools.read('getComputedStyle($(".markdown")).fontFamily');
    if (site==='chatgpt') assert.match(family,/PingFang SC/,'GPT 保留原复制按钮字体栈');
    else assert.equal(family,chat,site+' 复制按钮字体');
  } finally {
    await run(`${elements}.forEach((el,i)=>el.style.fontFamily=${JSON.stringify(original)}[i])`);
    await settle();
  }
}

async function capture(send,name) {
  if (!process.env.NATIVE_PREVIEW) return;
  const {data}=await send('Page.captureScreenshot');
  writeFileSync(join(process.env.NATIVE_PREVIEW,name+'.png'),Buffer.from(data,'base64'));
}

// 宽消息壳、居中正文和单个图标＋文字的 Ask Gemini。仅复现截图中的相对布局。
async function checkGeminiHost({send,run,settle,point,wait},preview=false) {
  await run(`(()=>{
    document.body.classList.add('wide-gemini','dark-theme');
    document.body.insertAdjacentHTML('beforeend','<side-navigation-content>✦<br>＋<br>⌕<br>☷</side-navigation-content>');
    const passage=document.querySelector('.passage');
    passage.parentElement.insertAdjacentHTML('beforeend','<span> 比较前先核对两处观测的时间和单位。记录天气和地形，随后把同一天的数据放在一起。</span>');
    getSelection().selectAllChildren(passage.parentElement);
  })()`);
  await wait(200);
  const left=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
  const right=await outlineControls(send,settle);
  const row=await outlineControls(send,settle,'.demo-row '+copy);
  const uiFont=await run('getComputedStyle(document.querySelector("main")).fontFamily');
  assert.notEqual(await run('getComputedStyle(document.body).fontFamily'),uiFont);
  for (const [control,selector] of [[left,'.item'],[right,'.progress'],[row,'.markdown']]) {
    assert.equal(await control.read(`getComputedStyle($("${selector}")).fontFamily`),uiFont,
      'Gemini 目录、计数和复制使用界面字体 '+selector);
  }
  const selected=await run('getSelection().toString()');
  const fallback=await run(`getComputedStyle(document.querySelector('${action}')).backgroundColor`);
  await run(`(()=>{
    const toolbar=document.createElement('div');
    toolbar.className='ask-tools';
    toolbar.innerHTML='<button type="button" data-original="ask"><mat-icon>subdirectory_arrow_right</mat-icon><span>Ask Gemini</span></button>';
    toolbar.style.top=(getSelection().getRangeAt(0).getBoundingClientRect().bottom+8)+'px';
    document.body.append(toolbar);
  })()`);
  await settle();
  const joined=()=>run(`(()=>{
    const first=document.querySelector('.ask-tools').firstElementChild, ask=document.querySelector('[data-original=ask]');
    const a=first.getBoundingClientRect(), b=ask.getBoundingClientRect();
    return first.matches('${action}') && a.right<=b.left+1 && Math.abs(a.top+a.bottom-b.top-b.bottom)<4 &&
      document.querySelectorAll('${action}').length===1 && ask.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
  })()`);
  const measure=()=>left.read(`(()=>{
    const r=($('.open').hidden?$('nav'):$('.open')).getBoundingClientRect();
    return [!$('nav').hidden,r.left>=64 && r.right<document.querySelector('.reply').getBoundingClientRect().left,
      r.top>document.querySelector('main').getBoundingClientRect().top+48];
  })()`);
  const dockColor=()=>right.read('getComputedStyle($(".dock .open")).backgroundColor');
  const place=await run(`(()=>{const b=document.querySelector('${action}').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...place});
  await wait(160);
  const palette=await outlineControls(send,settle,'[data-refined-chatgpt-palette]');
  const paletteColor=()=>palette.read('getComputedStyle($(".ink-tools")).backgroundColor');
  const view=[...await measure(),await joined(),fallback,await dockColor(),await paletteColor()];
  if (preview) await capture(send,'gemini-site-dark');
  assert.deepEqual(view,[true,true,true,true,'rgb(48, 48, 48)','rgb(36, 36, 36)','rgb(50, 50, 52)'],
    '宽屏自动展开、与标题留有间距、选区同排，独立入口、导航和调色盘随站点变暗 '+JSON.stringify(view));
  await run(`document.body.classList.replace('dark-theme','light-theme')`);
  await settle();
  // 导航按钮的背景有 140 ms 过渡，等到绘制结束再读取最终颜色。
  await wait(180);
  assert.equal(await dockColor(),'rgb(255, 255, 255)');
  assert.equal(await paletteColor(),'rgb(255, 255, 255)');
  assert.ok(await run(`getComputedStyle(document.querySelector('${action}')).fontFamily===
    getComputedStyle(document.querySelector('[data-original=ask]')).fontFamily`),'摘记继承同排原生按钮字体');
  await run(`document.body.classList.replace('light-theme','dark-theme');
    const tools=document.querySelector('.ask-tools');tools.replaceWith(tools.cloneNode(true))`);
  await settle();
  assert.ok(await joined());
  await point('[data-original=ask]');
  assert.equal(await run('lab.events.at(-1)'),'ask');
  assert.equal(await run('getSelection().toString()'),selected);
  if (preview) {
    await point(action);
    await wait(180);
    assert.equal(await run('saved()[0].text'),selected);
  }
  await run(`getSelection().removeAllRanges();document.querySelector('.ask-tools').remove()`);
  await settle();
  assert.equal(await run(`document.querySelectorAll('${action}').length`),0);
  if (preview) {
    const copyTools=await outlineControls(send,settle,'.demo-row '+copy);
    await copyTools.click('.options');
    assert.equal(await copyTools.read('getComputedStyle($(".menu")).backgroundColor'),'rgb(38, 38, 38)');
    await copyTools.click('.options');
    await left.click('.collapse');
    await run('lab.main.dispatchEvent(new Event("scroll"));window.dispatchEvent(new Event("resize"))');
    await settle();
    assert.ok(await left.read('$("nav").hidden && getComputedStyle($(".open")).backgroundColor==="rgb(38, 38, 39)"'));
    await left.click('.open');
    await right.click('.open');
    assert.ok(await right.read('!$(".panel").hidden && getComputedStyle($(".panel")).backgroundColor==="rgb(36, 36, 36)"'));
    await capture(send,'gemini-site-dark-navigation');
  }
}

async function checkGeminiNavigation({send,run,settle,point},preview=false) {
  await run(`(()=>{
    const answer=document.querySelector('model-response');
    answer.style.position='relative';
    answer.insertAdjacentHTML('afterbegin','<bard-avatar style="position:absolute;left:-44px;top:0;width:32px;height:32px;color:#4577d3;font:28px system-ui">✦</bard-avatar>');
    for (const [tag,edge,width,heading,label] of [
      ['side-navigation-content','left',240,'最近的对话','一周温度记录'],
      ['canvas-panel','right',280,'Canvas','查看草稿']]) {
      const panel=document.createElement(tag);
      panel.style.cssText='position:fixed;z-index:5;background:#eef3fa;color:#33415b;padding:20px;top:68px;bottom:65px;'+edge+':0;width:'+width+'px';
      panel.innerHTML='<h3>'+heading+'</h3><infinite-scroller><button data-original="'+edge+'" style="background:#dce7f8;width:100%;border-radius:20px">'+label+'</button></infinite-scroller>';
      document.body.append(panel);
    }
    Object.assign(lab.main.style,{marginLeft:'240px',marginRight:'280px'});
  })()`);
  await settle();
  const right=await outlineControls(send,settle);
  const left=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
  const clear=async()=>{
    assert.ok(await left.read(`(()=>{
      const r=($('.open').hidden?$('nav'):$('.open')).getBoundingClientRect();
      const a=document.querySelector('bard-avatar').getBoundingClientRect();
      return r.width>0 && r.left>=document.querySelector('side-navigation-content').getBoundingClientRect().right &&
        (r.right+6<=a.left || r.bottom+6<=a.top || r.top>=a.bottom+6 || r.left>=a.right+6);
    })()`),'回答目录避开历史栏和头像');
    assert.ok(await right.read(`(()=>{
      const r=($('.dock').hidden?$('.panel'):$('.dock')).getBoundingClientRect();
      return r.width>0 && r.right<=document.querySelector('canvas-panel').getBoundingClientRect().left-5;
    })()`),'提问导航避开 Canvas');
  };
  await clear();
  if (preview) await capture(send,'gemini-navigation');
  await run(`Object.assign(lab.main.style,{marginLeft:'',marginRight:''});
    const canvas=document.querySelector('canvas-panel');canvas.replaceWith(canvas.cloneNode(true));
    document.querySelector('canvas-panel').style.width='340px'`);
  await settle();
  await clear();
  for (const edge of ['left','right']) await point('[data-original='+edge+']');
  assert.deepEqual(await run('lab.events.slice(-2)'),['left','right']);
  await run(`document.querySelector('side-navigation-content').style.width='calc(100vw - 100px)'`);
  await settle();
  assert.ok(await right.read('getComputedStyle(this.host).display==="none"'),'侧栏遮住对话时让出空间');
  await run(`document.querySelectorAll('side-navigation-content,canvas-panel,bard-avatar').forEach(el=>el.remove())`);
  await settle();
  assert.ok(await right.read(`(()=>{
    const main=document.querySelector('main'), end=main.getBoundingClientRect().left+main.clientLeft+main.clientWidth;
    const r=($('.dock').hidden?$('.panel'):$('.dock')).getBoundingClientRect();
    return r.width>0 && Math.abs(end-r.right-18)<=1;
  })()`),'关闭后右侧不留空');
  assert.deepEqual(await run(`['outline','answer-outline'].map(s=>document.querySelectorAll('[data-refined-chatgpt-'+s+']').length)`),[1,1]);
}

// 六个按钮可以分属几个子组。比较实际绘制位置和点击区域，避免只认共同祖先。
async function checkDeepSeekRow({send,run,settle,point},kind) {
  await run(`(()=>{
    document.querySelector('.demo-notice')?.remove();
    const old=document.querySelector('.demo-row'), bar=document.createElement('div');
    bar.className='ds-flex demo-bar';
    bar.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:12px 0 10px';
    const icons=[...old.querySelectorAll('[data-original]')];
    for (const [i,el] of icons.entries()) {
      el.replaceChildren(el.querySelector('svg'));
      el.className='ds-icon-button';
      el.style.cssText='flex:none;width:28px;padding:0';
      if (i===0 || (${kind==='split'} && i%2===0)) {
        const group=document.createElement('div');
        group.className='ds-flex'; group.style.cssText='display:flex;align-items:center;gap:10px';
        bar.append(group);
      }
      bar.lastElementChild.append(el);
    }
    bar.insertAdjacentHTML('beforeend','<div style="flex:1 1 0%;height:1px"></div>');
    old.replaceWith(bar);
    if (${kind==='nested'}) {
      const bubble=bar.previousElementSibling, wrap=document.createElement('div');
      bubble.before(wrap);wrap.append(bubble);
      bar.parentElement.removeAttribute('data-virtual-list-item-key');
    }
  })()`);
  await settle();
  const sameRow=`(()=>{
    const bar=document.querySelector('.demo-bar'), node=bar.querySelector('${copy}');
    if(!node || document.querySelectorAll('.pair:first-child ${copy}').length!==1) return false;
    const box=node.getBoundingClientRect(), icons=[...bar.querySelectorAll('[data-original]')];
    return icons.length===6 && !node.hasAttribute('data-tiny') && box.height===icons[0].offsetHeight && box.right<=bar.getBoundingClientRect().right+1 &&
      icons.every(el=>{
        const r=el.getBoundingClientRect();
        return r.width>=28 && r.right<=box.left && Math.abs(r.top+r.bottom-box.top-box.bottom)<4 &&
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
  })()`;
  await capture(send,'deepseek-'+kind);
  assert.ok(await run(sameRow),kind+' 六个原操作与两个复制按钮在同一行');
  const tools=await outlineControls(send,settle,'.demo-bar '+copy);
  // MV3 读取 Chrome 实际界面语言，离线页面会显式模拟英文。
  const english=await tools.read('this.host.lang==="en"');
  assert.deepEqual(await tools.read(`['.markdown','.feishu','.options'].map(s=>{
    const el=$(s), box=el.getBoundingClientRect();
    return box.width>=24 && el.contains(this.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
      ? [el.ariaLabel,el.innerText] : false;
  })`),english ?
    [['Copy as Markdown','Copy as Markdown'],['Copy to Feishu','Copy to Feishu'],['Feishu copy options','']] :
    [['复制为 Markdown','复制为 Markdown'],['复制到飞书','复制到飞书'],['飞书复制选项','']]);
  await run('document.querySelector(".demo-bar").replaceWith(document.querySelector(".demo-bar").cloneNode(true))');
  await settle();
  assert.ok(await run(sameRow),kind+' 重建后仍在同一行');
  for (let i=0;i<6;i++) await point('.demo-bar [data-original="'+i+'"]');
  assert.deepEqual(await run('lab.events.slice(-6)'),['0','1','2','3','4','5']);
}

// Kimi 左侧的刻度、悬停列表与回答头像共用留白。用独立的自造内容检查三个边界。
async function checkKimiLeft({send,run,settle,point},preview) {
  await run(`(()=>{
    const answer=document.querySelector('.segment-assistant');
    answer.style.position='relative';
    const narrow=innerWidth<600;
    if(narrow) answer.style.marginLeft='42px';
    const avatar=document.createElement('div');
    avatar.className='segment-avatar';
    avatar.style.cssText='position:absolute;left:'+(narrow?-42:-52)+'px;top:3px;width:32px;height:32px;border-radius:50%;background:#3892fa';
    avatar.innerHTML='<canvas class="avatar-rive-canvas" width="32" height="32" style="width:32px;height:32px"></canvas>';
    answer.prepend(avatar);
    for (const name of ['比较不同日期','检查观测误差','补充天气记录','核对仪器位置','汇总一周结果','整理报告']) {
      const h=document.createElement('h3');h.textContent=name;answer.querySelector('.reply').append(h);
    }
    const rail=document.createElement('div');
    rail.id='sampleRail';
    rail.style.cssText='position:fixed;left:12px;top:50%;transform:translateY(-50%);width:36px;height:210px;display:grid;place-items:center;z-index:5;cursor:grab';
    rail.innerHTML='<div style="display:grid;gap:26px">'+('<i style="width:13px;height:3px;background:#999;border-radius:8px"></i>').repeat(7)+'</div>';
    rail.addEventListener('click',e=>{if(e.isTrusted)lab.events.push('rail')});
    rail.addEventListener('pointerdown',e=>rail.setPointerCapture(e.pointerId));
    rail.addEventListener('pointermove',e=>{if(e.buttons)rail.dataset.drag='yes'});
    document.body.append(rail);
  })()`);
  await settle();
  const right=await outlineControls(send,settle);
  const left=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
  const clear=()=>left.read(`(()=>{
    const get=s=>document.querySelector(s).getBoundingClientRect();
    const a=get('.segment-avatar'), n=get('#sampleRail'), p=get('#sampleRail > div');
    const separate=(b,r)=>b.right+6<=r.left || b.bottom+6<=r.top || b.left>=r.right+6 || b.top>=r.bottom+6;
    const b=($('.open').hidden ? $('nav') : $('.open')).getBoundingClientRect();
    return [b.width>0 && b.left>=0 && b.bottom<=innerHeight, separate(b,a), separate(b,n) && separate(b,p),
      document.querySelector('#sampleRail').contains(document.elementFromPoint(n.left+18,n.top+n.height/2))];
  })()`);
  const normalRight=()=>right.read(`(()=>{
    const main=document.querySelector('main'), end=main.getBoundingClientRect().left+main.clientLeft+main.clientWidth;
    const r=($('.dock').hidden?$('.panel'):$('.dock')).getBoundingClientRect();
    return r.width>0 && Math.abs(end-r.right-(innerWidth<=760?8:18))<=1 &&
      Math.abs(r.top+r.height/2-innerHeight*.48)<2;
  })()`);
  if (preview && process.env.NATIVE_PREVIEW) {
    // 保留标题动画结束后的布局，避免截图中只看到半透明的新条目。
    await run('new Promise(done=>setTimeout(done,920))');
    await capture(send,'kimi-left-'+preview);
  }
  assert.deepEqual(await clear(),[true,true,true,true],'回答目录避开左侧头像和原生导航');
  assert.ok(await normalRight(),'右侧恢复普通边距');
  if (preview==='390' || preview==='1160') {
    await left.click('.open');
    assert.ok(await left.read('!$("nav").hidden'));
    assert.deepEqual(await clear(),[true,true,true,true]);
    await capture(send,'kimi-left-panel-'+preview);
    await left.click('.collapse');
  } else {
    assert.ok(await left.read('!$("nav").hidden && rows.length>=8'));
  }
  await point('#sampleRail');
  assert.equal(await run('lab.events.at(-1)'),'rail');
  const y=await run('innerHeight/2');
  for(const [type,dy] of [['mousePressed',0],['mouseMoved',36],['mouseReleased',36]])
    await send('Input.dispatchMouseEvent',{type,x:30,y:y+dy,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
  assert.equal(await run('document.querySelector("#sampleRail").dataset.drag'),'yes');
  await run(`(()=>{
    const rail=document.querySelector('#sampleRail'), menu=rail.firstElementChild;
    menu.style.cssText='position:absolute;left:0;top:-30px;width:min(284px,62vw);height:270px;display:grid;align-content:space-evenly;background:Canvas;color:CanvasText;padding:12px;border:1px solid #9995;border-radius:16px;box-shadow:0 4px 14px #0001;font:14px system-ui';
    menu.replaceChildren();
    for (const label of ['选择观测地点','温度计应放在哪里？','怎样比较两个样地的温度？','如何记录温差？','一周的数据够吗？','列出测量步骤','现场记录清单']) {
      const line=document.createElement('span');line.textContent='—　'+label;menu.append(line);
    }
  })()`);
  await settle();
  if (preview) await capture(send,'kimi-left-expanded-'+preview);
  assert.deepEqual(await clear(),[true,true,true,true],'宿主向右展开');
  await point('#sampleRail > div');
  assert.deepEqual(await run('lab.events.slice(-2)'),['rail','rail']);
  await run(`const meter=document.querySelector('#sampleRail');
    meter.remove();lab.main.scrollTop=42;
    const face=document.querySelector('.segment-avatar');
    const replacement=face.cloneNode(true);
    if(innerWidth>600) replacement.style.left='-83px';
    face.replaceWith(replacement)`);
  await settle();
  await run('document.body.append(meter)');await settle();
  assert.deepEqual(await clear(),[true,true,true,true],'导航和头像重挂');
  if (preview==='390') {
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:700,deviceScaleFactor:1,mobile:false});
    await settle();
    await left.click('.open');
    assert.deepEqual(await clear(),[true,true,true,true],'短窗口仍能展开且不与刻度相交');
    await capture(send,'kimi-short');
    await left.click('.collapse');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:920,deviceScaleFactor:1,mobile:false});
  }
  await run('meter.remove()');await settle();
  await right.move('.open');
  assert.ok(await right.read('!$(".panel").hidden && !$(".dock").hidden'));
  await right.click('.open');
  assert.ok(await normalRight());
  await right.click('.close');
  if (await left.read('$("nav").hidden')) await left.click('.open');
  const start=await run('lab.main.scrollTop');
  await left.click('li:nth-child(2) .item');
  const landed=()=>left.read('rows[1].hasAttribute("aria-current") && !rows[0].hasAttribute("aria-current")');
  for (let i=0;i<25 && !await landed();i++) await settle();
  assert.ok(await landed() && await run('lab.main.scrollTop')>start,'重挂后可从目录跳到第二个标题');
}

async function checkRail({send,run,settle,point},site,preview) {
  if (site==='kimi') return checkKimiLeft({send,run,settle,point},preview);
  await run(`(()=>{
    const rail=document.createElement('div');
    rail.className='_189b4a0';
    rail.id='sampleRail';
    rail.style.cssText='position:fixed;z-index:5;right:16px;top:50%;transform:translateY(-50%);width:34px;height:300px;display:flex;align-items:center;justify-content:center;cursor:grab';
    rail.innerHTML='<div style="display:grid;gap:9px"><i></i><i></i><i></i></div>';
    [...rail.querySelectorAll('i')].forEach((el,i)=>el.style.cssText='height:3px;border-radius:2px;width:14px;background:'+(i===1?'#36f':'#949da6'));
    rail.addEventListener('click',e=>{if(e.isTrusted)lab.events.push('rail')});
    rail.addEventListener('pointerdown',e=>rail.setPointerCapture(e.pointerId));
    rail.addEventListener('pointermove',e=>{if(e.buttons)rail.dataset.drag='yes'});
    document.body.append(rail);
  })()`);
  await settle();
  const tools=await outlineControls(send,settle);
  const clears=()=>tools.read(`(()=>{
    const rail=document.querySelector('#sampleRail'), r=rail.getBoundingClientRect();
    return ['.dock','.panel'].every(sel=>{
      const el=$(sel), b=el.getBoundingClientRect();
      return el.hidden || (b.width>0 && b.left>=0 && b.right<=innerWidth && b.top>=0 &&
        (b.right<=r.left-5 || b.bottom<=r.top-5 || b.top>=r.bottom+5));
    }) && rail.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  })()`);
  if (preview) await capture(send,site+'-rail-'+preview);
  assert.ok(await clears(),site+' 原生导航命中区被遮挡');
  if (preview==='390') assert.ok(await tools.read(`$('.dock').getBoundingClientRect().bottom<=document.querySelector('#sampleRail').getBoundingClientRect().top-5`),'窄屏优先利用刻度上方的右侧空间');
  await point('#sampleRail');
  assert.equal(await run('lab.events.at(-1)'),'rail');
  const x=await run('innerWidth-33'),y=await run('innerHeight/2');
  for(const [type,dy] of [['mousePressed',0],['mouseMoved',48],['mouseReleased',48]])
    await send('Input.dispatchMouseEvent',{type,x,y:y+dy,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
  assert.equal(await run('document.querySelector("#sampleRail").dataset.drag'),'yes');
  await tools.move('.open');
  assert.ok(await tools.read('!$(".panel").hidden && !$(".dock").hidden'));
  if (preview==='390') await capture(send,site+'-rail-hover');
  assert.ok(await clears(),'悬停预览不遮挡原生导航');
  await tools.click('.open');
  assert.ok(await tools.read('!$(".panel").hidden'));
  assert.ok(await clears(),'打开目录不遮挡原生导航');
  if (preview==='390') await capture(send,site+'-rail-panel');
  await tools.click('.close');
  await run('document.querySelector("#sampleRail").style.width="68px";lab.main.scrollTop=122');
  await settle();
  assert.ok(await clears(),'导航变宽');
  await run(`const rail=document.querySelector('#sampleRail');
    rail.style.width='34px';rail.innerHTML='<div style="position:absolute;right:0;width:240px;height:210px;background:#eee"></div>'`);
  await settle();
  assert.ok(await tools.read(`(()=>{
    const r=document.querySelector('#sampleRail div').getBoundingClientRect();
    const b=$('.dock').getBoundingClientRect();
    return (!b.width || b.right<=r.left-4 || getComputedStyle(this.host).visibility==='hidden') &&
      document.querySelector('#sampleRail').contains(document.elementFromPoint(r.right-74,r.top+r.height/2));
  })()`),'原生预览展开后仍可点击');
  await run('rail.remove()');
  await settle();
  assert.ok(await tools.read('getComputedStyle(this.host).visibility==="visible" && $(".open").offsetWidth>0'));
  await run('rail.replaceChildren();document.body.append(rail)');
  await settle();
  assert.ok(await clears(),'重挂原生导航');
}

export async function checkNative({send,run,settle,test,point,wait}) {
  const size=width=>send('Emulation.setDeviceMetricsOverride',{width,height:920,deviceScaleFactor:1,mobile:false});
  const theme=value=>send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value}]});
  for (const site of ['gemini','claude','kimi','deepseek','chatgpt']) {
    if (site==='gemini') {
      await test(site,'居中滚动区、浏览器深色与浅色站点、独立定位的原生按钮',async()=>{
        try {
          await theme('dark');
          await run(`lab.nativeDemo();document.body.classList.add('light-theme');
            const windowPane=document.createElement('chat-window');
            windowPane.style.cssText='display:flex;min-height:0;flex:1;background:white;color:#181818';
            main.before(windowPane);windowPane.append(main);
            main.style.cssText='max-width:810px;margin-inline:auto';
            text()`);
          await wait(230);
          const left=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
          assert.ok(await left.read('!$("nav").hidden && $("nav").getBoundingClientRect().right<document.querySelector("main").getBoundingClientRect().left+48'));
          await run(`const ask=document.createElement('button');
            ask.dataset.original='single';
            ask.style.cssText='position:fixed;left:50%;height:42px;background:#ddd;color:#222;top:'+(getSelection().getRangeAt(0).getBoundingClientRect().bottom+8)+'px';
            ask.innerHTML='<span><mat-icon>reply</mat-icon></span><span class="mdc-button__label">Ask Gemini</span>';
            document.body.append(ask)`);
          await settle();
          assert.ok(await run(`(()=>{
            const save=document.querySelector('${action}'), a=save.getBoundingClientRect(), b=ask.getBoundingClientRect();
            return save.closest('[data-refined-chatgpt-selection]:popover-open') && !ask.contains(save) && save.parentElement.getBoundingClientRect().right<b.left &&
              Math.abs(a.top+a.bottom-b.top-b.bottom)<3 && getComputedStyle(save).backgroundColor==='rgb(255, 255, 255)';
          })()`),'独立定位的 Ask Gemini 不可嵌套操作，摘记应在其左侧同一高度且跟随站点浅色');
          await point('[data-original=single]');
          assert.equal(await run('lab.events.at(-1)'),'single');
          await run(`document.body.classList.remove('light-theme');windowPane.style.background='#121212';ask.remove()`);
          await wait(200);
          assert.equal(await run(`getComputedStyle(document.querySelector('${action}')).backgroundColor`),'rgb(48, 48, 48)');
        } finally {await send('Emulation.setEmulatedMedia',{features:[]})}
      });
      await test(site,'浏览器浅色、站点深色，宽消息居中正文和单项 Ask Gemini',async()=>{
        try {
          await size(1620);await theme('light');
          await run('chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event("languagechange"));lab.nativeDemo()');
          await settle();
          await checkGeminiHost({send,run,settle,point,wait},true);
        } finally {await size(1440);await send('Emulation.setEmulatedMedia',{features:[]})}
      });
      await test(site,'正文后挂载、重建、移除头像，不遮挡、不复制装饰',async()=>{
        await run(`lab.nativeDemo();const reply=document.querySelector('model-response');
          reply.style.position='relative';const original=RefinedChatGPTMessages.bodyText(reply)`);
        await settle();
        const outline=await outlineControls(send,settle,'[data-refined-chatgpt-answer-outline]');
        const edge=()=>outline.read('$("nav").getBoundingClientRect().right');
        const start=await edge();
        await run(`reply.insertAdjacentHTML('afterbegin','<bard-avatar style="position:absolute;left:-44px;top:0;width:32px;height:32px">✦</bard-avatar>')`);
        for (const offset of [44,64]) {
          if (offset===64) await run(`const icon=reply.querySelector("bard-avatar"), next=icon.cloneNode(true);
            next.style.left="-64px";icon.replaceWith(next)`);
          await settle();
          const end=await edge();
          assert.ok(end>0 && end+8<=await run('reply.querySelector("bard-avatar").getBoundingClientRect().left'));
          assert.ok(await run('RefinedChatGPTMessages.bodyText(reply)===original'));
        }
        const tools=await outlineControls(send,settle,'.demo-row '+copy);
        await tools.click('.markdown');
        assert.doesNotMatch(await run('lab.copies.at(-1).text'),/✦/);
        await run('reply.querySelector("bard-avatar").remove()');
        await settle();
        assert.equal(await edge(),start);
      });
      await test(site,'侧栏、头像、Canvas 避让、重挂和收起',async()=>{
        try {
          await size(1840);
          await run('lab.nativeDemo()');
          await settle();
          await checkGeminiNavigation({send,run,settle,point},true);
        } finally {await size(1440)}
      });
      await test(site,'单项选区工具栏及非选区更多菜单',async()=>{
        await run('lab.nativeDemo();text()');
        await wait(190);
        await run(`lab.menu();const options=document.querySelector('.demo-options');
          options.replaceChildren(options.querySelector('button'))`);
        await settle();
        assert.ok(await run(`options.firstElementChild.matches('${action}')`));
        await point('[data-original=s0]');
        await run(`lab.menu();document.querySelector('.demo-options').role='menu'`);
        await settle();
        assert.equal(await run(`document.querySelectorAll('.demo-options ${action}').length`),0);
        await point('[data-original=s1]');
        assert.deepEqual(await run('lab.events'),['s0','s1']);
      });
      await test(site,'迟到的正文和同级操作栏不跨提问或对比回答',async()=>{
        await run(`lab.nativeDemo();
          const answer=document.querySelector('model-response'), actions=answer.querySelector('message-actions');
          const body=answer.querySelector('message-content');
          answer.after(actions);body.remove()`);
        await settle();
        assert.equal(await run(`thread.querySelectorAll('${copy}').length`),2);
        await run(`answer.append(body)`);
        await settle();
        assert.equal(await run(`actions.querySelectorAll('.demo-row ${copy}').length`),1);
        await run(`const other=answer.cloneNode(true);answer.after(other)`);
        await settle();
        assert.equal(await run(`actions.querySelectorAll('${copy}').length`),0);
        await run(`other.remove();document.querySelector('user-query').append(actions)`);
        await settle();
        assert.equal(await run(`actions.querySelectorAll('${copy}').length`),0);
        await run(`answer.append(actions)`);
        await settle();
        assert.equal(await run(`actions.querySelectorAll('.demo-row ${copy}').length`),1);
        await point('[data-original="0"]');
        assert.deepEqual(await run('lab.events'),['0']);
      });
    }
    if (site==='deepseek') for(const kind of ['flat','split','nested']) await test(site,'无免责声明的回答图标行 · '+kind,async()=>{
      await size(1160);
      try {
        await run('chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event("languagechange"));lab.nativeDemo()');
        await settle();
        await checkDeepSeekRow({send,run,settle,point},kind);
        const tools=await outlineControls(send,settle,'.demo-bar '+copy);
        assert.equal(await tools.read('this.host.lang'),'en');
        await tools.click('.markdown');
        assert.match(await run('lab.copies[0].text'),/每天八点同时读数/);
        await tools.click('.options');
        await tools.click('.choice:last-child button');
        assert.match(await run('lab.copies.at(-1).html'),/<table/);
        await run(`const bar=document.querySelector('.demo-bar'), home=bar.parentElement;
          document.querySelector('.question').after(bar)`);
        await settle();
        assert.equal(await run('bar.querySelectorAll("'+copy+'").length'),0,'移到提问区不能接管图标行');
        await run('home.append(bar)');await settle();
        assert.equal(await run('bar.querySelectorAll("'+copy+'").length'),1);
      } finally {await size(1440)}
    });
    if (site==='deepseek' || site==='kimi') for(const width of (site==='kimi'?[1440,1160,390]:[1160,390])) await test(site,'原生导航避让、展开、拖动与重挂 · '+width,async()=>{
      try {
        await size(width);
        await theme(width===390?'dark':'light');
        await run('lab.nativeDemo()');
        await settle();
        await checkRail({send,run,settle,point},site,String(width));
      } finally {await size(1440);await send('Emulation.setEmulatedMedia',{features:[]})}
    });
    for (const preview of ['light','narrow-dark']) await test(site,'原生行、选区与代码栏 · '+preview,async()=>{
      const narrow=preview==='narrow-dark';
      try {
        await size(narrow?390:1160);
        await theme(narrow?'dark':'light');
        if (!narrow || site==='claude' || site==='deepseek') await run('chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event("languagechange"))');
        await settle();
        await checkInline({site,send,run,settle,point,wait,preview});
        const rows=await run('saved()');
        assert.equal(rows.length,1);
        assert.equal(rows[0].text,'每天八点同时读数');
        const tools=await outlineControls(send,settle,'.demo-row '+copy);
        await tools.click('.markdown');
        assert.match(await run('lab.copies[0].text'),/每天八点同时读数/);
        assert.doesNotMatch(await run('lab.copies[0].text'),/Copy code|Good response|NOISE|Retry|More|Save excerpt/);
        await tools.click('.options');
        assert.ok(await tools.read('$(".menu").matches(":popover-open")'));
        await tools.click('.choice:last-child button');
        assert.match(await run('lab.copies.at(-1).html'),/<table/);
        await point('.demo-code-actions [data-figure-kind=code]');
        assert.match(await run('saved()[0].text'),/const delta/);
        if (site==='kimi' || site==='gemini') {
          await point('[data-original=table]');
          assert.equal(await run('lab.events.at(-1)'),'table');
          await point('.table-buttons [data-figure-kind=table]');
          assert.match(await run('saved()[0].text'),/样地\s+温度[\s\S]+林缘[\s\S]+21 °C/);
          assert.equal(await run('document.querySelectorAll(".pair:first-child [data-figure-kind=table]").length'),1);
        }
        assert.deepEqual(await run('saved().at(-1)'),rows[0]);
      } finally {
        await size(1440);
        await send('Emulation.setEmulatedMedia',{features:[]});
      }
    });
    if (site==='chatgpt') {
      await test(site,'末尾隐藏占位不应导致文字消失，保留 Ask ChatGPT 和完整复制说明',async()=>{
        try {
          await size(755);
          await run(`chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event('languagechange'));
            lab.nativeDemo();text();lab.menu();
            const row=document.querySelector('.demo-options'), ask=row.querySelector('[data-original=s0]');
            ask.textContent='Ask ChatGPT';
            row.replaceChildren(ask,Object.assign(document.createElement('span'),{hidden:true}));`);
          await wait(180);
          assert.deepEqual(await run(`[...row.querySelectorAll('button')].map(b=>b.innerText.trim())`),
            ['Save excerpt','Add note','Ask ChatGPT']);
          const tools=await outlineControls(send,settle,'.demo-row '+copy);
          assert.deepEqual(await tools.read(`[$('.markdown').innerText,$('.feishu').innerText]`),
            ['Copy as Markdown','Copy to Feishu']);
          await point(action,false);
          await wait(160);
          await capture(send,'chatgpt-labels');
          await point('[data-original=s0]');
          assert.deepEqual(await run('lab.events'),['s0']);
        } finally {await size(1440)}
      });
      continue;
    }
    if (site==='claude') await test(site,'多行选区右端的无按钮标签浮层，摘记首位、原生点击与移除',async()=>{
      try {
        await size(820);
        await run(`chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event("languagechange"));
          lab.nativeDemo();
          const passage=document.querySelector('.passage');
          passage.parentElement.innerHTML='<strong>1. Observing the sample</strong><p>Collect a reading at the same time on each day.</p>'+
            '<strong>2. Comparing the results</strong><p>Use the same device and note the weather at both locations.</p>';
          const block=document.querySelector('.reply strong').parentElement;
          getSelection().selectAllChildren(block);`);
        await wait(175);
        await run(`const pop=document.createElement('div');
          pop.className='demo-pop';pop.style.cssText='position:fixed;width:max-content;white-space:nowrap';
          pop.innerHTML='<div class="demo-options"><div class="demo-option" data-original="s0"><span>Reply</span> ↩</div>'+
            '<i role="separator"></i><div class="demo-option" data-original="s1"><span>Read aloud</span> ◖</div></div>';
          document.body.append(pop);
          pop.style.top=(block.getBoundingClientRect().top-pop.offsetHeight-6)+'px';
          pop.style.left=(document.documentElement.clientWidth-pop.offsetWidth-10)+'px';
          const origin=pop.getAttribute('style');`);
        await settle();
        const verify=`(()=>{
          const btn=pop.querySelector('${action}');
          return btn===pop.firstElementChild.firstElementChild && !btn.querySelector('span').hidden &&
            btn.querySelector('svg path')?.getTotalLength()>12 && pop.getBoundingClientRect().right<=document.documentElement.clientWidth;
        })()`;
        assert.ok(await run(verify));
        if (process.env.NATIVE_PREVIEW) {
          const {data}=await send('Page.captureScreenshot');
          writeFileSync(join(process.env.NATIVE_PREVIEW,'claude-multiline.png'),Buffer.from(data,'base64'));
        }
        for (const id of ['s0','s1']) await point('[data-original='+id+']');
        assert.deepEqual(await run('lab.events'),['s0','s1']);
        await point(action);await wait(175);
        assert.match(await run('saved()[0].text'),/Observing[\s\S]+Comparing[\s\S]+both locations/);
        await run('clear()');await settle();
        assert.ok(await run(`pop.getAttribute("style")===origin && !pop.hasAttribute("data-refined-excerpt-shift") && !pop.querySelector('${action}')`));
      } finally { await size(1440); }
    });
    await test(site,'菜单收窄和陌生浮层回退，不遮挡原有选项',async()=>{
      await run(`lab.nativeDemo();text();lab.menu();
        const menu=document.querySelector('.demo-pop'), bar=menu.firstElementChild;
        const check=()=>{
          const el=document.querySelector('${action}'), r=el.getBoundingClientRect(), box=menu.getBoundingClientRect();
          return [!!el.closest('[data-refined-chatgpt-selection]:popover-open'),r.top>=box.bottom || r.bottom<=box.top,
            document.querySelectorAll('${action}').length];
        };
        const widths=()=>[...bar.querySelectorAll('[data-original]')].map(el=>el.offsetWidth);
        const initial=widths();
        const originalWidth=menu.offsetWidth;
        menu.style.width=(originalWidth+110)+'px';menu.style.overflow='hidden';`);
      await wait(190);
      assert.deepEqual(await run('check()'),[false,false,1]);
      assert.deepEqual(await run('widths()'),await run('initial'));
      const labels=`['${action}','[data-refined-chatgpt-write-note]'].map(s=>document.querySelector(s).innerText.trim())`;
      assert.deepEqual(await run(labels),['摘记','写想法']);
      await run(`menu.style.width=(originalWidth+54)+'px';
        let moves=0;
        new MutationObserver(changes=>moves+=changes.length).observe(bar,{childList:true})`);
      await wait(180);
      assert.deepEqual(await run('check()'),[true,true,1]);
      assert.deepEqual(await run(labels),['摘记','写想法']);
      assert.deepEqual(await run('widths()'),await run('initial'));
      const stable=await run('moves');
      await wait(180);
      assert.equal(await run('moves'),stable);
      await run(`menu.className='demo-pop';menu.style.width='';
        bar.querySelectorAll('button').forEach((el,i)=>el.textContent='Tool '+i)`);
      await settle();
      assert.deepEqual(await run('check()'),[true,true,1]);
      await point('[data-original=s0]');
      assert.deepEqual(await run('lab.events'),['s0']);
      assert.equal(await run('saved().length'),0);
    });
    await test(site,'操作区延迟、重挂、空间不足、滚动与换页',async()=>{
      await run(`lab.nativeDemo();const row=document.querySelector('.demo-row'),parent=row.parentElement;
        const root=thread.querySelector('.reply').closest(RefinedChatGPTMessages.assistant);
        const counts=()=>[thread.querySelectorAll('${copy}').length,row.querySelectorAll('${copy}').length];
        const other=document.createElement('div');other.innerHTML='<button>Reply</button><button>Read aloud</button>';
        document.querySelector('.question').append(other);text()`);
      await wait(200);
      assert.equal(await run('!!document.querySelector("[data-refined-chatgpt-selection]:popover-open '+action+'")'),true);
      await run('lab.menu()');await settle();
      assert.deepEqual(await run(geometry),[true,true,true,1,1,1]);
      if (site==='claude') {
        await run(`row.removeAttribute('data-testid');
          document.querySelector('.demo-options').innerHTML='<div style="cursor:pointer;padding:5px">Reply</div><div style="cursor:pointer;padding:5px">Read aloud</div>'`);
        await settle();
        assert.deepEqual(await run(geometry),[true,true,true,1,1,1]);
      }
      await run('main.scrollTop=500');await settle();
      assert.equal(await run('document.querySelectorAll("'+action+'").length'),0);
      await run('main.scrollTop=0');await settle();
      assert.equal(await run('document.querySelectorAll(".demo-options '+action+'").length'),1);
      await run('clear();document.querySelector(".demo-pop").remove();row.remove()');await settle();
      assert.equal(await run('thread.querySelectorAll("'+copy+'").length'),3);
      await run('parent.append(row)');await settle();
      assert.deepEqual(await run('counts()'),[3,1]);
      await run('row.style.cssText="width:152px;flex-wrap:wrap"');await settle();
      assert.deepEqual(await run('counts()'),[3,0]);
      await run('row.style.cssText="width:140px;overflow:hidden"');await settle();
      assert.deepEqual(await run('counts()'),[3,0]);
      await run('row.removeAttribute("style");root.dataset.isStreaming="true"');await settle();
      assert.deepEqual(await run('counts()'),[2,0]);
      await run('root.dataset.isStreaming="false"');await settle();
      assert.deepEqual(await run('counts()'),[3,1]);
      await run('route(base+"another")');await settle();
      assert.deepEqual(await run('counts()'),[0,0]);
      assert.equal(await run('saved().length'),0);
    });
  }
}
