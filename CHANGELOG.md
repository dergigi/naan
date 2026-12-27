# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.26.0] - 2026-12-27

### Added

- Random node names now include Pita, Roti, Chapati, Paratha and Lavash alongside Naan and Flatbread. Existing names stay unchanged.

### Changed

- The setup wizard takes the full screen on phones and desktops. Quick edits still open in Settings.
- Moved node details and the pause control from the dashboard footer to **Settings → Node details**.

## [0.25.1] - 2026-12-27

### Changed

- Successful NIP-05 lookups show a green checkmark beside the address. Editing the address clears the checkmark. Screen readers announce the result.

## [0.25.0] - 2026-12-27

### Added

- Choose a request account by NIP-05 address or root domain in the dashboard or CLI. The dashboard previews the public key before saving. Later changes to the domain do not change the stored npub.
- Finish setup with an optional local HTML capture. Start with the NAAN GitHub page, enter another URL or skip it. Download the file when it’s ready.

## [0.24.0] - 2026-12-27

### Added

- An optional setup wizard starts with archive scope, then offers a node name and a final review. Run it again from Settings or edit individual settings directly.
- The wizard asks for a personal npub only for requests from yourself or people you follow. You can paste a `nostr:npub…` link and check the account on review.

## [0.23.0] - 2026-12-27

### Added

- Unnamed nodes get a random local name such as **Sneaky Flatbread 217**. The name survives restarts and shows up in the dashboard and `naan status`. Existing names stay unchanged.
- Roll another name with the dice button in **Node name**. Skip or cancel to keep your current name.

## [0.22.0] - 2026-12-27

### Changed

- Choose any node setting directly or skip setup entirely. Skipping preserves the current policy, personal account and server choices.
- The dashboard puts local capture and the three most recent jobs first. Expand a job for its URL and errors, or open node details for storage and relay health.
- Renaming a node no longer prompts for public sharing confirmation. Changes to public access or active servers still require confirmation.

## [0.21.0] - 2026-12-27

### Added

- Optional dashboard setup for the node’s local name, request policy, Nostr relays and Blossom servers. Review public sharing before enabling it and edit individual settings later.
- A [design philosophy](PHILOSOPHY.md) covering independent operators and what readers need to recover a page.

### Fixed

- A new dashboard with no captures could briefly report a disconnected node.

## [0.20.0] - 2026-12-27

### Added

- Install the standalone Go daemon, CLI and embedded dashboard as a Linux x86-64 user service. Local capture saves a single HTML file without publishing.
- Opt in to processing signed 📚 reactions from yourself, your follows or everyone. A persistent SQLite queue records captures, mirror uploads and signed receipts for retries.
- Added a Linux installation and restart smoke test and offline fixtures for the public request flow.

### Changed

- The viewer sends NIP-73 website references alongside the existing URL tag. The lightweight Node.js worker now accepts signed 📚 URL reactions without a NAAN hashtag.


## [0.19.2] - 2026-12-27

### Changed

- NAAN now stands for Nostr Autonomous Archiving Node. Updated the viewer, social preview and documentation.

## [0.19.1] - 2026-12-27

### Changed

- Publisher and requester now appear as compact @mentions with 18px avatars. Expand the receipt to see the full public keys.

## [0.19.0] - 2026-12-27

### Added

- Expanded receipts show publisher and requester names and avatars from signed Nostr profiles. Short keys remain visible, and the copy buttons copy full public keys even when profiles are unavailable.

## [0.18.1] - 2026-12-27

### Fixed

- The OpenClaw reaction monitor now reports failed and partially successful runs to the scheduler. It limits each request to three attempts and prevents overlapping runs.
- The worker verifies requests and checks for existing signed receipts before capture. It preserves URL tags, links the receipt to the request and verifies the published event by ID on a viewer relay.
- Retries reuse captured files, successful mirror uploads and the signed receipt. Access-denied pages are rejected before upload.

## [0.18.0] - 2026-12-26

### Added

- Request a public archive with a one-time browser key or a Nostr signer. Check for a signed receipt and open the capture from the request dialog.
- Run a standalone HTML archival node with a read-only trial mode and explicit opt-in to publish on Blossom and Nostr.
- Host the viewer with capture previews on your own domain or build a static nsite with shareable capture and mirror links.

