#!/usr/bin/env bash
# Open a locally built DSH Phone APK in Installer X Revived. Never use the
# system chooser as a fallback. User confirmation remains in Installer X.
set -euo pipefail
cd "$(dirname "$0")/.."
check=0
if [[ ${1:-} == --check ]]; then check=1; shift; fi
if (( $# != 2 )); then
  echo "usage: bash tools/install-installerx.sh [--check] adb-serial path/to/dsh-phone.apk" >&2
  exit 2
fi
serial=$1
apk=$2
pkg=com.rosan.installer.x.revived
mime=application/vnd.android.package-archive
adb_target() { adb -s "$serial" "$@"; }
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
if [[ -n "$sdk" ]]; then export PATH="$sdk/build-tools/34.0.0:$PATH"; fi
apksigner verify "$apk"
app=$(aapt2 dump badging "$apk" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
case "$app" in
  com.dsh.phone|com.dsh.phone.shizuku|com.dsh.phone.shizuku.preview) ;;
  *) echo "Expected a DSH Phone APK" >&2; exit 1 ;;
esac
resolve_installer() {
  adb_target shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
    -t "$mime" -d "$1" -p "$pkg" | tr -d '\r' | tail -1
}
component=$(resolve_installer content://media/external/file/0)
if [[ $component != "$pkg/"* || ! $component =~ ^[a-zA-Z0-9_./]+$ ]]; then
  echo "Installer X Revived unavailable. No fallback installer will be opened." >&2
  exit 1
fi
echo "$app -> $component"
if (( check )); then exit 0; fi
digest=$(shasum -a 256 "$apk" | cut -d' ' -f1)
name="dsh-phone-${digest:0:12}.apk"
dest="/sdcard/Download/$name"
adb_target push "$apk" "$dest"
remote=$(adb_target shell sha256sum "$dest" | cut -d' ' -f1)
[[ "$remote" == "$digest" ]] || { echo "Transfer checksum mismatch" >&2; exit 1; }
adb_target shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$dest" >/dev/null
for attempt in {1..12}; do
  row=$(adb_target shell "content query --uri content://media/external/file --projection _id --where \"_data='/storage/emulated/0/Download/$name'\"" | tr -d '\r')
  if [[ $row =~ ^Row:\ 0\ _id=([0-9]+)$ ]]; then
    uri="content://media/external/file/${BASH_REMATCH[1]}"
    [[ $(resolve_installer "$uri") == "$component" ]] || exit 1
    adb_target shell am start -W -n "$component" -a android.intent.action.VIEW \
      -t "$mime" -d "$uri" --grant-read-uri-permission
    echo '请在 Installer X 内确认，安装后核对包版本。'
    exit 0
  fi
  sleep .5
done
echo "Could not resolve the APK in MediaStore" >&2
exit 1
