#!/usr/bin/env bash
# For a paired, user-authorized device. No pairing codes, no app permission changes.
set -euo pipefail
target=()
if (( $# > 1 )); then echo 'usage: bash tools/start-shizuku.sh [adb-serial]' >&2; exit 2; fi
if (( $# == 1 )); then target=(-s "$1"); fi
adb ${target[@]+"${target[@]}"} shell -T /system/bin/sh -s <<'ANDROID'
set -eu
if pidof shizuku_server >/dev/null; then
  echo "Shizuku 已在运行"
  exit 0
fi
apk=$(pm path moe.shizuku.privileged.api | sed -n 's/^package://p' | head -1)
[ -n "$apk" ] || { echo "请先安装 Shizuku" >&2; exit 1; }
# An old shared-storage starter may exit 0 despite a crashing server.
# Use the native launcher installed alongside the current librish.so.
for arch in arm64 arm x86_64 x86; do
  lib="${apk%/*}/lib/$arch"
  if [ -x "$lib/libshizuku.so" ] && [ -f "$lib/librish.so" ]; then
    "$lib/libshizuku.so"
    sleep 3
    pidof shizuku_server >/dev/null || { echo "Shizuku 启动后退出，请查看系统日志" >&2; exit 1; }
    echo "Shizuku 已启动，请在手机上检查应用授权"
    exit 0
  fi
done
echo "未找到当前版本的启动器，请在 Shizuku 中使用无线调试启动" >&2
exit 1
ANDROID
