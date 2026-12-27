// 只模拟公开结构特征。两轮展示不同代的容器，不使用用户对话、快照或网站脚本。
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const routes = {
    chatgpt:'https://chatgpt.com/c/', kimi:'https://www.kimi.com/chat/',
    deepseek:'https://chat.deepseek.com/a/chat/s/', gemini:'https://gemini.google.com/app/', claude:'https://claude.ai/chat/'
  };
  const site = Object.hasOwn(routes,params.get('site')) ? params.get('site') : 'chatgpt';
  $('site').value = sessionStorage.lastSite = site;
  const nativeMode=params.get('native')==='1';
  const route = new URL(routes[site]);
  const thread = $('thread');
  const main = document.querySelector('main');
  const names = {chatgpt:'ChatGPT',kimi:'Kimi',deepseek:'DeepSeek',gemini:'Gemini',claude:'Claude'};
  let chat, generation = 0, pending;
  const control = '<button type="button" class="sr-only">CONTROL_NOISE</button>';
  const renderers = {
    gemini(i,q,body) {
      return '<user-query><div class="query-text">'+q+'</div></user-query>'+
        '<model-response><response-container><div class="response-container">'+
        '<model-thoughts class="sr-only">THINK_NOISE</model-thoughts>'+
        '<message-content><div class="markdown">'+body+'</div></message-content>'+
        '<message-actions><div class="buttons-container-v2">'+control+'</div></message-actions>'+
        '</div></response-container></model-response>';
    },
    chatgpt(i,q,body) {
      return '<article data-testid="conversation-turn-'+i+'"><div data-message-author-role="user" data-message-id="q'+i+'">'+q+'</div>'+
        '<div data-message-author-role="assistant" data-message-id="a'+i+'">'+body+'</div></article>';
    },
    kimi(i,q,body) {
      if (i === 2) return '<div class="chat-content-item chat-content-item-user"><div class="user-content">'+q+'</div></div>'+
        '<div class="chat-content-item chat-content-item-assistant"><div class="markdown">'+body+'</div></div>';
      return '<div class="segment-user"><div class="segment-content">'+q+'</div></div>'+
        '<div class="segment-assistant"><div class="segment-content"><div class="markdown">'+body+'</div></div></div>';
    },
    deepseek(i,q,body) {
      const text = i === 2 ? 'ds-collapsible-text' : 'fbb737a4';
      return '<div data-virtual-list-item-key="'+(i*2)+'"><div class="_9663006"><div class="ds-message"><div class="'+text+'">'+q+'</div></div></div></div>'+
        '<div data-virtual-list-item-key="'+(i*2+1)+'"><div class="ds-message"><div class="ds-think-content"><div class="ds-markdown"><h2 class="sr-only">THINK_NOISE</h2></div></div>'+
        '<div class="ds-markdown ds-assistant-message-main-content">'+body+'</div></div></div>';
    },
    claude(i,q,body) {
      const row = n => '<div data-testid="transcript-row" data-rs-index="'+n+'">';
      return row(i*2)+'<div data-testid="user-message"><div class="cds-user-message-body">'+q+'</div></div></div>'+
        row(i*2+1)+'<div '+(i===2 ? 'class="font-claude-response"' : 'data-testid="assistant-message"')+' data-is-streaming="false">'+
        '<h3 class="sr-only">ASSISTANT_NOISE</h3><div data-transcript-engine-root><div class="prose"><div class="standard-markdown">'+body+
        '</div></div></div><div data-testid="message-actions">'+control+'</div></div></div>';
    }
  };
  if (site === 'kimi') thread.className='chat-content-list';
  if (site === 'deepseek') thread.className='ds-virtual-list-visible-items';
  if (site === 'claude') thread.dataset.autoscrollContainer='';
  if (site === 'gemini') main.className='chat-history';
  const questions = ['怎样比较两个样地的温度？','为什么要保留每天的记录？','能否把测量方法写成清单？'];
  const titles = ['先统一观测时间','按天记录差异','现场记录清单'];
  function pair(i,html) {
    const box = document.createElement('div');
    box.className='pair';
    if (site==='gemini') box.classList.add('conversation-container');
    const question = '<div class="question">'+chat.toUpperCase()+' · '+questions[i-1]+control+'</div>';
    box.innerHTML=renderers[site](i,question,'<div class="reply">'+html+'</div>');
    return box;
  }
  function body(i) {
    const title = '<h2>'+titles[i-1]+'</h2>';
    const text = '<p><span class="passage">每天八点同时读数</span>，再记录天气和遮阴。样地 '+chat.toUpperCase()+' 的读数仅作合成演示。</p>';
    const table = '<table><thead><tr><th>样地</th><th>温度</th></tr></thead><tbody><tr><td>林缘</td><td>18 °C</td></tr><tr><td>草地</td><td>21 °C</td></tr></tbody></table>';
    const code = '<pre><code class="language-js">const delta = 21 - 18;</code></pre>';
    const formula = '<span class="katex" data-tex="x^2"><math><semantics><msup><mi>x</mi><mn>2</mn></msup><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span>';
    return title+text+table+'<h3>计算温差</h3><p>用同日的数据相减。悬停可复制公式 '+formula+' 的源码。</p>'+code;
  }
  function status(label) {
    $('status').textContent=names[site]+' · '+(chat==='temp'?'临时会话':'会话 '+chat.toUpperCase())+' · '+label;
  }
  function render() {
    generation++;
    clearTimeout(pending);
    // 扩展库的 MV3 回链重新打开无查询参数的合成地址。
    const source=site==='claude' && location.pathname==='/chat/single' && !location.search;
    if (params.get('variant')==='single' || source) {
      const turn=pair(2,'<p><span class="passage">A blue kite crosses a lake.</span> <span class="tail">North.</span></p>');
      if (site==='kimi') {
        // 模拟外层标识重载后变化，不假定站点的内部渲染键是消息 ID。
        for (const node of turn.querySelectorAll('.chat-content-item')) node.dataset.archerId=crypto.randomUUID();
        turn.querySelector('.chat-content-item-user').dataset.conversationTurnId=crypto.randomUUID();
      } else if (site==='deepseek') {
        const [question,answer]=turn.children;
        question.dataset.virtualListItemKey='1';
        answer.dataset.virtualListItemKey='2';
        const user=question.querySelector('.ds-message');
        user.classList.add('d29f3d7d');
        user.replaceChildren(user.querySelector('.question'));
        question.replaceChildren(user);
        answer.querySelector('.ds-think-content').textContent='THINK_NOISE';
      } else if (site==='claude') {
        const row=turn.lastElementChild;
        row.className='shell-turn';
        delete row.dataset.rsIndex;
        const article=document.createElement('article');
        article.role='article';
        Object.assign(article.dataset,{transcriptRow:'true',perfRow:'assistant',perfRowStreaming:'false'});
        const answer=row.firstElementChild;
        Object.assign(answer.dataset,{cds:'AssistantMessage',testid:'assistant-message',replyTail:'text',turnKey:crypto.randomUUID()});
        const prose=answer.querySelector('.prose');
        prose.dataset.cds='Prose';
        prose.querySelector('.standard-markdown').dataset.alluvium='true';
        article.append(answer);
        row.append(article);
        // 只模拟可能的加载时序。外层结构来自脱敏观察，忙碌信号和时序未经真站确认。
        const phase=params.get('phase');
        if (phase==='css-ids') {
          answer.dataset.messageId='old-answer';
          turn.querySelector('[data-testid=user-message]').dataset.messageId='old-user';
        }
        if (phase==='scroll' || phase==='reuse' || phase==='css-idle') {
          // 只在测试页中计数。区分祖先可见性检查和重复遍历整条时间线。
          const signals=new Set(), add=window.addEventListener, query=thread.querySelectorAll;
          window.addEventListener=function(type,handler,options) {
            if (type==='scrollend' && options?.signal) signals.add(options.signal);
            return add.call(this,type,handler,options);
          };
          lab.listening=()=>[...signals].filter(s=>!s.aborted).length;
          lab.scans=0;
          thread.querySelectorAll=function(sel){lab.scans++;return query.call(this,sel)};
          if (phase==='css-idle') {
            const check=Element.prototype.checkVisibility;
            lab.checks=0;
            Element.prototype.checkVisibility=function(options) {
              if (this===answer) lab.checks++;
              return check.call(this,options);
            };
          }
        }
        if (['headings','scroll','attribute','hidden','class'].includes(phase) || phase?.startsWith('css-')) {
          const block=answer.querySelector('.reply');
          block.insertAdjacentHTML('afterbegin','<h2>Section A</h2><h2>Section B</h2>');
        }
        if (source || (phase && performance.getEntriesByType('navigation')[0]?.type==='reload')) {
          if (phase==='stream') {
            answer.dataset.isStreaming='true';
            lab.finish=()=>answer.dataset.isStreaming='false';
          } else if (['scroll','attribute','class','hidden'].includes(phase)) {
            const css=new CSSStyleSheet();
            document.adoptedStyleSheets=[css];
            if (phase==='scroll') {
              css.replaceSync('article[data-transcript-row] { visibility:hidden }');
              main.addEventListener('scroll',()=>css.replaceSync(''),{once:true});
              lab.finish=()=>main.scrollTop=22;
            } else {
              css.replaceSync('article[data-folded],article.folded { display:none }');
              const attr=phase==='attribute'?'data-folded':phase;
              article.setAttribute(attr,'folded');
              lab.finish=()=>article.removeAttribute(attr);
            }
          } else if (phase?.startsWith('css-')) {
            const css=new CSSStyleSheet();
            const selector=phase==='css-whole'?'.pair':'article[data-transcript-row]';
            css.replaceSync(selector+' {visibility:hidden}');
            document.adoptedStyleSheets=[css];
            lab.finish=()=>css.replaceSync('');
          } else if (phase==='layout' || phase==='reuse') {
            const css=new CSSStyleSheet();
            css.replaceSync('article[data-transcript-row] { display:none }');
            document.adoptedStyleSheets=[css];
            lab.finish=()=>css.replaceSync('');
          } else if (phase==='headings') {
            prose.style.display='none';
            answer.style.minHeight='200px';
            lab.finish=()=>prose.style.display='';
          } else if (phase==='busy') {
            const status=document.createElement('div');
            status.setAttribute('aria-busy','true');
            prose.append(status);
            lab.finish=()=>status.remove();
          } else {
            answer.remove();
            lab.finish=()=>article.append(answer);
          }
        }
      }
      turn.style.minHeight='1750px';
      thread.replaceChildren(turn);
      status('单轮重载夹具');
      return;
    }
    thread.replaceChildren(...[1,2,3].map(i=>pair(i,body(i))));
    if (nativeMode) nativeDemo();
    status('已加载 3 轮');
  }
  function visit(next,delay=0) {
    generation++;
    clearTimeout(pending);
    chat=next;
    route.href=routes[site]+'demo-'+(chat==='b'?'b':'a')+'?test=QUERY_SECRET'+(chat==='temp'?'&temporary-chat=true':'')+'#HASH_SECRET';
    for (const id of ['a','b','temp']) $(id).setAttribute('aria-pressed',String(id===chat));
    window.dispatchEvent(new PopStateEvent('popstate'));
    status('等待新页面');
    const replace=()=>{render();main.scrollTop=0;};
    if (delay) pending=setTimeout(replace,delay);
    else replace();
  }
  async function stream(speed=650,common=false) {
    const token=++generation;
    clearTimeout(pending);
    const first=pair(1,'');
    const block=first.querySelector('.reply');
    const owner=block.closest('[data-message-author-role],.segment-assistant,.ds-message,model-response,[data-testid="assistant-message"]');
    // 演示各站的不同候选信号。自动测试也单独覆盖通用 data-is-streaming。
    function generating(live) {
      if (common || site==='chatgpt') owner.dataset.isStreaming=String(live);
      else if (site==='kimi') owner.classList.toggle('streaming',live);
      else if (site==='deepseek') owner.classList.toggle('ds-message--streaming',live);
      else if (site==='gemini') block.closest('.markdown').classList.toggle('streaming',live);
      else owner.closest('[data-rs-index]').dataset.perfRowStreaming=String(live);
    }
    generating(true);
    thread.firstElementChild.replaceWith(first);
    main.scrollTop=0;
    status('正在生成');
    const html=body(1);
    const split=html.indexOf('<h3>');
    for (const step of [
      ()=>block.innerHTML='<h2>先统一</h2>',
      ()=>block.firstChild.firstChild.appendData('观测时间'),
      ()=>block.insertAdjacentHTML('beforeend',html.slice(html.indexOf('</h2>')+5,split)),
      ()=>block.insertAdjacentHTML('beforeend',html.slice(split)),
      ()=>generating(false)
    ]) {
      await new Promise(r=>setTimeout(r,speed));
      if (generation!==token) return;
      step();
    }
    if (nativeMode) nativeDemo();
    status('生成结束');
  }
  $('site').onchange=()=>location.href='platforms.html?site='+$('site').value+(params.has('native')?'&native=1':'');
  for (const id of ['a','b','temp']) $(id).onclick=()=>visit(id,450);
  $('stream').onclick=()=>stream();
  $('redraw').onclick=render;
  $('library').onclick=()=>location.href='library.html';
  for (const id of ['clipboard','storage']) $(id).onclick=()=>{
    const dialog=$('preview');
    dialog.querySelector('strong').textContent=$(id).textContent;
    dialog.querySelector('pre').textContent=JSON.stringify(id==='storage'?lab.state():lab.copies,null,2);
    dialog.showModal();
  };
  // 仅用于离线验收。角色外层来自脱敏结构，工具栏和选区菜单是待真站确认的假设。
  function nativeDemo() {
    const turn=thread.firstElementChild, reply=turn.querySelector('.reply');
    const root=reply.closest('[data-testid="assistant-message"],.segment-assistant,.ds-assistant-message-main-content,model-response,[data-message-author-role=assistant]');
    const glyphs=[
      'M8 8h10v11H8z M5 15H3V4h10v2',
      'M3 9h4l4-6c2 0 2 2 1 5h5q3 0 2 4l-2 6H7V9M3 9v9h4',
      'M4 10a7 7 0 1 1 1 5M4 4v6h6',
      'M5 10h.2m5 0h.2m5 0h.2',
      'M3 8h3l5-4v14l-5-4H3z M14 8q3 3 0 6 M17 5q5 6 0 12',
      'M3 18Q3 9 13 8V4l7 7-7 6v-4q-6 0-10 5z',
      'M3 13h4l4 6c2 0 2-2 1-5h5q3 0 2-4l-2-6H7V13M3 13V4h4',
      'M20 17Q20 8 10 8V4l-7 7 7 6v-4q6 0 10 4z'
    ];
    const icon=i=>'<svg aria-hidden="true" width="19" height="19" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="'+(i===3?3:1.5)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[i]+'"/></svg>';
    const actions=['Copy','Good response','Retry','More','Read aloud','Share','Bad response'];
    const order=site==='kimi'?[4,0,2,5,1,6]:site==='deepseek'?[0,2,1,6,4,5]:site==='gemini'?[1,6,2,5,0,3]:[0,1,2,3];
    const icons=order.map((i,index)=>site==='deepseek'
      ? '<div role="button" tabindex="0" data-original="'+index+'"><div class="ds-icon-button">'+icon(i)+'</div></div>'
      : '<button type="button" data-original="'+index+'" aria-label="'+actions[i]+'" class="'+
        (site==='kimi'?'icon-button':'')+'">'+icon(i)+'</button>').join('');
    const row=document.createElement('div');
    row.className='demo-row '+({chatgpt:'',claude:'',kimi:'segment-assistant-actions-content',deepseek:'ds-flex',gemini:'buttons-container-v2'})[site];
    if (site==='chatgpt') row.dataset.markdownCopy='';
    if (site==='claude') {
      root.querySelector('[data-testid="message-actions"]')?.remove();
      row.dataset.testid='message-actions';
    }
    row.innerHTML=icons;
    if (site==='gemini') {
      for (const button of [...row.children]) {
        const wrapper=document.createElement('gem-icon-button');
        button.replaceWith(wrapper);wrapper.append(button);
      }
      root.querySelector('message-actions').replaceChildren(row);
    } else if (site==='deepseek') {
      const notice=document.createElement('p');
      notice.className='demo-notice';
      notice.textContent='This response is AI-generated, for reference only.';
      root.after(notice);
      root.parentElement.after(row);
    } else if (site==='chatgpt') root.parentElement.append(row);
    else if (site==='kimi') {
      const group=document.createElement('div');
      group.className='segment-assistant-actions';group.append(row);root.append(group);
    } else root.append(row);
    const example={
      chatgpt:['<div data-code-block><div data-code-block-controls data-chrome>','</div>'],
      claude:['<div data-not-prose><div role="group" aria-label="js code"><div data-chrome>','</div></div>'],
      kimi:['<div class="segment-code"><header class="segment-code-header">','</div>'],
      gemini:['<code-block><div class="code-block-decoration">','</code-block>'],
      deepseek:['<div class="md-code-block"><div class="md-code-block-banner">','</div>']
    }[site];
    const pre=reply.querySelector('pre');
    pre.outerHTML=example[0]+'<span>js</span><span class="demo-code-actions"><button type="button" data-original="code" aria-label="Copy code" class="'+
      (site==='kimi'?'icon-button':'')+'">'+icon(0)+'</button></span>'+(site==='kimi'?'</header>':'</div>')+pre.outerHTML+example[1];
    const table=reply.querySelector('table');
    if (site==='gemini') table.outerHTML='<div class="table-block-component"><div class="table-actions table-buttons">'+
      '<button data-original="table" aria-label="Copy table">'+icon(0)+'</button></div>'+table.outerHTML+'</div>';
    if (site==='kimi') {
      table.outerHTML='<div class="table markdown-table"><div class="table-header"><table class="header-table" role="presentation">'+
        table.tHead.outerHTML+'</table></div><div class="table-container"><table class="body-table" role="presentation">'+
        table.tBodies[0].outerHTML+'</table></div></div>';
      reply.querySelector('th:last-child').insertAdjacentHTML('beforeend','<div class="table-buttons"><button data-original="table" aria-label="Copy table">'+icon(0)+'</button></div>');
    }
    if (lab.menu) return;
    lab.events=[];
    document.addEventListener('mousedown',event=>{
      if (event.target.closest('[data-original]')) event.preventDefault();
    });
    document.addEventListener('click',event=>{
      const el=event.target.closest('[data-original]');
      if (el && event.isTrusted) {
        lab.events.push(el.dataset.original);
        if (nativeMode) status('模拟点击 · '+(el.ariaLabel || el.textContent));
      }
    });
    lab.menu=()=>{
      document.querySelector('.demo-pop')?.remove();
      const r=getSelection().getRangeAt(0).getBoundingClientRect();
      const menu=document.createElement('div');
      menu.className='demo-pop';
      const actions={gemini:['Ask Gemini','Copy'],claude:['Reply','Read aloud'],kimi:['引用','复制'],deepseek:['Quote','Copy'],chatgpt:['询问 ChatGPT','复制']}[site];
      menu.innerHTML='<div class="demo-options">'+actions.map((name,i)=>'<span><button type="button" class="demo-option" data-original="s'+i+'">'+name+
        (site==='claude'?icon(i?4:7):'')+'</button></span>').join(site==='claude'?'<i role="separator"></i>':'')+'</div>';
      if(site==='chatgpt') menu.firstChild.dataset.selectionPopup='';
      else if(site==='gemini') menu.classList.add('cdk-overlay-pane');
      else if(site!=='claude') menu.classList.add(site==='kimi'?'selection-toolbar':'ds-selection-toolbar');
      document.body.append(menu);
      menu.style.left=Math.max(6,Math.min(innerWidth-306,r.left-6))+'px';
      menu.style.top=(r.top-menu.offsetHeight-6)+'px';
    };
    document.documentElement.classList.add('demo-native');
    document.querySelector('#bar small').textContent=names[site]+' · 脱敏结构合成示例 · 非真站';
  }
  if (nativeMode) {
    const popup=()=>{
      document.querySelector('.demo-pop')?.remove();
      const selected=getSelection();
      if (selected.isCollapsed || !thread.firstElementChild?.contains(selected.anchorNode)) return;
      const rect=selected.getRangeAt(0).getBoundingClientRect(), box=main.getBoundingClientRect();
      if (rect.top>box.top+46 && rect.bottom<box.bottom) lab.menu();
    };
    document.addEventListener('selectionchange',popup);
    main.addEventListener('scrollend',popup);
    window.addEventListener('resize',popup);
  }
  lab.nativeDemo=nativeDemo;
  Object.assign(lab,{route,visit,stream,render,thread,main,pair});
  visit(params.get('chat')==='b'?'b':'a');
})();