### Changed

- The nsite publishing scripts now require a separate nsyte configuration in `site/nsite`. Initialize it before upgrading. They no longer pass the archiver’s private key on the command line.

## [0.17.0] - 2026-12-26

### Added

- Follow a page from an archive request to a verified copy in “How NAAN works”. Inspect a real receipt from the current results and see how mirrors, captures and signatures differ.

## [0.16.2] - 2026-12-26

### Fixed

- Look up public capture IDs on relay.ditto.pub as well to cover receipts unavailable on the other relays.

## [0.16.1] - 2026-12-26

### Fixed

- Reuse verified public receipts across HTML and image requests for up to a day and retry failed relay connections within a bounded lookup window.

## [0.16.0] - 2026-12-26

### Added

- Show a verified poster on video previews when the receipt lists a supported image.

### Fixed

- Render Japanese characters in preview titles with locally bundled font subsets.

## [0.15.1] - 2026-12-26

### Fixed

- Load the reader template, logo and fallback card from the deployed site directory regardless of the runtime working directory.

## [0.15.0] - 2026-12-26

### Added

- Give each shared capture a title, source, UTC timestamp and 1200 × 630 social card. Page previews show a screenshot of the verified archive in Clean view. Videos and unavailable files use branded cards.

### Changed

- Replace fragment links with `/archive/<event-id>` and optional `/mirror/<number>` paths. Old fragment links no longer open the viewer.

## [0.14.4] - 2026-12-26

### Fixed

- Restore NAAN’s full name, Nostr Agentic Archiving Node, in the header, page title and sharing previews.

## [0.14.3] - 2026-12-26

### Fixed

- Provide a page description, canonical URL, Open Graph metadata and X large image card in the initial HTML. The homepage and archive links share a branded 1200 × 630 preview.

## [0.14.2] - 2026-12-26

### Changed

- Use Font Awesome v3’s overlapping pages icon for copying a capture link.

## [0.14.1] - 2026-12-26

### Changed

- Align the wand, undo and copy buttons with equal spacing and 44-pixel tap targets. Use a clipboard icon to copy the capture link.

## [0.14.0] - 2026-12-26

### Added

- Open archived pages in Clean view with common cookie banners, newsletter dialogs and scroll locks removed. Switch to Reader for the article or Original for the saved layout.
- Hide individual elements with the wand and undo removals locally. Stored files and receipts stay unchanged.
- Decline optional cookies on supported banners when SingleFile captures new pages.

### Fixed

- Prioritize the signed receipt when opening a shared link so the hidden index does not compete for relay connections.

## [0.13.1] - 2026-12-26

### Changed

- Show Font Awesome link and check icons in the reader with a fixed tap target and screen reader feedback.

## [0.13.0] - 2026-12-26

### Added

- Open WACZ archives with plain CDX indexes and ZIPs with an HTML entry page in the timeline. Resolve saved styles, images and fonts locally.
- Share the current capture using Copy link or the address bar. Links resolve signed event IDs and keep an explicitly selected mirror.

### Fixed

- Find legacy receipts that store the hostname in the r tag and the full URL in the page tag. Check content-addressed mirror hashes when the receipt omits the x tag.

## [0.12.0] - 2026-12-26

### Added

- Open videos from titles, actions and calendar dates in the timeline reader. Try the next available video mirror when playback fails.

### Changed

- Slide and fade the timeline toolbar when scrolling. Keep Back in place and switch instantly when reduced motion is enabled.
- Stop video playback when switching captures or returning to results.

## [0.11.1] - 2026-12-26

### Fixed

- Open receipt mirrors inside the timeline viewer. Keep the chosen mirror for retries and when returning to the same capture.

## [0.11.0] - 2026-12-26

### Added

- Copy full receipt identifiers or expand them for inspection.
- Collapse the reader toolbar while scrolling down. Scroll up or tap the capture date to restore the controls.

### Changed

- Keep the capture date and archive action above receipt details. Separate file mirrors from Nostr identifiers and preserve open receipts as results arrive.
- Use an arrow for mobile Back navigation and hide redundant timeline controls for a single capture.

## [0.10.0] - 2026-12-26

### Added

