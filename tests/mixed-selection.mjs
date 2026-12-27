// 同一段合成正文供普通回归和隔离 MV3 使用，不访问在线对话。
import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {outlineControls} from './outline.mjs';

const save='[data-refined-chatgpt-excerpt]', write='[data-refined-chatgpt-write-note]';
const edit='[data-refined-chatgpt-note]';
const mark='CSS.highlights.get("refined-chatgpt-excerpt-highlight-green")';
const inline='.demo-options > '+save+':first-child + '+write;
const mixedBody=String.raw`(()=>{
  const math=(tex,visual)=>'<span class="katex"><span class="katex-mathml" style="position:absolute;clip:rect(1px,1px,1px,1px);width:1px;height:1px;overflow:hidden">'+
    '<math><semantics><mi>'+visual+'</mi><annotation encoding="application/x-tex">'+tex+'</annotation></semantics></math></span>'+
    '<span class="katex-html" aria-hidden="true">'+visual+'</span></span>';
  const box=document.createElement('section');
  box.id='mixed';
  box.innerHTML='<p>示例一。<span id="first">给定策略 </span>'+math('\\pi','π')+'，要求模型判断</p>'+
    '<div class="katex-display" style="text-align:center">'+math('f(r,\\pi) \\to \\{A,B\\}','f(r, π) → {A, B}')+'</div>'+
    '<p>由目标策略 '+math('\\pi^*','π*')+'<span id="last">决定。</span>未选中。</p>'+
    '<p id="lead">另一个例子。作者对比了两种策略。<span data-testid="webpage-citation-pill" style="user-select:none;border-radius:12px;padding:2px 8px;background:#8882"><a>arxiv.org +1</a></span></p>'+
    '<p>需要区分<span style="display:none">隐藏副本</span><a>两种能力</a>。</p><ul><li>理解问题。</li><li id="end">执行规则。未选中。</li></ul>';
  document.querySelector('.passage').parentElement.after(box);
  window.chooseMixed=(list,back=false)=>{
    const at=(id,n)=>[document.getElementById(id).firstChild,n];
    const start=list?at('lead',6):at('first',0), end=list?at('end',5):at('last',3);
    getSelection().setBaseAndExtent(...(back?end:start),...(back?start:end));
    lab.menu();
    return getSelection().toString();
  };
})()`;
const mathText='给定策略 $\\pi$，要求模型判断\n$$f(r,\\pi) \\to \\{A,B\\}$$\n由目标策略 $\\pi^*$决定。';
const listText='作者对比了两种策略。\n需要区分两种能力。\n理解问题。\n执行规则。';
export async function checkMixed({send,run,settle,test,point,wait}) {
  const shot=async name=>{
    if (!process.env.NATIVE_PREVIEW) return;
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,'mixed-'+name+'.png'),Buffer.from(data,'base64'));
  };
  for (const list of [false,true]) await test('chatgpt',list?'跨引用、段落和列表':'跨行内和独立公式',async()=>{
    await run('lab.nativeDemo();'+mixedBody);
    await settle();
    const selected=await run('chooseMixed('+list+','+list+')');
    await wait(200);
    assert.ok(await run(`!!document.querySelector('${inline}')`),'缺少摘记与笔记，浏览器选区 '+selected);
    assert.equal(await run('getSelection().toString()'),selected);
    await shot(list?'list':'math');
    await point('[data-original=s0]');
    assert.deepEqual(await run('lab.events'),['s0']);
    assert.equal(await run('getSelection().toString()'),selected);
    const expected=list?listText:mathText;
    if (list) {
      await point(write);
      const bubble=await outlineControls(send,settle,edit);
      assert.equal(await bubble.read("$('blockquote').textContent"),expected);
      await send('Input.insertText',{text:'复核两项'});
      await run('document.querySelector(".demo-pop")?.remove()');
      await settle();
      await shot('note');
      await bubble.click('.save');
    } else await point(save);
    await run('clear();document.querySelector(".demo-pop")?.remove()');
    await settle();
    const rows=await run('saved()');
    assert.equal(rows.length,1);
    assert.equal(rows[0].text,expected);
    assert.equal(rows[0].note,list?'复核两项':undefined);
    await run(`const box=document.querySelector('#mixed');box.innerHTML=box.innerHTML.replace('arxiv.org +1','其他来源 +3')`);
    await settle();
    assert.equal(await run(mark+'?.size'),list?2:1);
    assert.ok(await run(`[...${mark}].every(r=>!r.intersectsNode(document.querySelector('#lead span')) &&
      !r.toString().includes('未选中') && box.contains(r.commonAncestorContainer))`));
    await run('chooseMixed('+list+','+!list+')');
    await wait(200);
    assert.equal(await run(`document.querySelector('${save}')?.textContent`),'删除摘记');
    assert.equal(await run(`document.querySelector('${write}')?.textContent`),list?'编辑笔记':'笔记');
  });
  await test('chatgpt','混排不跨消息、不摘控件，单独选公式仍能添加笔记',async()=>{
    await run('lab.nativeDemo();'+mixedBody);
    for (const select of [
      `getSelection().setBaseAndExtent(document.querySelector('#first').firstChild,0,thread.querySelectorAll('.passage')[1].firstChild,1)`,
      `document.querySelector('#last').before(Object.assign(document.createElement('button'),{textContent:'操作'}));chooseMixed(false)`,
      `getSelection().selectAllChildren(document.querySelector('#lead span'))`
    ]) {
      await run(select);
      await wait(200);
      assert.equal(await run(`document.querySelectorAll('${save},${write}').length`),0);
    }
    assert.deepEqual(await run('saved()'),[]);
    await run(`getSelection().selectAllChildren(document.querySelector('#mixed .katex'));lab.menu()`);
    await wait(200);
    await point(write);
    const bubble=await outlineControls(send,settle,edit);
    assert.equal(await bubble.read("$('blockquote').textContent"),'$\\pi$');
    await send('Input.insertText',{text:'策略'});
    await bubble.click('.save');
    await settle();
    assert.equal(await run('saved()[0].text'),'$\\pi$');
    assert.equal(await run(mark+'?.size'),1);
    await run(`getSelection().selectAllChildren(document.querySelector('#mixed .katex-html'));lab.menu()`);
    await wait(200);
    assert.equal(await run(`document.querySelector('${write}')?.textContent`),'编辑笔记');
    await run(`clear();document.querySelector('#mixed annotation').textContent='x'`);
    await settle();
    assert.ok(!await run(mark+'?.size'));
  });
}

