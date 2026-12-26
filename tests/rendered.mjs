// 脱敏结构 + 自造文本。浏览器真正重载文档，模拟存储跨重载保留。
import {strict as assert} from 'node:assert';
import {outlineControls} from './outline.mjs';

export async function checkRenderedReplies({send,run,settle,wait,test,point,keys,page,action,copies,mark}) {
  const control=()=>outlineControls(send,settle,'[data-refined-chatgpt-copy]');
  async function render(html) {
    await run('const reply=thread.querySelector(".reply");reply.innerHTML='+JSON.stringify(html));
    await settle();
    const tools=await control();
    await tools.click('.markdown');
    assert.equal(await run('lab.copies.length'),1);
    return run('lab.copies[0].text');
  }
  const avatar='<div class="segment-avatar"><div class="avatar avatar-rive last is-ready">'+
    '<canvas class="rive-container avatar-rive-canvas" width="140" height="140" style="width:56px;height:56px"></canvas></div></div>';
  const split='<div class="table markdown-table"><div class="table-header">'+
    '<table class="header-table has-col-widths" role="presentation"><thead><tr role="row">'+
    '<th role="columnheader">Item</th><th role="columnheader">Property<div class="table-buttons"><button>NOISE</button><div><br></div></div></th>'+
    '</tr></thead></table></div><div class="table-container"><table class="body-table has-col-widths" role="presentation">'+
    '<tbody><tr><td>Kite</td><td>Blue</td></tr><tr><td>Ship</td><td>Wood|Pine</td></tr></tbody></table></div></div>';
  await test('kimi','渲染层 · 头像不成为图表，保留正文代码与真正图表',async()=>{
    const md=await render(avatar+'<h2>Heading</h2><p><b>Strong</b></p><pre><code class="language-js">let a=1;</code></pre>');
    assert.doesNotMatch(md,/图表|Diagram/);
    assert.match(md,/## Heading[\s\S]+\*\*Strong\*\*[\s\S]+```js\nlet a=1;\n```/);
    await run('reply.innerHTML="<canvas width=300 height=100></canvas>"');
    await settle();
    await (await control()).click('.markdown');
    assert.match(await run('lab.copies[1].text'),/图表|Diagram/);
  });
  await test('kimi','渲染层 · 分离表头、数据只生成一张表，选区不扩张',async()=>{
    const md=await render(split);
    assert.equal(md.trim(),'| Item | Property |\n| --- | --- |\n| Kite | Blue |\n| Ship | Wood\\|Pine |');
    const tools=await control();
    await tools.click('.feishu');
    const html=await run('lab.copies[1].html');
    assert.equal(html.match(/<table\b/g)?.length,1);
    assert.match(html,/<thead>[\s\S]*Property[\s\S]*<tbody>[\s\S]*Wood\|Pine/);
    assert.doesNotMatch(html,/NOISE/);
    await run('getSelection().selectAllChildren(reply.querySelector(".body-table td"))');
    await tools.click('.markdown');
    const partial=await run('lab.copies[2].text');
    assert.match(partial,/Kite/);
    assert.doesNotMatch(partial,/Item|Property|Ship|Blue|Wood/);
  });
  await test('kimi','渲染层 · 相邻独立表、列数冲突不拼接',async()=>{
    const md=await render(split.replace('<td>Blue</td>','')+'<table><tr><th>Other</th></tr><tr><td>Last</td></tr></table>');
    assert.equal(md.match(/^\| ---/gm)?.length,3);
    assert.match(md,/\| Other \|\n\| --- \|\n\| Last \|/);
  });
  const math=html=>'<div class="paragraph"><span class="katex-wrapper"><span class="katex-container"><span class="katex">'+
    '<span class="katex-html" aria-hidden="true">'+html+'</span></span></span></span></div>';
  const linear='<span class="base"><span class="strut"></span><span class="mord mathnormal">x</span>'+
    '<span class="mspace"></span><span class="mbin">+</span></span><span class="base"><span class="mord">2</span>'+
    '<span class="mrel">=</span></span><span class="base"><span class="mord">7</span></span>';
  await test('kimi','渲染层 · 线性排版保留可读文本且提示缺少源码，不提供 TeX',async()=>{
    const md=await render(math(linear));
    assert.equal(md.trim(),'x+2=7');
    assert.match(await (await control()).read('$(".status").textContent'),/缺少 TeX|TeX unavailable/);
    assert.equal(await run('!!RefinedChatGPTCopy.formulaAt(reply,reply.querySelector(".mord"))'),false);
    assert.equal(await run('RefinedChatGPTCopy.convert(reply,{mode:"tex"}).then(()=>true,()=>false)'),false);
  });
  await test('kimi','渲染层 · 无源码的分式不扁平化，有来源优先取原文',async()=>{
    const md=await render(math('<span class="base"><span class="mord"><span class="mfrac">12</span></span></span>')+
      math(linear).replace('class="katex"','class="katex" data-tex="x + 2 = 7"'));
    assert.match(md,/未提供 TeX|TeX unavailable/);
    assert.doesNotMatch(md,/12/);
    assert.match(md,/\$x \+ 2 = 7\$/);
  });
  await test('kimi','渲染层 · 代码操作 SVG 排除，正文同尺寸图形保留',async()=>{
    const icon='<svg class="iconify" role="img" width="20" height="20"><path d="M0 0L2 2"/></svg>';
    const md=await render('<header class="segment-code-header"><div class="segment-code-header-content">'+
      '<span class="segment-code-lang">js</span><span><div class="icon-button kimi-focus-ring" style="width:32px;height:32px">'+icon+
      '</div></span></div></header><pre><code class="language-js">run()</code></pre><p>Actual chart</p>'+icon);
    assert.doesNotMatch(md.split('Actual chart')[0],/图表|Diagram/);
    assert.match(md,/run\(\)[\s\S]*Actual chart[\s\S]*(图表|Diagram)/);
    assert.equal(md.split('Actual chart')[0].trim(),'```js\nrun()\n```');
  });
  await test('kimi','渲染层 · 去重代码栏 js，保留独立正文 js、代码和其他标题',async()=>{
    const header='<header class="segment-code-header"><div class="segment-code-header-content">'+
      '<span class="segment-code-lang">js</span></div></header>';
    const md=await render('<p>js</p><p>Keep this line</p>'+header+
      '<div><pre><code class="language-js">print("js")</code></pre></div>'+
      '<p>js</p><pre><code class="language-js">again()</code></pre>'+
      header+'<pre><code>noLanguage()</code></pre>');
    assert.equal(md.trim(),'js\n\nKeep this line\n\n```js\nprint("js")\n```\n\n'+
      'js\n\n```js\nagain()\n```\n\njs\n\n```\nnoLanguage()\n```');
  });
  const claudeFormula=source=>'<p data-no-contain-paint><span class="katex" dir="ltr" role="math">'+
    '<span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">'+source+
    '</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">NOT_SOURCE</span></span></p>';
  await test('claude','渲染层 · 代码栏语言去重，保留正文同名行和代码',async()=>{
    const md=await render('<div data-chrome>javascript</div><p>Keep above</p><div data-not-prose>'+
      '<div role="group" aria-label="javascript code" class="_4650p group/copy">'+
      '<div class="_4650p8" data-chrome>javascript</div><div class="_46504q">'+
      '<pre class="code-block__code _4650d"><span data-copy-unwrap><code class="language-javascript" data-highlight="final">'+
      'run("javascript");</code></span></pre></div></div></div>');
    assert.equal(md.trim(),'javascript\n\nKeep above\n\n```javascript\nrun("javascript");\n```');
  });
  await test('claude','渲染层 · 行内公式无额外空格时原样，源码首尾换行不进入定界符',async()=>{
    const md=await render(claudeFormula('x+2=7')+claudeFormula('\n x+2=7\n'));
    assert.equal(md.trim(),'$x+2=7$\n\n$x+2=7$');
    assert.equal(await run('RefinedChatGPTCopy.mathInfo(reply.querySelectorAll(".katex")[1]).tex'),'\n x+2=7\n');
  });

  for (const site of ['kimi','claude']) {
    const panel=code=>{
      const pre='<pre class="code-block__code"><code class="language-js">'+code+'</code></pre>';
      return '<p>Keep</p>'+(site==='kimi' ?
        '<header class="segment-code-header"><div class="segment-code-header-content">'+
        '<span class="segment-code-lang">js</span></div></header>'+pre :
        '<div data-not-prose><div role="group" aria-label="js code"><div data-chrome>js</div><div>'+pre+'</div></div></div>');
    };
    await test(site,'渲染层 · 空代码块没有围栏，保留语言文字',async()=>{
      assert.equal((await render(panel(''))).trim(),'Keep\n\njs');
    });
    for (const end of [0,1]) await test(site,'渲染层 · 选区包含代码字符数 '+end,async()=>{
      await run('const reply=thread.querySelector(".reply");reply.innerHTML='+JSON.stringify(panel('run()')));
      await settle();
      const selected=await run(`(()=>{
        const range=new Range(), code=reply.querySelector('code');
        range.setStart(reply.querySelector('p').firstChild,0);
        range.setEnd(code.firstChild,${end});
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        const partial=range.cloneRange();partial.setStart(code.firstChild,0);
        return [getSelection().toString().replace(/\\s/g,''),range.intersectsNode(code),partial.toString()];
      })()`);
      assert.deepEqual(selected,['Keepjs'+(end?'r':''),true,end?'r':'']);
      await (await control()).click('.markdown');
      assert.equal(await run('lab.copies[0]?.text.trim()'),end?'Keep\n\n```js\nr\n```':'Keep\n\njs');
    });
  }

  async function ready(url,previous) {
    for (let i=0;i<100;i++) {
      if (await run('location.href==='+JSON.stringify(url)+' && performance.timeOrigin!=='+previous+
          ' && document.readyState==="complete" && !!globalThis.lab?.thread')) break;
      await wait(35);
    }
    await settle();
    assert.equal(await run('location.href'),url);
    assert.notEqual(await run('performance.timeOrigin'),previous);
    assert.equal(await run(copies),1);
    assert.equal(await (await outlineControls(send,settle)).read('rows.length'),1);
  }
  for (const site of ['kimi','deepseek','claude']) {
    const url=page+'?site='+site+'&variant=single';
    const records='lab.state()["'+keys(site)+'demo-a"]';
    const select=async()=>{
      await run('getSelection().selectAllChildren(document.querySelector(".passage"))');
      await wait(200);
    };
    async function store() {
      await send('Page.navigate',{url});
      await ready(url,0);
      await (await control()).click('.markdown');
      assert.equal(await run('lab.copies[0].text.trim()'),'A blue kite crosses a lake. North.');
      await select();
      await point(action);
      await run('getSelection().removeAllRanges()');
      await wait(390);
      const rows=await run(records);
      assert.equal(rows.length,1);
      assert.ok(rows[0].uid && !rows[0].id && !rows[0].chapter.id && rows[0].chapter.reply);
      assert.equal(await run(mark+'?.size'),1);
      return rows[0];
    }
    async function reload() {
      const old=await run('sessionStorage.keepForReload="yes"; performance.timeOrigin');
      await send('Page.reload',{ignoreCache:true});
      await ready(url,old);
      assert.equal(await run('performance.getEntriesByType("navigation")[0].type'),'reload');
    }
    if (site==='deepseek') await test(site,'单轮重载 · 两条已有摘记再存独特子串，三个 UID 和精确落点',async()=>{
      const first=await store();
      for (const word of ['blue','crosses']) {
        await run(`(()=>{
          const node=document.querySelector('.passage').firstChild, range=new Range();
          const start=node.data.indexOf('${word}');
          range.setStart(node,start); range.setEnd(node,start+'${word}'.length);
          getSelection().removeAllRanges();getSelection().addRange(range);
        })()`);
        await wait(210);
        await point(action);
        await run('getSelection().removeAllRanges()');
        await settle();
        assert.equal(await run(records+'.length'),word==='blue'?2:3);
      }
      const before=await run(records);
      assert.equal(new Set(before.map(r=>r.uid)).size,3);
      assert.deepEqual(before[2],first);
      await reload();
      assert.deepEqual(await run(records),before);
      assert.equal(await run(mark+'?.size'),3);
      const ui=await outlineControls(send,settle);
      assert.equal(await ui.read('$(".excerpts span").textContent'),'3');
      await run('lab.main.scrollTop=lab.main.scrollHeight');
      await settle();
      await ui.click('.excerpts');
      const index=await ui.read('[...this.querySelectorAll(".quote")].findIndex(q=>q.textContent.trim()==="crosses")');
      assert.ok(index>=0);
      await ui.click('.excerpt:nth-of-type('+(index+1)+') .quote');
      for (let i=0;i<60 && !await run('CSS.highlights.get("refined-chatgpt-excerpt-jump-green")?.size');i++) await wait(35);
      assert.equal(await run('[...CSS.highlights.get("refined-chatgpt-excerpt-jump-green")][0].toString()'),'crosses');
      assert.ok(await run('lab.main.scrollTop<200'));
    });
    await test(site,'单轮重载 · 保存、高亮、列表真实跳转与原 UID 重选',async()=>{
      const row=await store();
      await reload();
      assert.deepEqual(await run(records),[row]);
      const ui=await outlineControls(send,settle);
      assert.equal(await ui.read('$(".excerpts span").textContent'),'1');
      assert.equal(await run(mark+'?.size || 0'),1,'完整重载后应恢复唯一原文的高亮');
      assert.equal(await run('[...'+mark+'][0].toString()'),row.text);
      await run('lab.main.scrollTop=lab.main.scrollHeight');
      await settle();
      assert.ok(await run('lab.main.scrollTop>700'));
      await ui.click('.excerpts');
      await ui.click('.quote');
      for (let i=0;i<60 && !await run('CSS.highlights.get("refined-chatgpt-excerpt-jump-green")?.size');i++) await wait(35);
      assert.equal(await run('[...CSS.highlights.get("refined-chatgpt-excerpt-jump-green")][0].toString()'),row.text);
      assert.ok(await run('lab.main.scrollTop<200 && document.querySelector(".passage").getBoundingClientRect().top>0'));
      await select();
      assert.equal(await run('document.querySelector("'+action+'").ariaLabel'),'删除摘记');
      await point(action);
      assert.deepEqual(await run(records),[]);
    });
    await test(site,'单轮重载 · 同文新节点不能继承删除目标，临时会话不读取或覆盖',async()=>{
      const row=await store();
      await reload();
      assert.equal(await run(mark+'?.size || 0'),1);
      await run('lab.render()');
      await settle();
      assert.equal(await run(mark+'?.size || 0'),0);
      await select();
      assert.equal(await run('document.querySelector("'+action+'").ariaLabel'),'摘记');
      await point(action);
      const after=await run(records);
      assert.equal(after.length,2);
      assert.deepEqual(after[1],row);
      assert.notEqual(after[0].uid,row.uid);
      await reload();
      assert.equal(await run(mark+'?.size || 0'),0,'两个同文 UID 不得猜测轮次');
      await run('lab.reads.length=0;lab.visit("temp")');
      await settle();
      await select();
      await point(action);
      assert.deepEqual(await run(records),after);
      assert.ok(!await run('lab.reads.includes("'+keys(site)+'demo-a")'));
    });
    await test(site,'单轮重载 · 同一句但提问或回答指纹冲突，旧 UID 原样保留',async()=>{
      const row=await store();
      for (const field of ['anchor','reply']) {
        const other={...row,chapter:{...row.chapter,[field]:'does-not-match'}};
        await run('lab.local.set({"'+keys(site)+'demo-a":['+JSON.stringify(other)+']})');
        await reload();
        assert.equal(await run(mark+'?.size || 0'),0);
        await select();
        assert.equal(await run('document.querySelector("'+action+'").ariaLabel'),'摘记');
        assert.deepEqual(await run(records),[other]);
      }
    });
  }
}
