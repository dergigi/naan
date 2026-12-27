#!/usr/bin/env bash
# With temporary state and publishing disabled, test the actual release package.
set -euo pipefail
work=$(mktemp -d)
trap 'if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
export HOME=$work
unset NAAN_HOME
(cd release && sha256sum -c SHA256SUMS)
tar -xzf release/naan-linux-amd64.tar.gz -C "$work"
"$work/naan-linux-amd64/install.sh"
export PATH="$HOME/.local/bin:$PATH"
naand &
pid=$!
sleep 1
kill -0 "$pid"
naan status | grep 'NAAN · local'
name=$(naan status | sed -n '1p')
[[ $name =~ ^[A-Z][a-z]+\ (Naan|Flatbread|Pita|Roti|Chapati|Paratha|Lavash)\ [1-9][0-9]{2}$ ]]
file=$(naan archive https://example.com/)
grep -q 'Example Domain' "$file"
grep -q 'Content-Security-Policy' "$file"
kill "$pid"
wait "$pid"
naand &
pid=$!
sleep 1
kill -0 "$pid"
test "$(naan archive https://example.com/)" = "$file"
test "$(naan status | sed -n '1p')" = "$name"
naan status | grep '1 saved'
echo "Offline HTML archive verified after restart."

# Exercise the wizard example in the temporary, local-only node.
repo=https://github.com/dergigi/naan
example=$(naan archive "$repo")
grep -q 'Content-Security-Policy' "$example"
grep -q 'Nostr Autonomous Archiving Node' "$example"
test "$(naan archive "$repo")" = "$example"
echo "The GitHub example contains the README and reuses the saved HTML."
