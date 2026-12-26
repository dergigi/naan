#!/usr/bin/env bash
# blossom-upload.sh — Upload a file to Blossom server with BUD-02 auth
# Usage: blossom-upload.sh <file> [blossom_server_url]

source "$(dirname "$0")/naan-common.sh"

FILE="${1:?Usage: blossom-upload.sh <file> [server_url]}"
SERVER="${2:-${BLOSSOM_SERVERS_ARRAY[0]}}"

if [ ! -f "$FILE" ]; then
  echo "Error: File not found: $FILE" >&2
  exit 1
fi

NSEC=$(_read_nsec)
[ -n "$NSEC" ] || exit 1
SHA256=$(sha256sum "$FILE" | awk '{print $1}')
FILESIZE=$(wc -c < "$FILE" | tr -d " ")
MIMETYPE=$(file --mime-type -b "$FILE")
FILENAME=$(basename "$FILE")

NOW=$(date +%s)
EXPIRY=$((NOW + 300))

AUTH_EVENT=$(NOSTR_SECRET_KEY="$NSEC" nak event \
  --kind 24242 \
  -t t=upload \
  -t x="$SHA256" \
  -t expiration="$EXPIRY" \
  --content "Upload $FILENAME" \
  </dev/null)

AUTH_B64=$(printf '%s' "$AUTH_EVENT" | base64 | tr -d '\r\n')

RESPONSE=$(curl -fsS --connect-timeout 8 --max-time 120 -X PUT \
  "${SERVER}/upload" \
  -H @- <<< "Authorization: Nostr ${AUTH_B64}" \
  -H "Content-Type: ${MIMETYPE}" \
  -H "X-SHA-256: ${SHA256}" \
  --data-binary "@${FILE}")

if echo "$RESPONSE" | jq -e --arg sha "$SHA256" '.sha256 == $sha and (.url | startswith("https://"))' > /dev/null 2>&1; then
  echo "$RESPONSE" | jq -c --arg sha "$SHA256" --arg size "$FILESIZE" --arg mime "$MIMETYPE" \
    '. + {sha256: $sha, size: ($size | tonumber), mime: $mime}'
else
  echo "Error uploading to $SERVER:" >&2
  exit 1
fi
