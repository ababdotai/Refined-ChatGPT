// Node 内置模块 + 本机 Chrome。用匿名管道驱动合成页，禁用扩展，不连接已有浏览器。
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {strict as assert} from 'node:assert';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {checkUnpacked,fulfill,attachTab} from './unpacked.mjs';
import {checkEdges} from './edges.mjs';
import {checkPlatforms} from './platforms.mjs';
import {checkTurns} from './turns.mjs';
import {checkOutline} from './outline.mjs';
import {checkAnswerOutline} from './answer-outline.mjs';
import {checkSplit} from './split.mjs';
import {checkCache} from './cache.mjs';
import {checkLibrary} from './library.mjs';

const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url)));
assert.equal(manifest.manifest_version, 3);
const sites = ['https://chatgpt.com/*', 'https://chat.openai.com/*', 'https://www.kimi.com/*', 'https://chat.deepseek.com/*', 'https://gemini.google.com/*', 'https://claude.ai/*'];
assert.equal(manifest.content_scripts.length,3);
const [standard,,claude]=manifest.content_scripts;
assert.deepEqual(standard.matches,sites.slice(0,-1));
assert.deepEqual(claude,{...standard,matches:['https://claude.ai/*'],run_at:'document_start'});
assert.deepEqual([...standard.matches,...claude.matches],sites);
assert.deepEqual(manifest.content_scripts[1],{
  matches:sites, js:['search-input.js'], run_at:'document_start', all_frames:false
});
assert.deepEqual(manifest.permissions,['storage']);
assert.deepEqual(manifest.content_scripts[0].css,['excerpts.css']);
assert.ok(manifest.content_scripts[0].js.includes('excerpts.js'));
assert.deepEqual(manifest.web_accessible_resources,[{
  resources:[manifest.icons['48']], matches:sites
}]);
assert.ok(!manifest.host_permissions && !manifest.externally_connectable);
assert.deepEqual(manifest.background,{service_worker:'library-worker.js'});
assert.deepEqual(manifest.options_ui,{page:'library.html',open_in_tab:true});
assert.ok(manifest.content_scripts[0].js.includes('library-entry.js'));
assert.equal(manifest.content_scripts[0].all_frames, false);
assert.equal(manifest.content_scripts[0].run_at, 'document_idle');
assert.ok(['en','zh_CN'].includes(manifest.default_locale));
for (const locale of ['en','zh_CN','zh_TW']) {
  const messages = JSON.parse(readFileSync(new URL('../extension/_locales/' + locale + '/messages.json', import.meta.url)));
  assert.ok(messages[manifest.action.default_title.match(/^__MSG_(\w+)__$/)[1]].message);
  for (const [field, limit] of [['name',75], ['description',132]]) {
    const key = manifest[field].match(/^__MSG_(\w+)__$/)?.[1];
    const value = messages[key]?.message;
    assert.ok(value?.includes('ChatGPT') && value.length <= limit, locale + ' ' + field);
    if (field === 'name') assert.equal(value, 'Refined ChatGPT');
  }
}
for (const size of [16,32,48,128]) {
  const png = readFileSync(new URL('../extension/' + manifest.icons[size], import.meta.url));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
}
const unpacked = process.argv.includes('--mv3');
const nativeOnly = process.argv.includes('--native');
const notesOnly = process.argv.includes('--notes');
const chatgptOnly = process.argv.includes('--chatgpt');
const suite = process.argv.find(arg => arg.startsWith('--suite='))?.slice(8);
const edgeSuites = ['interactions','loading','transitions','edges'];
if (suite !== undefined) {
  assert.ok(['pages','platforms',...edgeSuites].includes(suite), 'Unknown suite: '+suite);
  assert.equal(process.argv.length,3,'Use --suite independently of other test filters');
}
const extension = fileURLToPath(new URL('../extension',import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'refined-chatgpt-'));
const browser = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + dir,
    ...(unpacked ? ['--disable-extensions-except='+extension,'--load-extension='+extension] : ['--disable-extensions']),
    '--no-proxy-server','--disable-background-networking', '--disable-component-update',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
    '--disable-sync', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
    '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'],
  {stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']});
const waiting = new Map();
let buffer = '', seq = 0, errors = '', sessionId;
const unexpected = [];
browser.stderr.setEncoding('utf8').on('data', chunk => { errors = (errors + chunk).slice(-2400); });
browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  while (buffer.includes('\0')) {
    const end = buffer.indexOf('\0');
    const msg = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (msg.id) {
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    } else if (msg.method === 'Page.javascriptDialogOpening' && msg.params.type === 'beforeunload') {
      // 独立测试页中有意留下的草稿不能阻止下一条用例导航。保护条件由 notes.mjs 单独断言。
      send('Page.handleJavaScriptDialog',{accept:true},msg.sessionId).catch(error=>unexpected.push(error.message));
    } else if (unpacked && msg.method === 'Fetch.requestPaused') {
      fulfill((method,params)=>send(method,params,msg.sessionId),msg.params).catch(error=>unexpected.push(error.message));
    } else if (unpacked && msg.method === 'Target.attachedToTarget' && msg.params.waitingForDebugger) {
      attachTab(send,msg.params).catch(error=>unexpected.push(error.message));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      unexpected.push(msg.params.exceptionDetails.exception?.description || 'page error');
    } else if (!unpacked && msg.method === 'Network.requestWillBeSent' && !/^(data|file|about):/.test(msg.params.request.url)) {
      unexpected.push('unexpected request');
    }
  }
});
function send(method, params = {},target=sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => reject(Error(method + ' timed out ' + errors)), 15000);
    waiting.set(id, msg => {
      clearTimeout(timer);
      if (msg.error) reject(Error(msg.error.message));
      else resolve(msg.result);
    });
    browser.stdio[3].write(JSON.stringify({id, method, params, sessionId:target || undefined}) + '\0');
  });
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description);
  return response.result.value;
}
async function click(selector, index = 0) {
  const pos = await evaluate(`buttonPosition(${JSON.stringify(selector)}, ${index})`);
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent', {type, ...pos, button:'left', clickCount:1});
  }
  await evaluate('frames(3)');
}
async function hover(selector) {
  const pos = await evaluate(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return {x:r.left+r.width/2, y:r.top+r.height/2};
  })()`);
  await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...pos});
  await evaluate('frames()');
}
async function simulateLanguage(language) {
  // 只在临时浏览器的离线样例内替换只读属性，不改本机或浏览器设置。
  await evaluate(`Object.defineProperty(navigator,'language',{value:${JSON.stringify(language)},configurable:true});
    window.dispatchEvent(new Event('languagechange'));
    new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))`);
}
async function captureDemo(filenameBase) {
  if (!filenameBase) return;
  await evaluate('clearStatus()');
  assert.ok(await evaluate('document.querySelector("header img").naturalWidth > 0'));
  const height = await evaluate('Math.ceil(document.querySelector("main").getBoundingClientRect().bottom) + 16');
  const clip = {x:0, y:0, width:1220, height, scale:2};
  for (const theme of ['light','dark']) {
    await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme',value:theme}]});
    await evaluate('frames(2)');
    const filename = theme === 'light' ? filenameBase : filenameBase.replace(/\.png$/, '-dark.png');
    writeFileSync(filename, Buffer.from((await send('Page.captureScreenshot',{clip})).data, 'base64'));
  }
  await send('Emulation.setEmulatedMedia',{features:[]});
}
const sourceButton = '[aria-label="复制公式源码"]';
const sourceOpen = () => evaluate('!!roots.get(document.querySelector("#thread [data-refined-chatgpt-copy]")).querySelector(".source:popover-open")');
try {
  await once(browser, 'spawn');
  console.log((await send('Browser.getVersion')).product);
  console.log('PASS MV3 站点与权限范围、中英文扩展名称和说明、四档 PNG 图标');
  const {targetId} = await send('Target.createTarget', {url:'about:blank'});
  ({sessionId} = await send('Target.attachToTarget', {targetId, flatten: true}));
  await send('Runtime.enable');
  await send('Network.enable');
  if (unpacked) await checkUnpacked(send,evaluate);
  else if (suite) {
    if (suite === 'platforms') await checkPlatforms(send,evaluate,dir);
    else if (suite === 'pages') await checkExisting();
    else await checkEdges(send,evaluate,mkdtempSync(join(dir,'edges-')),{suite});
  } else {
    if (!notesOnly && !nativeOnly && !chatgptOnly && !process.argv.includes('--edges')) await checkPlatforms(send,evaluate,dir);
    await checkEdges(send,evaluate,mkdtempSync(join(dir,'edges-')),{nativeOnly,notesOnly,chatgptOnly});
    if (notesOnly) await checkLibrary(send,evaluate,dir);
  }
  assert.deepEqual(unexpected, []);
  if (!suite && !unpacked && !nativeOnly && !notesOnly && !process.argv.includes('--platforms') && !process.argv.includes('--edges')) await checkExisting();
} finally {
  if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
    const closed = once(browser, 'exit');
    // Ask Chrome to finish writing its profile before removing the temporary directory.
    await send('Browser.close',{},null).catch(() => browser.kill());
    await closed;
  }
  // Chrome 退出后，子进程继承的管道仍可能让 Node 等待。只释放本次启动的本地端点。
  for (const pipe of browser.stdio) pipe?.destroy();
  await rm(dir, {recursive:true,force:true,maxRetries:5,retryDelay:200});
}

async function checkExisting() {
  await send('Emulation.setDeviceMetricsOverride', {width:1220, height:840, deviceScaleFactor:1, mobile:false});
  await send('Page.navigate', {url: new URL('./index.html', import.meta.url).href});
  for (let i=0; i < 100 && !await evaluate('typeof runChecks === "function"'); i++) {
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  assert.equal(await evaluate('Object.hasOwn(navigator, "clipboard") && Object.isFrozen(navigator.clipboard)'), true);
  await simulateLanguage('zh-CN');
  const results = await evaluate('runChecks()');
  for (const row of results) console.log(row);
  assert.equal(results.filter(s => s.startsWith('FAIL')).length, 0);
  assert.ok(await evaluate(`[...document.querySelectorAll('#thread [data-refined-chatgpt-copy]')].every(host=>{
    const icons=roots.get(host).querySelectorAll('.main > svg:first-child');
    return icons.length===2 && !roots.get(host).querySelector('.main img') &&
      [...icons].every(svg=>svg.getAttribute('aria-hidden')==='true' && svg.querySelector('path')?.getTotalLength()>12);
  })`));
  await click('.feishu');
  await evaluate(`waitForCall(1)`);
  assert.ok(await evaluate('calls[0].html.includes("xᵢ") && calls[0].html.includes("$$") && !calls[0].html.includes("<img")'));
  await click('[aria-label="复制为 Markdown"]', 1);
  await evaluate('waitForCall(2)');
  assert.ok(await evaluate('calls[1].text.includes("flowchart LR") && !calls[1].html && !calls[1].text.includes("mean(values)")'));
  assert.ok(await evaluate('document.querySelector("aside .preview").innerHTML.includes("xᵢ") && document.querySelector("aside:last-child .preview").textContent.includes("flowchart LR")'));
  await captureDemo(process.env.PREVIEW);
  const before = await evaluate('first.innerHTML');
  assert.equal(await sourceOpen(),false);
  await evaluate('selectSample()');
  await hover('#first p .katex math');
  assert.equal(await sourceOpen(),true);
  await hover('#first p .katex:nth-of-type(4) math');
  const pos = await evaluate(`buttonPosition('${sourceButton}',0)`);
  await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...pos});
  await evaluate('new Promise(resolve=>setTimeout(resolve,300))');
  assert.equal(await sourceOpen(),true);
  assert.equal(await evaluate('calls.length'),2);
  await click(sourceButton);
  await evaluate('waitForCall(3)');
  assert.equal(await evaluate('calls[2].text'), '\\bar{x}');
  assert.equal(await sourceOpen(),false);
  assert.ok(await evaluate('sameSelection()'));
  await evaluate('getSelection().removeAllRanges()');
  await click('.feishu', 1);
  await evaluate('waitForCall(4)');
  assert.ok(await evaluate('calls[3].html.includes("language-mermaid") && !calls[3].html.includes("<img")'));
  await click('.options');
  const defaults = () => evaluate(`[...document.querySelectorAll('#thread [data-refined-chatgpt-copy]')].map(host=>
    [...roots.get(host).querySelectorAll('.menu input:checked')].map(input=>input.value))`);
  assert.deepEqual(await defaults(),[['editable'],['editable']]);
  assert.ok(await evaluate(`(() => {
    const root = roots.get(document.querySelector('#thread [data-refined-chatgpt-copy]'));
    const menu = root.querySelector('.menu');
    const arrow = root.querySelector('.options');
    return [...menu.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')).join('/')==='公式和图表转为图片/保留公式和图表的代码'
      && menu.getBoundingClientRect().bottom < arrow.getBoundingClientRect().top
      && [...menu.querySelectorAll('.choice')].every(row=>row.querySelector('input').getBoundingClientRect().left >
        row.querySelector('button').getBoundingClientRect().right);
  })()`));
  if (process.env.OPTIONS_PREVIEW) {
    await evaluate('clearStatus()');
    await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme',value:'dark'}]});
    await evaluate('frames()');
    const clip = await evaluate(`(() => {
      const host = document.querySelector('#thread [data-refined-chatgpt-copy]');
      const top = roots.get(host).querySelector('.menu').getBoundingClientRect().top;
      return {x:32, y:top-16, width:568, height:host.getBoundingClientRect().bottom-top+34, scale:2};
    })()`);
    writeFileSync(process.env.OPTIONS_PREVIEW,Buffer.from((await send('Page.captureScreenshot',{clip})).data,'base64'));
    await send('Emulation.setEmulatedMedia',{features:[]});
  }
  await click('[aria-label="公式和图表转为图片"]');
  await evaluate('waitForCall(5)');
  assert.ok(await evaluate('calls[4].html.includes("xᵢ") && calls[4].html.includes("data:image/png")'));
  assert.deepEqual(await defaults(),[['editable'],['editable']]);
  await evaluate('selectSample()');
  await click('.feishu', 1);
  assert.equal(await evaluate('calls.length'), 5);
  assert.ok(await evaluate('sameSelection()'));
  await evaluate('getSelection().removeAllRanges()');
  await click('.options',1);
  await click('[aria-label="公式和图表转为图片"]',1);
  await evaluate('waitForCall(6)');
  assert.ok(await evaluate('calls[5].html.includes("data:image/png") && calls[5].text.includes("flowchart LR")'));
  await hover('#first .katex-display math');
  assert.equal(await sourceOpen(),true);
  assert.ok(await evaluate(`(() => {
    const popup = roots.get(document.querySelector('#thread [data-refined-chatgpt-copy]')).querySelector('.source').getBoundingClientRect();
    const row = first.querySelector('.katex-display mrow').getBoundingClientRect();
    return popup.left >= row.right && popup.top > first.querySelector('p').getBoundingClientRect().bottom;
  })()`), '独行公式有足够空间时，浮钮应在右侧且不遮挡前段');
  if (process.env.SOURCE_PREVIEW) {
    await evaluate('clearStatus()');
    const clip = await evaluate(`(() => {
      const r = first.closest('article').getBoundingClientRect();
      return {x:r.left-12, y:r.top-12, width:r.width+24, height:r.height+24, scale:2};
    })()`);
    writeFileSync(process.env.SOURCE_PREVIEW, Buffer.from((await send('Page.captureScreenshot',{clip})).data,'base64'));
  }
  await click(sourceButton);
  await evaluate('waitForCall(7)');
  assert.ok(await evaluate('calls[6].text === first.querySelector(".katex-display annotation").textContent && !calls[6].html'));
  assert.equal(await evaluate('first.innerHTML'),before);
  console.log('PASS 双 Logo、菜单向上展开、两种复制方式和右侧互斥默认框，单次复制不改偏好');
  console.log('PASS 行内与独行公式悬停后准确复制裸 TeX，切换目标、跨过间隙、保留原文和已有选区');
  await hover('#first p math');
  await hover('#first pre');
  await evaluate('new Promise(resolve=>setTimeout(resolve,300))');
  assert.equal(await sourceOpen(),false);
  await hover('#first p math');
  assert.equal(await sourceOpen(),true);
  await evaluate('window.dispatchEvent(new Event("scroll"))');
  assert.equal(await sourceOpen(),false);
  await click('.options',1);
  await click('input[value="visual"]',1);
  await click('input[value="visual"]',1);
  assert.deepEqual(await defaults(),[['visual'],['visual']]);
  assert.equal(await evaluate('calls.length'),7);
  await click('[aria-label="保留公式和图表的代码"]',1);
  await evaluate('waitForCall(8)');
  assert.ok(await evaluate('calls[7].html.includes("language-mermaid") && !calls[7].html.includes("<img")'));
  assert.deepEqual(await defaults(),[['visual'],['visual']]);
  await click('.feishu',1);
  await evaluate('waitForCall(9)');
  assert.ok(await evaluate('calls[8].html.includes("data:image/png")'));
  await click('.options');
  await click('input[value="editable"]');
  assert.deepEqual(await defaults(),[['editable'],['editable']]);
  assert.equal(await evaluate('calls.length'),9);
  console.log('PASS 切换默认值在所有回复同步，重复勾选不清空、不复制，主按钮使用已选模式');
  await click('input[value="visual"]');
  await evaluate('selectSample()');
  await simulateLanguage('en-US');
  assert.ok(await evaluate('sameSelection()'));
  assert.deepEqual(await defaults(),[['visual'],['visual']]);
  assert.equal(await evaluate('calls.length'),9);
  assert.ok(await evaluate(`[...document.querySelectorAll('#thread [data-refined-chatgpt-copy]')].every(host => {
    const root = roots.get(host);
    return host.lang === 'en' && !!root.querySelector('[aria-label="Copy as Markdown"]') &&
      root.querySelector('.feishu').title.includes('Equations and diagrams as images') &&
      root.querySelector('.choice input').getAttribute('aria-label') === 'Set “Equations and diagrams as images” as default' &&
      !/[一-龥]/.test(root.textContent.replace(root.querySelector('style').textContent,''));
  })`));
  await evaluate('getSelection().removeAllRanges()');
  await click('[aria-label="Feishu copy options"]');
  await click('input[value="editable"]');
  await click('[aria-label="Equations and diagrams as code"]');
  await evaluate('waitForCall(10)');
  assert.equal(await evaluate('calls[9].html'),await evaluate('calls[0].html'));
  await click('[aria-label="Copy as Markdown"]',1);
  await evaluate('waitForCall(11)');
  assert.equal(await evaluate('calls[10].text'),await evaluate('calls[1].text'));
  assert.equal(await evaluate('roots.get(document.querySelectorAll("#thread [data-refined-chatgpt-copy]")[1]).querySelector(".status").textContent'),'Markdown copied');
  await captureDemo(process.env.PREVIEW_EN);
  await hover('#first .katex-display math');
  await click('[aria-label="Copy formula source"]');
  await evaluate('waitForCall(12)');
  assert.equal(await evaluate('calls[11].text'),await evaluate('calls[6].text'));
  assert.ok(await evaluate(`(async () => {
    const text = (await api.convert(put('<div data-chatgpt-mermaid-preview></div>'),{mode:'markdown'})).text;
    if (!text.includes('Mermaid source unavailable') || /[一-龥]/.test(text)) return false;
    try { await api.convert(put('')); } catch (e) { return e.message === 'Nothing to copy.'; }
    return false;
  })()`));
  await simulateLanguage('fr-FR');
  assert.equal(await evaluate('RefinedChatGPTI18n.locale'),'en');
  await simulateLanguage('zh-Hant-TW');
  assert.equal(await evaluate('RefinedChatGPTI18n.locale'),'zh-CN');
  assert.equal(await evaluate('first.innerHTML'),before);
  assert.deepEqual(await defaults(),[['editable'],['editable']]);
  console.log('PASS 中英文双向切换、其他语言回退、无重复按钮，保留默认模式、选区、原文、代码、TeX 和 Mermaid');
  console.log('PASS 英文菜单、无障碍标签、悬停按钮、复制提示、缺源码回退和空内容错误');
  await hover('#first .katex-display math');
  assert.equal(await sourceOpen(),true);
  await evaluate('first.querySelector(".katex-display").remove()');
  assert.equal(await sourceOpen(),false);
  assert.equal(await evaluate('calls.length'),12);
  console.log('PASS 指针移开、滚动或公式卸载后浮层收起，悬停本身不写入');
  await evaluate(`first.innerHTML='<table><tr><th>问题</th><th>类型</th></tr>' +
    '<tr><td>Does external communication require confirmation?</td><td>Bool</td></tr></table>'; frames(3)`);
  await click('.feishu');
  await evaluate('waitForCall(13)');
  assert.ok(await evaluate('calls[12].html.includes("colspan=")'));
  await click('.options');
  assert.equal(await evaluate(`roots.get(document.querySelector('#thread [data-refined-chatgpt-copy]'))
    .querySelectorAll('.menu button').length`),2);
  await click('[aria-label="公式和图表转为图片"]');
  await evaluate('waitForCall(14)');
  await click('.options');
  await click('[aria-label="保留公式和图表的代码"]');
  await evaluate('waitForCall(15)');
  assert.ok(await evaluate('calls.slice(13,15).every(c => c.html === calls[12].html && c.text === calls[12].text)'));
  assert.deepEqual(await defaults(),[['editable'],['editable']]);
  console.log('PASS 含表格时菜单仍只有两项，主按钮和两种复制方式均自动加宽长文本列');
  await checkTurns(send, manifest);
  await checkAnswerOutline(send, evaluate, simulateLanguage, manifest);
  await checkSplit(send, evaluate, simulateLanguage, manifest);
  await checkOutline(send, evaluate, simulateLanguage);
  await checkCache(send, evaluate);
  await checkLibrary(send,evaluate,dir);
  assert.deepEqual(unexpected, []);
  console.log(`全部通过，共 ${results.length} 项页面测试，另含清单检查、点击流程、新版结构隔离环境、回答目录、分栏对话、对话目录、本地缓存、摘记库和导出回归。`);
}
