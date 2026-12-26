import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, unzipSync } from 'fflate';
import { pathToFileURL } from 'node:url';
import { manifest, root, type BrowserTarget } from './build.ts';
import { buildRecognition } from '../recognition/build.ts';

const version = manifest.version;
if (process.env.RELEASE_VERSION && process.env.RELEASE_VERSION !== version) {
  throw new Error(`Manifest ${version} does not match release tag v${process.env.RELEASE_VERSION}`);
}

export async function pack(target: BrowserTarget | 'quick') {
  const quick = target === 'quick';
  const { outdir, files, version: packaged } = await buildRecognition(quick ? 'chrome' : target, !quick);
  if (!quick) assert.equal(packaged, version);
  const entries: Record<string, Uint8Array> = {};
  for (const name of files.toSorted()) {
    assert.ok(!path.isAbsolute(name) && !name.split('/').includes('..'), 'Invalid archive path');
    entries[name] = fs.readFileSync(path.join(outdir, name));
  }
  // A fixed DOS timestamp makes identical inputs produce identical packages.
  const archive = zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1) });
  const check = unzipSync(archive);
  assert.deepEqual(Object.keys(check).sort(), Object.keys(entries));
  for (const [name, data] of Object.entries(entries)) {
    assert.ok(data.length && Buffer.from(check[name]).equals(data), 'Invalid archive entry: ' + name);
  }
  const name = quick ? 'table-extractor-offline' : target === 'chrome' ? 'table-extractor' : 'table-extractor-' + target;
  const dest = path.join(root, 'dist', name + '-' + packaged + '.zip');
  fs.writeFileSync(dest, archive);
  if (target === 'chrome') fs.writeFileSync(path.join(root, 'dist/table-extractor.zip'), archive);
  return dest;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const choice = process.argv[2] ?? 'chrome';
  if (choice !== 'chrome' && choice !== 'edge' && choice !== 'quick') throw new Error('Unknown package target: ' + choice);
  console.log(await pack(choice));
}