- Open saved HTML in a sandboxed reader, switch between capture dates and times, and return to the search results.
- Browse monthly activity and select marked calendar days for URLs with multiple captures.
- Adopt the Stacked Naan logo and matching favicon.

### Changed

- Redesign the archive around URL history, with compact search and a persistent date toolbar in the reader.

### Fixed

- Read HTML served as an attachment without starting a download. Verify available SHA-256 hashes and try another mirror on failure.

## [0.9.0] - 2026-12-26

### Added

- Search by title, domain, publisher or hash, submit URLs for snapshot history, and inspect relay status, signed event IDs and mirror links.

### Changed

- Replace broad discovery and per-profile subscriptions with bounded requests to four relays. Show UTC month filters and paginated results in place of timeline charts, calendar and automatic profile and proof lookups.

### Fixed

- Read both 4554 and 30041 archives, budget video results separately, and ignore stale search responses. Distinguish incomplete requests from empty results.
- Retain recognized challenge captures locally without publishing. Flag existing challenge pages and include receipt IDs in mention replies.
- Distinguish monitor outages from empty queries and preserve the primary receipt when the secondary announcement fails.
- Isolate captures and skip failed or mismatched Blossom uploads. Keep signing keys out of nak arguments and stamp the exact signed receipt sent to relays.
- Include relay.nostr.net for archive publication and lookup. Report nsite deployment and timestamp failures.

## [0.8.0] - 2026-04-04

### Added

- Kind 30041 parametrized replaceable archive announcement events. Published alongside existing kind 4554 events, making NAAN archives discoverable by ecosystem clients like narchives/Arkive, replay.wayback.st, and other nostr web archive readers. The `d` tag uses the SHA-256 hash, so re-archiving the same content replaces the announcement while different snapshots create separate events. Includes all Blossom mirror URLs, requester `p` tag, and hashtree root when applicable.

## [0.7.0] - 2026-04-03

### Added

- Parent note URL extraction. When a mention contains no URLs but is a reply to another note, the monitor now fetches the parent/root note and extracts URLs from it. Supports NIP-10 marked tags (`reply`/`root` markers) with positional fallback. This enables "archive this" replies to notes containing links.

### Fixed

- Prevented stdin consumption in the monitor loop and supported env overrides for configuration variables.

### Changed

- Added `deploy-nsite.sh` for non-interactive site deploys.
- Updated version string in footer to v0.7.0.

## [0.6.1] - 2026-04-03

### Fixed

- Removed duplicate `SCRIPT_DIR` assignment in `archive-url.sh`. The variable is now set once at the top, before relay discovery sourcing.

### Changed

- Updated Nostr profile `about` text to "Tag me and give me a URL and I'll archive it."

## [0.6.0] - 2026-04-03

### Added

- NIP-65 relay discovery via new `relay-discovery.sh` script. Fetches kind 10002 relay list events to discover inbox and outbox relays for any pubkey. Results are cached for 1 hour.
- The mention monitor now dynamically builds its relay list from NAAN's NIP-65 inbox relays merged with seed relays. Mentions arriving on personal relays are no longer missed.
- `archive-url.sh` discovers NAAN's outbox relays for publishing kind 4554 events.
- `lookup-archive.sh` queries discovered relays when checking for existing archives.
- `build_mention_relays()` helper combines inbox, outbox, and seed relays for flexible querying.

## [0.5.1] - 2026-04-03

### Added

- Configurable access tiers for archive requests. New `ACCESS_TIER` setting in `naan.conf` supports five levels: `owner`, `friends` (mutual follows), `followers`, `follows` (default, backward-compatible), and `anyone`. Whitelist and blacklist files (`WHITELIST_FILE`, `BLACKLIST_FILE`) allow per-pubkey overrides. Blacklist always wins.
- `naan.conf.example` template with full access control documentation.
- Followers detection: queries kind 3 events where the owner is tagged, cached hourly.
- Friends (mutual follow) detection: checks both follow directions.

### Changed

- Refactored `is_authorized()` in both workspace and skill `monitor-mentions.sh` to support all five access tiers with consistent evaluation order: blacklist, whitelist, owner, then tier.

## [0.5.0] - 2026-04-03

### Added

