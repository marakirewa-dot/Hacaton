#!/bin/bash
# Build the read-only Ubuntu root without installing desktop packages on the host.
set -euo pipefail
cd /opt/acrkk-navigator
runtime=$PWD/runtime/office-1
pkg=$PWD/packages/office-1
test ! -e "$runtime"
install -d -m755 "$runtime" "$pkg"
cd "$runtime"
apt-get -o Dir::State::status=/dev/null -o "Dir::Cache::archives=$pkg" --no-install-recommends --download-only -y install \
  libreoffice-writer-nogui libreoffice-impress-nogui fonts-liberation fonts-crosextra-carlito \
  fonts-crosextra-caladea python3 fontconfig dash coreutils sed grep findutils
mkdir -p usr/bin usr/lib usr/lib64 usr/sbin etc tmp var/tmp proc sys dev run
for name in bin sbin lib lib64; do ln -s "usr/$name" "$name"; done
for file in "$pkg"/*.deb; do dpkg-deb -x "$file" .; done
if test ! -e usr/bin/sh; then ln -s dash usr/bin/sh; fi
