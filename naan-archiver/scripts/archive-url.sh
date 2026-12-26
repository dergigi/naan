#!/usr/bin/env bash
# archive-url.sh — Archive a URL, upload to Blossom, publish kind 4554, stamp with OTS
# Usage: archive-url.sh <url> [--video] [--requester <pubkey>] [--dry-run]
#
# Pipeline: SingleFile/yt-dlp → Blossom upload → Kind 4554 → OpenTimestamps
#
# Configuration: naan.conf in workspace root (see SKILL.md for format)
# Requires: nak, curl, jq, sha256sum, single-file-cli + chromium
# Video: yt-dlp

source "$(dirname "$0")/naan-common.sh"

URL=""
IS_VIDEO=false
DRY_RUN=false
REQUESTER_PUBKEY=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --video) IS_VIDEO=true; shift ;;
    --requester) REQUESTER_PUBKEY="$2"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    -*) echo "Unknown option: $1" >&2; exit 1 ;;
    *) URL="$1"; shift ;;
  esac
done

if [ -z "$URL" ]; then
  echo "Usage: archive-url.sh <url> [--video] [--requester <pubkey>] [--dry-run]" >&2
  exit 1
fi

# Auto-detect video URLs
if [[ "$URL" =~ (youtube\.com|youtu\.be|vimeo\.com|twitter\.com/.*/video|x\.com/.*/video|tiktok\.com|rumble\.com) ]]; then
  IS_VIDEO=true
fi

mkdir -p "$ARCHIVE_DIR"
ARCHIVE_DIR=$(mktemp -d "$ARCHIVE_DIR/capture.XXXXXXXX")
TIMESTAMP=$(date +%s)
SAFE_NAME=$(echo "$URL" | sed 's|https\?://||;s|[^a-zA-Z0-9]|_|g' | head -c 80)

echo "=== NAAN Archive ==="
echo "URL: $URL"
echo "Type: $([ "$IS_VIDEO" = true ] && echo "video" || echo "web page")"
echo ""

if [ "$IS_VIDEO" = true ]; then
  OUTPUT_TEMPLATE="${ARCHIVE_DIR}/${SAFE_NAME}_${TIMESTAMP}.%(ext)s"
  COOKIE_ARGS=()
  if [ -f "$COOKIES_FILE" ]; then
    COOKIE_ARGS=(--cookies "$COOKIES_FILE")
  fi

  echo "[1/4] Downloading video with yt-dlp..."
  yt-dlp \
    --no-playlist \
    -f "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best" \
    --merge-output-format mp4 \
    -o "$OUTPUT_TEMPLATE" \
    --write-info-json \
    "${COOKIE_ARGS[@]}" \
    "$URL" 2>&1

  ARCHIVED_FILE=$(find "$ARCHIVE_DIR" -name "${SAFE_NAME}_${TIMESTAMP}.*" ! -name "*.info.json" -type f -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | cut -d' ' -f2-)
  META_FILE="${ARCHIVE_DIR}/${SAFE_NAME}_${TIMESTAMP}.info.json"
  TITLE=$(jq -r '.title // empty' "$META_FILE" 2>/dev/null || echo "")
  FORMAT="mp4"

else
  ARCHIVED_FILE="${ARCHIVE_DIR}/${SAFE_NAME}_${TIMESTAMP}.html"
  echo "[1/4] Saving web page with SingleFile (headless Chrome)..."
  single-file \
    --browser-script "$NAAN_SCRIPT_DIR/reject-consent.js" \
    --browser-executable-path "$CHROME_PATH" \
    --browser-arg "--no-sandbox" \
    --browser-wait-until "networkIdle" \
    --browser-load-max-time 30000 \
    --browser-capture-max-time 30000 \
    "$URL" "$ARCHIVED_FILE" 2>&1

  if [ ! -f "$ARCHIVED_FILE" ] || [ ! -s "$ARCHIVED_FILE" ]; then
    echo "ERROR: SingleFile failed to archive $URL" >&2
    exit 1
  fi

  TITLE=$(grep -Eio '<title[^>]*>[^<]+' "$ARCHIVED_FILE" | sed -n '1s/^[^>]*>//p' || true)
  if [[ "$TITLE" == "Just a moment..." || "$TITLE" == "Attention Required! | Cloudflare" ]]; then
    echo "Capture stopped at a challenge page. File retained locally." >&2
    exit 1
  fi
  FORMAT="html"
