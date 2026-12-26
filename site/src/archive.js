import { verifyEvent } from "nostr-tools/pure";

export const relays = [
  "relay.nostr.net",
  "nostr.wine",
  "relay.primal.net",
  "relay.damus.io",
];
const kinds = [4554, 30041, 34235, 34236];
function web(value) {
  if (!/^https?:\/\//i.test(value)) return;
  try {
    const u = new URL(value);
    if (!u.username && !u.password) return u;
  } catch {}
}
export function variants(value) {
  const input = value.trim();
  const u =
    web(input) ||
    (/^[\w.-]+\.[a-z]{2,}(?:[/?#:]|$)/i.test(input) && web("https://" + input));
  if (!u) return [];
  const path = u.pathname.replace(/\/+$/, "");
  const urls = new Set(web(input) ? [input] : []);
  for (const scheme of ["https:", "http:"])
    for (const slash of ["", "/"])
      for (const hash of [u.hash, ""])
        urls.add(scheme + "//" + u.host + path + slash + u.search + hash);
  return [...urls];
}
export function parse(e) {
  if (
    !kinds.includes(e.kind) ||
    !Number.isSafeInteger(e.created_at) ||
    e.created_at > Date.now() / 1000 + 600 ||
    e.created_at < 0
  )
    return;
  const tags = (name) =>
    e.tags
      .filter((t) => t[0] === name && typeof t[1] === "string")
      .map((t) => t[1]);
  const tag = (name) => tags(name)[0];
  const media = e.tags
    .filter((t) => t[0] === "imeta")
    .flatMap((t) => t.slice(1))
    .filter((v) => typeof v === "string" && /^(url|fallback) /.test(v))
    .map((v) => v.slice(v.indexOf(" ") + 1));
  const mirrors = [...new Set([...tags("url"), ...media].filter(web))];
  const source = [...tags("r"), ...tags("page")].find(web);
  const video =
    e.kind >= 34235 ||
    tag("m")?.startsWith("video/") ||
    tag("format") === "mp4";
  if (!mirrors.length || (!source && !video)) return;
  const stamp = Number(
    tag("archived-at") || tag("archived_at") || tag("published_at"),
  );
  const time = stamp > 0 && stamp <= e.created_at + 600 ? stamp : e.created_at;
  const date = new Date(time * 1000);
  const title = tag("title");
  return {
    e,
    source,
    mirrors,
    video,
    date,
    day: date.toISOString().slice(0, 10),
    title:
      title && title !== "undefined"
        ? title
        : web(source || mirrors[0]).hostname,
    hash: tag("x"),
    size: Number(tag("size")),
    requester: e.tags.find((t) => t[0] === "p" && t[3] === "requester")?.[1],
  };
}
export function query(url, receive, complete, eventId, hosts = relays) {
  const urls = variants(url);
  const filters = eventId
    ? [{ ids: [eventId] }]
    : urls.length
      ? [
          { kinds, "#r": urls, limit: 150 },
          // Older archivers put the hostname in r and the full URL in page.
          { kinds: [4554], "#r": [new URL(urls[0]).hostname], limit: 150 },
        ]
      : [
          { kinds: [4554], limit: 200 },
          { kinds: [30041], "#t": ["web-archive"], limit: 100 },
          { kinds: [34235, 34236], limit: 40 },
        ];
  const cancel = hosts.map((host) => {
    const socket = new WebSocket("wss://" + host);
    let done = false,
      count = 0;
    const timer = setTimeout(() => finish(false), 8500);
    function finish(ok, silent = false) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      if (!silent) complete(host, ok);
    }
    socket.onopen = () =>
      socket.send(JSON.stringify(["REQ", "archive", ...filters]));
    socket.onclose = socket.onerror = () => finish(false);
    socket.onmessage = ({ data }) => {
      if (done || typeof data !== "string" || data.length > 128000) return;
      try {
        const [type, id, e] = JSON.parse(data);
        if (id !== "archive") return;
        if (type === "EOSE") return finish(true);
        if (type === "CLOSED") return finish(false);
        if (
          type !== "EVENT" ||
          ++count > 400 ||
          (eventId && e.id !== eventId) ||
          !kinds.includes(e.kind) ||
          !verifyEvent(e)
        )
          return;
        const item = parse(e);
        if (item && (!urls.length || urls.includes(item.source))) receive(item);
      } catch {
        /* Ignore malformed relay frames. */
      }
    };
    return () => finish(false, true);
  });
  return () => cancel.forEach((close) => close());
}

// A kind 30041 announcement and its kind 4554 receipt describe one capture.
export function identity(item) {
  return item.hash && item.source
    ? [item.e.pubkey, item.hash, item.source, +item.date].join("|")
    : item.e.id;
}