// 与原有普通摘记并存，重载后再挂入混排内容，检查真实 MV3 存储和定位。
export async function checkMixedMV3({send,run,settle,point,until,url}) {
  const open=async()=>{
    await send('Page.navigate',{url});
    await until('location.href==='+JSON.stringify(url)+' && document.readyState==="complete" && !!globalThis.lab?.thread');
    await until('!!document.querySelector("[data-refined-chatgpt-outline]") && '+mark+'?.size===1');
    await run('lab.nativeDemo();'+mixedBody);
    await settle();
  };
  await open();
  await run('chooseMixed(false,true)');
  await until(`!!document.querySelector('${inline}')`);
  await point(write);
  await until(`!!document.querySelector('${edit}:popover-open')`);
  const bubble=await outlineControls(send,settle,edit);
  assert.equal(await bubble.read("$('blockquote').textContent"),mathText);
  await send('Input.insertText',{text:'公式笔记'});
  await bubble.click('.save');
  await until(mark+'?.size===2');
  await run('chooseMixed(true)');
  await until(`!!document.querySelector('${inline}')`);
  await point(save);
  await until(mark+'?.size===4');
  await open();
  await until(mark+'?.size===4');
  assert.ok(await run(`[...${mark}].every(r=>!r.intersectsNode(document.querySelector('#lead span')))`));
  await run('lab.main.scrollTop=lab.main.scrollHeight');
  await settle();
  const ui=await outlineControls(send,settle);
  await ui.click('.excerpts');
  await ui.click('.quote');
  await until('lab.main.scrollTop<500 && CSS.highlights.get("refined-chatgpt-excerpt-jump-green")?.size>0');
  assert.ok(await run(`[...CSS.highlights.get("refined-chatgpt-excerpt-jump-green")].every(r=>
    document.querySelector('#mixed').contains(r.commonAncestorContainer) && !r.intersectsNode(document.querySelector('#lead span')))`));
}
