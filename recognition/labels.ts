import { language } from '../src/i18n.ts';

const messages = {
  paddle: ['表格增强', 'Table OCR'],
  quick: ['快速识别', 'Quick OCR'],
  structure: ['还原表格结构', 'Restore layout'],
  structureTip: ['根据表格模型识别空格、跨行、跨列。手动分列优先。', 'Use SLANet to recover blank cells and spans. Manual dividers take priority.'],
  recovered: ['已识别表格结构', 'Table structure detected'],
  fallback: ['结构不确定，已按文字位置分列。请对照原图。', 'Layout uncertain. Columns use text positions. Check against the original.'],
  byCuts: ['已按手动分隔线还原。', 'Used your column dividers.'],
  modelError: ['本机增强识别未完成。请缩小选区或选择快速识别。', 'Table OCR could not finish. Select a smaller area or choose Quick OCR.'],
  mergeCount: ['合并区域 {0}', 'Merged ranges {0}'],
  separate: ['取消合并', 'Unmerge'],
  unmerged: ['已取消合并。可点击「撤销」恢复。', 'Cells unmerged. Use Undo to restore the previous layout.'],
  mergeNote: ['Excel 保留合并区域。插入或删除行列、粘贴多格数据会取消合并，可撤销。', 'Excel keeps merged cells. Changing rows or columns or pasting a block unmerges them. You can undo this.'],
  sampleSpans: ['合并表头示例', 'Try a merged header'],
  studio: ['离线识别', 'Offline capture'],
  local: ['仅在本机处理', 'Processed on this device'],
  localHint: ['本机识别免费，无需登录。图片不会上传。', 'Free offline OCR. No sign-in or image upload.'],
  readingLocal: ['正在本机识别', 'Reading on this device'],
  loadModel: ['正在加载本机模型…', 'Loading the local model…'],
  restoring: ['正在还原表格结构… {0}%', 'Restoring table layout… {0}%'],
  nextCheck: ['核对下一处 · {0}', 'Review next · {0}'],
  checked: ['确认无误', 'Mark correct'],
  allChecked: ['已核对所有标记的单元格。', 'All flagged cells reviewed.'],
  pick: ['打开文件', 'Open file'],
  start: ['从图片或 PDF 提取表格', 'Extract a table from an image or PDF'],
  drop: ['拖放文件到这里，或直接粘贴截图', 'Drop a file here or paste a screenshot'],
  limits: ['PNG、JPG、WebP 或 PDF，最大 20 MB', 'PNG, JPG, WebP or PDF up to 20 MB'],
  example: ['试用示例图片', 'Try a sample image'],
  permission: ['网页框选请在目标页面点击插件里的「框选网页」。', 'To capture a website, click Select area in the extension on that page.'],
  screen: ['网页截图', 'Page capture'],
  clipboard: ['剪贴板图片', 'Pasted image'],
  file: ['源文件', 'Source file'],
  area: ['框选', 'Select'],
  areaHint: ['自动定位表格。也可拖动框选，或重置选区识别整页。', 'Tables are detected automatically. Drag to select an area or reset to read the whole page.'],
  region: ['识别范围', 'Area to read'],
  regionNumber: ['表格 {0} / {1}', 'Table {0} of {1}'],
  entire: ['整页', 'Whole page'],
  customArea: ['手动框选', 'Custom area'],
  noTable: ['未找到表格。请拖动框选，或重置选区识别整页。', 'No table found. Drag to select it or reset the area to read the whole page.'],
  separators: ['手动分列', 'Set columns'],
  splitHint: ['在两列之间点击添加分隔线，再次点击移除。没有分隔线时自动分列。', 'Click between columns to draw a divider. Click it again to remove it. Leave empty for automatic columns.'],
  clear: ['重置选区', 'Reset area'],
  zoom: ['放大原图', 'Zoom in'],
  fit: ['适合宽度', 'Fit width'],
  pageNum: ['PDF 页码', 'PDF page'],
  method: ['识别方式', 'Method'],
  text: ['网页文字', 'Page text'],
  native: ['PDF 文字', 'PDF text'],
  cards: ['商品列表', 'Products'],
  cardsHint: ['框住同一列表内至少两张商品卡片，需包含名称和价格。', 'Select at least two cards in the same list, each with a product name and price.'],
  ocr: ['图片识别', 'Image OCR'],
  ocrLang: ['图片语言', 'Image language'],
  bilingual: ['中英文', 'Chinese + English'],
  english: ['仅英文', 'English only'],
  run: ['提取表格', 'Extract table'],
  append: ['追加到末尾', 'Append rows'],
  appendHint: ['仅追加列数相同的结果，自动跳过相同表头。', 'Append only matching column counts. Repeated headers are skipped.'],
  result: ['校对与导出', 'Review and export'],
  ready: ['在左侧选择表格区域，然后点击「提取表格」。', 'Select a table in the preview and click Extract table.'],
  help: ['点击单元格编辑，可对照当前页上的原文。用 Tab 换列、回车换行。', 'Click a cell to check the original on this page. Tab moves across and Enter moves down.'],
  edit: ['在此校对识别结果', 'Review extracted cells here'],
  undo: ['撤销', 'Undo'],
  redo: ['重做', 'Redo'],
  addRow: ['加行', 'Add row'],
  addCol: ['加列', 'Add column'],
  deleteRow: ['删行', 'Delete row'],
  deleteCol: ['删列', 'Delete column'],
  replace: ['查找替换', 'Find & replace'],
  find: ['查找', 'Find'],
  replacement: ['替换为', 'Replace with'],
  change: ['全部替换', 'Replace all'],
  noMatch: ['没有找到匹配的文字。', 'No matching text found.'],
  cell: ['单元格 {0}', 'Cell {0}'],
  formats: ['导出格式', 'Export format'],
  loading: ['正在读取…', 'Reading…'],
  running: ['本机识别中… {0}%', 'Recognizing locally… {0}%'],
  review: ['请核对列位置、数字和编号，尤其是前导零。', 'Check column alignment, amounts and leading zeros.'],
  warning: ['请对照原图检查带虚线的单元格，共 {0} 处。', 'Check the underlined cells against the original ({0}).'],
  uncertain: ['识别结果需要核实', 'Check this reading against the original'],
  badFile: ['无法打开文件。请选择未加密的 PDF、PNG、JPG 或 WebP。', 'Could not open this file. Choose an unencrypted PDF, PNG, JPG or WebP.'],
  tooLarge: ['文件最大 20 MB，图片最多 1200 万像素，单边不超过 8192 像素。', 'Use a file under 20 MB and an image up to 12 MP with each side at most 8,192 px.'],
  captureFailed: ['无法截取此页面。请在普通网页重试或粘贴截图。', 'Could not capture this page. Try a regular website or paste a screenshot.'],
  changed: ['原网页已变化或无法读取。请重新框选，或使用本页的图片识别。', 'The original page changed or is unavailable. Capture it again or use Image OCR.'],
  noCards: ['选区内没有找到同一列表中的多个商品。请扩大选区或改用网页文字。', 'No matching set of products found. Widen the selection or use Page text.'],
  noText: ['选区内没有可提取的文字。请调整选区或使用图片识别。', 'No readable text in this area. Adjust the selection or use Image OCR.'],
  noOCR: ['未识别到文字。请放大原始图片，框住清晰的表格区域。', 'No text recognized. Try a larger, sharper image with a tighter selection.'],
  ocrFailed: ['识别未完成。请缩小选区，检查插件是否已完整解压。', 'Recognition failed. Check the unpacked extension or try a smaller selection.'],
  overflow: ['选区过大。请缩小范围，每次最多处理 60 列、6000 个单元格。', 'Use a smaller area. The limit is 60 columns and 6,000 cells.'],
  mismatch: ['列数不同，未追加。请调整分隔线。', 'Column counts differ. Adjust the dividers before appending.'],
  discard: ['打开新文件会清除现有结果，是否继续？', 'Opening a new file clears the current results. Continue?'],
  done: ['已生成下载文件。', 'File prepared for download.'],
  stopped: ['已停止识别，原有结果已保留。', 'Recognition stopped. Existing results are unchanged.'],
  product: ['商品名称', 'Product'],
  price: ['价格', 'Price'],
  url: ['商品链接', 'Product URL'],
  image: ['图片地址', 'Image URL'],
  sample: ['示例订单', 'Sample orders']
} as const;
export type Key = keyof typeof messages;

export function label(key: Key, ...values: (string | number)[]) {
  return messages[key][language() === 'zh' ? 0 : 1].replace(/\{(\d+)\}/g, (_, n) => String(values[+n] ?? ''));
}

export function localize() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-r], [data-tip]')) {
    const { r, tip } = el.dataset;
    if (r && Object.hasOwn(messages, r)) el.textContent = label(r as Key);
    if (tip && Object.hasOwn(messages, tip)) {
      const text = label(tip as Key);
      el.title = text;
      el.setAttribute('aria-label', text);
      if (el instanceof HTMLInputElement && el.type === 'text') el.placeholder = text;
    }
  }
}
