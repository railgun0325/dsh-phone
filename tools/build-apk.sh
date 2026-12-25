#!/usr/bin/env bash
# build-apk.sh — macOS/Linux build with JDK 17 and Android SDK 34.
# No Gradle, no AndroidX: aapt2 compile/link + javac + d8 + zipalign + apksigner.
#
# Usage: ANDROID_SDK_ROOT=/path/to/sdk bash tools/build-apk.sh <root|shizuku>
# Env:   VERSION_CODE (default 26), VERSION_NAME (default 0.4.2)
#        ANDROID_KEYSTORE — optional path to an existing DSH Phone signing key
#        DSH_PREVIEW=1 — install Shizuku alongside an older, differently signed APK
set -euo pipefail

FLAVOR=${1:-}
case "$FLAVOR" in root|shizuku) ;; *) echo "usage: $0 <root|shizuku>" >&2; exit 2 ;; esac
VARIANT=$FLAVOR
case "${DSH_PREVIEW:-0}:$FLAVOR" in
  0:*) ;;
  1:shizuku) VARIANT=shizuku-preview ;;
  *) echo "DSH_PREVIEW=1 only supports shizuku" >&2; exit 2 ;;
esac

REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
SDK=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
[ -n "$SDK" ] || { echo "set ANDROID_SDK_ROOT (or ANDROID_HOME)" >&2; exit 2; }
BT=$SDK/build-tools/34.0.0
PLAT=$SDK/platforms/android-34/android.jar
[ -f "$PLAT" ] || { echo "missing $PLAT — install platforms;android-34" >&2; exit 2; }
for t in aapt2 d8 zipalign apksigner; do
  [ -x "$BT/$t" ] || { echo "missing $BT/$t — install build-tools;34.0.0" >&2; exit 2; }
done
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
command -v javac >/dev/null || { echo "javac not on PATH (need JDK 17)" >&2; exit 2; }

VERSION_CODE=${VERSION_CODE:-26}
VERSION_NAME=${VERSION_NAME:-0.4.2}

ASSETS=$REPO/assets
PROJ=$REPO/app/$FLAVOR
mkdir -p "$PROJ/out"
OUT=$(mktemp -d "$PROJ/out/$VARIANT.XXXXXXXX")
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1])" "$OUT"' EXIT
mkdir -p "$OUT/assets/payload/plugin/lib" "$OUT/classes"

# --- 1. assets + payload ------------------------------------------------------
if [ "$FLAVOR" = root ]; then
  bash "$REPO/tools/fetch-assets.sh" --verify --root-only
else
  bash "$REPO/tools/fetch-assets.sh" --verify
fi
for a in termux.apk termux-boot.apk termux-api.apk; do
  cp "$ASSETS/$a" "$OUT/assets/"
done

if [ "$FLAVOR" = shizuku ]; then
  cp "$ASSETS/shizuku.apk" "$OUT/assets/"
fi
while IFS= read -r file; do
  cp "$REPO/scripts/$file" "$OUT/assets/payload/$file"
done < "$REPO/scripts/payload.txt"
cp "$REPO/plugin/index.js" "$REPO/plugin/package.json" "$REPO/plugin/cordis.patch.yml" "$OUT/assets/payload/plugin/"
cp "$REPO/plugin/lib/client.js" "$OUT/assets/payload/plugin/lib/"
echo "--- assets assembled ---"

# --- 2. resources -------------------------------------------------------------
"$BT/aapt2" compile --dir "$REPO/app/common/res" -o "$OUT/res.zip"
RESZIP=$OUT/res.zip
echo "--- aapt2 compile ok ---"

# --- 3. javac -----------------------------------------------------------------
JAVA_FILES=()
while IFS= read -r -d '' src; do JAVA_FILES+=("$src"); done < <(
  find "$REPO/app/common/java" "$PROJ/java" -name '*.java' -print0
)
CP=$PLAT
DEX_INPUTS=("$OUT/classes.jar")
if [ "$FLAVOR" = shizuku ]; then
  for dep in shizuku-api.jar shizuku-provider.jar shizuku-aidl.jar shizuku-shared.jar androidx-annotation.jar; do
    CP="$CP:$ASSETS/$dep"
    DEX_INPUTS+=("$ASSETS/$dep")
  done