fi

if [ ! -f "$ARCHIVED_FILE" ] || [ ! -s "$ARCHIVED_FILE" ]; then
  echo "ERROR: Archive failed — no output file" >&2
  exit 1
fi

SHA256=$(sha256sum "$ARCHIVED_FILE" | awk '{print $1}')
FILESIZE=$(wc -c < "$ARCHIVED_FILE" | tr -d " ")
MIMETYPE=$(file --mime-type -b "$ARCHIVED_FILE")

echo ""
echo "Archived: $(basename "$ARCHIVED_FILE")"
echo "SHA-256:  $SHA256"
echo "Size:     $FILESIZE bytes ($(numfmt --to=iec "$FILESIZE"))"
echo "MIME:     $MIMETYPE"
echo "Title:    ${TITLE:-<none>}"
echo ""

if [ "$DRY_RUN" = true ]; then
  echo "[DRY RUN] Would upload to Blossom and publish kind 4554"
  echo "File: $ARCHIVED_FILE"
  exit 0
fi

# Upload to Blossom servers
NSEC=$(_read_nsec)
BLOSSOM_URLS=()

echo "[2/4] Uploading to Blossom..."
for SERVER in "${BLOSSOM_SERVERS_ARRAY[@]}"; do
  if BLOB_URL=$(NSEC_FILE="$NSEC_FILE" bash "$NAAN_SCRIPT_DIR/blossom-upload.sh" "$ARCHIVED_FILE" "$SERVER" | jq -er '.url'); then
    echo "  ✓ $SERVER → $BLOB_URL"
    BLOSSOM_URLS+=("$BLOB_URL")
  else
    echo "  ✗ $SERVER failed" >&2
  fi
done

if [ ${#BLOSSOM_URLS[@]} -eq 0 ]; then
  echo "ERROR: Failed to upload to any Blossom server" >&2
  exit 1
fi

# Build kind 4554 event and publish
echo ""
echo "[3/4] Publishing kind 4554 to Nostr..."

TAG_ARGS=()
for BURL in "${BLOSSOM_URLS[@]}"; do
  TAG_ARGS+=(-t "url=$BURL")
done
TAG_ARGS+=(-t "r=$URL")
TAG_ARGS+=(-t "x=$SHA256")
TAG_ARGS+=(-t "m=$MIMETYPE")
TAG_ARGS+=(-t "format=$FORMAT")
TAG_ARGS+=(-t "size=$FILESIZE")
[ -n "$TITLE" ] && TAG_ARGS+=(-t "title=$TITLE")
TAG_ARGS+=(-t "archived-at=$TIMESTAMP")
TAG_ARGS+=(-t "tool=naan")
# Include requester pubkey if provided
if [ -n "$REQUESTER_PUBKEY" ]; then
  TAG_ARGS+=(-t "p=${REQUESTER_PUBKEY};;requester")
fi

[ -n "$NSEC" ] || exit 1
SIGNED=$(NOSTR_SECRET_KEY="$NSEC" nak event -k 4554 "${TAG_ARGS[@]}" --ts "$TIMESTAMP" -c "" </dev/null)
EVENT_ID=$(jq -er '.id | select(test("^[a-f0-9]{64}$"))' <<< "$SIGNED")
nak event "${RELAYS_ARRAY[@]}" <<< "$SIGNED"

# Submit to OpenTimestamps
echo ""
echo "[4/4] Submitting to OpenTimestamps..."
if command -v ots &>/dev/null; then
  if bash "$NAAN_SCRIPT_DIR/ots-stamp.sh" "$EVENT_ID" 2>&1; then
    OTS_STATUS=pending
  echo "  OTS proof pending — run ots-upgrade.sh later to finalize"
  else
    echo "  WARNING: OTS stamping failed (non-fatal)" >&2
  fi
else
  echo "  ots not installed, skipping timestamp"
fi

echo ""
echo "=== Archive Complete ==="
echo "Event:    $EVENT_ID"
echo "Blossom:  ${BLOSSOM_URLS[*]}"
echo "Original: $URL"
