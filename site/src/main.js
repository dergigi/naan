import { timeline } from "./timeline.js";
import { openReader, day } from "./reader.js";
import { query, relays, variants, identity } from "./archive.js";
const $ = (s) => document.querySelector(s);
const input = $("input"),
  month = $("select"),
  list = $("#list");
let filter = "pages",
  limit = 30,
  lookup = "",
  cancel,
  state,
  timer;
const feed = new Map(),
  historyItems = new Map();
const items = () => (lookup ? historyItems : feed);
function add(map, item) {
  const key = identity(item);
  if (!map.has(key) || item.e.kind === 4554) map.set(key, item);
}
function fetchIndex(url = "") {
  cancel?.();
  const old = lookup;
  lookup = url;
  if (url && old !== url) {
    historyItems.clear();
    const urls = variants(url);
    for (const item of feed.values())
      if (urls.includes(item.source)) add(historyItems, item);
  }
  const map = items(),
    fresh = new Map();
  state = new Map(relays.map((r) => [r, "waiting"]));
  cancel = query(
    url,
    (item) => {
      add(fresh, item);
      add(map, item);
      timer ??= setTimeout(() => {
        timer = null;
        render();
      }, 160);
    },
    (host, ok) => {
      state.set(host, ok ? "complete" : "unavailable");
      if ([...state.values()].every((s) => s === "complete")) {
        map.clear();
        fresh.forEach((v, k) => map.set(k, v));
      }
      render();
    },
  );
  render();
}
function node(parent, tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
function link(parent, url, text, cls) {
  const a = node(parent, "a", text, cls);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
}
const challenge = (title) =>
  /^Just a moment\.\.\.|^Attention Required!/i.test(title);
function open(item) {
  openReader(item, [...feed.values(), ...historyItems.values()]);
}
function card(item) {
  const { e, source, title, mirrors, date, hash, size, requester } = item;
  const row = node(list, "article", "");
  const time = node(row, "time", day(date));
  time.dateTime = date.toISOString();
  node(time, "small", date.toISOString().slice(11, 19) + " UTC");
  const body = node(row, "div", "");
  const heading = node(body, "h2", "");
  if (item.video) link(heading, mirrors[0], title);
  else node(heading, "button", title).onclick = () => open(item);
  if (source) link(body, source, new URL(source).hostname + " ↗", "source");
  if (challenge(title))
    node(body, "p", "This capture may contain a challenge page.");
  const details = node(body, "details", "");
  node(
    details,
    "summary",
    "Receipt · " +
      mirrors.length +
      (mirrors.length === 1 ? " copy" : " copies") +
      (size > 0 && Number.isFinite(size)
        ? " · " + (size / 1048576).toFixed(2) + " MB"
        : ""),
  );
  if (source) link(details, source, source);
  for (const url of mirrors)
    link(details, url, "Mirror · " + new URL(url).hostname + " ↗");
  node(details, "p", date.toUTCString() + " · Kind " + e.kind);
  for (const [label, value] of Object.entries({
    Publisher: e.pubkey,
    Requester: requester,
    Event: e.id,
    "SHA-256": hash,
  }))
    if (value) node(details, "p", label + " " + value);
  if (item.video) link(row, mirrors[0], "Open video ↗", "open");
  else node(row, "button", "Open archive", "open").onclick = () => open(item);
}
function render() {
  const text = lookup ? "" : input.value.trim().toLowerCase();
  let rows = [...items().values()]
    .filter(
      (i) =>
        (filter === "all" || i.video === (filter === "videos")) &&
        [i.title, i.source, i.hash, i.e.pubkey].some((v) =>
          v?.toLowerCase().includes(text),
        ),
    )
    .sort((a, b) => b.date - a.date);
  const blocked = rows.filter((i) => challenge(i.title)).length;
  $("#blocked").hidden = !blocked;
  $("#blocked span").textContent = blocked;
  if (!$("#include").checked) rows = rows.filter((i) => !challenge(i.title));
  const selected = month.value;
  month.replaceChildren(new Option("All months", ""));
  for (const m of new Set(rows.map((i) => i.day.slice(0, 7))))
    month.add(
      new Option(
        new Date(m + "-01").toLocaleString("en", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }),
        m,
      ),
    );
  month.value = selected;

  timeline(rows, lookup, month, open);
  if (month.value) rows = rows.filter((i) => i.day.startsWith(month.value));
  const statuses = [...state.values()],
    waiting = statuses.includes("waiting"),
    ok = statuses.filter((s) => s === "complete").length;
  $("#health").textContent = [...state]
    .map(([host, s]) => host + " — " + s)
    .join("\n");
  $("#count").textContent =
    rows.length +
    (lookup
      ? rows.length === 1
        ? " snapshot"
        : " snapshots"
      : rows.length === 1
        ? " result"
        : " results");
  $("#status").textContent =
    (waiting
      ? "Checking relays…"
      : !ok
        ? "No relay completed the query. Check your connection and retry."
        : ok + " of " + relays.length + " relays responded.") +
    (!waiting && ok && ok < relays.length
      ? " Coverage may be incomplete."
      : "");
  const opened = new Set(
    [...list.querySelectorAll("details[open]")].map((d) => d.dataset.id),
  );
  list.replaceChildren();
  for (const item of rows.slice(0, limit)) card(item);
  list.querySelectorAll("details").forEach((d, i) => {
    d.dataset.id = rows[i].e.id;
    d.open = opened.has(d.dataset.id);
  });
  $("#more").hidden = rows.length <= limit;
  if (!rows.length)
    node(
      list,
      "p",
      waiting
        ? "Searching…"
        : !ok
          ? "Results unavailable. Use Refresh to try again."
          : blocked
            ? "Only possible challenge pages matched. Include them above to inspect the receipts."
            : lookup
              ? "No matching snapshots on responding relays. Try another URL or filter."
              : "No matches in recent results. Try All, clear the search or submit a full URL.",
      "empty",
    );
}
function reset() {
  limit = 30;
  month.value = "";
}
function tabs(value) {
  filter = value;
  for (const b of document.querySelectorAll("#tabs button"))
    b.setAttribute("aria-pressed", String(b.value === filter));
}
$("#tabs").onclick = (e) => {
  if (e.target.value) {
    tabs(e.target.value);
    reset();
    render();
  }
};
input.oninput = () => {
  reset();
  if (lookup) fetchIndex();
  else render();
};
$("form").onsubmit = (e) => {
  e.preventDefault();
  reset();
  const url = input.value.trim();
  input.blur();
  if (variants(url).length) {
    tabs("all");
    fetchIndex(url);
  } else if (/^https?:\/\//i.test(url)) {
    input.setCustomValidity("Enter a valid public URL without credentials.");
    input.reportValidity();
  } else render();
};
input.addEventListener("input", () => input.setCustomValidity(""));
$("#about").onclick = () => $("#info").showModal();
$(".close").onclick = () => $("#info").close();
$("#include").onchange = () => {
  reset();
  render();
};
$("#refresh").onclick = () => fetchIndex(lookup);
month.onchange = () => {
  limit = 30;
  render();
};
$("#more").onclick = () => {
  limit += 30;
  render();
};
fetchIndex();
