#!/data/data/com.termux/files/usr/bin/bash
# All maintenance runs as the Termux UID. Do not inherit a shell user's paths.
set -euo pipefail
umask 077
export PREFIX=/data/data/com.termux/files/usr HOME=/data/data/com.termux/files/home
export TMPDIR=$PREFIX/tmp TERMUX_APP_PACKAGE=com.termux
export PATH=$PREFIX/bin:$PREFIX/bin/applets:/system/bin:/system/xbin
export SHELL=$PREFIX/bin/bash
unset LD_LIBRARY_PATH NODE_OPTIONS NODE_PATH
cd "$HOME"
dir=$(cd "$(dirname "$0")" && pwd -P)
base="$HOME/.dsh-phone"
mkdir -p "$base"
chmod 700 "$base"
# Read from the byte-counted pipe only in manager.mjs. Package managers
# must never consume the key or bridge token from their inherited stdin.
if [[ ${1:-} == deploy || ${1:-} == update ]]; then
  packages=()
  if ! node -e 'const [m,n,p]=process.versions.node.split(".").map(Number); process.exit((m===24 && (n>22||n===22&&p>=3)) || m>=27 || (m===26&&(n>13||n===13&&p>=1)) ? 0 : 1)' </dev/null 2>/dev/null ||
     ! npm -v </dev/null >/dev/null 2>&1 || ! clang++ --version >/dev/null 2>&1 ||
     ! command -v flock >/dev/null || ! command -v termux-battery-status >/dev/null; then
    # Upgrading Node alone can leave it linked against missing ICU/OpenSSL ABIs.
    packages=(nodejs-lts npm openssl libicu libc++ c-ares libsqlite libxml2 clang termux-api util-linux)
  fi
  command -v git >/dev/null || packages+=(git)
  command -v rg >/dev/null || packages+=(ripgrep)
  if (( ${#packages[@]} )); then
    echo '正在安装 Termux 运行依赖…'
    # Use the configured signed repository and keep local config files.
    export DEBIAN_FRONTEND=noninteractive
    aptopts=(-o Acquire::Retries=2 -o Acquire::https::Timeout=25 -o Dpkg::Options::=--force-confold)
    if ! (apt-get "${aptopts[@]}" update && apt-get "${aptopts[@]}" install --no-remove -y "${packages[@]}") \
      </dev/null >"$base/packages.log" 2>&1; then
      echo 'Termux 依赖安装失败，请检查网络或在 Termux 用 termux-change-repo 更换源。详见 ~/.dsh-phone/packages.log' >&2
      exit 1
    fi
  fi
fi
exec 9>"$base/maintenance.lock"
flock -n 9 || { echo '另一个维护任务尚未结束，请稍后再试' >&2; exit 1; }
node --expose-internals "$dir/manager.mjs" "$@" 9>&-
