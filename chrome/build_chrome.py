#!/usr/bin/env python3
"""Package the reviewable source files as an Chrome Web Store ZIP. Python 3.9+."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
FILES = [
    'manifest.json', 'ai-config.js', 'ai-inject.js', 'background.js', 'content.js',
    'options/options.html', 'options/options.css', 'options/options.js',
    'popup/popup.html', 'popup/popup.js', 'icons/textify-ai16.png', 'icons/textify-ai32.png', 'icons/textify-ai48.png', 'icons/textify-ai128.png', 'icons/textify-ai512.png', 'LICENSE',
]

def main():
    version = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))['version']
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / f'youtube-textify-{version}-chrome.zip')
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(args.output, 'w', compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name in sorted(FILES):
            info = ZipInfo(name, date_time=(2026, 11, 23, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    print(args.output)

if __name__ == '__main__':
    main()
