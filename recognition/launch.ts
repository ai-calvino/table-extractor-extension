// Use the popup language without adding another preference or event bus.
const root = document.documentElement;
if (!location.hash.startsWith('#collect-')) {
  const row = document.createElement('div');
  row.className = 'flex';
  row.style.marginTop = '7px';
  const open = document.createElement('button');
  const capture = document.createElement('button');
  const hint = document.createElement('span');
  hint.className = 'muted grow ellipsis';
  hint.style.fontSize = '11px';
  hint.setAttribute('role', 'status');
  open.id = 'open-document';
  capture.id = 'open-screen';
  row.append(open, capture, hint);
  document.querySelector('header')!.append(row);
  function translate() {
    const zh = root.lang.startsWith('zh');
    open.textContent = zh ? '图片 / PDF' : 'Image / PDF';
    capture.textContent = zh ? '框选网页' : 'Select area';
    capture.title = zh ? '截取当前可见区域，在新标签页中框选' : 'Capture the visible page and select an area in a new tab';
    hint.textContent = zh ? '本机识别' : 'Offline OCR';
  }
  new MutationObserver(translate).observe(root, { attributes: true, attributeFilter: ['lang'] });
  translate();
  async function launch(screen: boolean) {
    open.disabled = capture.disabled = true;
    try {
      let url = chrome.runtime.getURL('recognition/studio.html');
      if (screen) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !/^https?:\/\//i.test(tab.url ?? '')) throw Error();
        // Let the new tab take the snapshot while the source is still active.
        // Only the tab identifiers travel in the fragment, never any page data.
        url += `#capture/${tab.windowId}/${tab.id}`;
      }
      await chrome.tabs.create({ url, active: !screen });
      window.close();
    } catch {
      hint.textContent = root.lang.startsWith('zh') ? '请打开普通网页' : 'Open a website';
      open.disabled = capture.disabled = false;
    }
  }
  open.onclick = () => void launch(false);
  capture.onclick = () => void launch(true);
}
