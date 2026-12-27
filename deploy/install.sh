#!/usr/bin/env bash
# Install the extracted Linux package as the current user.
set -euo pipefail
cd "$(dirname "$0")"
if [[ $(uname -s) != Linux || $(id -u) == 0 ]]; then
  echo 'Run as your regular Linux account without sudo.' >&2
  exit 1
fi
bin="$HOME/.local/bin"
units="$HOME/.config/systemd/user"
mkdir -p "$bin" "$units"
for name in naan naand; do
  if [[ -e "$bin/$name" && ! -f "$units/naand.service" ]]; then
    echo "$bin/$name already exists. Move it aside before installation." >&2
    exit 1
  fi
done
if [[ -f "$units/naand.service" ]] && ! cmp -s naand.service "$units/naand.service"; then
  echo 'Existing service file differs. Review it before upgrading.' >&2
  exit 1
fi
for name in naan naand; do
  tmp=$(mktemp "$bin/.$name.XXXXXX")
  install -m755 "$name" "$tmp"
  mv -fT "$tmp" "$bin/$name"
done
install -m644 naand.service "$units/naand.service"
echo 'Installed in ~/.local/bin. Run systemctl --user daemon-reload, then systemctl --user start naand'
