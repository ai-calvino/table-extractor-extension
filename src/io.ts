import { fileBase, formatById, renderTable, toWorkbookArray } from './formats.ts';
import type { FormatId } from './formats.ts';
import type { ExportTable } from './model.ts';

export function downloadBlob(filename: string, blob: Blob) {
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.id = '__tp-download';
  anchor.dataset.tpDownload = '1';
  try {
    document.documentElement.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  }
}

// The HTML selection preserves cells when pasting into Excel. Plain text also
// uses a temporary selection on pages where the clipboard API is unavailable.
function copySelection(holder: HTMLElement) {
  const selection = window.getSelection();
  if (!selection) return false;
  const focused = document.activeElement;
  holder.id = '__tp-copy';
  holder.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  try {
    document.documentElement.append(holder);
    if (holder instanceof HTMLTextAreaElement) {
      holder.focus({ preventScroll: true });
      holder.select();
    } else {
      selection.selectAllChildren(holder);
    }
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    if (selection.containsNode(holder, true)) selection.removeAllRanges();
    holder.remove();
    if (focused instanceof HTMLElement && focused !== document.activeElement) {
      focused.focus({ preventScroll: true });
    }
  }
}

export async function copyTable(id: FormatId, table: ExportTable, index: number): Promise<boolean> {
  if (id === 'xlsx') {
    const holder = document.createElement('div');
    holder.contentEditable = 'true';
    holder.innerHTML = renderTable('html', table, index);
    return copySelection(holder);
  }
  const text = renderTable(id, table, index);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    return copySelection(area);
  }
}

export function workbookBlob(tables: ExportTable[]) {
  const bytes = toWorkbookArray(tables.map((table, index) => ({
    ...table, caption: table.caption || fileBase(table, table.index ?? index)
  })));
  return new Blob([bytes], { type: formatById('xlsx').mime });
}

export function downloadTable(id: FormatId, table: ExportTable, index: number) {
  const format = formatById(id);
  const base = fileBase(table, index);
  const blob = id === 'xlsx'
    ? workbookBlob([{ ...table, caption: table.caption || base }])
    : new Blob([renderTable(id, table, index)], { type: format.mime });
  downloadBlob(base + '.' + format.ext, blob);
}
