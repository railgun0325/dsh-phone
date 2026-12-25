#!/system/bin/sh
# Read-only. Run via "adb -s SERIAL shell sh -s -- preview 10 15 < ...".
# Do not touch the screen, inspect other apps, load login tokens or run su.
set -eu
case "${1:-}" in
  preview) pkg=com.dsh.phone.shizuku.preview; web=3081; bridge=36528 ;;
  shizuku) pkg=com.dsh.phone.shizuku; web=3080; bridge=36527 ;;
  root) pkg=com.dsh.phone; web=3080; bridge= ;;
  *) echo 'Usage: availability.sh root|preview|shizuku [samples] [seconds]' >&2; exit 2 ;;
esac
count=${2:-1}
gap=${3:-15}
for n in "$count" "$gap"; do
  case "$n" in ''|*[!0-9]*) exit 2 ;; esac
  if [ "$n" -lt 1 ] || [ "$n" -gt 3600 ]; then exit 2; fi
done
frozen() {
  pid=$(pidof "$1" 2>/dev/null | cut -d' ' -f1)
  if [ -z "$pid" ]; then echo absent; return; fi
  uid=$(stat -c %u "/proc/$pid" 2>/dev/null || :)
  path="/sys/fs/cgroup/apps/uid_$uid/pid_$pid/cgroup.events"
  # A parent group may be frozen even if this PID's cgroup.freeze is 0.
  observed=$(sed -n 's/^frozen \([01]\)$/\1/p' "$path" 2>/dev/null || :)
  echo "${observed:-unknown}"
}
probe() {
  printf 'GET %s HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n' "$2" |
    toybox timeout 3 toybox nc -w 2 127.0.0.1 "$1" 2>/dev/null
}
echo 'time,app_frozen,termux_app_frozen,web_http,bridge_ready'
i=0
while [ "$i" -lt "$count" ]; do
  if [ "$i" -gt 0 ]; then sleep "$gap"; fi
  i=$((i + 1))
  stamp=$(date +%s)
  app=$(frozen "$pkg")
  termux=$(frozen com.termux)
  code=$(probe "$web" / | head -n 1 | awk '/^HTTP\//{print $2}')
  ready=na
  if [ -n "$bridge" ]; then
    response=$(probe "$bridge" /health | head -c 512)
    case "$response" in
      *' 200 '*'"ok":true'*) ready=1 ;;
      *' 200 '*) ready=0 ;;
      *) ready=unreachable ;;
    esac
  fi
  printf '%s,%s,%s,%s,%s\n' "$stamp" "$app" "$termux" "${code:-unreachable}" "$ready"
done
