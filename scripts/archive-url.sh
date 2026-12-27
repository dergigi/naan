#!/usr/bin/env bash
# archive-url.sh — Archive a URL (web page or video), upload to Blossom, publish kind 4554
# Usage: archive-url.sh <url> [--video] [--hashtree] [--requester <pubkey>] [--dry-run]
#
# Pipeline: SingleFile → Blossom upload → (Hashtree) → Kind 4554 → OpenTimestamps
#
# Files over 50MB are automatically chunked via Hashtree for streaming support.
# Use --hashtree to force Hashtree chunking regardless of file size.
#
# Web pages are archived with SingleFile (headless Chrome).
# Video URLs are auto-detected and downloaded with yt-dlp.
#
# Requires: single-file, chromium, yt-dlp, nak, curl, jq, ots
# Optional: htree (hashtree-cli for chunked storage)
# Env: NSEC_FILE (path to nsec key)

set -euo pipefail

export PATH="/data/.npm-global/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARCHIVE_DIR="${ARCHIVE_DIR:-/data/.openclaw/agents/naan/workspace/archives}"
NSEC_FILE="${NSEC_FILE:-/data/.openclaw/agents/naan/workspace/.nostr-nsec.key}"
BLOSSOM_SERVERS=("https://blossom.primal.net" "https://cdn.hzrd149.com" "https://blossom.sovereignengineering.io" "https://haven.dergigi.com" "https://relay.dergigi.com")
# Default relay list (overridden by NIP-65 discovery if available)
RELAYS=("wss://relay.nostr.net" "wss://relay.damus.io" "wss://relay.primal.net" "wss://nos.lol")
NAAN_PUBKEY="d1ee2f8ee60e7b2496176963e9f710ca476c456f5f9be2bbe3b4f1e6c62052ff"

# Try NIP-65 outbox relay discovery for publishing
if [ -f "$SCRIPT_DIR/relay-discovery.sh" ]; then
  STATE_DIR="${STATE_DIR:-/data/.openclaw/agents/naan/workspace/.mention-state}"
  export STATE_DIR
  source "$SCRIPT_DIR/relay-discovery.sh"
  OUTBOX=()
  while IFS= read -r r; do
    [ -n "$r" ] && OUTBOX+=("$r")
  done < <(discover_outbox_relays "$NAAN_PUBKEY" 2>/dev/null || true)
  if [ ${#OUTBOX[@]} -gt 0 ]; then
    # Merge outbox + seed relays (dedup)
    declare -A _seen
    MERGED=()
    for r in "${OUTBOX[@]}" "${RELAYS[@]}"; do
      nr=$(echo "$r" | sed 's|/$||')
      if [ -z "${_seen[$nr]+x}" ]; then
        MERGED+=("$nr")
        _seen["$nr"]=1
      fi
    done
    unset _seen
    RELAYS=("${MERGED[@]}")
    echo "[NIP-65] Publishing to ${#RELAYS[@]} relays (${#OUTBOX[@]} from kind 10002)"
  fi
fi

CHROME_PATH="${CHROME_PATH:-/usr/bin/chromium}"
COOKIES_FILE="${COOKIES_FILE:-/data/.openclaw/agents/naan/workspace/.youtube-cookies.txt}"
HTREE_THRESHOLD=${HTREE_THRESHOLD:-52428800}  # 50MB default

URL=""
IS_VIDEO=false
FORCE_HASHTREE=false
DRY_RUN=false
REQUESTER_PUBKEY=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --video) IS_VIDEO=true; shift ;;
    --hashtree) FORCE_HASHTREE=true; shift ;;
    --requester) REQUESTER_PUBKEY="$2"; shift 2 ;;
    --dry-run) DRY_RUN=true; shift ;;
    -*) echo "Unknown option: $1" >&2; exit 1 ;;
    *) URL="$1"; shift ;;
  esac
done

if [ -z "$URL" ]; then
  echo "Usage: archive-url.sh <url> [--video] [--hashtree] [--requester <pubkey>] [--dry-run]" >&2
  exit 1
fi

# Auto-detect video URLs
if [[ "$URL" =~ (youtube\.com|youtu\.be|vimeo\.com|twitter\.com/.*/video|x\.com/.*/video|tiktok\.com|rumble\.com) ]]; then
  IS_VIDEO=true
fi

