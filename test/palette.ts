import assert from 'node:assert/strict';
import fs from 'node:fs';

// Check both themes, including SVG chevrons embedded in CSS.
// The page being extracted and user-supplied images keep their original colors.
export function checkPalette(css: string, source: string) {
  const value = css.replace(/%23/gi, '#').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [color, hex] of value.matchAll(/#([\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])/gi)) {
    const size = hex.length < 5 ? 1 : 2;
    const channels = [0, 1, 2].map(i => hex.slice(i * size, (i + 1) * size).toLowerCase());
    assert.equal(new Set(channels).size, 1, source + ' uses ' + color);
  }
  for (const [color, ...channels] of value.matchAll(/rgba?\(\s*([\d.%]+)[,\s]+([\d.%]+)[,\s]+([\d.%]+)/gi)) {
    assert.equal(new Set(channels).size, 1, source + ' uses ' + color);
  }
  assert.doesNotMatch(value, /(?:^|[:\s])(?:[a-z]*green|teal|olive|lime|seagreen|turquoise|aquamarine|mintcream)\b/i, source);
}

for (const name of ['src/ui.css', 'popup/popup.css', 'options/options.css', 'src/content.ts',
  'test/index.html', 'test/iframe.html']) {
  checkPalette(fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8'), name);
}
console.log('Monochrome extension and sample styles passed');
