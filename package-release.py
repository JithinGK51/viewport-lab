"""Build a runtime-only unpacked-extension archive, excluding Chromium metadata."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent
version = json.loads((root / 'manifest.json').read_text(encoding='utf8'))['version']
archive = root / f'Viewport-Lab-{version}.zip'
files = [root / name for name in ('manifest.json', 'background.js', 'index.html')]
for folder in ('app', 'icons', 'data', '_locales', 'content-scripts'):
    files.extend(p for p in (root / folder).rglob('*')
                 if p.suffix in {'.json', '.css', '.js', '.html', '.png'})
with ZipFile(archive, 'w', ZIP_DEFLATED) as release:
    for file in sorted(files):
        release.write(file, file.relative_to(root).as_posix())
with ZipFile(archive) as release:
    assert release.testzip() is None
    print(archive.name, len(release.namelist()), 'files verified')