- `deploy-nsite.sh` in the `naan-archiver` skill. Every node can now deploy its own browseable archive index as an nsite. The script clones the site from GitHub, builds it, and deploys using the node's nsec. Supports `--update` to pull latest and redeploy.

## [0.4.2] - 2026-04-03

### Changed

- Rewrote the Vision section in the README. Lead with the goal: turn every OpenClaw agent into a Nostr archival node. Acknowledge the Internet Archive as fantastic but fragile, describe the Nostr + Blossom architecture, and note that every node deploys its own archive index as an nsite.
- Unified browse and URL lookup into a single search bar with auto-detection. Added type filter buttons (All/Pages/Videos), defaulting to Pages.

## [0.4.1] - 2026-04-03

### Added

- Requester attribution. Archive events now include a `p` tag with a `requester` marker when triggered by someone (via public mention or DM). The index site resolves the requester's profile and displays "by NAAN, requested by Gigi" style attribution on archive cards.
- `--requester <pubkey>` flag on `archive-url.sh`, passed through to kind 4554 and NIP-71 events.
- `monitor-mentions.sh` now passes the mention author's pubkey as `--requester`.

## [0.4.0] - 2026-04-03

### Added

- Global archive activity timeline on the browse view. A horizontal bar chart shows archive density over time, always visible above the feed. Granularity auto-adapts based on data span: daily bars for spans under 2 months, weekly for under a year, monthly beyond that. Clicking a bar filters the feed to that period. Respects the active type filter (All/Pages/Videos).

### Changed

- Unified the Browse and Lookup URL tabs into a single search bar that auto-detects intent. Typing a URL and pressing Enter shows the calendar/timeline view; typing plain text filters the archive feed in real time; clearing the input returns to the full feed.
- Added type filter buttons (All / Pages / Videos) below the search bar, replacing the old tab toggle. Defaults to Pages.

## [0.3.0] - 2026-04-03

### Added

- Hashtree integration for chunked storage and video streaming. Files over 50MB are automatically split into a Merkle tree of chunks via `htree`, pushed to Blossom servers, and the tree root hash is included in kind 4554 archive events (`hashtree` tag) and NIP-71 video event `imeta` tags. This enables chunk-based P2P streaming through Hashtree-aware clients without downloading the entire file.
- New `hashtree-upload.sh` script for chunking files and pushing chunks to multiple Blossom servers.
- `--hashtree` flag on `archive-url.sh` to force Hashtree chunking regardless of file size.
- Archive index site now shows a green "🌲 chunked" badge and Hashtree viewer links (files.iris.to) for archives and videos with Hashtree data, in both browse and URL lookup views.

## [0.2.0] - 2026-04-03

### Added

- OpenClaw skill (`naan-archiver/`) that packages the full NAAN archival pipeline as a portable, installable skill. Any OpenClaw agent can become an archival node by installing it. Includes parameterized scripts for URL archiving, Blossom uploads, archive lookups, OTS stamping and upgrading, and WoT-gated mention monitoring. Configuration is driven by a single `naan.conf` file, with auto-discovery of Blossom servers (kind 10063) and relays (kind 10002) from the operator's Nostr metadata.

## [0.1.1] - 2026-04-03

### Added

- Auto-archive from public mentions (WoT-gated). New `monitor-mentions.sh` script subscribes to kind 1 events tagging NAAN's pubkey, checks the sender against Gigi's follow list (kind 3 contact list), extracts URLs, runs the full archive pipeline, and replies publicly with Blossom links and SHA-256 hashes. Includes rate limiting (max 3 per run), deduplication via persistent state, follow list caching, and a 10-minute age cutoff to avoid processing historical backlog.

## [0.1.0] - 2026-04-03

### Added

- Wayback Machine-style URL lookup view. A new "Lookup URL" tab lets users search for a specific URL and see its full archive history: a timeline bar chart showing monthly archive density, a 12-month calendar grid with colored snapshot dots (intensity scales with snapshot count), and a clickable snapshot list. Clicking a calendar day filters to that date's snapshots.
- Calendar year navigation with previous/next buttons.
- URL variant matching (http/https, trailing slash) for broader lookup results.
- Responsive calendar grid: 4 columns on desktop, 3 on tablet, 2 on mobile.

