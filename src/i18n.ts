import { byId } from './dom.ts';

const messages = {
  app: ['表格助手', 'Table Extractor'],
  action: ['表格助手：提取页面表格', 'Extract tables from this page'],
  context: ['下载表格为 Excel', 'Download table as Excel'],
  language: ['界面语言', 'Language'],
  auto: ['跟随浏览器', 'Browser default'],
  feedback: ['反馈', 'Feedback'],
  feedbackHint: ['在 GitHub 公开反馈，请勿填写敏感内容', 'Public GitHub issue. Leave out private details.'],
  imageScan: ['识别网页大图', 'Scan large images'],
  imageHint: ['在本机识别最多 3 张已加载的大图。关闭弹窗会停止识别。', 'Read up to 3 loaded images locally. Closing the popup stops OCR.'],
  readingImages: ['正在本机识别图片…', 'Reading images locally…'],
  skippedImages: ['部分图片无法读取，可用「框选网页」', 'Some images skipped. Try Select area.'],
  reviewImage: ['请核对图片识别结果', 'Review OCR before exporting'],
  settings: ['设置', 'Settings'],
  scan: ['重新扫描', 'Rescan'],
  scanning: ['正在扫描…', 'Scanning…'],
  scanFailed: ['扫描失败', 'Scan failed'],
  unavailable: ['无法使用', 'Unavailable'],
  noTab: ['找不到当前标签页。', 'No active tab found.'],
  internal: ['请打开普通网页，浏览器内部页面无法读取。', 'Open a website to scan tables. Browser pages are restricted.'],
  store: ['应用商店页面不允许扩展读取内容。', 'Extensions cannot read store pages.'],
  unsupported: ['此页面类型不受支持。', 'This type of page is unsupported.'],
  blocked: ['浏览器不允许在此页面运行扩展。', 'The browser blocks extensions on this page.'],
  localFile: ['请在扩展管理页开启「允许访问文件网址」。', 'Enable “Allow access to file URLs” in the extension settings.'],
  retry: ['无法读取此页面。请刷新网页后再打开表格助手。', 'Refresh this page and reopen Table Extractor.'],
  page: ['当前页', 'Current page'],
  tables: ['{0} 张表格', '{0} tables'],
  oneTable: ['1 张表格', '1 table'],
  workBook: ['表格', 'tables'],
  table: ['表格 {0}', 'Table {0}'],
  tableBase: ['表格{0}', 'Table {0}'],
  column: ['列{0}', 'Column {0}'],
  nested: ['（嵌套表格）', '(nested table)'],
  python: ['Python 列表', 'Python list'],
  ascii: ['ASCII 表格', 'ASCII table'],
  tsv: ['TSV（Excel）', 'TSV (Excel)'],
  search: ['搜索表名或单元格内容', 'Search titles or cell contents'],
  all: ['全部', 'All'],
  data: ['数据表', 'Data'],
  layout: ['布局表', 'Layout'],
  select: ['选择 {0}', 'Select {0}'],
  selectAll: ['全选当前结果', 'Select all results'],
  selected: ['已选 {0} / {1}', '{0} of {1} selected'],
  export: ['导出 Excel', 'Export Excel'],
  sheets: ['将选中的表格分别存为一个工作表', 'Save each selected table as a separate worksheet'],
  hover: ['悬停图标', 'Hover icon'],
  pause: ['此网站暂停', 'Pause on this site'],
  dirty: ['表格已变化，点击重新扫描', 'Tables changed. Rescan now'],
  empty: ['未发现表格', 'No tables found'],
  emptyHint: ['等网页加载完成后再试试「重新扫描」。', 'Wait for the page to load, then rescan.'],
  noData: ['未发现数据表', 'No data tables found'],
  showLayout: ['查看布局表（{0}）', 'Show layout tables ({0})'],
  noMatches: ['没有匹配的表格', 'No matching tables'],
  clear: ['清除筛选', 'Clear filters'],
  size: ['{0} 行 × {1} 列', '{0} rows × {1} columns'],
  grid: ['网格', 'Grid'],
  frame: ['框架', 'Frame'],
  hidden: ['隐藏', 'Hidden'],
  truncated: ['已截断', 'Truncated'],
  preview: ['预览与选列', 'Preview & select columns'],
  locate: ['在网页中定位', 'Locate on page'],
  columns: ['已选 {0} / {1} 列', '{0} of {1} columns'],
  allColumns: ['全选列', 'Select all columns'],
  firstHeader: ['首行作为表头', 'First row as headers'],
  columnHint: ['勾选要复制或导出的列，至少保留一列。', 'Choose at least one column to copy or export.'],
  apply: ['应用', 'Apply'],
  cancel: ['取消', 'Cancel'],
  prev: ['上一页', 'Previous page'],
  next: ['下一页', 'Next page'],
  format: ['导出格式', 'Export format'],
  copy: ['复制', 'Copy'],
  download: ['下载', 'Download'],
  quick: ['一键复制 {0}', 'Quick copy · {0}'],
  extract: ['提取这个表格', 'Extract this table'],
  copied: ['已复制', 'Copied'],
  copyFailed: ['复制失败，请尝试下载', 'Copy failed. Try downloading instead.'],
  downloading: ['已开始下载', 'Download started'],
  downloadFailed: ['下载失败', 'Download failed'],
  missingExcel: ['Excel 组件未加载', 'Excel component unavailable'],
  formats: ['格式与顺序', 'Formats & order'],
  intro: ['勾选弹窗和悬停菜单中显示的格式，拖动或使用箭头排序。', 'Choose formats for the popup and hover menu. Drag or use the arrows to reorder.'],
  menuPreview: ['悬停菜单预览', 'Hover menu preview'],
  formatCount: ['已启用 {0} / {1}', '{0} of {1} enabled'],
  defaults: ['恢复默认', 'Reset formats'],
  common: ['仅常用格式', 'Essentials only'],
  essentialList: ['Excel、Markdown、TSV、CSV、JSON', 'Excel, Markdown, TSV, CSV, JSON'],
  drag: ['拖动排序', 'Drag to reorder'],
  show: ['显示', 'Show'],
  up: ['上移', 'Move up'],
  down: ['下移', 'Move down'],
  saved: ['已保存', 'Saved'],
  saveFailed: ['设置保存失败，请重试。', 'Could not save settings. Try again.'],
  keepOne: ['至少保留一种格式。', 'Keep at least one format enabled.'],
  local: ['表格仅在本机处理', 'Tables stay on this device'],
  help: ['点击格式名即可复制，右侧箭头可下载文件。', 'Click a format to copy, or use the download arrow to save a file.']
} as const satisfies Record<string, readonly [string, string]>;

