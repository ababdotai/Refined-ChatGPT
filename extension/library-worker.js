// Chrome 管理独立的扩展页。重复打开时复用已有标签，不向网页传递摘记数据。
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'open-library') return;
  chrome.runtime.openOptionsPage().then(() => respond(true), () => respond(false));
  return true;
});
