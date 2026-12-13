#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
runtime=/opt/acrkk-navigator/runtime/office-1
test -x "$runtime/usr/lib/libreoffice/program/soffice.bin"
install -m644 "$runtime/usr/lib/libreoffice/share/.registry/main.xcd" "$runtime/etc/libreoffice/registry/main.xcd"
install -m644 convert.py "$runtime/convert.py"
install -m644 svyazka-view.socket svyazka-view@.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now svyazka-view.socket
systemctl is-active svyazka-view.socket
