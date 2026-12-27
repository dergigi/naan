#!/usr/bin/env bash
# Offline pipeline. Only use real nak for signing with a disposable key.
set -euo pipefail
export BOX=$(mktemp -d)
trap 'rm -rf "$BOX"' EXIT
export REAL_NAK=$(command -v nak)
export ARCHIVE_DIR="$BOX/archive" OTS_DIR="$BOX/proofs" NSEC_FILE="$BOX/key"
openssl rand -hex 32 > "$NSEC_FILE"
cmp scripts/reject-consent.js naan-archiver/scripts/reject-consent.js
cp scripts/reject-consent.js scripts/{archive-url,blossom-upload,ots-stamp}.sh "$BOX"
sed -i.bak '/^export PATH=/d' "$BOX"/*.sh
cat > "$BOX/nak" <<'SH'
#!/usr/bin/env bash
if [[ $1 == verify ]]; then exec "$REAL_NAK" "$@"; fi
if [[ $1 == req ]]; then
  [[ $2 == -i && -f "$BOX/events" && -z "${HIDE:-}" ]] || exit 1
  jq -sc --arg id "$3" 'map(select(.id==$id))|first // empty' "$BOX/events"
  exit
fi
if [[ $2 == wss:* ]]; then
  IFS= read -r event
  if [[ $(jq -r .kind <<< "$event") == "${REJECT:-none}" ]]; then exit 123; fi
  echo "$event" >> "$BOX/events"
elif [[ $2 == --kind || $2 == -k ]]; then
  exec "$REAL_NAK" "$@"
else
  exit 1
fi
SH
cat > "$BOX/curl" <<'SH'
#!/usr/bin/env bash
set -eu
echo put >> "$BOX/puts"
read -r header
echo "${header##* }" | openssl base64 -d -A | jq -e '.kind==24242' >/dev/null
case "$*" in
 *hzrd*) echo '<html>Unavailable</html>'; exit ;;
 *sovereign*) echo '{"sha256":"wrong","url":"https://bad.example"}'; exit ;;
esac
file=${!#}
sha=$(sha256sum "${file#@}" | cut -d' ' -f1)
jq -nc --arg sha "$sha" '{sha256:$sha,url:("https://mirror.example/"+$sha)}'
SH
cat > "$BOX/single-file" <<'SH'
#!/usr/bin/env bash
[[ $1 == --browser-script && $2 == "$BOX/reject-consent.js" && -s $2 ]] || exit 1
echo "<title>${TITLE:-Fixture}</title>" > "${!#}"
SH
printf "%s\n" "#!/usr/bin/env bash" 'touch "$3.ots"' > "$BOX/ots"
chmod +x "$BOX"/{curl,nak,single-file,ots}
export PATH="$BOX:$PATH"
bash "$BOX/archive-url.sh" https://fixture.invalid > "$BOX/log"
jq -es 'map(.kind)==[4554,30041] and all(.[]; [.tags[]|select(.[0]=="url")]|length==3)' "$BOX/events"
grep -q "✓ https://blossom.primal.net" "$BOX/log"
id=$(head -1 "$BOX/events" | jq -r .id)
grep -F "Event:    $id" "$BOX/log"
test -f "$OTS_DIR/$id.ots"
if TITLE='Just a moment...' bash "$BOX/archive-url.sh" https://fixture.invalid > "$BOX/log"; then exit 1; fi
test "$(wc -l < "$BOX/events")" -eq 2
REJECT=30041 bash "$BOX/archive-url.sh" https://fixture.invalid > "$BOX/log"
grep -q '^30041: *failed' "$BOX/log"
grep -q '^OTS: *pending' "$BOX/log"
if REJECT=4554 bash "$BOX/archive-url.sh" https://fixture.invalid > "$BOX/log"; then exit 1; fi
# A false positive publish exit must fail. Retry the exact signature without new PUTs.
export NAAN_JOB="$BOX/job" NAAN_REQUEST_ID=$(openssl rand -hex 32)
mkdir "$NAAN_JOB"
if HIDE=1 bash "$BOX/archive-url.sh" https://retry.invalid > "$BOX/log"; then exit 1; fi
puts=$(wc -l < "$BOX/puts")
before=$(tail -1 "$BOX/events" | jq -r .id)
bash "$BOX/archive-url.sh" https://retry.invalid > "$BOX/log"
test "$puts" = "$(wc -l < "$BOX/puts")"
grep -F "Verified receipt $before" "$BOX/log"
jq -e --arg id "$NAAN_REQUEST_ID" 'any(.tags[]; .==["e",$id])' "$NAAN_JOB/signed"