fi
javac -encoding UTF-8 -classpath "$CP" -d "$OUT/classes" "${JAVA_FILES[@]}"
echo "--- javac ok ---"

# --- 4. d8 --------------------------------------------------------------------
jar cf "$OUT/classes.jar" -C "$OUT/classes" .
"$BT/d8" --lib "$PLAT" --min-api 24 --output "$OUT" "${DEX_INPUTS[@]}"
[ -f "$OUT/classes.dex" ] || { echo "d8 did not produce classes.dex" >&2; exit 2; }
echo "--- d8 ok ---"

# --- 5. aapt2 link ------------------------------------------------------------
MANIFEST=$PROJ/AndroidManifest.xml
if [ "$VARIANT" = shizuku-preview ]; then
  # Keep the Java namespace, including all relative component names. Both
  # providers must use the new application ID to avoid INSTALL_FAILED_CONFLICTING_PROVIDER.
  python3 - "$MANIFEST" "$OUT/AndroidManifest.xml" <<'PY'
import sys, xml.etree.ElementTree as ET
uri = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", uri)
android = "{" + uri + "}"
tree = ET.parse(sys.argv[1])
root = tree.getroot()
base = root.attrib["package"]
root.set("package", base + ".preview")
app = root.find("application")
app.set(android + "label", "DSH Phone 预览")
for item in app:
    name = item.get(android + "name", "")
    if name.startswith("."):
        item.set(android + "name", base + name)
    if item.tag == "provider":
        authority = item.attrib[android + "authorities"]
        if not authority.startswith(base + "."):
            raise ValueError("Unexpected provider authority: " + authority)
        item.set(android + "authorities", base + ".preview" + authority[len(base):])
tree.write(sys.argv[2], encoding="utf-8", xml_declaration=True)
PY
  MANIFEST=$OUT/AndroidManifest.xml
fi
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLAT" --manifest "$MANIFEST" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" "$RESZIP"
echo "--- aapt2 link ok ---"

# --- 6. add assets + classes.dex (forward-slash entry names) ------------------
python3 - "$OUT/base.apk" "$OUT/assets" "$OUT/classes.dex" <<'PY'
import os, sys, zipfile
apk, assets_dir, dex = sys.argv[1], sys.argv[2], sys.argv[3]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    for root, _dirs, files in os.walk(assets_dir):
        for f in sorted(files):
            full = os.path.join(root, f)
            rel = os.path.relpath(full, assets_dir).replace(os.sep, "/")
            z.write(full, "assets/" + rel)
    z.write(dex, "classes.dex")
print("--- assets + classes.dex added ---")
PY

# --- 7. zipalign --------------------------------------------------------------
"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"
echo "--- zipalign ok ---"

# --- 8. sign ------------------------------------------------------------------
KS=${ANDROID_KEYSTORE:-$REPO/apk/debug.keystore}
if [ ! -f "$KS" ]; then
  [ -z "${ANDROID_KEYSTORE:-}" ] || { echo "missing ANDROID_KEYSTORE: $KS" >&2; exit 2; }
  echo "--- generating apk/debug.keystore (keep it: the signature must stay stable) ---"
  ( umask 077; keytool -genkeypair -keystore "$KS" -storepass dshphone -keypass dshphone -alias dsh \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname 'CN=DSH Phone, OU=dev, O=dsh, L=none, ST=none, C=CN' )
fi

APK=$REPO/out-release/dsh-phone-$VARIANT-v$VERSION_NAME.apk
mkdir -p "$REPO/out-release"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:dshphone --key-pass pass:dshphone --out "$OUT/signed.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify --print-certs "$OUT/signed.apk"
python3 "$REPO/tools/verify-apk.py" "$OUT/signed.apk"
mv "$OUT/signed.apk" "$APK"
echo "APK BUILT: $APK"
