// 和其他回归一样，在匿名 Chrome 里运行。使用合成存储，下载到随进程清理的临时目录。
import {strict as assert} from 'node:assert';
import {readFileSync,readdirSync,mkdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {outlineControls} from './outline.mjs';
import {join} from 'node:path';

function fixture() {
  const legacy = {uid:'same',text:'旧摘记',answer:true,top:103,offset:15,chapter:{id:'p1'}};
  const now = Date.UTC(2026,11,22,8);
  const row = (n,text,extra = {}) => ({...legacy,uid:'n'+n,text,createdAt:now-n*1000,chatTitle:'阅读与统计',...extra});
  const canvas = document.createElement('canvas');
  canvas.width = 120;
  canvas.height = 80;
  const preview = canvas.toDataURL('image/webp');
  const lines = ['A\tB\tC\tD\tE',...Array.from({length:10},(_,i) => i+'\t甲\t乙\t丙\t'+(i === 8 ? '查找|尾列' : '丁'))];
  globalThis.store = {
    'excerpts:v1:alpha':[
      row(0,'随手记\n<img src="https://example.invalid/oops" onerror="alert(1)">',{line:'wavy',color:'pink'}),
      row(1,'表格 · 11 × 5\n'+lines.join('\n'),{kind:'table'}),
      row(2,'代码块 · js\nprint("sample")\n```\nfinish()',{kind:'code'}),
      row(3,'公式\nx^2 + y^2',{kind:'formula',preview}),
      row(4,'思考片段',{thought:1,color:'blue'}),
      row(5,'=1+2,"x"\n第二行'),
      row(6,'未选择的私密摘记',{uid:'same'}),
      row(7,'正文'.repeat(800)+'尾部关键词'),
      ...['image','chart','diagram','file','audio','video'].map((kind,i) =>
        row(i+8,'附件 '+i,{kind,preview:i===1 ? 'https://example.invalid/external' : preview})),
      ...Array.from({length:42},(_,i) => row(100+i,'分页测试 '+i))
    ],
    'outline:v1:alpha':{rows:[{id:'p1',text:'仅目录可见的提问'}]},
    'excerpts:v1:beta':[legacy],
    'outline:v1:beta':{disabled:true,rows:[{id:'p1',text:'已暂停的提问'}]},
    'excerpts:v1:side:abcd':[{...legacy,uid:'first',text:'侧聊摘录',parentId:'parent'}, {...legacy,text:'早期侧聊'}],
    'excerpts:v1:empty':[],
    'outline:v1:other':{rows:[{text:'无关预览'}]},
    'excerpts:v1:invalid/x':[{...legacy,text:'无关摘记'}],
    privateSetting:'无关设置'
  };
  const listeners = [];
  globalThis.chrome ??= {};
  globalThis.requests = [];
  globalThis.copies = [];
  globalThis.writes = [];
  Object.defineProperty(navigator,'clipboard',{value:{
    writeText:text => copies.push(text),
    async write([item]) {
      if (window.denyCopy) throw new Error('Not allowed');
      const result={};
      for (const type of item.types) result[type]=await (await item.getType(type)).text();
      copies.push(result);
    }
  }});
  Object.defineProperty(chrome,'i18n',{value:{getUILanguage:() => location.hash === '#en' ? 'en-US' : 'zh-CN'}});
  Object.defineProperty(chrome,'storage',{value:{
    local:{
      async getKeys(){ return Object.keys(store); },
      async get(keys) {
        if (window.readFailure) throw Error('Unavailable');
        if (!keys) return structuredClone(store);
        requests.push(...keys);
        return Object.fromEntries(keys.map(k => [k,structuredClone(store[k])]));
      },
      async set(values) {
        if (window.writeFailure) throw Error('Unavailable');
        writes.push(Object.keys(values));
        for (const [key,rows] of Object.entries(values)) change(key,structuredClone(rows));
      }
    },
    onChanged:{addListener:fn => listeners.push(fn)}
  }});
  const opened = globalThis.opened = [];
  Object.defineProperty(chrome,'tabs',{value:{
    async create({url}) { opened.push(url); return {id:17}; },
    async sendMessage(id,msg) { opened.push([id,msg]); return true; }
  }});
  globalThis.change = (key,value) => {
    store[key] = value;
    for (const fn of listeners) fn({[key]:{newValue:value}},'local');
  };
  window.print = () => window.dispatchEvent(new Event('beforeprint'));
  globalThis.$ = selector => document.querySelector(selector);
  globalThis.$$ = selector => [...document.querySelectorAll(selector)];
}

export async function checkLibrary(send,evaluate,dir) {
  const path = new URL('../extension/library.html',import.meta.url).href;
  const destination = join(dir,'downloads');
  mkdirSync(destination);
  const resize = (width,height=840) => send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  const until = async expression => {
    for (let i=0; i<100; i++) {
      if (await evaluate(expression)) return;
      await wait(20);
    }
    assert.fail('摘记库未进入预期状态 '+expression);
  };
  const click = selector => evaluate('$('+JSON.stringify(selector)+').click()');
  const search = async text => {
    await evaluate(`$('#query').value=${JSON.stringify(text)};$('#query').dispatchEvent(new Event('input'))`);
  };
  const download = async (format,links = true) => {
    if (!await evaluate("$('#formats').open")) await click('#export');
    await click('input[value='+format+']');
    if (await evaluate("$('#links').checked") !== links) await click('#links');
    await click('#download [type=submit]');
    for (let i=0; i<80; i++) {
      const file = readdirSync(destination).find(name => name.endsWith('.'+format));
      if (file) {
        const contents = readFileSync(join(destination,file),'utf8');
        if (contents) {
          unlinkSync(join(destination,file));
          return contents;
        }
      }
      await wait(25);
    }
    assert.fail('未完成下载 '+format);
  };
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:destination});
  await send('Page.enable');
  const {identifier} = await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture.toString()+')()'});
  await resize(1380);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await send('Page.navigate',{url:path});
  await until(`location.href === ${JSON.stringify(path)} && document.readyState === 'complete' && !!document.querySelector('.card')`);
  assert.equal(await evaluate("$('#summary').textContent"),'59 条摘记 · 3 个对话');
  assert.ok(await evaluate("requests.every(k=>!k.includes('privateSetting')&&!k.includes('/x')&&!k.includes('other'))"));
  assert.equal(await evaluate("$$('.card').length"),36);
  assert.ok(await evaluate("!$('.preview img[src^=http]') && !$('.preview [onerror]') && $('.kind .sample')"));
  assert.ok(await evaluate("$$('.matrix').every(m=>m.clientHeight<=m.parentElement.clientHeight)"));
  await search('尾部关键词');
  assert.equal(await evaluate("$('.preview mark').textContent"),'尾部关键词');
  await click('.read');
  assert.ok(await evaluate("$('#full').textContent.startsWith('正文') && $('#full').textContent.length>400"));
  assert.ok(await evaluate("$('#full mark').getBoundingClientRect().bottom <= $('.reading').getBoundingClientRect().bottom"));
  await evaluate(`
    $('.reading').scrollTop=62;
    globalThis.scrollBefore=$('.reading').scrollTop;
    getSelection().selectAllChildren($('#full mark'));
    change('excerpts:v1:alpha',store['excerpts:v1:alpha']);
  `);
  await until("!$('#export').disabled");
  assert.ok(await evaluate("scrollBefore>0 && $('.reading').scrollTop===scrollBefore && getSelection().toString()==='尾部关键词'"));
  await click('#reader .dismiss');
  await search('查找|尾列');
  assert.equal(await evaluate("$('.matrix mark').textContent"),'查找|尾列');
  await click('.read');
  assert.equal(await evaluate("$$('#full td').length"),50);
  await click('#copy');
  assert.ok(await evaluate("copies[0].startsWith('A\\tB\\tC\\tD\\tE')"));
  await click('#copyMd');
  assert.ok(await evaluate("copies[1].startsWith('| A | B | C | D | E |') && !copies[1].includes('摘记库')"));
  await click('#original');
  assert.deepEqual(await evaluate('opened'),['https://chatgpt.com/c/alpha',[17,{type:'locate-excerpt',key:'excerpts:v1:alpha',uid:'n1'}]]);
  await click('#reader .dismiss');
  await search('已暂停的提问');
  assert.ok(await evaluate("!$('#empty').hidden && $('#export').disabled"));
  await search('仅目录可见的提问');
  assert.ok(await evaluate("$('#summary').textContent.startsWith('56 ')"));
  await click('[data-kind=""]');
  await click('[data-kind=thought]');
  assert.ok(await evaluate("$$('.card').length===1 && $('.preview').textContent==='思考片段'"));
  await click('[data-color=pink]');
  assert.equal(await evaluate("$$('.card').length"),0);
  await click('#reset');
  await click('[data-source="excerpts:v1:side:abcd"]');
  assert.equal(await evaluate("$$('.card').length"),2);
  await click('.read');
  assert.equal(await evaluate("$('#original').textContent"),'打开主对话');
  await click('#next');
  assert.ok(await evaluate("$('#original').hidden && $('#context').textContent.includes('没有保存')"));
  await click('#reader .dismiss');
  await click('[data-kind=""]');
  console.log('PASS 摘记库合并主对话、侧聊和旧版数据，搜索长文本、表格尾列和所属提问，按来源、类型、颜色组合筛选');

  await click('#select');
  assert.equal(await evaluate("$('#export').disabled"),true);
  await evaluate("$$('.read').slice(0,6).forEach(el=>el.click())");
  await search('旧摘记');
  await click('.read');
  await click('#export');
  assert.match(await evaluate("$('#scope').textContent"),/7 条.*筛选外的 6 条/);
  const json = await download('json',false);
  const entries = JSON.parse(json).excerpts;
  assert.equal(entries.length,7);
  assert.equal(entries[0].line,'wavy');
  assert.ok(entries[3].preview.startsWith('data:image/webp;base64,'));
  assert.equal(entries.at(-1).createdAt,null);
  assert.doesNotMatch(json,/source|阅读与统计|chatgpt\.com|chapter|offset|answer|uid/);
  await click('#review');
  assert.equal(await evaluate("$$('.picked').length"),7);
  const md = await download('md');
  assert.ok(md.includes('````js\nprint("sample")\n```\nfinish()\n````'));
  assert.ok(md.includes('查找\\|尾列') && md.includes('$$\nx^2 + y^2\n$$') && md.includes('](https://chatgpt.com/c/alpha)'));
  const csv = await download('csv');
  assert.match(csv,/^\uFEFF"保存时间"/);
  assert.ok(csv.includes('"\'=1+2,""x""\n第二行"'));
  const txt = await download('txt',false);
  assert.doesNotMatch(txt,/chatgpt\.com|阅读与统计/);
  const html = await download('html');
  assert.ok(html.includes('default-src') && html.includes('data:image/webp;base64,'));
  assert.equal((html.match(/<article/g) || []).length,7);
  assert.ok(!html.includes('<img src="https') && html.includes('&lt;img') && html.includes('代码块 · js'));
  for (const out of [md,csv,json,txt,html]) {
    assert.doesNotMatch(out,/无关|私密摘记|目录可见|分页测试|侧聊摘录|已暂停|尾部关键词/);
    assert.ok(out.includes('旧摘记') && out.includes('思考片段'));
  }
  await click('#export');
  await click('#links');
  await evaluate('globalThis.denyCopy=true');
  await click('#copyExport');
  await until("$('#formats').open && !$('#copyExport').disabled && $('#toast').textContent.includes('下载')");
  await evaluate('denyCopy=false');
  await click('#copyExport');
  await until("!$('#formats').open");
  const rich = await evaluate('copies.at(-1)');
  assert.equal(rich['text/plain'],txt);
  assert.equal((rich['text/html'].match(/<article/g) || []).length,7);
  assert.doesNotMatch(rich['text/html'],/chatgpt\.com|阅读与统计|私密摘记|仅目录可见/);
  await click('#export');
  await click('#links');
  await click('[value=md]');
  await click('#copyExport');
  await until("!$('#formats').open");
  assert.equal(await evaluate('copies.at(-1)'),md);
  await click('#export');
  await click('[value=pdf]');
  assert.ok(await evaluate("$('#copyExport').hidden"));
  await click('#download [type=submit]');
  await until("$('#print').childElementCount && !$('#formats').open");
  await send('Emulation.setEmulatedMedia',{media:'print'});
  assert.ok(await evaluate("$$('#print article').length===7 && !$('main').getClientRects().length && $('#print').getClientRects().length"));
  await send('Emulation.setEmulatedMedia',{media:'screen',features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await evaluate("window.dispatchEvent(new Event('afterprint'))");
  assert.equal(await evaluate("$('#print').childElementCount"),0);
  await click('#select');
  await search('分页测试');
  assert.equal(await evaluate("$$('.card').length"),36);
  await click('#select');
  await click('#all');
  assert.equal(await evaluate("$('#picked').textContent"),'已选 42 条');
  const every = JSON.parse(await download('json')).excerpts;
  assert.equal(every.length,42);
  assert.equal(every.at(-1).text,'分页测试 41');
  await click('#more');
  assert.equal(await evaluate("$$('.picked').length"),42);
  console.log('PASS 跨筛选同 ID 摘记独立选择，核对 Markdown、CSV、JSON、HTML、纯文本下载和打印范围，全选包含未展开的匹配项');

  await click('#export');
  await evaluate(`change('excerpts:v1:alpha',store['excerpts:v1:alpha'].slice(0,-1))`);
  assert.ok(await evaluate("!$('#formats').open && $('#export').disabled"));
  await until("!$('#formats').open && $('#picked').textContent==='已选 41 条'");
  await click('#select');
  await search('');
  await click('[data-mode=list]');
  await click('#findChat');
  await evaluate("$('#chatQuery').value='阅读';$('#chatQuery').dispatchEvent(new Event('input'))");
  assert.equal(await evaluate("$$('#chats button').length"),1);
  await click('#findChat');
  await evaluate("readFailure=true;change('excerpts:v1:beta',[])");
  await until("!$('#warning').hidden && $('#export').disabled");
  assert.ok(await evaluate("!!$('.read') && $('.card .remove').disabled && $('#retry').getClientRects().length && $('#warning').innerText.includes('上次')"));
  await evaluate('readFailure=false');
  await click('#retry');
  await until("$('#warning').hidden && $('#summary').textContent.startsWith('57 ')");
  await evaluate("delete chrome.storage.local.getKeys;change('excerpts:v1:alpha',[]);change('excerpts:v1:side:abcd',[])");
  await until("!$('#empty').hidden && !$('#empty a').hidden");
  await evaluate("readFailure=true;change('excerpts:v1:alpha',[])");
  await until("!$('#retry').hidden");
  await evaluate('readFailure=false');
  await click('#retry');
  await until("$('#warning').hidden && !$('#empty a').hidden");
  await resize(340,615);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'},{name:'prefers-reduced-motion',value:'reduce'}]});
  const english = path+'?new#en';
  await send('Page.navigate',{url:english});
  await until(`location.href === ${JSON.stringify(english)} && document.readyState === 'complete' &&
    document.documentElement.lang === 'en' && !!document.querySelector('.read')`);
  assert.equal(await evaluate("$('#summary').textContent"),'59 excerpts · 3 chats');
  assert.ok(await evaluate("$('#platforms').hidden"),'只有 ChatGPT 和侧聊时不展示多平台筛选');
  assert.ok(await evaluate("document.documentElement.scrollWidth===document.documentElement.clientWidth && $('#sidebar').inert"));
  await click('#showFilters');
  assert.ok(await evaluate("!$('#sidebar').inert && $('main').inert && document.elementFromPoint(22,100).closest('aside')!==null"));
  await click('[data-kind=table]');
  assert.ok(await evaluate("$('#sidebar').inert && !!$('.matrix') && !$('main').inert"));
  await click('.read');
  assert.ok(await evaluate("$('#reader').scrollWidth<=$('#reader').clientWidth && !$('#reader').querySelector('img[src^=http]')"));
  await click('#reader .dismiss');
  await search('查找|尾列');
  await click('.read');
  assert.ok(await evaluate(`(()=>{const r=$('#full mark').getBoundingClientRect(),table=$('#full .matrix').getBoundingClientRect();
    return r.left>=table.left && r.right<=table.right && r.bottom<=$('.reading').getBoundingClientRect().bottom})()`));
  await click('#reader .dismiss');
  await click('#export');
  assert.ok(await evaluate("$('#formats').scrollWidth<=$('#formats').clientWidth && $('#scope').textContent==='Filtered results · 1 excerpt'"));
  await click('[value=html]');
  await resize(320,568);
  assert.ok(await evaluate("$('#copyExport').offsetTop===$('#download [type=submit]').offsetTop"));
  assert.ok(await evaluate(`$('.export-options').scrollTop=500;
    ['#scope','#links','#copyExport'].every(s=>{const r=$(s).getBoundingClientRect();
      return document.elementFromPoint(r.x+4,r.y+4)?.closest(s)})`));
  await click('#formats .dismiss');
  await click('.read');
  await click('#deleteCurrent');
  assert.ok(await evaluate("$('#deleteTitle').textContent==='Delete this excerpt?' && $('#deletion').scrollWidth<=$('#deletion').clientWidth"));
  await click('#deletion .dismiss');
  assert.ok(await evaluate("$('#reader').open && !writes.length"));
  await click('#reader .dismiss');
  await click('#select');
  await click('#all');
  assert.ok(await evaluate("$('#selection').scrollWidth<=$('#selection').clientWidth && $('#deleteSelected').offsetWidth>0"));
  console.log('PASS 实时刷新后复核选择、存储读失败与恢复、空库、窄屏英文深色模式和可滚动表格');
  await click('#select');
  await click('[data-kind=""]');
  await evaluate(`for (const site of ['kimi','deepseek','claude']) {
    change('excerpts:v1:'+site+':alpha',[{uid:'same',chatTitle:'阅读与统计',text:'Kimi / Claude / DeepSeek'}]);
  }`);
  await until("!$('#platforms').hidden && $$('#platforms button').length===4");
  assert.ok(await evaluate(`$('#platforms').ariaLabel==='Filter by platform' && document.documentElement.scrollWidth<=innerWidth &&
    $$('#platforms button').every(b=>b.scrollWidth<=b.clientWidth && b.getBoundingClientRect().right<=innerWidth)`));
  await click('[data-platform=kimi]');
  await click('#select');
  await click('.read');
  await click('[data-platform=claude]');
  await click('.read');
  await click('#review');
  assert.deepEqual(await evaluate("$$('.card').map(c=>c.dataset.note).sort()"),['excerpts:v1:claude:alpha:same','excerpts:v1:kimi:alpha:same']);
  assert.ok(await evaluate("$('#platforms').hidden && $$('.origin img').length===2"));
  await click('#review');
  assert.ok(await evaluate("$('#platforms [aria-pressed=true]').dataset.platform==='claude' && $$('.card').length===1"));
  await click('#deleteSelected');
  assert.ok(await evaluate("$('#deleteScope').textContent.includes('1 outside the current filter')"));
  await click('#deletion .dismiss');
  assert.deepEqual(await evaluate('writes'),[]);
  console.log('PASS 摘记库 · 英文 320px 多平台筛选、同名同 UID 跨站选择、复核与取消删除');
  await resize(1280);
  await send('Page.navigate',{url:path});
  await until(`location.href===${JSON.stringify(path)} && document.readyState==='complete' && !!document.querySelector('.card')`);
  await search('旧摘记');
  await click('.card .remove');
  assert.ok(await evaluate("$('#deletion').open && document.activeElement.matches('#deletion .dismiss') && $('#deletePreview').textContent==='旧摘记'"));
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until("!$('#deletion').open");
  assert.ok(await evaluate("!writes.length && !$('#reader').open"));
  await click('[data-mode=list]');
  await click('.card .remove');
  await evaluate("writeFailure=true");
  await click('#confirmDelete');
  await until("!$('#deleteError').hidden");
  assert.ok(await evaluate("$('#deletion').open && !writes.length && store['excerpts:v1:beta'].length===1"));
  await evaluate("writeFailure=false; $('#confirmDelete').click(); $('#confirmDelete').click()");
  await until("!$('#deletion').open && !$('#empty').hidden");
  assert.deepEqual(await evaluate('writes'),[['excerpts:v1:beta']]);
  assert.ok(await evaluate("!store['excerpts:v1:beta'].length && store['excerpts:v1:alpha'].some(r=>r.uid==='same') && store['excerpts:v1:side:abcd'].length===2"));
  await search('早期侧聊');
  await click('.read');
  await click('#deleteCurrent');
  await click('#confirmDelete');
  await until("!$('#reader').open && !$('#empty').hidden");
  assert.deepEqual(await evaluate("store['excerpts:v1:side:abcd'].map(r=>r.uid)"),['first']);
  console.log('PASS 卡片取消、列表删除失败重试、阅读详情删除及主侧聊同 ID 隔离');

  await search('分页测试');
  await click('#select');
  await click('#all');
  await search('侧聊摘录');
  await click('.read');
  await click('#deleteSelected');
  assert.ok(await evaluate("$('#deleteTitle').textContent.includes('43 条') && $('#deleteScope').textContent.includes('筛选外的 42 条')"));
  await evaluate("change('excerpts:v1:alpha',store['excerpts:v1:alpha'])");
  await until("!$('#deletion').open && !$('#deleteSelected').disabled");
  assert.equal(await evaluate('writes.length'),2);
  await click('#review');
  await click('#deleteSelected');
  await evaluate("store['excerpts:v1:alpha'].push({uid:'added',text:'其他窗口新建',unknown:true},null)");
  await click('#confirmDelete');
  await until("!$('#deletion').open && $('#selection').hidden");
  assert.deepEqual(await evaluate('writes.at(-1).sort()'),['excerpts:v1:alpha','excerpts:v1:side:abcd']);
  assert.ok(await evaluate(`store['excerpts:v1:alpha'].length===16 && store['excerpts:v1:alpha'].at(-2).unknown &&
    store['excerpts:v1:alpha'].at(-1)===null && !store['excerpts:v1:alpha'].some(r=>r?.text.startsWith('分页测试')) &&
    !store['excerpts:v1:side:abcd'].length && store['outline:v1:alpha'].rows[0].id==='p1' && store.privateSetting==='无关设置'`));
  await search('');
  await click('.card .remove');
  await evaluate("store['excerpts:v1:alpha'][0].text='另一窗口更新'");
  await click('#confirmDelete');
  await until("!$('#deletion').open && $('.preview').textContent==='另一窗口更新'");
  assert.equal(await evaluate('writes.length'),3);
  await click('#select');
  await click('#all');
  await click('#deleteSelected');
  await click('#confirmDelete');
  await until("!$('#empty').hidden && !$('#empty a').hidden && $('#selection').hidden");
  assert.deepEqual(await evaluate("store['excerpts:v1:alpha']"),[null]);
  console.log('PASS 跨页跨筛选批量删除、并发变更复核、保留新增和异常记录、清空最后一条摘记');
  await send('Page.navigate',{url:path+'?notes'});
  await until('location.search==="?notes" && document.readyState==="complete" && !!document.querySelector(".card")');
  await checkLibraryNotes({send,evaluate,search,click,until,download,resize,wait});
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  await checkLibraryEntry(send,evaluate,until);
}

async function checkLibraryNotes({send,evaluate,search,click,until,download,resize,wait}) {
  const editor = () => outlineControls(send,()=>wait(70),'[data-refined-chatgpt-note]');
  const entry = "store['excerpts:v1:beta'][0]";
  const original = await evaluate(entry);
  await resize(1140);
  await search('旧摘记');
  await click('.card .write-note');
  const modal = await editor();
  const idea = '=我的私密想法\n<img src=x onerror=alert(1)> & "🌿"';
  await send('Input.insertText',{text:idea});
  await modal.click('.save');
  await until("!!$('.note-preview')");
  const noteCreatedAt = await evaluate(entry+'.noteCreatedAt');
  assert.ok(Number.isSafeInteger(noteCreatedAt) && noteCreatedAt>0);
  assert.deepEqual(await evaluate(entry),{...original,note:idea,noteCreatedAt});
  assert.deepEqual(await evaluate('writes'),[['excerpts:v1:beta']]);
  assert.equal(await evaluate("store['excerpts:v1:alpha'].find(x=>x.uid==='same').note || ''"),'');
  await search('私密想法');
  assert.equal(await evaluate("$('.note-preview mark').textContent"),'私密想法');
  assert.ok(await evaluate("['.note-preview','.card-bottom .write-note'].every(s=>$(s+' path').getAttribute('d')===RefinedChatGPTNotes.pen)"));
  await click('.read');
  assert.ok(await evaluate("$('#annotation .write-note path').getAttribute('d')===RefinedChatGPTNotes.pen"));
  assert.ok(await evaluate("$('#annotation p').textContent.includes('<img') && !$('#annotation img') && $('#full').textContent==='旧摘记'"));
  await click('#copy');
  await click('#copyMd');
  assert.deepEqual(await evaluate('copies'),['旧摘记','> 旧摘记']);
  if (process.env.NATIVE_PREVIEW) {
    const {data}=await send('Page.captureScreenshot');
    writeFileSync(join(process.env.NATIVE_PREVIEW,'note-library.png'),Buffer.from(data,'base64'));
  }
  await click('#reader .dismiss');
  for (const format of ['json','csv','html','md','txt']) {
    assert.doesNotMatch(await download(format,false),/私密想法|我的想法|我的笔记/);
    await click('#export');
    assert.equal(await evaluate("$('#includeNotes').checked"),false);
    await click('#includeNotes');
    const out = await download(format,false);
    assert.match(out,/私密想法/);
    assert.doesNotMatch(out,/chatgpt\.com/);
    if (format==='json') assert.equal(JSON.parse(out).excerpts[0].note,idea);
    if (format==='html') assert.ok(out.includes('&lt;img') && !out.includes('<img'));
    if (format==='csv') assert.ok(out.includes("'=我的私密想法"));
    if (format==='md') assert.ok(out.includes('\\<img') && !out.includes('<img src=x onerror=alert(1)>'));
  }
  await click('#export');
  await click('#includeNotes');
  await click('[value=pdf]');
  await click('#download [type=submit]');
  await until("$('#print').textContent.includes('私密想法')");
  await evaluate("dispatchEvent(new Event('afterprint'));dispatchEvent(new Event('beforeprint'))");
  assert.doesNotMatch(await evaluate("$('#print').textContent"),/私密想法/);
  await evaluate("dispatchEvent(new Event('afterprint'))");
  console.log('PASS 摘记库 · 同 UID 旧记录分离、想法检索、单条复制隐私、五种文件和打印范围、HTML 与 CSV 安全');
  await click('.read');
  await click('#annotation .write-note');
  const edit = await editor();
  await send('Input.insertText',{text:' 追加'});
  await evaluate(`${entry}.color='pink'`);
  await edit.click('.save');
  await until("$('#annotation p').textContent.endsWith('追加')");
  assert.deepEqual(await evaluate(entry),{...original,color:'pink',note:idea+' 追加',noteCreatedAt});
  await click('#annotation .write-note');
  const del = await editor();
  await del.click('.delete');
  await del.click('.delete');
  await until("!$('#reader').open && !$('.card')");
  assert.deepEqual(await evaluate(entry),{...original,color:'pink'});
  await search('思考片段');
  const thinking = "store['excerpts:v1:alpha'][4]";
  const before = await evaluate(thinking);
  await click('.card .write-note');
  const separate = await editor();
  await send('Input.insertText',{text:'思考之外的个人想法'});
  await separate.click('.save');
  await until("!!$('.note-preview')");
  const created = await evaluate(thinking+'.noteCreatedAt');
  assert.ok(Number.isSafeInteger(created) && created>0);
  assert.deepEqual(await evaluate(thinking),{...before,note:'思考之外的个人想法',noteCreatedAt:created});
  assert.equal(await evaluate("$('.kind').textContent.trim()"),'思考');
  console.log('PASS 摘记库 · 详情编辑、保留新颜色、仅删想法和思考过程原定位');
}

async function checkLibraryEntry(send,evaluate,until) {
  await send('Page.navigate',{url:'about:blank'});
  await until("location.href==='about:blank' && document.readyState==='complete'");
  const read = file => readFileSync(new URL('../extension/'+file,import.meta.url),'utf8');
  await evaluate(`
    const logs=[],handlers=new Set(),controller=new AbortController();
    let language='zh-CN';
    globalThis.chrome ??= {};
    Object.defineProperty(chrome,'i18n',{value:{getUILanguage:()=>language}});
    Object.defineProperty(chrome,'runtime',{value:{
      id:'local', getURL:file=>'chrome-extension://local/'+file,
      async sendMessage(event){logs.push(event);return true},
      onMessage:{addListener:f=>handlers.add(f),removeListener:f=>handlers.delete(f)}
    }});
    const style=document.createElement('style');
    style.textContent='aside{display:flex;gap:24px;align-items:end}button{display:flex;box-sizing:border-box;height:36px}#rail{width:36px}'+
      '.sidebar-item{font:14px system-ui;background:none;color:inherit;border:none;align-items:center;justify-content:center}'+
      'body{margin:0;padding:12px;color:#363636;background:#fafafa}#expanded{width:152px;border-left:1px solid #8883;padding-left:12px}'+
      '#expanded button{justify-content:flex-start}'+${JSON.stringify(read('excerpts.css'))};
    document.head.append(style);
  `);
  for (const file of ['platforms.js','context.js','i18n.js','library-entry.js']) await evaluate(read(file));
  await evaluate(`
    const $=s=>document.querySelector(s);
    const mark='[data-refined-chatgpt-library]';
    const rail='#rail '+mark, expanded='#expanded '+mark;
    const block=name=>'<div data-sidebar-primary-navigation><div data-sidebar-nav-list>'+
      '<button class="sidebar-item" data-initial-home-action="'+name+'">…</button></div></div>';
    document.body.innerHTML='<aside><nav id="rail" class="group/sidebar-rail">'+block('compose')+block('explore-rail')+
      '</nav><nav id="expanded">'+block('explore')+'<div id="history" data-sidebar-nav-list></div></nav></aside>';
    RefinedChatGPTLibrary.listen(controller.signal,(key,uid)=>{logs.push([key,uid]);return true});
    const deliver=url=>{for(const receiver of handlers)receiver({type:'locate-excerpt',key:'chat',uid:'2'},
      {id:'local',url},()=>{})};
    deliver('https://chatgpt.com/');
    deliver(chrome.runtime.getURL('library.html'));
  `);
  await until('document.querySelectorAll(mark).length===2');
  assert.ok(await evaluate(`!$('#history '+mark) && $(rail).textContent==='' && $(rail).ariaLabel==='仪表盘' &&
    $(expanded).textContent==='仪表盘' && $(rail).offsetWidth===36 &&
    $(rail).previousElementSibling.dataset.initialHomeAction==='explore-rail'`));
  const star=`[rail,expanded].every(s=>{
    const button=$(s), path=button.querySelector('svg path'), css=getComputedStyle(path);
    return button.title===button.ariaLabel && css.fill===getComputedStyle(button).color && css.stroke==='none' &&
      path.isPointInFill(new DOMPoint(4,6)) && !path.isPointInFill(new DOMPoint(6.1,7.9)) &&
      path.isPointInFill(new DOMPoint(15,10));
  })`;
  assert.ok(await evaluate(star));
  const preview=async name=>{
    if (!process.env.NATIVE_PREVIEW) return;
    const {data}=await send('Page.captureScreenshot',{clip:{x:0,y:76,width:230,height:51,scale:3}});
    writeFileSync(join(process.env.NATIVE_PREVIEW,'dashboard-'+name+'.png'),Buffer.from(data,'base64'));
  };
  await preview('light');
  await evaluate(`
    $(rail).click();
    $('#rail').replaceWith($('#rail').cloneNode(true));
    $(expanded).remove();
  `);
  await until('document.querySelectorAll(mark).length===2');
  assert.deepEqual(await evaluate('logs'),[['chat','2']]);
  const press = async target => {
    const pos = await evaluate(`(()=>{const r=$(${target}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    for (const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1});
    }
  };
  await press('rail');
  await evaluate("deliver(chrome.runtime.getURL('library.html'));language='en';dispatchEvent(new Event('languagechange'))");
  await until("$(expanded).textContent==='Dashboard'");
  await evaluate("document.body.style.cssText='background:#202020;color:#eee'");
  assert.ok(await evaluate(star));
  await preview('dark');
  await press('expanded');
  assert.deepEqual(await evaluate('logs'),[['chat','2'],{type:'open-library'},{type:'open-library'}]);
  await evaluate('controller.abort();delete chrome.runtime.id');
  await press('expanded');
  await until("!!$('[data-refined-library-error]:popover-open')");
  assert.equal(await evaluate('handlers.size'),0);
  console.log('PASS 折叠栏和展开栏独立挂载、替换与恢复，验证可信点击、原文定位来源、用户接管和扩展失效提示');
}