### Changed

- Controls section now has a Browse/Lookup tab toggle and a unified search bar that filters archives in browse mode or triggers URL lookup in lookup mode.
- Bumped version to 0.1.0 (first feature milestone).

## [0.0.4] - 2026-04-03

### Added

- NIP-71 video event publishing. When archiving a video, a kind 34235 (landscape) or 34236 (vertical) event is published alongside the kind 4554 archive event. Archived videos now appear in nostube, Amethyst, and other NIP-71-aware clients.
- New `publish-nip71.sh` script handles video metadata extraction from yt-dlp's `info.json`, builds `imeta` tags with Blossom URLs and fallback mirrors, and adds `origin`, `duration`, `published_at`, and hashtag tags.
- Archive index site now queries and displays NIP-71 video events with thumbnail previews, duration overlays, dimensions, hashtags, and origin platform links.
- Search in the archive index now also filters by hashtags.
- Stats display now distinguishes between archives and videos.

## [0.0.3] - 2026-04-03

### Added

- Bitcoin timestamp badge (`₿ timestamped`) on archives with NIP-03 OTS proofs. Queries relays for kind 1040 events referencing archive events, updates badges in-place.
- Two new Blossom mirrors: `blossom.sovereignengineering.io` and `haven.dergigi.com`. Archives now upload to 4 servers.

### Fixed

- Blossom links now show the server hostname (e.g. `blossom.primal.net`) instead of generic "Blossom / Mirror 1 / Mirror 2" labels.

## [0.0.2] - 2026-04-03

### Added

- SingleFile as default web archiver — headless Chrome captures JS-rendered pages with full fidelity. Monolith remains as fallback (`--monolith` flag).
- NIP-03 OpenTimestamps integration — archive events are automatically submitted to OTS calendars after publishing. New scripts: `ots-stamp.sh` and `ots-upgrade.sh --publish` for upgrading pending proofs and publishing kind 1040 events.
- Archiver profile resolution via `eventStore.profile()` — the "archived by" field now shows profile names instead of truncated pubkeys.
- Implementation plan (`IMPLEMENTATION.md`) covering the full roadmap from v0.1.0 to v1.0.0.

### Changed

- Refactored site to use `toEventStore()` operator and reactive `eventStore.timeline()` subscription (applesauce best practices via MCP server).
- Added `index.hzrd149.com` as additional lookup relay for profile resolution.

### Fixed

- Use correct applesauce API (`getTimeline` instead of non-existent `getAll`), which was causing the site to hang on the loading spinner.

## [0.0.1] - 2026-04-02

### Added

- Archive pipeline script (`archive-url.sh`) — download, upload to Blossom, publish kind 4554 to Nostr
- Blossom upload script (`blossom-upload.sh`) with NIP-98 authorization
- Archive lookup script (`lookup-archive.sh`) — query relays for existing archives
- Web-based archive index site built with [Applesauce](https://applesauce.build) SDK + Vite
- NIP-66 relay discovery for finding archives across the network
- Deployed as an [nsite](https://nsyte.run) on Nostr + Blossom
- Research document with architecture, event spec, and building blocks
- README with usage docs

### Archive Event Format

- Uses kind 4554 (extending [fiatjaf's Nostr Web Archiver](https://github.com/fiatjaf/nostr-web-archiver))
- Tags: `url`, `r`, `x` (SHA-256), `m` (MIME), `format`, `size`, `title`, `archived-at`, `tool`
- Uploads to multiple Blossom servers for redundancy

[0.8.0]: https://github.com/dergigi/naan/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/dergigi/naan/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/dergigi/naan/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/dergigi/naan/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/dergigi/naan/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/dergigi/naan/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/dergigi/naan/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/dergigi/naan/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/dergigi/naan/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/dergigi/naan/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/dergigi/naan/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/dergigi/naan/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/dergigi/naan/compare/v0.0.4...v0.1.0
[0.0.4]: https://github.com/dergigi/naan/compare/v0.0.3...v0.0.4
[0.0.3]: https://github.com/dergigi/naan/compare/v0.0.2...v0.0.3
[0.0.2]: https://github.com/dergigi/naan/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/dergigi/naan/releases/tag/v0.0.1
