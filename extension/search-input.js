// 页面快捷键也会在 window 捕获阶段处理输入。先注册，只保护正在编辑的搜索框或想法。
(() => {
  'use strict';
  let active;
  globalThis.RefinedChatGPTSearch = (host, input, onKey, onInput) => {
    // 气泡内是原生多行输入框，不将整个气泡变为可编辑区域。
    const markHost = !host.hasAttribute('data-refined-chatgpt-note');
    input.addEventListener('focus', () => {
      // 闭合的 Shadow DOM 对外只露出宿主。让更早运行的快捷键扩展也能识别编辑状态。
      if (markHost) host.setAttribute('contenteditable', 'plaintext-only');
      active = {host, input, onKey, onInput, composing:false};
    });
    input.addEventListener('blur', () => {
      active = null;
      if (markHost) host.removeAttribute('contenteditable');
    });
  };

  function protect(event) {
    if (!active || event.target !== active.host || !active.input.matches(':focus')) return;
    // 保留浏览器的输入、选区和剪贴板默认行为。捕获后事件不再到达输入框，需要直接转交筛选和导航。
    event.stopImmediatePropagation();
    if (event.type === 'compositionstart') active.composing = true;
    if (event.type === 'compositionend') active.composing = false;
    if (event.type === 'input') active.onInput();
    if (event.type === 'keydown' && event.isTrusted && !active.composing) active.onKey(event, active.input);
  }
  for (const type of ['keydown','keypress','keyup','beforeinput','input','textInput',
    'compositionstart','compositionupdate','compositionend','paste','cut','copy']) {
    window.addEventListener(type, protect, true);
  }
})();
