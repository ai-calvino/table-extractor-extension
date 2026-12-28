# Table Extractor

[简体中文](README.zh-CN.md) · [Chrome Web Store](https://chromewebstore.google.com/detail/aianfhelnibnmgpdjdimhdjgiiedcgbm) · [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/oedconcholofjfnnfodocpnoeigildjk) · [Website](https://table.calvino.top/en/)

Copy a table from a webpage, choose the columns to keep, or extract tables from an image or PDF. The extension runs in Chrome and Edge 128 or later. Table data, screenshots and documents are processed on your device. No account or API key is required.

## Scan large images and send feedback

**Scan large images** is off by default in the full build. When enabled, the popup shows page tables first, then processes up to three loaded, readable images on the main page locally. Images must be at least 480 × 240 and displayed at 240 × 120 or larger. Hidden images and duplicates are skipped. Use **Select area** when the browser restricts cross-origin image access.

Closing the popup or turning the switch off stops recognition. OCR results start unchecked for review. **Feedback** opens a [public GitHub issue](https://github.com/zcpua/table-extractor-extension/issues/new) without attaching page URLs, images or tables. Remove private information before submitting.

## Try it on this page

Install the extension, refresh this page and hover over the table. Use the icon at the top right to copy a format or the download arrow to save a file. In Excel, check that the two leading zeros in `007` are preserved.

| Product ID | Item | Quantity | Unit price |
| --- | --- | ---: | ---: |
| 007 | Green tea | 12 | 18.50 |
| 018 | Coffee | 8 | 32.00 |
| 036 | Porcelain cup | 20 | 6.00 |

- **Select columns.** Open the extension, expand a preview, select the columns you need and apply the changes.
- **Export a workbook.** Select several tables and choose **Export Excel** to create one worksheet per table.
- **Choose a format.** The menu supports Excel, Markdown, TSV, CSV, JSON, HTML, SQL INSERT, LaTeX, Python lists, pandas, YAML, ASCII tables and R data frames. Reorder or hide formats in settings.
- **Read a screenshot or PDF.** Choose **Image / PDF**, open a file or paste a screenshot. Check the detected area, adjust it if needed and extract the table. Review highlighted cells before exporting.

Web access lets the extension find tables in pages and frames, including tables added after page load. Browser settings and store pages restrict extensions. On virtualized pages, scroll to load rows first. The scanner can only read rows the page makes available.

## Offline recognition

Searchable PDFs use their text layer where possible. The full package includes PP-OCRv6 small and SLANet+ for local recognition. Try [a merged header](recognition/paddle/sample.png) or [a page with multiple tables](recognition/paddle/fixtures/mixed.png). Check IDs, merged cells and totals against the original before using the output.

## Build from source

Use npm with Node.js 24.15 or later in the 24.x series. The two lockfiles pin the extension and document tool dependencies separately. npm downloads SheetJS CE 0.20.3 from cdn.sheetjs.com and checks its integrity against the root lockfile. The model preparation step downloads public files at pinned revisions and verifies their checksums. The installed extension loads its models locally.

```sh
npm ci --ignore-scripts
npm --prefix recognition ci --omit=optional --ignore-scripts
npm run check:release
```

This type-checks and tests the code, prepares the models and verifies both ZIPs. To load an unpacked build, enable developer mode on `chrome://extensions` or `edge://extensions` and select the corresponding folder.

| Browser | Unpacked folder | ZIP |
| --- | --- | --- |
| Chrome | `dist/paddle` | `dist/table-extractor-<version>.zip` |
| Edge | `dist/paddle-edge` | `dist/table-extractor-edge-<version>.zip` |

For faster iteration, `npm test` builds and tests webpage extraction and the user interface. After `npm run models`, use `npm run pack` or `npm run pack:edge` for a full package. Store releases can differ from the current development branch.

## License

This edition is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`). See [NOTICE](NOTICE) for prior copyright notices. Third-party code, fonts and models retain their own terms, including [SheetJS](lib/xlsx.LICENSE), [Noto Sans SC](fonts/OFL-noto-sans-sc.txt), [PDF and OCR components](recognition/NOTICE.txt) and [Paddle models and runtimes](recognition/paddle/NOTICE.txt).
