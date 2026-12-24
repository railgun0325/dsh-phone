#!/usr/bin/env bash
# macOS/Linux. Run without arguments to download or repair dependencies.
# build-apk.sh uses --verify to check cached inputs without any network access.
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
python3 - "$REPO/assets" "$@" <<'PY'
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser(prog="tools/fetch-assets.sh")
parser.add_argument("assets", type=Path)
parser.add_argument("--verify", action="store_true", help="verify cached inputs offline")
parser.add_argument("--root-only", action="store_true", help="only check Termux APKs")
args = parser.parse_args()
assets = args.assets
assets.mkdir(exist_ok=True)
checksums = {}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def fetch(name, expected, *urls):
    dst = assets / name
    checksums[name] = expected
    if dst.is_file() and digest(dst.read_bytes()) == expected:
        return dst
    if args.verify:
        raise SystemExit(f"{name} missing or SHA-256 mismatch. Run bash tools/fetch-assets.sh")
    # Never leave an interrupted download or a mirror's error page in the cache.
    with tempfile.TemporaryDirectory(dir=assets) as tmp:
        part = Path(tmp) / name
        for url in urls:
            result = subprocess.run(["curl", "-fsSL", "--proto", "=https",
                "--retry", "2", "--connect-timeout", "15", "--max-time", "180",
                "-o", str(part), url])
            if result.returncode:
                continue
            if digest(part.read_bytes()) != expected:
                print(f"SHA-256 mismatch for {name} at {url}")
                continue
            part.replace(dst)
            print(f"Fetched {name}")
            return dst
    raise SystemExit(f"Could not download a verified copy of {name}")

def github_apk(name, path, expected):
    url = f"https://github.com/{path}"
    fetch(name, expected, url, f"https://ghfast.top/{url}")

# Termux, Termux:Boot and Termux:API (GPL-3.0), all from the GitHub distribution.
github_apk("termux.apk", "termux/termux-app/releases/download/v0.118.3/termux-app_v0.118.3+github-debug_arm64-v8a.apk",
           "72fdb596045116bf5ba1b5bdf5b26fddb9acc0bd074ad9f2da9eb0ae85e83a4e")
github_apk("termux-boot.apk", "termux/termux-boot/releases/download/v0.8.1/termux-boot-app_v0.8.1+github.debug.apk",
           "97e6d336f05b59f7cb25e8efa7173e0a6e665f3022b75c6d55a69b6399ecacc8")
github_apk("termux-api.apk", "termux/termux-api/releases/download/v0.53.0/termux-api-app_v0.53.0+github.debug.apk",
           "ecf916ff80ae751e65c092f51c055cce4de417ebeea8e449cd0f294afdbde39a")

if not args.root_only:
    # Shizuku, shizuku-api and AndroidX annotations (Apache-2.0).
    github_apk("shizuku.apk", "RikkaApps/Shizuku/releases/download/v13.6.0/shizuku-v13.6.0.r1086.2650830c-release.apk",
               "6e273ab0e991c4e79bc8b1bbb9b9dd739ccac1a8712a541a214078886b7b790f")
    libs = {
        "api": "4def9bde498ef8626614c2fc5db9af4749c86f16f6c33e3f5658d35e70bab59b",
        "provider": "b0f18cd9812464ec171c53cac93a819fe411718a3965c311f01eb4de265381b3",
        "aidl": "33fe7191cdd69fcb66d649264f3b0c47acb2f3d6343afc05b98dbbff6f221963",
        "shared": "4659642c9339be0a26e9c65bb8648f7ad6d8f4a465f557993ccbc78802381635",
    }
    for lib, expected in libs.items():
        path = f"dev/rikka/shizuku/{lib}/13.1.5/{lib}-13.1.5.aar"
        aar = fetch(f"shizuku-{lib}.aar", expected,
                    f"https://repo1.maven.org/maven2/{path}",
                    f"https://maven.aliyun.com/repository/central/{path}")
        with zipfile.ZipFile(aar) as archive:
            data = archive.read("classes.jar")
        jar = aar.with_suffix(".jar")
        checksums[jar.name] = digest(data)
        if not jar.is_file() or jar.read_bytes() != data:
            if args.verify:
                raise SystemExit(f"{jar.name} missing or stale. Run bash tools/fetch-assets.sh")
            jar.write_bytes(data)

    path = "androidx/annotation/annotation/1.3.0/annotation-1.3.0.jar"
    fetch("androidx-annotation.jar", "97dc45afefe3a1e421da42b8b6e9f90491477c45fc6178203e3a5e8a05ee8553",
          f"https://dl.google.com/dl/android/maven2/{path}",
          f"https://maven.aliyun.com/repository/google/{path}")

if not args.verify:
    (assets / "SHA256SUMS.txt").write_text("".join(
        f"{sha}  {name}\n" for name, sha in sorted(checksums.items())))
print(f"Verified {len(checksums)} build dependencies")
PY
