"""Regenerate the Chinese fallback with fonttools[woff] and @fontsource/noto-sans-sc 5.3.2."""
from pathlib import Path
from sys import argv
from fontTools import subset

root = Path(__file__).resolve().parents[1]
sources = [root / 'src/i18n.ts', root / 'test/index.html', root / 'test/iframe.html', root / 'test/fixture.ts']
target = root / 'fonts/ui-zh.woff2'
if '--recognition' in argv[2:]:
    sources.extend(root / 'recognition' / name for name in ['labels.ts', 'launch.ts', 'studio.ts'])
    target = root / 'recognition/ui-zh.woff2'
text = ''.join(path.read_text(encoding='utf8') for path in sources)
characters = ''.join(sorted(set(char for char in text if ord(char) >= 0x3000)))
source = Path(argv[1]) / 'files/noto-sans-sc-chinese-simplified-400-normal.woff2'
subset.main([str(source), '--flavor=woff2', '--text=' + characters,
             '--output-file=' + str(target)])
if '--recognition' not in argv[2:]:  # The optional build already includes the same OFL from fonts/.
    (target.parent / 'OFL-noto-sans-sc.txt').write_bytes((source.parent.parent / 'LICENSE').read_bytes())
