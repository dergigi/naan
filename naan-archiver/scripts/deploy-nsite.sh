#!/usr/bin/env bash
# Build from the official checkout and use the viewer publisher's own signer.
set -euo pipefail
dir="${NAAN_WORKSPACE:-$(pwd)}/naan-site"
case "${1:-}" in
  ""|--update) ;;
  *) echo 'Usage: deploy-nsite.sh [--update]' >&2; exit 1 ;;
esac
if [[ ! -d "$dir/.git" ]]; then
  git clone --depth 1 https://github.com/dergigi/naan.git "$dir"
elif [[ ${1:-} == --update ]]; then
  git -C "$dir" pull --ff-only origin master
fi
cd "$dir"
if [[ ! -f site/nsite/.nsite/config.json ]]; then
  ./naan nsite
  echo "Run (cd '$PWD/site/nsite' && nsyte init) with a dedicated site signer, then rerun this script."
  exit 0
fi
exec bash scripts/deploy-nsite.sh