# Only scheduled requests resume. Checkpoint before each irreversible step.
JOB=${NAAN_JOB:-}
if [[ -n "$JOB" && -f "$JOB/capture" ]]; then
  ARCHIVED_FILE=$(jq -er .file "$JOB/capture")
  ARCHIVE_DIR=$(dirname "$ARCHIVED_FILE")
  TIMESTAMP=$(jq -er .time "$JOB/capture")
  TITLE=$(jq -r .title "$JOB/capture")
  FORMAT=$(jq -r .format "$JOB/capture")
  META_FILE=$(jq -r .meta "$JOB/capture")
else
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

  echo "[1/3] Downloading video with yt-dlp..."
  export PATH="/data/.deno/bin:$PATH"
  yt-dlp \
    --no-playlist \
    -f "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best" \
    --merge-output-format mp4 \
    --remote-components ejs:github \
    -o "$OUTPUT_TEMPLATE" \
    --write-info-json \
    "${COOKIE_ARGS[@]}" \
    "$URL" 2>&1

  # Find the downloaded file (yt-dlp resolves the extension)
  ARCHIVED_FILE=$(find "$ARCHIVE_DIR" -name "${SAFE_NAME}_${TIMESTAMP}.*" ! -name "*.info.json" -type f -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | cut -d' ' -f2-)
  META_FILE="${ARCHIVE_DIR}/${SAFE_NAME}_${TIMESTAMP}.info.json"
  TITLE=$(jq -r '.title // empty' "$META_FILE" 2>/dev/null || echo "")
  FORMAT="mp4"

else
  ARCHIVED_FILE="${ARCHIVE_DIR}/${SAFE_NAME}_${TIMESTAMP}.html"
  echo "[1/3] Saving web page with SingleFile (headless Chrome)..."
  single-file \
    --browser-script "$SCRIPT_DIR/reject-consent.js" \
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
  if [[ "$TITLE" == "Just a moment..." || "$TITLE" == "Attention Required! | Cloudflare" || "$TITLE" == "Access denied | "* ]]; then
    echo "Capture stopped at a challenge page. File retained locally." >&2
    exit 1
  fi
  FORMAT="html"
fi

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
echo "Size:     $FILESIZE bytes ($(numfmt --to=iec $FILESIZE))"
echo "MIME:     $MIMETYPE"
echo "Title:    ${TITLE:-<none>}"
echo ""

if [ "$DRY_RUN" = true ]; then
  echo "[DRY RUN] Would upload to Blossom and publish kind 4554"
  echo "File: $ARCHIVED_FILE"
  exit 0
fi

# Upload to Blossom servers
if [[ -n "$JOB" ]]; then
  if [[ -f "$JOB/capture" ]]; then
    jq -e --arg x "$SHA256" '.hash==$x' "$JOB/capture" >/dev/null || { echo "Stored capture changed" >&2; exit 1; }
  else
    jq -n --arg file "$ARCHIVED_FILE" --arg time "$TIMESTAMP" --arg title "$TITLE" \
      --arg format "$FORMAT" --arg meta "${META_FILE:-}" --arg hash "$SHA256" \
      '{file:$file,time:$time,title:$title,format:$format,meta:$meta,hash:$hash}' > "$JOB/capture.tmp"
    mv "$JOB/capture.tmp" "$JOB/capture"
  fi
fi
NSEC=$(cat "$NSEC_FILE")
BLOSSOM_URLS=()

echo "[2/3] Uploading to Blossom..."
for SERVER in "${BLOSSOM_SERVERS[@]}"; do
  mirror="$JOB/${SERVER#https://}"
  if [[ -n "$JOB" && -s "$mirror" ]]; then
    BLOSSOM_URLS+=("$(cat "$mirror")")
    continue
  fi
  if [[ -n "$JOB" && -s "$JOB/signed" ]]; then continue; fi
  if BLOB_URL=$(NSEC_FILE="$NSEC_FILE" bash "$SCRIPT_DIR/blossom-upload.sh" "$ARCHIVED_FILE" "$SERVER" | jq -er '.url'); then
    if [[ -n "$JOB" ]]; then
      printf '%s\n' "$BLOB_URL" > "$mirror.tmp"
      mv "$mirror.tmp" "$mirror"
    fi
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

# Hashtree chunking for large files (or when forced)
HTREE_ROOT=""
HTREE_BIN="${HTREE:-htree}"
USE_HASHTREE=false

if [ "$FORCE_HASHTREE" = true ]; then
  USE_HASHTREE=true
