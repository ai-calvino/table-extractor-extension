import * as TableI18n from './i18n.ts';
import type { ExtensionMessage } from './model.ts';

let menusReady = false;
let creatingMenus = false;
let pendingVisible = false;
const targetFrames = new Map<number, Set<number>>();

function applyLanguage(value: unknown) {
  TableI18n.set(value);
  chrome.action.setTitle({ title: TableI18n.t('action') });
  if (menusReady) {
    chrome.contextMenus.update('tp-xlsx', { title: TableI18n.t('context') });
  }
}

chrome.storage.onChanged.addListener(function (changes, area) {
  if (area === 'local' && changes.language) applyLanguage(changes.language.newValue);
});
chrome.storage.local.get({ language: 'auto' }, function (data) {
  applyLanguage(data.language);
});

function setMenuVisible(visible: boolean) {
  pendingVisible = !!visible;
  if (!menusReady) return;
  chrome.contextMenus.update('tp-xlsx', { visible: pendingVisible }, function () {
    void chrome.runtime.lastError;
  });
}

function installMenus() {
  if (creatingMenus) return;
  creatingMenus = true;
  menusReady = false;
  chrome.contextMenus.removeAll(function () {
    chrome.contextMenus.create({
      id: 'tp-xlsx',
      title: TableI18n.t('context'),
      contexts: ['page', 'frame', 'selection', 'link', 'image', 'editable'],
      documentUrlPatterns: ['http://*/*', 'https://*/*', 'file://*/*'],
      visible: false
    });
    menusReady = true;
    creatingMenus = false;
    setMenuVisible(pendingVisible);
  });
}

installMenus();
chrome.runtime.onInstalled.addListener(installMenus);
chrome.runtime.onStartup.addListener(installMenus);

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender) => {
  const tabId = sender.tab?.id;
  if (message?.type !== 'tp-context-target' || tabId == null) return;
  const frameId = sender.frameId ?? 0;
  const frames = targetFrames.get(tabId) ?? new Set<number>();
  if (message.inside) frames.add(frameId);
  else frames.delete(frameId);
  if (frames.size) targetFrames.set(tabId, frames);
  else targetFrames.delete(tabId);
  setMenuVisible(frames.size > 0);
});

chrome.tabs.onRemoved.addListener(tabId => targetFrames.delete(tabId));

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (!tab || tab.id == null) return;
  chrome.tabs.sendMessage(tab.id, {
    type: 'tp-context-action',
    action: info.menuItemId
  } satisfies ExtensionMessage, { frameId: info.frameId }).catch(() => {
    // The tab may have navigated since the menu opened.
  });
});
