# 🫓 NAAN — Nostr Autonomous Archiving Node

A decentralized Internet Archive built on Nostr + Blossom. No single point of failure. Content-addressed storage. Censorship-resistant by design.

NAAN nodes are agents that download, archive, and re-upload web content to [Blossom](https://github.com/hzrd149/blossom) servers, then publish archive receipts as [kind 4554](https://github.com/fiatjaf/nostr-web-archiver) events on Nostr relays — creating a queryable, decentralized index of preserved content.

## Quick start

Use Bash, Git and Node.js 24 or newer with npm. The first command installs dependencies from the lockfile. You can run the viewer and the worker independently.

```sh
git clone https://github.com/dergigi/naan.git
cd naan
./naan viewer
```

Open [localhost:4173](http://localhost:4173). The browser reads signed receipts from public Nostr relays and loads captures from Blossom. You need internet access. You don't need an archiver key, database or hosting account. Stop with Ctrl+C.

### Host a viewer as an nsite

Run `./naan nsite` to build **site/nsite/dist**. This command works without a key and publishes nothing. The folder contains the static viewer, including search, requests, timelines and replay. Publish only that folder. The worker runs separately.

To publish with [nsyte](https://github.com/sandwichfarm/nsyte#quick-start), configure a dedicated site signer once. Check the publishing identity, relays and Blossom servers before deploying. Publishing can replace the existing site for that identity.

```sh
./naan nsite
(cd site/nsite && nsyte init)
# Replace this origin with the public URL of your gateway or domain.
NAAN_ORIGIN=https://archive.example.org bash scripts/deploy-nsite.sh
```

The last command rebuilds and runs `nsyte deploy ./dist` inside `site/nsite`. Repeat it to update. Keep the signer and configuration outside dist. If migrating an older installation, initialize the new directory first. The script no longer reads NSEC_FILE.

Static links use `#/archive/<event-id>` with optional `/mirror/<number>`. A visitor's browser resolves the receipt even when the gateway cannot rewrite paths. Social crawlers see one shared NAAN card because the fragment stays in the browser. Set NAAN_ORIGIN when building to give crawlers an absolute image URL.

### Host a viewer with per-capture previews

```sh
NAAN_ORIGIN=https://archive.example.org PORT=4173 ./naan viewer
```

Point your HTTPS reverse proxy at `127.0.0.1:4173` and forward all paths. Set HOST only if you intend to listen on another interface. Install Google Chrome or set CHROME_PATH to a Chromium executable for capture-specific images. A missing renderer falls back to the NAAN card. The server renders one preview at a time. Stop before rebuilding in the same checkout.

### Request a capture

Choose **Request an archive** and enter a public HTTP or HTTPS URL. **Send public request** publishes the URL including its query string. Never include a private link or token. Use a one-time browser key or select a Nostr browser signer. The viewer remembers the last confirmed request on this device. Reopen the dialog and choose **Check for a capture**. A relay acknowledgement means a relay accepted the request. A node still has to save the page.

Clients sign a kind 17 event with content 📚, one `["r", "https://example.org/"]` tag and `["t", "naan"]`. The lightweight node verifies the signature and checks for a newer receipt. After a successful upload it publishes kind 4554 with the source (`r`), request ID (`e`), requester (`p`), SHA-256 (`x`) and mirrors (`url`). Other nodes may skip requests, including previously archived pages. Multiple nodes can capture the same page. Older receipts may omit the request ID, so the viewer distinguishes a later capture from a direct response.

### Run an archival node

```sh
./naan node --dry-run
```

This checks public relays once without creating a key, fetching requested pages or publishing anything. Before going live, use a dedicated user on an isolated host without access to private networks or credentials. **Anyone can send requests.** Your node uses bandwidth, contacts external sites and publishes public copies under its own identity.

```sh
./naan node --publish
```

Leave it running or stop with Ctrl+C. No schedule is installed. Back up `~/.naan/node.key` privately (mode 600). Keep the processed request markers in `~/.naan/processed`. To change the directory set NAAN_DATA to an absolute path outside the checkout. NAAN_BLOSSOM accepts space-separated HTTPS origins and defaults to blossom.primal.net and cdn.hzrd149.com.

The node asks each relay for up to 100 tagged requests from the last 24 hours, tries up to three jobs per pass and waits a minute between passes. Failed jobs wait 15 minutes before retrying while running. This worker saves static HTML (5 MiB) with up to 24 optional images and stylesheets (12 MiB total). It uses public IPv4 addresses and runs no page scripts. For browser rendering or video, see the advanced scripts below.

## Search and operations

[Open the index](https://naan.dergigi.com). Typing filters recent results locally. Submitting a URL sends HTTP and HTTPS variants to public relays. Select **Open archive** to read saved HTML. A URL with multiple captures has a calendar. Choose a marked day or use the reader arrows to change versions. Dates use UTC. Use the copy icon to share the selected capture. A link such as [this archived article](https://naan.dergigi.com/archive/7639100e3a674ae0e95ef69cf8713af4124a3b369855cbe8da54d52f53f5070d) resolves its signed receipt on the configured relays. Recipients need access to a relay with that event and a working mirror.

**Clean** hides recognized consent dialogs, newsletter popups and associated scroll locks. Tap the wand and choose an element to hide it. Use the undo arrow to restore it. **Reader** uses Mozilla Readability to extract article text and saved images, falling back to Clean if extraction fails. **Original** restores the saved layout with the same sandbox restrictions. Switching views or dates clears manual edits. Shared links open in Clean. None of these changes alter the file or receipt.

The sandboxed reader supports HTML, ZIPs with an HTML entry point, and WACZ packages with a plain CDX or CDXJ index and individually gzipped response records. Downloads and cumulative extraction are each limited to 32 MiB. Mirrors must permit HTTPS browser access. Archived scripts and live resources stay disabled. NAAN injects its own viewing tools and scroll listener into the isolated reader to collapse the toolbar. Scroll up or tap the date to restore it. Select a receipt to see other copies and the publisher. A signed hash can be compared with the SHA-256 of a downloaded file. Archive availability depends on the mirrors.

### Sharing previews

Share `/archive/<event-id>` or `/archive/<event-id>/mirror/<number>`. These paths replace fragment URLs. The standalone viewer and Vercel serve capture metadata before JavaScript runs. The reader rechecks the signed receipt in the browser. The image at `/preview/<event-id>.png` represents the same capture across mirrors.

The preview function looks up public event IDs on the reader relays and relay.ditto.pub. It caches verified receipts for up to 24 hours within the NAAN project. It accepts content-addressed paths on blossom.primal.net, cdn.hzrd149.com and haven.dergigi.com, plus Primal’s matching storage redirect. It checks the SHA-256 digest and renders the saved HTML in an offline frame. It never visits the live source. Videos use a hash-verified poster from the signed receipt when available. Poster lookups also support nostr.download and never fetch the video. Files that cannot be previewed get a title card. If the receipt or renderer is unavailable, the homepage card is the fallback.

Run `node render-card.mjs` from `site/` to refresh the homepage card. Static deployments need a fallback to index.html for reader paths. Capture-specific previews require the server functions.

### Deployment

The Vercel project builds from `site/` on master. Run `npm ci && npm test && npm run build` there. For browser tests, start `npm run preview` after building and run `npm run test:reader` with Chrome installed. Run `bash tests/archive.sh` from the repository root for offline capture and publishing fixtures with disposable keys and local command substitutes.

For new HTML captures, SingleFile runs `scripts/reject-consent.js` in the browser. It looks for a visible, explicitly labeled rejection button on supported consent banners for up to five seconds while the document loads. Missing or ambiguous controls are left alone. Test with `CHROME_PATH=/path/to/chromium bash tests/consent.sh` using SingleFile with `--browser-script` support.

The production archiver runs separately. Deploy `scripts/` together on the worker, keeping its key file, cookies, state directories and archives in place. Check Bash 4+, GNU utilities including timeout, curl, jq, Chromium, SingleFile and a nak version supporting NOSTR_SECRET_KEY. Check scheduler logs for both mention and reaction jobs. The default reaction window is 30 minutes. Use a separate STATE_DIR and --dry-run for historical inspection. Review missed requests before any backfill. The Vercel build neither updates the worker nor signs nsite deployments.

### OpenClaw monitor status

The Linux reaction monitor needs `flock`, GNU `timeout` and `nak verify`. Its final status distinguishes idle and successful runs (exit 0), failures (exit 1) and partial success (exit 2). Individual relay query errors are counted separately. A total outage fails the run. Use a separate STATE_DIR and `--dry-run` for inspection.

Scheduled attempts are limited to three per signed request ID. Keep `.archive-reaction-state/jobs/` with the archives when moving a node. Each job records its attempt count, capture metadata, successful mirror URLs and signed receipt. A retry rechecks for an existing receipt before resuming. After exhaustion inspect the request, relay availability and stored files before any manual recovery. Never delete the processed list to trigger a retry.

## Advanced capture pipeline

```
URL → Download → SHA-256 → Blossom Upload → (Hashtree) → Kind 4554 Event → Nostr Relays
```

1. **Download** — Web pages via [SingleFile](https://github.com/nicehash/nicehash-monolith) (headless Chrome), videos via [yt-dlp](https://github.com/yt-dlp/yt-dlp)
2. **Hash** — SHA-256 for content-addressed integrity
3. **Upload** — Push to multiple Blossom servers for redundancy
4. **Chunk** — Files over 50MB are automatically split via [Hashtree](https://hashtree.cc) for streaming and P2P delivery
5. **Publish** — Announce the archive on Nostr with full metadata (kind 4554)
6. **Discover** — Anyone can query relays for archived content by URL

## Scripts

### `archive-url.sh`

Full archiving pipeline. Downloads content, uploads to Blossom, publishes to Nostr.

```bash
# Archive a web page
bash scripts/archive-url.sh https://example.com/article

# Archive a video (auto-detected for YouTube, Vimeo, Twitter, TikTok, Rumble)
bash scripts/archive-url.sh https://youtube.com/watch?v=dQw4w9WgXcQ

# Force video mode
bash scripts/archive-url.sh https://example.com/video.mp4 --video

# Dry run (download only, no upload/publish)
bash scripts/archive-url.sh https://example.com --dry-run

# Force Hashtree chunking regardless of file size
bash scripts/archive-url.sh https://example.com/large-page --hashtree
```

### `hashtree-upload.sh`

Chunk a file into a Merkle tree via Hashtree and push all chunks to Blossom servers. Returns the tree root hash. Used automatically by `archive-url.sh` for files over 50MB.

```bash
bash scripts/hashtree-upload.sh large-video.mp4
bash scripts/hashtree-upload.sh archive.html --dry-run
```

### `blossom-upload.sh`

Upload a single file to a Blossom server with NIP-98 authorization.

```bash
bash scripts/blossom-upload.sh archive.html
bash scripts/blossom-upload.sh video.mp4 https://cdn.hzrd149.com
```

### `monitor-mentions.sh`

Monitor public Nostr mentions tagging NAAN and auto-archive URLs. Access is controlled by configurable tiers: `owner` (owner only), `friends` (mutual follows), `followers` (anyone following the owner), `follows` (anyone the owner follows, default), or `anyone`. Whitelist and blacklist files provide per-pubkey overrides. Set `ACCESS_TIER` in `naan.conf` or as an environment variable.

```bash
# Run the monitor (processes mentions from the last 10 minutes)
bash scripts/monitor-mentions.sh

# Dry run (show what would be archived without doing it)
bash scripts/monitor-mentions.sh --dry-run

# Check mentions since a specific timestamp
bash scripts/monitor-mentions.sh --since 1712100000
```

### `lookup-archive.sh`

Check if a URL has already been archived on Nostr.

```bash
bash scripts/lookup-archive.sh https://example.com/article
```

## Archive Event — Kind 4554

NAAN extends [fiatjaf's kind 4554](https://github.com/fiatjaf/nostr-web-archiver) with additional metadata tags:

```json
{
  "kind": 4554,
  "content": "",
  "tags": [
    ["url", "<blossom URL>"],
    ["url", "<mirror blossom URL>"],
    ["r", "<original URL>"],
    ["x", "<sha256>"],
    ["m", "<MIME type>"],
    ["format", "html|mp4|pdf|..."],
    ["size", "<bytes>"],
    ["title", "<content title>"],
    ["archived-at", "<unix timestamp>"],
    ["hashtree", "<merkle tree root hash>"],
    ["tool", "naan"]
  ]
}
```

The `hashtree` tag is included when a file was chunked via Hashtree. Clients can use this to fetch content chunk-by-chunk from Blossom servers or via WebRTC peers, enabling streaming playback for large video archives without downloading the entire file.

For video archives, NAAN also publishes NIP-71 events (kind 34235/34236) with Hashtree info in the `imeta` tag, so video clients like nostube can stream directly.

```json
{
  "kind": 34235,
  "tags": [
    ["imeta", "url <blossom_url>", "m video/mp4", "x <sha256>", "size <bytes>", "hashtree <root_hash>", "fallback <mirror_url>"],
    ["title", "Video Title"],
    ["r", "<original URL>"]
  ]
}
```

Query any relay for archives of a URL:

```bash
nak req -k 4554 -t r="https://example.com" wss://relay.damus.io
```

## OpenClaw Skill

NAAN is packaged as an [OpenClaw](https://openclaw.ai) skill in `naan-archiver/`. Any OpenClaw agent can install it to become an archival node. The skill auto-discovers Blossom servers and relays from the operator's Nostr metadata (kind 10063 and kind 10002), so configuration is minimal: provide an nsec and optionally an operator pubkey.

See `naan-archiver/SKILL.md` for setup instructions.

## Requirements for advanced scripts

- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — video downloading
- [nak](https://github.com/fiatjaf/nak) — Nostr signing and publishing
- [htree](https://github.com/mmalmi/hashtree-rs) — Hashtree CLI for chunked storage (optional, for files >50MB)
- `curl`, `jq`, `sha256sum` — standard tools
- A Nostr keypair (nsec)
- Access to Blossom servers for upload

## Building Blocks

NAAN builds on existing Nostr infrastructure:

- **[Blossom](https://github.com/hzrd149/blossom)** — Content-addressed blob storage (BUD-01 through BUD-11)
- **[Hashtree](https://hashtree.cc)** — Chunked file storage for large content (by Martti Malmi)
- **[nsite](https://github.com/sandwichfarm/nsyte)** — Deploy websites to Nostr + Blossom. Any operator can serve the viewer as an nsite
- **[ContextVM](https://contextvm.org)** — MCP over Nostr for agent-to-agent coordination (future)

## Vision

Anyone can request a capture, operate a node or host a viewer. Each operator chooses what to archive and where to store it. Independent viewers can discover the same receipts by connecting to overlapping relays. A viewer can keep working when another viewer goes offline, as long as it can reach the receipt and at least one mirror.

See [RESEARCH.md](RESEARCH.md) for the full design document.

## Inspired By

- **[Nostr Web Archiver](https://github.com/fiatjaf/nostr-web-archiver)** — fiatjaf's browser extension for archiving websites to Nostr + Blossom. Pioneered the idea of publishing web archives as Nostr events.
- **[ArchiveBox](https://archivebox.io/)** — Self-hosted internet archiving. Comprehensive, well-designed, and a proof that individuals can run their own archive. NAAN takes the same spirit and pushes it to Nostr, which brings syndication.
- **[Internet Archive](https://archive.org/)** — The original. Decades of preservation work. NAAN exists because this work is too important to depend on a single organization.

## License

MIT
