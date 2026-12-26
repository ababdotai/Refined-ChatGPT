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
      return first.matches('${action}') && first.querySelector('img')?.naturalWidth>0 &&
        first.getBoundingClientRect().right<=original.getBoundingClientRect().left+1;
    })()`),site+' 摘记应带扩展图标并且位于第一项');
  };
  await run('lab.nativeDemo()');
  await settle();
  await run('getSelection().selectAllChildren(document.querySelector(".passage"))');
  await wait(210);
  assert.ok(await run('document.querySelector("'+action+'").matches(":popover-open")'));
  assert.ok(await run('document.querySelector("'+action+' img")?.naturalWidth>0'),site+' 独立摘记保留图标');
  if (preview==='light' && process.env.NATIVE_PREVIEW && ['kimi','deepseek'].includes(site)) {
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,site+'-without-popup.png'),Buffer.from(data,'base64'));
  }
  await run('lab.menu()');
  await settle();
  assert.deepEqual(await run(geometry),[true,true,true,1,1,1],site+' 首次合并');
  await firstItem();
  const originals=['0','1','2','3'];
  if (site==='kimi' || site==='deepseek') originals.push('4','5');
  assert.ok(await run(`(()=>{
    const copy=document.querySelector('.demo-row ${copy}').getBoundingClientRect();
    const buttons=[...document.querySelectorAll('.demo-row [data-original]')];
    return buttons.length===${originals.length} && buttons.every(el=>{
      const r=el.getBoundingClientRect();
      return r.right<=copy.left+1 && Math.abs(r.top+r.bottom-copy.top-copy.bottom)<5;
    }) && (!document.querySelector('.demo-notice') || document.querySelector('.demo-notice').getBoundingClientRect().bottom<=copy.top);
  })()`),site+' 复制与所有原按钮在第一行');
  const rowTools=await outlineControls(send,settle,'.demo-row '+copy);
  assert.ok(await rowTools.read(String.raw`['.markdown','.feishu'].every(s=>{
    const el=$(s), image=el.querySelector('img'), css=getComputedStyle(el);
    return image?.naturalWidth>0 && image.offsetWidth>=16 && css.borderLeftWidth==='1px' &&
      parseFloat(css.borderTopLeftRadius)>=16 && el.offsetHeight===32 &&
      (innerWidth<=480 || (el.querySelector('.extra').offsetWidth>0 && el.querySelector('.short').offsetWidth>0 &&
        el.innerText.replace(/\s+/g,'')===el.getAttribute('aria-label').replace(/\s+/g,'')));
  })`),site+' 应保留 GPT 图标、胶囊边框及宽屏完整文案');
  if (preview && process.env.NATIVE_PREVIEW) {
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
    await wait(150);
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,site+'-'+preview+'.png'),Buffer.from(data,'base64'));
  }
  await run(`for(const sel of ['.demo-row','.demo-options','.demo-code-actions']) {
    const el=document.querySelector(sel), next=el.cloneNode(true);
    // GPT 沿用站点重绘子树的夹具，三站额外模拟宿主把扩展节点也克隆进去。
    if (${site==='chatgpt'}) next.querySelectorAll('[data-refined-chatgpt-copy],[data-refined-chatgpt-excerpt],[data-refined-chatgpt-figure]').forEach(n=>n.remove());
    el.replaceWith(next);
  }`);
  await settle();
  assert.deepEqual(await run(geometry),[true,true,true,1,1,1],site+' 克隆后');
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
}

async function capture(send,name) {
  if (!process.env.NATIVE_PREVIEW) return;
  const {data}=await send('Page.captureScreenshot');
  writeFileSync(join(process.env.NATIVE_PREVIEW,name+'.png'),Buffer.from(data,'base64'));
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
    return icons.length===6 && box.width>275 && box.height===32 && box.right<=bar.getBoundingClientRect().right+1 &&
      icons.every(el=>{
        const r=el.getBoundingClientRect();
        return r.width>=28 && r.right<=box.left && Math.abs(r.top+r.bottom-box.top-box.bottom)<4 &&
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
  })()`;
  await capture(send,'deepseek-'+kind);
  assert.ok(await run(sameRow),kind+' 六个原操作与完整复制胶囊在同一行');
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
  for (const site of ['claude','kimi','deepseek','chatgpt']) {
    if (site==='deepseek') for(const kind of ['flat','split','nested']) await test(site,'无免责声明的回答图标行 · '+kind,async()=>{
      await size(1160);
      try {
        await run('chrome.i18n.getUILanguage=()=>"en";dispatchEvent(new Event("languagechange"));lab.nativeDemo()');
        await settle();
        await checkDeepSeekRow({send,run,settle,point},kind);
        const tools=await outlineControls(send,settle,'.demo-bar '+copy);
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
        if (site==='kimi') {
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
    if (site==='chatgpt') continue;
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
            btn.querySelector('img')?.naturalWidth>0 && pop.getBoundingClientRect().right<=document.documentElement.clientWidth;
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
          return [el.matches(':popover-open'),r.top>=box.bottom || r.bottom<=box.top,
            document.querySelectorAll('${action}').length];
        };
        const widths=()=>[...bar.querySelectorAll('[data-original]')].map(el=>el.offsetWidth);
        const initial=widths();
        menu.style.width=(menu.offsetWidth+54)+'px';menu.style.overflow='hidden';`);
      await wait(190);
      assert.deepEqual(await run('check()'),[false,false,1]);
      assert.deepEqual(await run('widths()'),await run('initial'));
      assert.ok(await run(`document.querySelector("${action} span").hidden`));
      await run(`menu.style.width=(menu.offsetWidth-54)+'px';
        let moves=0;
        new MutationObserver(changes=>moves+=changes.length).observe(bar,{childList:true})`);
      await wait(180);
      assert.deepEqual(await run('check()'),[true,true,1]);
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
      assert.equal(await run('!!document.querySelector("'+action+':popover-open")'),true);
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
