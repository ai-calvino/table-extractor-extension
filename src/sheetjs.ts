// Keep the bundled mini build separate from the popup and the content script.
import SheetJS from 'xlsx/dist/xlsx.mini.min.js';

if (!globalThis.XLSX?.write) globalThis.XLSX = SheetJS;
