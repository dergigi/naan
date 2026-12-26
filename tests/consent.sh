#!/usr/bin/env bash
# Real SingleFile test with a local document. Never upload or sign the result.
set -euo pipefail
box=$(mktemp -d)
trap 'rm -rf "$box"' EXIT
single-file --browser-executable-path "${CHROME_PATH:-chromium}" \
  --browser-script "$PWD/scripts/reject-consent.js" \
  --browser-wait-until networkIdle \
  "file://$PWD/tests/consent.html" "$box/output.html"
grep -q '<title>Declined optional cookies</title>' "$box/output.html"
