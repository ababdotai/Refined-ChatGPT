// 只在新建的临时目录中组装合成页。生产清单和 content script 不含测试开关。
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export function prepareLab(dir) {
  const path = join(dir,'fixtures');
  mkdirSync(path);
  const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
  const manifest = JSON.parse(read('../extension/manifest.json'));
  // 两组互斥的主脚本次序相同。合成页仅装配一份，实际注入时机由 MV3 验证。
  const scripts = [...manifest.content_scripts[1].js,...manifest.content_scripts[0].js];
  const save = (name,text) => writeFileSync(join(path,name),text);
  // 和旧版 cache.mjs 相同的 URL 注入方式，页面地址始终是本地文件。
  save('extension.js',scripts.map(file =>
    '((location)=>{\n'+read('../extension/'+file)+'\n})(lab.route);').join('\n'));
  save('platforms.html',read('platforms.html'));
  save('fixtures.js',read('fixtures.js'));
  save('lab-api.js',read('lab-api.js'));
  const library = read('../extension/library.html');
  save('library.html',library.replace('<head>','<head><script src="lab-api.js"></script>')
    .replace('href="https://chatgpt.com/" target="_blank"','href="platforms.html"'));
  const files = new Set([...library.matchAll(/(?:src|href)="([\w./-]+)"/g)].map(m=>m[1]));
  files.add(manifest.icons['48']);
  for (const file of readdirSync(new URL('../extension/icons/',import.meta.url))) {
    if (file.endsWith('.svg')) files.add('icons/'+file);
  }
  mkdirSync(join(path,'icons'));
  for (const file of files) copyFileSync(new URL('../extension/'+file,import.meta.url),join(path,file));
  return pathToFileURL(join(path,'platforms.html')).href;
}

// macOS 关闭最后一个窗口后应用仍可能常驻。只通过新进程的匿名管道跟踪本次合成窗口。
function watchWindow(child,url,smoke) {
  const input=child.stdio[3], output=child.stdio[4];
  let buffer='', targetId, sessionId, timer;
  const send=(id,method,params={},sessionId)=>input.write(JSON.stringify({id,method,params,sessionId})+'\0');
  const check=()=>send(3,'Runtime.evaluate',{expression:
    'location.href==='+JSON.stringify(url)+' && document.visibilityState==="visible" && !!document.querySelector("[data-refined-chatgpt-outline]") && document.querySelectorAll("[data-refined-chatgpt-copy]").length===3'},sessionId);
  input.on('error',()=>clearTimeout(timer));
  child.once('exit',()=>clearTimeout(timer));
  output.setEncoding('utf8').on('data',chunk=>{
    buffer+=chunk;
    for(let end;(end=buffer.indexOf('\0'))>=0;) {
      const {id,method,params,result}=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      const page=params?.targetInfo;
      if (!targetId && page?.type==='page' && page.url===url) {
        targetId=page.targetId;
        send(2,'Target.attachToTarget',{targetId,flatten:true});
      } else if (id===2 && result) {
        sessionId=result.sessionId;
        check();
      } else if (id===3 && result?.result.value) {
        console.log('已核对合成窗口可见，提问目录和三组复制按钮已加载。');
        send(4,'Target.detachFromTarget',{sessionId});
        if (smoke) send(6,'Target.closeTarget',{targetId});
      } else if (id===3 && result) timer=setTimeout(check,200);
      if (method==='Target.targetDestroyed' && params.targetId===targetId) {
        clearTimeout(timer);
        if (smoke) smoke.closed=true;
        send(5,'Browser.close');
      }
    }
  });
  send(1,'Target.setDiscoverTargets',{discover:true});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = mkdtempSync(join(tmpdir(),'refined-lab-'));
  const smoke = process.argv.includes('--check') ? {closed:false} : null;
  try {
    const url = prepareLab(dir)+(process.argv.includes('--native') ? '?site=claude&native=1' : '');
    const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const child = spawn(chrome,['--user-data-dir='+join(dir,'profile'),'--disable-extensions',
      '--disable-sync','--disable-background-networking','--disable-component-update','--use-mock-keychain',
      '--no-first-run','--no-default-browser-check','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND',
      '--remote-debugging-pipe','--window-size=1420,920',...(smoke?['--headless=new',url]:['--app='+url])],
      {stdio:['ignore','ignore','ignore','pipe','pipe']});
    child.once('spawn',()=>watchWindow(child,url,smoke));
    console.log('本地合成页 · 真实站点未验证。关闭测试窗口后自动清理临时配置。');
    const stop = () => child.kill();
    if (smoke) setTimeout(stop,15000).unref();
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
    await new Promise((resolve,reject) => {
      child.once('error',reject);
      child.once('exit',(code,signal) => code && !signal ? reject(Error('Chrome 退出码 '+code)) : resolve());
    });
  } finally {
    rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:200});
  }
  if (smoke && (!smoke.closed || existsSync(dir))) throw Error('未确认关闭及清理');
  console.log('本次合成测试的临时目录已清理。');
}
