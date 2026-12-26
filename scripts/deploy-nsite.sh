#!/usr/bin/env bash
# Explicit publishing only. Keep the signer separate from the archiver.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  ""|--force) ;;
  *) echo 'Usage: scripts/deploy-nsite.sh [--force]' >&2; exit 1 ;;
esac
if [[ $# -gt 1 ]]; then exit 1; fi
if [[ ! -f site/nsite/.nsite/config.json ]]; then
  echo 'First run ./naan nsite, then (cd site/nsite && nsyte init) with a dedicated site signer.' >&2
  exit 1
fi
./naan nsite
cd site/nsite
exec nsyte deploy ./dist "$@"
