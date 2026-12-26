import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const extension = path.join(root, 'dist/extension');
export const fixtures = path.join(root, 'dist/test');
export const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')) as chrome.runtime.ManifestV3;

// An explicit list keeps sources, tests, and development files out of the ZIP.
const assets = [
  'manifest.json', 'LICENSE', 'NOTICE', 'lib/xlsx.LICENSE',
  'popup/popup.html', 'popup/popup.css', 'options/options.html', 'options/options.css',
  'src/ui.css', 'fonts/ui-zh.woff2', 'fonts/OFL-noto-sans-sc.txt',
  ...Object.values(manifest.icons ?? {}),
  ...fs.readdirSync(path.join(root, '_locales')).map(locale => `_locales/${locale}/messages.json`)
];
const entries = {
  'src/background': 'src/background.ts',
  'src/content': 'src/content.ts',
  'popup/popup': 'popup/popup.ts',
  'options/options': 'options/options.ts'
};
const vendor = { 'lib/xlsx.mini.min': 'src/sheetjs.ts' };
export const extensionFiles = [...assets, ...Object.keys({ ...entries, ...vendor }).map(name => name + '.js')];

const targets = { chrome: 'chrome102', edge: 'edge102' } as const;
export type BrowserTarget = keyof typeof targets;

async function compile(outdir: string, entryPoints: Record<string, string>, minify = false, target: BrowserTarget = 'chrome') {
  await build({
    absWorkingDir: root,
    entryPoints,
    outdir,
    bundle: true,
    minify,
    platform: 'browser',
    target: targets[target],
    format: 'iife',
    charset: 'utf8',
    legalComments: 'inline'
  });
}

function prepare(outdir: string, files: string[]) {
  fs.rmSync(outdir, { recursive: true, force: true });
  for (const file of files) {
    const dest = path.join(outdir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, file), dest);
  }
}

export async function buildExtension(target: BrowserTarget = 'chrome') {
  const outdir = target === 'chrome' ? extension : path.join(root, 'dist', target);
  const config = structuredClone(manifest);
  const files = extensionFiles;
  prepare(outdir, assets);
  if (target === 'edge') {
    delete config.key;
    delete config.update_url;
    fs.writeFileSync(path.join(outdir, 'manifest.json'), JSON.stringify(config, null, 2) + '\n');
  }
  await compile(outdir, entries, target !== 'chrome', target);
  // Preserve the small footprint of the upstream mini bundle in every frame.
  await compile(outdir, vendor, true, target);
  const required = [
    ...files, config.action?.default_popup, config.background?.service_worker,
    config.options_ui?.page, ...(config.content_scripts ?? []).flatMap(script => script.js ?? [])
  ];
  for (const file of required) {
    if (!file || !files.includes(file) || !fs.existsSync(path.join(outdir, file))) {
      throw new Error('Missing extension file: ' + file);
    }
  }
  return { outdir, files };
}

async function buildFixtures() {
  prepare(fixtures, []);
  fs.mkdirSync(fixtures, { recursive: true });
  for (const file of ['index.html', 'iframe.html']) {
    fs.copyFileSync(path.join(root, 'test', file), path.join(fixtures, file));
  }
  await compile(fixtures, { fixture: 'test/fixture.ts' });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const target = process.argv[2] ?? 'all';
  const builds = { extension: buildExtension, test: buildFixtures };
  if (target !== 'all' && !Object.hasOwn(builds, target)) throw new Error('Unknown build target: ' + target);
  for (const [name, run] of Object.entries(builds)) {
    if (target === 'all' || target === name) {
      await run();
      console.log('Built ' + name);
    }
  }
}
