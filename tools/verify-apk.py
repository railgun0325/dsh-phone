"""Offline packaging check, including exact script and plugin bytes."""
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
scripts = root / 'scripts'
entries = {name: scripts / name for name in (scripts / 'payload.txt').read_text().splitlines()}
for name in ('index.js', 'package.json', 'cordis.patch.yml', 'lib/client.js'):
    entries['plugin/' + name] = root / 'plugin' / name
if len(sys.argv) < 2:
    raise SystemExit('usage: python3 tools/verify-apk.py APK...')
for arg in sys.argv[1:]:
    with zipfile.ZipFile(arg) as apk:
        expected = {'assets/payload/' + path for path in entries}
        actual = [name for name in apk.namelist() if name.startswith('assets/payload/')]
        if set(actual) != expected or len(actual) != len(expected):
            raise SystemExit('unexpected payload: ' + arg)
        for path, source in entries.items():
            if apk.read('assets/payload/' + path) != source.read_bytes():
                raise SystemExit('stale payload: ' + path)
        if any(name.endswith(('.keystore', '.jks', '.dsh-api-key', 'bridge-token')) for name in apk.namelist()):
            raise SystemExit('private file in APK')
        print(f'PAYLOAD_OK {Path(arg).name} · {len(entries)} files')
