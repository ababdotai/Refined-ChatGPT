import {strict as assert} from 'node:assert';
import {writeFileSync} from 'node:fs';

export async function checkOutline(send, evaluate, language) {
  const url = new URL('./outline.html', import.meta.url).href;
  const settle = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const resize = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:1, mobile:false});
    await settle();
  };
  await send('Page.navigate', {url});
  for (let i = 0; i < 100; i++) {
    if (await evaluate('location.href === ' + JSON.stringify(url) + ' && document.readyState === "complete"')) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await language('zh-CN');
  await resize(1380, 820);

  const {read,position,move,click,dragEdge} = await outlineControls(send, settle);
  async function key(key,modifiers=0) {
    for (const type of ['keyDown','keyUp']) {
      await send('Input.dispatchKeyEvent', {type,key,code:key,modifiers,
        windowsVirtualKeyCode:{Tab:9,Enter:13,Escape:27,ArrowLeft:37,ArrowRight:39,ArrowDown:40}[key],
        text:type === 'keyDown' && key === 'Enter' ? '\r' : ''});
    }
    await settle();
  }
  const progress = () => read('$(".progress").textContent');
  const active = () => read('$(".item[aria-current]").textContent');
  const panelHidden = () => read('$("nav").hidden');
  const footerFits = () => read(`[...this.querySelectorAll("footer button")].every(button => {
    const r = button.getBoundingClientRect(), footer = $("footer").getBoundingClientRect();
    const svg = button.querySelector("svg");
    return r.left >= footer.left && r.right <= footer.right && button.scrollWidth <= button.clientWidth &&
      r.top === $(".first").getBoundingClientRect().top && svg?.getBoundingClientRect().width > 0 &&
      svg.querySelector("path")?.getTotalLength() > 0 && button.getAttribute("aria-label") === button.textContent &&
      button.title.startsWith(button.textContent);
  })`);
  async function checkFooter(showText) {
    assert.ok(await footerFits(), '底部按钮应在同一行显示图标，且操作名完整');
    assert.ok(await read(`[...this.querySelectorAll('footer button')].every(button=>{
      const visible = button.querySelector('span').getBoundingClientRect().width > 0;
      return visible === ${showText} && (visible || button.offsetWidth === button.offsetHeight);
    })`), '三个按钮应同时显示完整标签或仅显示圆形图标');
  }
  const preview = async name => {
    if (!process.env.OUTLINE_PREVIEW) return;
    await send('Input.dispatchMouseEvent', {type:'mouseMoved',x:80,y:100});
    await new Promise(r=>setTimeout(r,170));
    await evaluate('Promise.all(document.getAnimations().map(a=>a.finished)).then(()=>true)');
    const {data} = await send('Page.captureScreenshot');
    writeFileSync(process.env.OUTLINE_PREVIEW + name + '.png', Buffer.from(data, 'base64'));
  };

  const original = await evaluate('document.querySelector("main").innerHTML');
  assert.equal(await progress(), '1/8');
  assert.ok(await read('$(".prev").disabled && !$(".next").disabled'));
  const waitLeave = () => new Promise(resolve => setTimeout(resolve, 300));
  await evaluate('const composer = document.createElement("textarea"); document.body.prepend(composer); composer.style.cssText="position:fixed;left:-1000px"; composer.focus()');
  await move('.next');
  assert.ok(await panelHidden());
  const anchor = await position('.open');
  await move('.progress');
  assert.equal(await panelHidden(),false);
  assert.deepEqual(await position('.open'),anchor);
  assert.ok(await evaluate('document.activeElement === composer'));
  assert.equal(await read('$("strong").textContent'), '网页加载耗时分析');
  await checkFooter(true);
  assert.ok(await read(`[".prev",".next",".pin",".close"].every(selector=>{
    const el=$(selector);
    return el.offsetWidth === el.offsetHeight && parseFloat(getComputedStyle(el).borderRadius) >= el.offsetHeight/2;
  })`));
  await move('.item:nth-child(2)');
  await waitLeave();
  assert.equal(await panelHidden(),false);
  if (process.env.OUTLINE_PREVIEW) {
    const {data} = await send('Page.captureScreenshot');
    writeFileSync(process.env.OUTLINE_PREVIEW + '-hover.png',Buffer.from(data,'base64'));
  }
  await move(null);
  await waitLeave();
  assert.ok(await panelHidden());
  await move('.open');
  await move(null);
  await move('.item:nth-child(2)');
  await waitLeave();
  await click('.item:nth-child(2)');
  assert.equal(await progress(),'2/8');
  assert.ok(await panelHidden());
  await click('.prev');
  await move('.open');
  await click('.pin');
  await move(null);
  await waitLeave();
  assert.ok(await read('!$("nav").hidden && $(".pin").getAttribute("aria-pressed")==="true"'));
  const panelWidth = () => read('$("nav").offsetWidth');
  const rightEdge = () => read('$("nav").getBoundingClientRect().right');
  const right = await rightEdge();
  await move('.resize');
  assert.ok(await read('getComputedStyle($(".resize")).cursor==="ew-resize" && getComputedStyle($(".resize"),"::before").opacity==="1"'));
  await dragEdge(110);
  assert.equal(await panelWidth(),182);
  assert.equal(await rightEdge(),right);
  assert.ok(await footerFits());
  assert.ok(await read('$(".resize").getAttribute("aria-valuenow")==="182" && $(".pin").getAttribute("aria-pressed")==="true"'));
  await dragEdge(70);
  assert.equal(await panelWidth(),168);
  await checkFooter(false);
  await dragEdge(-600);
  assert.equal(await panelWidth(),640);
  await resize(375,740);
  assert.ok(await read('$("nav").getBoundingClientRect().left >= 0 && $(".pin").getAttribute("aria-pressed")==="true"'));
  await resize(1380,820);
  assert.equal(await panelWidth(),640);
  await click('.resize',2);
  assert.equal(await panelWidth(),292);
  console.log('PASS 目录左边缘向右拖窄、向左拖宽，固定时右侧不动，缩放限宽后恢复偏好，双击重置');
  await click('.close');
  await move('.open');
  await click('.search input');
  await move(null);
  await waitLeave();
  assert.ok(await read('!$("nav").hidden && this.activeElement === $(".search input")'));
  for (let i=0;i<4;i++) await key('Tab',8);
  assert.ok(await read('this.activeElement === $(".resize")'));
  await key('ArrowRight');
  assert.equal(await panelWidth(),284);
  await key('ArrowLeft');
  assert.equal(await panelWidth(),292);
  await key('ArrowLeft');
  await key('Enter');
  assert.equal(await panelWidth(),292);
  await key('Escape');
  assert.ok(await panelHidden());
  await evaluate('composer.remove()');
  console.log('PASS 目录悬停即开且不抢输入焦点，箭头不触发，移入和返回面板可跳转，移出收起，固定或搜索时保持展开');

  await evaluate("document.title = 'ChatGPT'");
  await move('.open');
  assert.equal(await read('$("strong").textContent'), '对话目录');
  await evaluate("document.title = '新话题 - ChatGPT'");
  await settle();
  assert.equal(await read('$("strong").textContent'), '新话题');
  await evaluate(`
    const nav = document.createElement('nav');
    nav.hidden = true;
    const currentChat = document.createElement('a');
    currentChat.setAttribute('href',location.pathname);
    currentChat.textContent = '按版本对比网页加载耗时';
    const otherChat = document.createElement('a');
    otherChat.href = '/c/unrelated';
    otherChat.textContent = 'Other topic';
    nav.append(otherChat,currentChat);
    document.body.append(nav);
  `);
  await settle();
  assert.equal(await read('$("strong").textContent'), '按版本对比网页加载耗时');
  const longTitle = '对比网页加载时间，检查缓存是否生效和分析首屏耗时的完整记录';
  await evaluate('currentChat.firstChild.data = ' + JSON.stringify(longTitle));
  await settle();
  assert.equal(await read('$("strong").title'),longTitle);
  assert.equal(await read('$("nav").getAttribute("aria-label")'),longTitle);
  assert.ok(await read('$("strong").scrollWidth > $("strong").clientWidth && $(".close").getBoundingClientRect().right <= $("nav").getBoundingClientRect().right'));
  await evaluate("nav.remove()");
  await settle();
  assert.equal(await read('$("strong").textContent'),'新话题');
  await key('Escape');
  assert.ok(await panelHidden());
  await evaluate("document.title = '网页加载耗时分析'");
  await move(null);
  console.log('PASS 仅显示当前话题标题，支持异步生成、重命名、长标题省略和悬停查看全文');
  await click('.next');
  assert.equal(await progress(), '2/8');
  await click('.prev');
  assert.equal(await progress(), '1/8');
  await click('.next');
  await click('.next');
  await preview('-dock');
  await click('.open');
  assert.equal(await panelHidden(), false);
  assert.equal(await read('rows.length'),8);
  assert.ok(await read('getComputedStyle(rows[0]).fontFamily === getComputedStyle(document.body).fontFamily && getComputedStyle(rows[0]).fontSize === "13px"'));
  assert.equal(await read('rows[1].textContent'),'02如何记录一组可比较的加载时间？');
  assert.equal(await active(),'03平均值和中位数，该看哪个？');
  await preview('');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});
  await settle();
  await preview('-dark');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await click('.item:nth-child(4)');
  assert.equal(await panelHidden(), true);
  assert.equal(await progress(), '4/8');
  const promptTop = () => evaluate('document.querySelector("[data-chatgpt-user-message]").getBoundingClientRect().top');
  assert.ok(Math.abs(await promptTop() - 148) < 2);
  assert.equal(await evaluate('document.querySelector("main").innerHTML'), original);
  console.log('PASS 对话目录识别新旧提问并去重，排除朗读标题、按钮和回答，前后跳转和点击定位避开顶部标题栏');

  await click('.open');
  const searchTop = await read('$(".search input").getBoundingClientRect().top');
  await send('Input.insertText',{text:'不存在'});
  assert.ok(await read('!$(".empty").hidden && !rows.length'));
  assert.equal(await read('$(".search input").getBoundingClientRect().top'),searchTop);
  assert.equal(await read('$(".clear").getAttribute("aria-label")'),'清空搜索');
  await click('.clear');
  assert.ok(await read('$(".clear").hidden && this.activeElement === $(".search input") && rows.length === 8 && !$("nav").hidden'));
  await send('Input.insertText',{text:'数据'});
  assert.equal(await read('rows.length'),1);
  await key('Escape');
  assert.ok(await panelHidden());
  assert.ok(await read('this.activeElement === $(".open")'));
  await click('.open');
  await send('Input.insertText',{text:'pYThOn'});
  assert.equal(await read('rows.map(b=>b.textContent).join("")'),'04用 Python 算一下这两个指标');
  assert.equal(await read('$("mark").textContent'),'Python');
  await preview('-search');
  await key('Enter');
  assert.ok(await panelHidden());
  assert.equal(await progress(), '4/8');
  await click('.open');
  await send('Input.insertText',{text:'缓存'});
  await key('ArrowDown');
  assert.ok(await read('this.activeElement === rows[0]'));
  await key('Enter');
  assert.equal(await progress(), '6/8');
  console.log('PASS 搜索、清空并继续输入、无结果提示、原始编号、方向键、Enter 和 Escape 焦点恢复');

  // 模拟在捕获阶段将输入转到聊天框的页面。用真实按键和输入法事件覆盖 Input.insertText 跳过的路径。
  await click('.open');
  await click('.pin');
  await click('.search input');
  await evaluate(`
    const shortcutTest = new AbortController();
    const searchHost = document.querySelector('[data-refined-chatgpt-outline]');
    const leaked = [];
    composer.style.cssText='position:fixed;left:20px;top:4px;z-index:2';
    document.body.append(composer);
    for (const type of ['keydown','keypress','keyup','beforeinput','input','compositionstart','compositionend']) {
      for (const target of [window,document]) target.addEventListener(type, e => {
        if (e.target !== searchHost) return;
        leaked.push(type);
        composer.focus();
      },{capture:true,signal:shortcutTest.signal});
    }
  `);
  // 封闭的 Shadow DOM 对外只暴露宿主，快捷键扩展需能识别它正在编辑。
  assert.ok(await evaluate('document.activeElement === searchHost && searchHost.isContentEditable'));
  const typeLetter = async letter => {
    for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{
      type,key:letter,code:'Key'+letter.toUpperCase(),windowsVirtualKeyCode:letter.toUpperCase().charCodeAt(0),
      text:type === 'keyDown' ? letter : ''
    });
  };
  for (const letter of 'fjkg') await typeLetter(letter);
  assert.ok(await read('this.activeElement === $(".search input") && $(".search input").value === "fjkg"'));
  await click('.clear');
  await send('Input.imeSetComposition',{text:'zongjie',selectionStart:7,selectionEnd:7});
  await key('ArrowDown');
  await key('Enter');
  assert.ok(await read('this.activeElement === $(".search input") && !$("nav").hidden'));
  await send('Input.insertText',{text:'总结'});
  await settle();
  assert.ok(await read('this.activeElement === $(".search input") && $(".search input").value === "总结"'));
  assert.deepEqual(await evaluate('[leaked,composer.value]'),[[],'']);
  await evaluate('shortcutTest.abort()');
  for (const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent',{type,x:45,y:15,button:'left',clickCount:1});
  }
  await typeLetter('f');
  assert.ok(await evaluate('document.activeElement === composer && composer.value === "f" && !searchHost.isContentEditable'));
  assert.ok(await read('!$("nav").hidden && $(".search input").value === "总结"'));
  await evaluate('composer.remove()');
  await click('.close');
  console.log('PASS 固定目录时快捷键与中文输入法不串到聊天框，主动点回聊天框后恢复正常输入');


  await click('.open');
  await click('.pin');
  await click('.latest');
  assert.equal(await panelHidden(), false);
  assert.equal(await progress(), '8/8');
  assert.ok(await evaluate('((m)=>m.scrollHeight-m.scrollTop-m.clientHeight<2)(document.querySelector("main"))'));
  await click('.item:nth-child(7)');
  assert.equal(await progress(), '7/8');
  await click('.first');
  assert.equal(await progress(), '1/8');
  await evaluate('document.querySelector("main").scrollTop = 1100');
  await settle();
  assert.match(await progress(),/^[34]\/8$/);
  await language('en-GB');
  assert.ok(await read('$(".pin").title === "Unpin outline" && $("strong").textContent === "网页加载耗时分析"'));
  assert.equal(await read('rows[1].textContent'),'02如何记录一组可比较的加载时间？');
  await checkFooter(false);
  assert.deepEqual(await read('[...this.querySelectorAll("footer button")].map(b => b.getAttribute("aria-label"))'),
    ['First prompt','Scan chat','Jump to bottom']);
  for (const width of [168,292,324,360,420,640]) {
    await dragEdge(await panelWidth()-width);
    assert.equal(await panelWidth(),width);
    await checkFooter(width >= 360);
  }
  await click('.resize',2);
  await checkFooter(false);
  console.log('PASS 中英文底栏在 168 至 640 像素下保留三个图标，空间不足时仅显示圆形图标，操作名及悬停提示完整');
  console.log('PASS 固定目录、首尾跳转、末屏多条提问、滚动同步、中英文切换时保留提问原文');

  await evaluate(`
    const slot = document.querySelector('[data-turn-key]');
    const content = slot.firstElementChild;
    slot.style.height = slot.offsetHeight + 'px';
    content.remove();
  `);
  await settle();
  assert.equal(await read('rows[1].textContent'),'02如何记录一组可比较的加载时间？');
  await evaluate("slot.dataset.turnKey = 'other'");
  await settle();
  assert.equal(await read('rows[1].textContent'),'02Jump to unloaded turn');
  await evaluate("slot.append(content)");
  await settle();
  assert.equal(await read('rows[1].textContent'),'02如何记录一组可比较的加载时间？');
  console.log('PASS 已读提问虚拟卸载后保留标题，复用为其他轮次立即失效，重新挂载后恢复');

  await evaluate(`
    const thread = document.querySelector('main');
    const pending = document.createElement('article');
    pending.dataset.virtualizedTurn = '';
    pending.style.height = '310px';
    thread.append(pending);
  `);
  await settle();
  assert.equal(await read('rows.at(-1).textContent'), '09Jump to unloaded turn');
  await evaluate(`
    const question = document.createElement('div');
    question.className = 'group/user-message';
    question.textContent = 'New message';
    pending.append(question);
  `);
  await settle();
  assert.equal(await read('rows.at(-1).textContent'), '09New message');
  await evaluate("question.firstChild.data = 'Edited message'");
  await settle();
  assert.equal(await read('rows.at(-1).textContent'), '09Edited message');
  await evaluate(`
    for (let i=0; i<50; i++) {
      const more = pending.cloneNode(true);
      more.firstChild.textContent = 'Prompt ' + i;
      thread.append(more);
    }
  `);
  await settle();
  await click('.latest');
  assert.equal(await progress(),'59/59');
  assert.equal(await read('rows.filter(b=>b.tabIndex===0).length'), 1);
  assert.ok(await read('$(".list").scrollTop > 0 && $(".item:last-child").getBoundingClientRect().bottom <= $(".list").getBoundingClientRect().bottom+1'));
  await click('.close');
  await resize(375, 740);
  await click('.open');
  assert.equal(await read('rows.length'),59,'窗口缩窄后不应重复累计无标识提问');
  assert.ok(await read('$("nav").getBoundingClientRect().left > 0 && $("nav").getBoundingClientRect().right <= innerWidth'));
  assert.ok(await footerFits(),'窄屏英文操作按钮被裁切或换行');
  await preview('-narrow');
  await resize(320,640);
  assert.ok(await footerFits(),'320px 英文操作按钮被裁切或换行');
  await resize(740,375);
  assert.equal(await read('rows.length'),59,'横屏重排后总数应保持不变');
  assert.ok(await read('$("nav").getBoundingClientRect().top >= 0 && $("nav").getBoundingClientRect().bottom <= innerHeight'));
  await click('.first');
  assert.ok(await panelHidden());
  console.log('PASS 占位轮次加载、编辑、59 轮目录跟随高亮、窄屏和横屏');

  await evaluate("thread.replaceChildren()");
  await settle();
  assert.equal(await evaluate('document.querySelectorAll("[data-refined-chatgpt-outline]").length'), 0);
  await evaluate(`
    thread.style.cssText = 'height:auto;overflow:visible';
    thread.append(pending.cloneNode(true),pending.cloneNode(true),pending.cloneNode(true));
    thread.firstChild.firstChild.textContent='New chat';
  `);
  await settle();
  assert.equal(await progress(), '1/3');
  await click('.open');
  assert.equal(await read('rows[0].textContent'),'01New chat');
  await click('.item:nth-child(2)');
  assert.ok(await evaluate('window.scrollY > 200'));
  assert.equal(await progress(), '2/3');
  assert.equal(await evaluate('document.querySelectorAll("[data-refined-chatgpt-outline]").length'), 1);
  await evaluate('getSelection().selectAllChildren(thread.firstChild.firstChild)');
  await click('.open');
  await click('.item:nth-child(1)');
  assert.equal(await evaluate('getSelection().toString()'), 'New chat');
  console.log('PASS 聊天清空后移除目录，新对话无旧提问或重复入口，整页滚动跳转');

  // 跨位数时只缩放计数，入口、图标和邻近按钮的点击位置保持不动。
  await resize(1380,820);
  let baseline, lastSize = Infinity;
  for (const total of [9,10,100,1000]) {
    await evaluate(`
      while (thread.childElementCount < ${total}) {
        const turn = pending.cloneNode(true);
        turn.firstChild.textContent = 'Prompt ' + thread.childElementCount;
        thread.append(turn);
      }
      window.scrollTo(0,document.scrollingElement.scrollHeight);
    `);
    await settle();
    assert.equal(await progress(), total+'/'+total);
    const boxes = await read(`['.prev','.open','.open svg','.next'].map(s=>$(s).getBoundingClientRect().toJSON())`);
    baseline ??= boxes;
    assert.deepEqual(boxes,baseline);
    assert.equal(boxes[1].width,boxes[0].width);
    const digits = await read('$(".progress").getBoundingClientRect().toJSON()');
    assert.ok(digits.left > boxes[1].left && digits.right < boxes[1].right);
    const size = await read('parseFloat(getComputedStyle($(".progress")).fontSize)');
    assert.ok(size > 0 && size < lastSize);
    lastSize = size;
  }
  console.log('PASS 目录计数从 9/9 增至 1000/1000 时字号自动缩小，入口和上下箭头等宽且位置不变');

  // 模拟长对话：页面始终只挂载相邻的四轮，滚动后连同节点一起替换。
  await evaluate('thread.replaceChildren()');
  await settle();
  await language('zh-CN');
  await evaluate(`
    thread.style.cssText = 'height:760px;overflow-y:auto;overflow-anchor:none';
    const strip = document.createElement('div');
    strip.style.cssText = 'height:6400px;position:relative';
    thread.append(strip);
    const prompts = Array.from({length:16}, (_,i)=>i === 6 || i === 13 ? '继续' : '问题 ' + (i+1));
    function showFour() {
      const start = Math.min(12, Math.max(0, Math.floor(thread.scrollTop/400)-1));
      strip.replaceChildren(...prompts.slice(start, start+4).map((text,i) => {
        const turn = document.createElement('div');
        turn.dataset.virtualizedTurn = '';
        turn.dataset.turnKey = 'key-' + (i+start);
        turn.style.cssText = 'position:absolute;height:400px;width:100%;top:' + (400*(i+start)) + 'px';
        const user = document.createElement('div');
        user.className = 'group/user-message';
        user.textContent = text;
        turn.append(user);
        return turn;
      }));
    }
    thread.scrollTop = thread.scrollHeight;
    thread.addEventListener('scroll',showFour);
    showFour();
  `);
  const scrollTo = async top => {
    await evaluate('thread.scrollTop = ' + top);
    await settle();
    await settle();
    assert.equal(await evaluate('strip.childElementCount'),4);
  };
  await settle();
  await click('.open');
  await click('.pin');
  const titles = () => read('rows.map(b=>b.title)');
  assert.deepEqual(await titles(),await evaluate('prompts.slice(12)'));
  await scrollTo(4000);
  assert.deepEqual(await titles(),await evaluate('prompts.slice(9)'), '向上滚动后应从 4 轮累计到 7 轮');
  await scrollTo(5600);
  assert.deepEqual(await titles(),await evaluate('prompts.slice(9)'));
  await scrollTo(0);
  assert.deepEqual(await titles(),await evaluate('prompts.slice(0,4).concat(prompts.slice(9))'));
  await scrollTo(2400);
  await scrollTo(1600);
  assert.deepEqual(await titles(),await evaluate('prompts'));
  console.log('PASS 只挂载四轮时，上下往返和跨屏跳跃后累计 4 → 7 → 7 → 11 → 16，重复提问按轮次区分');

  const waitUntil = async (condition, message) => {
    for (let i=0; i<65; i++) {
      if (await condition()) return;
      await new Promise(resolve => setTimeout(resolve,50));
    }
    assert.fail(message);
  };
  await click('.settings');
  assert.ok(await read('$(".jump-fast").getAttribute("aria-pressed")==="true" && $(".jump-hint").textContent.includes("减少动态效果")'));
  await click('.jump-smooth');
  await click('.first');
  assert.equal(await evaluate('thread.scrollTop'),0,'减少动态效果时应立即到达');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await settle();
  await click('.settings');
  assert.ok(await read('$(".jump-smooth").getAttribute("aria-pressed")==="true"'));
  await key('Escape');
  assert.ok(await read('$(".settings-menu").hidden && !$("nav").hidden'));
  // 每次滚动都会重建四个槽位。记录实际位置，检查跨屏时的缓入缓出和近、远距离时长。
  await evaluate(`
    const samples = [];
    const sample = () => samples.push([performance.now(),thread.scrollTop]);
    thread.addEventListener('scroll',sample);
  `);
  const travel = async (selector,end) => {
    await evaluate('samples.length=0; sample()');
    await click(selector);
    await waitUntil(() => evaluate('thread.scrollTop === ' + end), '平滑跳转未到达目标');
    await settle();
    const points = await evaluate('samples.slice()');
    assert.ok(points.length > 4);
    const duration = points.at(-1)[0] - points[0][0];
    const at = fraction => {
      const time = points[0][0] + fraction * duration;
      const i = points.findIndex(([t]) => t >= time);
      const [t0,y0] = points[i-1], [t1,y1] = points[i];
      return (y0 + (y1-y0)*(time-t0)/(t1-t0) - points[0][1]) / (end-points[0][1]);
    };
    assert.ok(at(.25) < .2 && at(.75) > .8, '跳转应从慢到快再变慢');
    return duration;
  };
  const far = await travel('.latest',5640);
  const near = await travel('.item:nth-child(14)',5112);
  assert.ok(far > near);
  await click('.first');
  await waitUntil(() => evaluate('thread.scrollTop < 4900'), '长距离跳转未开始');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:250,y:300,deltaX:0,deltaY:100});
  await settle();
  await scrollTo(1600);
  await new Promise(resolve => setTimeout(resolve,750));
  assert.equal(await evaluate('thread.scrollTop'),1600,'手动滚动中断后不应继续动画');
  await evaluate("thread.removeEventListener('scroll',sample)");
  await click('.settings');
  await click('.jump-fast');
  console.log('PASS 平滑跳转缓入缓出、虚拟列表定位、减少动态效果和手动中断，近距 ' + Math.round(near) + 'ms，远距 ' + Math.round(far) + 'ms');
  await evaluate('strip.replaceChildren()');
  await settle();
  assert.deepEqual(await titles(),await evaluate('prompts'));
  await evaluate('showFour()');
  await settle();
  await click('.search input');
  await send('Input.insertText',{text:'问题 12'});
  assert.deepEqual(await titles(), ['问题 12']);
  await click('.item:nth-child(12)');
  await waitUntil(async () => await progress() === '12/16', '未定位到已卸载的第 12 轮');
  await settle();
  assert.ok(await evaluate('Math.abs(strip.querySelector(\'[data-turn-key="key-11"]\').getBoundingClientRect().top - 148) <= 1'));
  assert.deepEqual(await titles(),['问题 12']);
  await click('.first');
  await waitUntil(async () => await progress() === '1/16', '无法回到已卸载的首轮');
  await click('.latest');
  await waitUntil(async () => await progress() === '16/16', '无法从首轮返回末尾');
  await click('.close');
  await click('.open');
  await evaluate("prompts[15]='改写原提问';showFour()");
  await settle();
  assert.deepEqual(await titles(),await evaluate('prompts'));
  console.log('PASS 窗口暂时清空仍可搜索，点击后按记忆位置重载并定位，支持首尾往返和同一轮编辑');

  await evaluate('thread.removeEventListener("scroll",showFour); thread.replaceChildren()');
  await settle();
  await evaluate(`
    thread.append(strip);
    thread.scrollTop = 3610;
    thread.addEventListener('scroll',showFour);
    showFour();
  `);
  await settle();
  await click('.open');
  assert.equal((await titles()).length,4);
  const scanIcon = () => read('$(".scan path").getAttribute("d")');
  const idleIcon = await scanIcon();
  await click('.scan');
  assert.equal(await read('$(".scan").textContent'),'停止');
  assert.notEqual(await scanIcon(),idleIcon);
  assert.ok(await footerFits());
  await waitUntil(async () => await read('$(".scan").textContent') === '补全目录', '补全目录未结束');
  assert.equal(await scanIcon(),idleIcon);
  assert.ok(await footerFits());
  await settle();
  assert.equal(await evaluate('thread.scrollTop'),3610);
  assert.deepEqual(await titles(),await evaluate('prompts'));
  await click('.scan');
  await click('.scan');
  await waitLeave();
  assert.equal(await evaluate('thread.scrollTop'),3610);
  assert.deepEqual(await titles(),await evaluate('prompts'));
  console.log('PASS 按需补全目录从 4 轮收集到全部 16 轮，完成或手动停止后恢复原阅读位置');
  await click('.scan');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:300,y:280,deltaY:-320,deltaX:0});
  await waitLeave();
  assert.equal(await read('$(".scan").textContent'),'补全目录');
  const manual = await evaluate('thread.scrollTop');
  await waitLeave();
  assert.equal(await evaluate('thread.scrollTop'),manual,'用户接手滚动后不能再被自动拉回');
  assert.notEqual(manual,3610);

  await evaluate('thread.removeEventListener("scroll",showFour); thread.replaceChildren()');
  await settle();
  await evaluate(`
    function anonymous() {
      showFour();
      for (const node of strip.children) node.removeAttribute('data-turn-key');
    }
    thread.append(strip);
    thread.addEventListener('scroll',anonymous);
    thread.scrollTop=5640;
    anonymous();
  `);
  await settle();
  await click('.open');
  for (const top of [4000,2800,1600,800,0,800,2800,4000,5640]) await scrollTo(top);
  assert.deepEqual(await titles(),await evaluate('prompts'));
  console.log('PASS 手动滚动停止补全，无稳定编号的四轮窗口往返后保持完整顺序与同文提问');

  await evaluate('thread.removeEventListener("scroll",anonymous); thread.replaceChildren()');
  await settle();
  await evaluate(`
    function recycle() {
      const start = Math.min(12, Math.max(0, Math.floor(thread.scrollTop/400)-1));
      Array.from(strip.children).forEach((turn,i) => {
        turn.dataset.turnKey = 'slot-' + i;
        turn.style.top = (400 * (start+i)) + 'px';
        turn.firstChild.textContent = prompts[start+i];
      });
    }
    thread.append(strip);
    thread.addEventListener('scroll',recycle);
    thread.scrollTop=5640;
    recycle();
  `);
  await settle();
  await click('.open');
  for (const top of [4000,2800,1600,800,0,800,2800,4000,5640]) await scrollTo(top);
  assert.deepEqual(await titles(),await evaluate('prompts'));
  console.log('PASS 页面复用四个节点和四个固定槽位键时，16 条提问仍按顺序累计');
}