elif [ "$FILESIZE" -ge "$HTREE_THRESHOLD" ]; then
  USE_HASHTREE=true
fi

if [ "$USE_HASHTREE" = true ]; then
  if command -v "$HTREE_BIN" &>/dev/null; then
    echo ""
    echo "[2.5] Chunking with Hashtree (file >= $(numfmt --to=iec $HTREE_THRESHOLD) or forced)..."
    HTREE_OUTPUT=$(bash "$SCRIPT_DIR/hashtree-upload.sh" "$ARCHIVED_FILE" 2>&1) || true
    echo "$HTREE_OUTPUT"
    # Last line of hashtree-upload.sh output is the root hash
    HTREE_ROOT=$(echo "$HTREE_OUTPUT" | tail -1)
    if [ -n "$HTREE_ROOT" ] && [[ "$HTREE_ROOT" =~ ^[a-f0-9]{64}$ ]]; then
      FILENAME=$(basename "$ARCHIVED_FILE")
      echo "  Hashtree root: $HTREE_ROOT"
      echo "  Viewer: https://files.iris.to/#/$HTREE_ROOT/$FILENAME"
    else
      echo "  WARNING: Hashtree chunking failed or returned invalid hash (non-fatal)" >&2
      HTREE_ROOT=""
    fi
  else
    echo "  NOTE: htree not installed, skipping Hashtree chunking" >&2
  fi
fi

# Build kind 4554 event and publish
echo ""
echo "[3/3] Publishing kind 4554 to Nostr..."

TAG_ARGS=()
for BURL in "${BLOSSOM_URLS[@]}"; do
  TAG_ARGS+=(-t "url=$BURL")
done
# nak splits command-line tag values at semicolons. Preserve the full source URL.
SOURCE=$(jq -nc --arg url "$URL" '{tags:[["r",$url]]}')
if [[ -n "${NAAN_REQUEST_ID:-}" ]]; then TAG_ARGS+=(-t "e=$NAAN_REQUEST_ID"); fi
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
# Include Hashtree root if chunking was successful
if [ -n "$HTREE_ROOT" ]; then
  TAG_ARGS+=(-t "hashtree=$HTREE_ROOT")
fi

# nak event publishes to relays given as positional args
[ -n "$NSEC" ] || exit 1
if [[ -n "$JOB" && -s "$JOB/signed" ]]; then
  SIGNED=$(cat "$JOB/signed")
else
  SIGNED=$(NOSTR_SECRET_KEY="$NSEC" nak event -k 4554 "${TAG_ARGS[@]}" --ts "$TIMESTAMP" -c "" <<< "$SOURCE")
  if [[ -n "$JOB" ]]; then
    printf '%s\n' "$SIGNED" > "$JOB/signed.tmp"
    mv "$JOB/signed.tmp" "$JOB/signed"
  fi
fi
nak verify <<< "$SIGNED"
EVENT_ID=$(jq -er '.id | select(test("^[a-f0-9]{64}$"))' <<< "$SIGNED")
# A publisher exit code cannot tell us whether a viewer can retrieve the receipt.
read_back() {
  local relay found
  for relay in wss://relay.primal.net wss://relay.nostr.net wss://relay.damus.io wss://nostr.wine; do
    if found=$(timeout 8 nak req -i "$EVENT_ID" --limit 1 "$relay" </dev/null 2>/dev/null) &&
       jq -es --arg id "$EVENT_ID" 'length==1 and .[0].id==$id' <<< "$found" >/dev/null &&
       nak verify <<< "$found" >/dev/null 2>&1; then
      echo "Verified receipt $EVENT_ID on $relay"
      return 0
    fi
  done
  return 1
}
timeout 60 nak event "${RELAYS[@]}" <<< "$SIGNED" || echo "Checking for partial relay acceptance" >&2
if ! read_back; then
  echo "Receipt $EVENT_ID not retrievable from viewer relays" >&2
  exit 1
fi

# Build and publish kind 30041 (parametrized replaceable archive announcement)
echo ""
echo "[3.5] Publishing kind 30041 archive announcement..."

TAG_ARGS_30041=()
TAG_ARGS_30041+=(-t "d=$SHA256")
[ -n "$TITLE" ] && TAG_ARGS_30041+=(-t "title=$TITLE")
TAG_ARGS_30041+=(-t "x=$SHA256")
for BURL in "${BLOSSOM_URLS[@]}"; do
  TAG_ARGS_30041+=(-t "url=$BURL")
