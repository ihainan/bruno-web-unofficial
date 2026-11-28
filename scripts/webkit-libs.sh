#!/usr/bin/env bash
# Puts the system libraries Playwright's WebKit is missing next to it, without root.
#
#   scripts/webkit-libs.sh
#
# `npx playwright install --with-deps webkit` needs root. Without it, this finds the
# libraries WebKit's binaries cannot resolve, `apt-get download`s the Debian packages
# that ship them, unpacks them and copies their .so files into
# <playwright cache>/webkit-<rev>/minibrowser-wpe/sys/lib (the launcher resets
# LD_LIBRARY_PATH, so they have to be there). Repeats for what those libraries need.
# Does nothing when nothing is missing, so it is safe to run after every install;
# a new webkit-<rev> (Playwright upgrade, or a cache that was cleared) gets the same.
#
# Environment:
#   WEBKIT_LIBS_CACHE  where packages are downloaded and unpacked
#                      (default ~/.cache/bruno-web/webkit-libs; not /tmp, often a small tmpfs)
set -euo pipefail
[ "$(uname -s)" = Linux ] || exit 0
REPO=$(cd "$(dirname "$0")/.." && pwd)
cd "$REPO"

WK=$(dirname "$(node -e "process.stdout.write(require('playwright-core').webkit.executablePath())")")
[ -d "$WK" ] || { echo "[webkit-libs] WebKit is not installed ($WK)"; exit 1; }
DEST="$WK/minibrowser-wpe/sys/lib"
WORK=${WEBKIT_LIBS_CACHE:-$HOME/.cache/bruno-web/webkit-libs}
MULTIARCH="$(uname -m)-linux-gnu"
mkdir -p "$WORK/debs" "$DEST"

# The directories Playwright checks (registry: webkit linuxLddDirectories).
DIRS=()
for d in minibrowser-gtk minibrowser-gtk/bin minibrowser-gtk/lib minibrowser-gtk/sys/lib \
         minibrowser-wpe minibrowser-wpe/bin minibrowser-wpe/lib minibrowser-wpe/sys/lib; do
  [ -d "$WK/$d" ] && DIRS+=("$WK/$d")
done
LDP=$(IFS=:; echo "${DIRS[*]}")

missing() {
  find "${DIRS[@]}" -maxdepth 1 -type f \( -perm -u+x -o -name '*.so*' \) -print0 |
    xargs -0 -r env LD_LIBRARY_PATH="$LDP" ldd 2>/dev/null |
    awk '/=> not found/ { print $1 }' | sort -u || true  # ldd fails on scripts; not an error
}

# Debian names a library's package after its soname: libfoo-1.so.0 -> libfoo-1-0,
# libfoo.so.2 -> libfoo2; since Debian 13 many carry a t64 suffix.
package_for() {
  local base=${1%%.so.*} major=${1##*.so.} cand
  major=${major%%.*}
  case $base in *[0-9]) cand="$base-$major" ;; *) cand="$base$major" ;; esac
  cand=$(printf '%s' "$cand" | tr 'A-Z_' 'a-z-')
  for c in "$cand" "${cand}t64"; do
    # A name Debian replaced still has records, but no candidate version.
    if [[ $(LC_ALL=C apt-cache policy "$c" 2>/dev/null) == *"Candidate: "[^\(]* ]]; then echo "$c"; return; fi
  done
  return 1
}

for round in 1 2 3 4 5 6; do
  libs=$(missing)
  if [ -z "$libs" ]; then
    [ "$round" = 1 ] || echo "[webkit-libs] WebKit has every library it needs"
    exit 0
  fi
  pkgs=()
  for lib in $libs; do
    pkg=$(package_for "$lib") || { echo "[webkit-libs] no package found for $lib"; exit 1; }
    pkgs+=("$pkg")
  done
  echo "[webkit-libs] missing: $(echo $libs); downloading: ${pkgs[*]}"
  rm -rf "$WORK/root"
  mkdir -p "$WORK/root"
  (cd "$WORK/debs" && apt-get download "${pkgs[@]}" >/dev/null)
  for pkg in "${pkgs[@]}"; do
    dpkg-deb -x "$(ls -t "$WORK/debs/${pkg}_"*.deb | head -1)" "$WORK/root"
  done
  for dir in "$WORK/root/usr/lib/$MULTIARCH" "$WORK/root/lib/$MULTIARCH"; do
    [ -d "$dir" ] || continue
    # -n: never replace a library WebKit ships itself.
    find "$dir" -maxdepth 1 -name '*.so.*' -exec cp -an {} "$DEST/" \;
  done
done
echo "[webkit-libs] still missing after 6 rounds: $(missing | tr '\n' ' ')"
exit 1
