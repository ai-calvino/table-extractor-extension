import type { Language } from './i18n.ts';
import type { FormatId } from './formats.ts';

export type Rows = string[][];
export type TableKind = 'html' | 'aria' | 'div' | 'ocr';
export type Coordinate = [row: number, column: number];
export type Span = [row: number, column: number, height: number, width: number];

export interface ExportTable {
  rows: Rows;
  caption?: string;
  headerRowCount?: number;
  columns?: number[];
  merges?: Span[];
  index?: number;
}

export interface TableModel extends ExportTable {
  caption: string;
  rowCount: number;
  colCount: number;
  kind: TableKind;
  layout: boolean;
  headerRowCount: number;
  hidden: boolean;
  inFrame: boolean;
  truncated: boolean;
  nestedCells?: Coordinate[];
}

// Only the content script keeps references to the page DOM.
export interface DetectedTable extends TableModel {
  element: HTMLElement;
}

export interface ScannedTable extends TableModel {
  localId: number;
}

export interface FramedTable extends ScannedTable {
  frameId: number;
  order: number;
}

export interface TablePicker {
  scan(language?: Language): ScannedTable[];
  highlight(localId: number, scroll: boolean): void;
  clearHighlight(): void;
  setOverlay(enabled: boolean): void;
  setHover(enabled: boolean): void;
  runAction(format: FormatId): Promise<void>;
}

export type ExtensionMessage =
  | { type: 'tp-dirty' }
  | { type: 'tp-context-target'; inside: boolean }
  | { type: 'tp-context-action'; action: string | number };

declare global {
  var __scanPageImages: ((tabId: number, signal: AbortSignal, add: (rows: Rows) => void) => Promise<boolean>) | undefined;
  var __tablePicker: TablePicker | undefined;
  var XLSX: typeof import('xlsx') | undefined;
}
