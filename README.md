# 🫓 NAAN — Nostr Autonomous Archiving Node

Save web pages as single HTML files. Keep them on your computer or publish signed receipts on Nostr and copies on Blossom. Browse public archives at [naan.dergigi.com](https://naan.dergigi.com).

[Why NAAN exists](PHILOSOPHY.md) explains how a page should survive the loss of the node that saved it, the servers that host it and our own website.

## Quick start

### Install on Omarchy or another x86-64 Linux desktop

The [Linux release](https://github.com/dergigi/naan/releases/tag/v0.26.0) includes the `naand` daemon, the `naan` CLI and a local dashboard. Use your normal user account. No sudo, Go, Node.js, OpenClaw, browser extension or Nostr account is needed.

```bash
mkdir -p ~/Downloads/naan-0.26.0
cd ~/Downloads/naan-0.26.0
release=https://github.com/dergigi/naan/releases/download/v0.26.0
curl -fLO "$release/naan-linux-amd64.tar.gz" &&
curl -fLO "$release/SHA256SUMS" &&
sha256sum -c SHA256SUMS &&
tar -xzf naan-linux-amd64.tar.gz &&
./naan-linux-amd64/install.sh &&
systemctl --user daemon-reload &&
systemctl --user start naand
```

Save your first page and open the resulting file offline. Use `~/.local/bin/naan` if that directory is missing from PATH.

```sh
naan status
file=$(naan archive https://example.com/) && xdg-open "$file"
naan dashboard
```

The dashboard command prints a private link to the embedded interface at `127.0.0.1:4554`. Keep that link secret. The daemon starts in **local only** mode. A local request contacts the website and writes a single self-contained HTML file. Repeating the same URL returns the saved file. Local requests never go to relays or Blossom, even if public monitoring is enabled.

- Run `systemctl --user enable naand` for automatic startup, or `systemctl --user stop naand` to stop. Use `journalctl --user -u naand` for diagnostics.
- The private directory `~/.local/share/naan/` holds `node.key`, the dashboard token, `state.db` and `archives/`. Keep this directory private. Back up the entire directory while stopped. Files stay until you remove them. Monitor free disk space.
- The native capture engine saves static HTML, inlines supported same-origin styles and images, and disables scripts and live resources. Pages requiring JavaScript, login or third-party assets may be incomplete. It accepts public IPv4 destinations, up to 5 MiB of HTML and 32 asset downloads within a 12 MiB budget. It does not run SingleFile or archive video.
- To build from source with Go 1.26+ and Make, run `make test build`, then `bin/naand` and `bin/naan status` in separate terminals. `make linux` creates the x86-64 package. The repository's `./naan` shell launcher is separate from the compiled CLI.

### Customize your node

Paste a URL and choose **Save** to archive locally. Expand a recent capture to see its URL or use the download icon for the HTML file. Open **Settings → Node details** for relay health, the archive folder and your node’s public key. If public archiving is active, you can pause it there.

Choose **Set up node** to open the full-screen wizard. **Skip for now** leaves the node untouched. You can return through **Settings → Run setup again**, or edit individual settings directly.

1. Choose who the node archives for. **Local only** ignores Nostr requests. **Only me** accepts your 📚 reactions. **Me and people I follow** also checks your Nostr follow list. **Everyone** accepts requests from any account. For the two account-based choices, enter your personal npub or a NIP-05 address. The node uses its own key to sign receipts and uploads.
2. Keep the node name with **Skip**, or enter a new one.
3. Review the scope and name. For public archiving, you can adjust relays and Blossom servers here. Selecting a personal account leaves the server choices alone. Saving public settings can start processing requests immediately.
4. Choose **Archive locally** to save [the NAAN repository](https://github.com/dergigi/naan) or replace the example URL. **Download HTML** appears when the file is ready. You can also skip this step. It never publishes a request or receipt.

For [NIP-05](https://github.com/nostr-protocol/nips/blob/master/05.md), try `name@example.org` or a bare domain such as `dergigi.com` (equivalent to `_@dergigi.com`). **Look up** asks the domain for its public key. A green checkmark appears beside the address when the lookup succeeds. NAAN saves only the public key. Later DNS or directory changes won’t switch the account. To follow a changed key, look it up and save again.

An unnamed node gets a random local name like **Wobbly Naan 404** on first start. The dashboard and `naan status` show the same name across restarts. Choose **Node name** and tap the die to roll another, or type your own. Nothing changes until you save. Renaming keeps the same signing key and doesn’t publish a Nostr profile.

Choose one to eight Nostr relays and one to eight Blossom servers. Use public `wss://` relay URLs and `https://` Blossom origins with public IPv4 connectivity. Different operators give you better coverage if one goes offline. Keep some relays in common with the people who send requests and look up your receipts.

Select a row, make a change and choose **Review**. Skip any other rows. **Save changes** applies the edits together. Enabling or changing public archiving requires confirmation. Local mode remembers server choices without connecting. Changing servers won’t move existing files or receipts.

### Optional public archiving

Select a policy in the dashboard or run `naan start self OWNER` with your personal npub or NIP-05 address. The CLI resolves a NIP-05 address once and applies the policy immediately. Use the dashboard to review the account before saving. The daemon uses its own generated key to sign receipts. Choose **Me and people I follow** to include your Nostr follow list or **Everyone** to serve arbitrary requesters. Accepting public requests uses disk and bandwidth and exposes the node's IP address to requested sites. Use an isolated host for untrusted requests.

The node checks public relays every minute for signed 📚 reactions from the last 24 hours. It checks for existing receipts before saving a new page. The queue survives restarts and allows three processing attempts per URL. Successful mirror uploads and signed receipts are reused after a failure. The daemon checks that a relay can return the signed receipt. `naan pause` stops new public work and keeps local capture available. An in-progress job may finish. The policy persists across restarts.

To test **Only me** through the public viewer, sign a real request with the matching Nostr account. Guest requests use a one-time identity. Public requests, URLs and uploaded copies are public. The daemon connects to external Nostr and Blossom servers. Neither server runs on your desktop.

### Run the viewer from source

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

Clients sign a kind 17 event with content 📚, [NIP-73](https://github.com/nostr-protocol/nips/blob/master/73.md) tags `["i", "https://example.org/"]` and `["k", "web"]`, and an `r` tag with the same URL for older workers. No NAAN hashtag is required. The lightweight node verifies the signature and checks for a newer receipt. After a successful upload it publishes kind 4554 with the source (`r`), request ID (`e`), requester (`p`), SHA-256 (`x`) and mirrors (`url`). Other nodes may skip requests, including previously archived pages. Multiple nodes can capture the same page. Older receipts may omit the request ID, so the viewer distinguishes a later capture from a direct response.

### Alternative Node.js worker

```sh
./naan node --dry-run
```

This checks public relays once without creating a key, fetching requested pages or publishing anything. Before going live, use a dedicated user on an isolated host without access to private networks or credentials. **Anyone can send requests.** Your node uses bandwidth, contacts external sites and publishes public copies under its own identity.

```sh
./naan node --publish
```

Leave it running or stop with Ctrl+C. No schedule is installed. Back up `~/.naan/node.key` privately (mode 600). Keep the processed request markers in `~/.naan/processed`. To change the directory set NAAN_DATA to an absolute path outside the checkout. NAAN_BLOSSOM accepts space-separated HTTPS origins and defaults to blossom.primal.net and cdn.hzrd149.com.

The node asks each relay for up to 100 recent reactions from the last 24 hours, tries up to three jobs per pass and waits a minute between passes. Failed jobs wait 15 minutes before retrying while running. This worker saves static HTML (5 MiB) with up to 24 optional images and stylesheets (12 MiB total). It uses public IPv4 addresses and runs no page scripts. For browser rendering or video, see the advanced scripts below.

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
