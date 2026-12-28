# 表格助手

[English](README.md) · [Chrome 网上应用店](https://chromewebstore.google.com/detail/aianfhelnibnmgpdjdimhdjgiiedcgbm?hl=zh-CN) · [Microsoft Edge 加载项](https://microsoftedge.microsoft.com/addons/detail/oedconcholofjfnnfodocpnoeigildjk) · [官网](https://table.calvino.top/zh/)

从网页复制表格，按需选择列，或从图片、PDF 提取表格。扩展支持 Chrome 和 Edge 128 及以上版本，所有表格、截图和文件都在本机处理，无需登录或配置 API 密钥。

## 识别网页大图与反馈

完整版弹窗中的「识别网页大图」默认关闭。开启后，网页表格先显示，扩展再在本机逐张处理主页面上最多 3 张已加载、可读取的大图。原图需至少 480 × 240，显示尺寸需至少 240 × 120。小图、隐藏图片和重复图片会跳过。浏览器限制读取的跨域图片可用「框选网页」处理。

关闭弹窗或关闭开关会停止识别。OCR 结果默认不勾选，核对后再导出。「反馈」打开[公开 GitHub Issues](https://github.com/zcpua/table-extractor-extension/issues/new)，不会自动附上页面地址、图片或表格。提交前请去除敏感信息。

## 在当前页面试用

安装扩展后刷新本页，把鼠标移到下表。点击右上角的图标，选择格式即可复制，点击下载箭头可以保存文件。打开 Excel 文件，检查商品编号 `007` 前面的两个零是否保留。

| 商品编号 | 商品 | 数量 | 单价 |
| --- | --- | ---: | ---: |
| 007 | 绿茶 | 12 | 18.50 |
| 018 | 咖啡 | 8 | 32.00 |
| 036 | 白瓷茶杯 | 20 | 6.00 |

- **按列提取**。点击工具栏中的扩展图标，展开表格预览，选择需要的列并应用。
- **合并导出**。勾选多张表格，点击「导出 Excel」，每张表保存为一个工作表。
- **选择格式**。支持 Excel、Markdown、TSV、CSV、JSON、HTML、SQL INSERT、LaTeX、Python 列表、pandas、YAML、ASCII 表格和 R 数据框，可在设置中调整顺序或隐藏格式。
- **识别截图或 PDF**。选择「图片 / PDF」，打开文件或粘贴截图。检查识别区域，必要时手动框选。提取表格后，核对标记的单元格再导出。

扩展使用网页访问权限来发现网页和内嵌框架中的表格，包括页面加载后动态插入的内容。浏览器设置页和扩展商店会限制扩展运行。使用虚拟滚动的网页可能只提供当前加载的行，导出时请核对行数。

## 离线识别

文字型 PDF 优先使用文字层。完整版在本机运行 PP-OCRv6 small 和 SLANet+。可以用[合并表头示例](recognition/paddle/sample.png)或[一页多表示例](recognition/paddle/fixtures/mixed.png)试用。请对照原图核对编号、合并单元格和合计金额。

## 从源码构建

推荐使用 Node.js 24.x（至少 24.15）和 npm。根目录和文档识别模块分别维护锁文件。npm 从 cdn.sheetjs.com 下载 SheetJS CE 0.20.3，并按根目录锁文件校验完整性。准备模型时会下载指定版本的公开文件并校验摘要。安装完成后，扩展从本机加载模型。

```sh
npm ci --ignore-scripts
npm --prefix recognition ci --omit=optional --ignore-scripts
npm run check:release
```

上述命令会进行类型检查、运行测试、准备模型，并生成和校验两个安装包。在 `chrome://extensions` 或 `edge://extensions` 打开开发人员模式，选择「加载已解压的扩展程序」，然后选择对应的目录。

| 浏览器 | 加载目录 | ZIP 安装包 |
| --- | --- | --- |
| Chrome | `dist/paddle` | `dist/table-extractor-<version>.zip` |
| Edge | `dist/paddle-edge` | `dist/table-extractor-edge-<version>.zip` |

日常开发可用 `npm test` 构建和测试网页提取功能与界面。执行 `npm run models` 后，用 `npm run pack` 或 `npm run pack:edge` 单独打包。商店已发布版本可能与开发分支有所差异。

## 许可

本版插件采用 [GNU 通用公共许可证第 3 版](LICENSE)，仅适用第 3 版，标识为 `GPL-3.0-only`。以往的版权声明见 [NOTICE](NOTICE)。第三方代码、字体和模型保留各自的许可，包括 [SheetJS](lib/xlsx.LICENSE)、[Noto Sans SC](fonts/OFL-noto-sans-sc.txt)、[PDF 和 OCR 组件](recognition/NOTICE.txt)以及 [Paddle 模型与运行时](recognition/paddle/NOTICE.txt)。