done
TAG_ARGS_30041+=(-t "m=$MIMETYPE")
TAG_ARGS_30041+=(-t "size=$FILESIZE")
TAG_ARGS_30041+=(-t "alt=Web archive of $URL")
TAG_ARGS_30041+=(-t "archived_at=$TIMESTAMP")
TAG_ARGS_30041+=(-t "client=naan")
TAG_ARGS_30041+=(-t "t=web-archive")
if [ -n "$REQUESTER_PUBKEY" ]; then
  TAG_ARGS_30041+=(-t "p=${REQUESTER_PUBKEY};;requester")
fi
if [ -n "$HTREE_ROOT" ]; then
  TAG_ARGS_30041+=(-t "hashtree=$HTREE_ROOT")
fi

# The primary receipt is already published. A secondary relay rejection
# must not skip its timestamp or report the capture itself as failed.
if SIGNED=$(NOSTR_SECRET_KEY="$NSEC" nak event -k 30041 "${TAG_ARGS_30041[@]}" --ts "$TIMESTAMP" -c "" <<< "$SOURCE") &&
   EVENT_ID_30041=$(jq -er '.id | select(test("^[a-f0-9]{64}$"))' <<< "$SIGNED") &&
   nak event "${RELAYS[@]}" <<< "$SIGNED"; then
  echo "  Kind 30041 event: $EVENT_ID_30041"
else
  EVENT_ID_30041=failed
  echo "  WARNING: Announcement failed. Receipt $EVENT_ID was published." >&2
fi

# Publish NIP-71 video event (kind 34235/34236) for video archives
NIP71_EVENT_ID=""
if [ "$IS_VIDEO" = true ]; then
  echo ""
  echo "[4/5] Publishing NIP-71 video event..."
  BLOSSOM_URLS_FILE=$(mktemp)
  printf '%s\n' "${BLOSSOM_URLS[@]}" > "$BLOSSOM_URLS_FILE"
  SCRIPT_DIR_NIP71="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  NIP71_OUTPUT=$(bash "$SCRIPT_DIR_NIP71/publish-nip71.sh" "$ARCHIVED_FILE" "$META_FILE" "$URL" "$BLOSSOM_URLS_FILE" "$HTREE_ROOT" "$REQUESTER_PUBKEY" 2>&1) || true
  echo "$NIP71_OUTPUT"
  NIP71_EVENT_ID=$(echo "$NIP71_OUTPUT" | tail -1)
  [[ "$NIP71_EVENT_ID" =~ ^[a-f0-9]{64}$ ]] || NIP71_EVENT_ID=""
  rm -f "$BLOSSOM_URLS_FILE"
fi

# Submit to OpenTimestamps (NIP-03)
echo ""
echo "[$([ "$IS_VIDEO" = true ] && echo "5/5" || echo "4/4")] Submitting to OpenTimestamps..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OTS_STATUS=failed
if bash "$SCRIPT_DIR/ots-stamp.sh" "$EVENT_ID" 2>&1; then
  OTS_STATUS=pending
  echo "  OTS proof pending — run ots-upgrade.sh later to finalize"
else
  echo "  WARNING: OTS stamping failed (non-fatal)" >&2
fi

# Also stamp the NIP-71 event if it was published
if [ -n "$NIP71_EVENT_ID" ] && [ "$NIP71_EVENT_ID" != "null" ]; then
  if bash "$SCRIPT_DIR/ots-stamp.sh" "$NIP71_EVENT_ID" 2>&1; then
    echo "  NIP-71 event OTS proof pending"
  fi
fi

echo ""
echo "=== Archive Complete ==="
echo "Event:    $EVENT_ID"
echo "30041:    $EVENT_ID_30041"
if [ -n "$NIP71_EVENT_ID" ] && [ "$NIP71_EVENT_ID" != "null" ]; then
  echo "NIP-71:   $NIP71_EVENT_ID"
fi
if [ -n "$HTREE_ROOT" ]; then
  FILENAME=$(basename "$ARCHIVED_FILE")
  echo "Hashtree: $HTREE_ROOT"
  echo "Viewer:   https://files.iris.to/#/$HTREE_ROOT/$FILENAME"
fi
echo "Blossom:  ${BLOSSOM_URLS[*]}"
echo "Original: $URL"
echo "OTS:      $OTS_STATUS"