export async function outlineControls(send, settle, host = '[data-refined-chatgpt-outline]') {
  // 通过 CDP 读取关闭的 Shadow DOM，所有操作用浏览器输入事件完成。
  const {root} = await send('DOM.getDocument');
  const {nodeId} = await send('DOM.querySelector', {nodeId:root.nodeId, selector:host});
  assert.ok(nodeId, '目录入口未挂载');
  const {node} = await send('DOM.describeNode', {nodeId, pierce:true});
  const {object} = await send('DOM.resolveNode', {backendNodeId:node.shadowRoots[0].backendNodeId});
  async function read(expr) {
    const result = await send('Runtime.callFunctionOn', {objectId:object.objectId, returnByValue:true,
      functionDeclaration:'function(){const $=s=>this.querySelector(s), rows=[...this.querySelectorAll(".item:not([hidden])")];return '+expr+'}'});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  const position = async selector => {
    const pos = await read(`(() => {
      const el = $(` + JSON.stringify(selector) + `);
      const r = el?.getBoundingClientRect();
      if (!r?.width || !r.height || el.disabled) return null;
      return {x:r.left+r.width/2,y:r.top+r.height/2};
    })()`);
    assert.ok(pos, selector + ' 不可用');
    return pos;
  };
  const move = async selector => {
    const pos = selector ? await position(selector) : {x:80,y:100};
    await send('Input.dispatchMouseEvent', {type:'mouseMoved',...pos});
    await settle();
  };
  const click = async (selector,clickCount=1) => {
    const pos = await position(selector);
    for (const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type,...pos,button:'left',clickCount});
    }
    await settle();
  };
  const dragEdge = async (dx, beforeRelease) => {
    const {x,y} = await position('.resize');
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dx,y,button:'left',buttons:1});
    await settle();
    if (beforeRelease) await beforeRelease();
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dx,y,button:'left',clickCount:1});
    await settle();
  };
  return {read,position,move,click,dragEdge};
}