export type MessageKey = keyof typeof messages;
export type Language = 'zh' | 'en';
export type LanguagePreference = Language | 'auto';

let preference: LanguagePreference = 'auto';

export function language(): Language {
  if (preference !== 'auto') return preference;
  const locale = globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || 'en';
  return /^zh(?:[-_]|$)/i.test(locale) ? 'zh' : 'en';
}

function isMessageKey(value: string | undefined): value is MessageKey {
  return value !== undefined && Object.hasOwn(messages, value);
}

export function t(key: MessageKey, ...values: (number | string)[]): string {
  if (key === 'size' && language() === 'en') {
    const [rows, cols] = values;
    return rows + (rows === 1 ? ' row × ' : ' rows × ') + cols + (cols === 1 ? ' column' : ' columns');
  }
  return messages[key][language() === 'zh' ? 0 : 1]
    .replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)] ?? ''));
}

export function set(value: unknown): void {
  preference = value === 'zh' || value === 'en' ? value : 'auto';
}

function translatePage(): void {
  document.documentElement.lang = language() === 'zh' ? 'zh-CN' : 'en';
  for (const node of document.querySelectorAll<HTMLElement>('[data-i18n], [data-label]')) {
    const { i18n, label } = node.dataset;
    if (isMessageKey(i18n)) node.textContent = t(i18n);
    if (isMessageKey(label)) {
      node.title = t(label);
      node.setAttribute('aria-label', node.title);
    }
  }
  const select = byId<HTMLSelectElement>('language');
  select.replaceChildren(new Option(t('auto'), 'auto'), new Option('简体中文', 'zh'), new Option('English', 'en'));
  select.value = preference;
}

export function bindLanguage(initial: unknown, render: () => void, onError: (message: string) => void): void {
  const select = byId<HTMLSelectElement>('language');
  function update(value: unknown) {
    set(value);
    translatePage();
    render();
  }
  update(initial);
  select.addEventListener('change', async () => {
    try {
      await chrome.storage.local.set({ language: select.value });
    } catch {
      select.value = preference;
      onError(t('saveFailed'));
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.language) update(changes.language.newValue);
  });
}
