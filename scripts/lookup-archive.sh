#!/usr/bin/env bash
# lookup-archive.sh — Check if a URL has been archived on Nostr (kind 4554)
# Usage: lookup-archive.sh <url>
#
# Queries relays for kind 4554 events with matching r-tag (original URL)

set -euo pipefail

URL="${1:?Usage: lookup-archive.sh <url>}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAAN_PUBKEY="d1ee2f8ee60e7b2496176963e9f710ca476c456f5f9be2bbe3b4f1e6c62052ff"

# Default relays, enhanced with NIP-65 discovery
RELAYS=("wss://nostr.wine" "wss://relay.nostr.net" "wss://relay.damus.io" "wss://relay.primal.net" "wss://nos.lol")
if [ -f "$SCRIPT_DIR/relay-discovery.sh" ]; then
  STATE_DIR="${STATE_DIR:-/data/.openclaw/agents/naan/workspace/.mention-state}"
  export STATE_DIR
  source "$SCRIPT_DIR/relay-discovery.sh"
  ALL=()
  while IFS= read -r r; do
    [ -n "$r" ] && ALL+=("$r")
  done < <(discover_outbox_relays "$NAAN_PUBKEY" 2>/dev/null || true)
  if [ ${#ALL[@]} -gt 0 ]; then
    declare -A _seen
    MERGED=()
    for r in "${ALL[@]}" "${RELAYS[@]}"; do
      nr=$(echo "$r" | sed 's|/$||')
      if [ -z "${_seen[$nr]+x}" ]; then
        MERGED+=("$nr")
        _seen["$nr"]=1
      fi
    done
    unset _seen
    RELAYS=("${MERGED[@]}")
  fi
fi

echo "Looking up archives for: $URL"
echo ""

answered=0
for RELAY in "${RELAYS[@]}"; do
  if ! RESULTS=$(timeout 12 nak req -k 4554 -k 30041 -t r="$URL" --limit 10 "$RELAY" </dev/null 2>/dev/null); then
    continue
  fi
  answered=1
  while IFS= read -r event; do
    [[ -n "$event" ]] || continue
    jq -e --arg url "$URL" '(.kind==4554 or .kind==30041) and
      any(.tags[]; .[0]=="r" and .[1]==$url) and
      any(.tags[]; .[0]=="url" and (.[1]|startswith("https://")))' <<< "$event" >/dev/null || continue
    nak verify <<< "$event" >/dev/null 2>&1 || continue
    echo "=== $RELAY ==="
    echo "$event" | jq -c '{
      id: .id, kind,
      pubkey: .pubkey,
      created: (.created_at | todate),
      urls: [.tags[] | select(.[0]=="url") | .[1]],
      format: ([.tags[] | select(.[0]=="format") | .[1]] | first // "unknown"),
      size: ([.tags[] | select(.[0]=="size") | .[1]] | first // "?"),
      title: ([.tags[] | select(.[0]=="title") | .[1]] | first // ""),
      tool: ([.tags[] | select(.[0]=="tool") | .[1]] | first // "unknown")
    }' 2>/dev/null
    echo ""
  done <<< "$RESULTS"
done
if (( !answered )); then echo "No archive relay answered" >&2; exit 1; fi
