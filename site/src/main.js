import { profiles } from "./profiles.js";
import "./requests.js";
import { timeline } from "./timeline.js";
import { openReader, day, restoreReader } from "./reader.js";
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
function identifier(container, label, value, expand, profile) {
  const line = node(container, "div", "", "identifier");
  node(line, "dt", label);
  const field = node(line, "dd", "");
  const code = node(field, "code", value);
  if (profile) {
    profile.then(({ name, picture }) => {
      if (!name && !picture) return;
      const person = document.createElement("span");
      person.className = "person";
      const avatar = node(
        person,
        "span",
        Array.from(name || value)[0].toUpperCase(),
        "avatar",
      );
      avatar.setAttribute("aria-hidden", "true");
      if (picture) {
        const image = new Image();
        image.alt = "";
        image.referrerPolicy = "no-referrer";
        image.onload = () => avatar.replaceChildren(image);
        image.src = picture;
      }
      const text = node(person, "span", "", "identity-text");
      if (name) node(text, "bdi", name);
      code.replaceWith(person);
      text.append(code);
      if (name) {
        const short = node(
          text,
          "small",
          value.slice(0, 6) + "…" + value.slice(-4),
        );
        short.title = value;
        code.className = "resolved-key";
      }
    });
  }
  const copy = node(field, "button", "", "copy");
  copy.setAttribute("aria-label", "Copy " + label);
  copy.title = "Copy " + label;
  const status = node(field, "span", "", "copied");
  status.setAttribute("role", "status");
  let timer;
  copy.onclick = async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = "Copied";
    } catch {
      expand(true);
      const selection = window.getSelection();
      selection.selectAllChildren(code);
      status.textContent = "Select and copy";
    }
    timer = setTimeout(() => (status.textContent = ""), 1800);
  };
}
function receipt(panel, item) {
  const { e, source, mirrors, requester, hash } = item;
  const files = node(panel, "section", "", "files");
  if (source) {
    node(files, "h3", "Original page");
    link(files, source, source, "original");
  }
  node(files, "h3", "File mirrors");
  for (const [index, url] of mirrors.entries()) {
    const button = node(files, "button", new URL(url).hostname, "mirror");
    button.title = "View this mirror in the archive timeline";
    // Pin only this capture to the selected mirror, including retries.
    button.onclick = () =>
      open({ ...item, mirrors: [url], mirrorIndex: index });
  }
  const ids = node(panel, "section", "", "proof");
  const heading = node(ids, "h3", "Nostr receipt");
  node(heading, "small", "Kind " + e.kind);
  const fields = node(ids, "dl", "");
  const profile = profiles([e.pubkey, requester]);
  identifier(fields, "Publisher", e.pubkey, expand, profile(e.pubkey));
  if (requester)
    identifier(fields, "Requester", requester, expand, profile(requester));
  for (const [label, value] of Object.entries({
    "Event ID": e.id,
    "SHA-256": hash,
  })) {
    if (value) identifier(fields, label, value, expand);
  }
  const toggle = node(ids, "button", "Show full values", "expand");
  toggle.setAttribute("aria-expanded", "false");
  function expand(full) {
    fields.classList.toggle("full", full);
    toggle.textContent = full ? "Shorten values" : "Show full values";
    toggle.setAttribute("aria-expanded", String(full));
  }
  toggle.onclick = () => expand(!fields.classList.contains("full"));
}
function card(item) {
  const { e, source, title, mirrors, date, size } = item;
  const row = document.createElement("article");
  row.dataset.id = e.id;
  const meta = node(row, "div", "", "meta");
  if (source) link(meta, source, new URL(source).hostname, "source");
  const time = node(meta, "time", day(date));
  time.dateTime = date.toISOString();
  node(time, "small", date.toISOString().slice(11, 19) + " UTC");
  const heading = node(row, "h2", "");
  node(heading, "button", title).onclick = () => open(item);
  if (challenge(title))
    node(row, "p", "This capture may contain a challenge page.");
  const actions = node(row, "div", "", "actions");
  const toggle = node(actions, "button", "", "receipt-toggle");
  node(toggle, "span", "Receipt");
  const summary =
    mirrors.length +
    (mirrors.length === 1 ? " copy" : " copies") +
    (size > 0 && Number.isFinite(size)
      ? " · " + (size / 1048576).toFixed(2) + " MB"
      : "");
  node(toggle, "small", summary);
  node(
    actions,
    "button",
    item.video ? "Open video" : "Open archive",
    "open",
  ).onclick = () => open(item);
  const panel = node(row, "div", "", "receipt");
  panel.id = "receipt-" + e.id;
  panel.hidden = true;
  toggle.setAttribute("aria-controls", panel.id);
  toggle.setAttribute("aria-expanded", "false");
  toggle.onclick = () => {
    if (!panel.childElementCount) receipt(panel, item);
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
  };
  return row;
}
function render() {
  const text = lookup ? "" : input.value.trim().toLowerCase();
  let rows = [...items().values()]
    .filter(
      (i) =>
        (filter === "all" || i.video === (filter === "videos")) &&
        [i.title, i.source, i.hash, i.e.id, i.e.pubkey].some((v) =>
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
  // Keep open receipts, selections and focus intact as relay responses arrive.
  const cards = new Map(
    [...list.querySelectorAll("article")].map((row) => [row.dataset.id, row]),
  );
  list.querySelector(".empty")?.remove();
  let cursor = list.firstElementChild;
  for (const item of rows.slice(0, limit)) {
    const row = cards.get(item.e.id) ?? card(item);
    if (row === cursor) cursor = cursor.nextElementSibling;
    else list.insertBefore(row, cursor);
    cards.delete(item.e.id);
  }
  for (const row of cards.values()) row.remove();
  $("#more").hidden = rows.length <= limit;
  const example = rows
    .slice(0, limit)
    .find((item) => item.source && item.hash && !item.video);
  $("#example").hidden = !example;
  if (example) {
    $("#example-source").textContent =
      new URL(example.source).hostname + " · " + day(example.date);
    $("#inspect").onclick = () => {
      const toggle = document
        .getElementById("receipt-" + example.e.id)
        .closest("article")
        .querySelector(".receipt-toggle");
      $("#info").close();
      if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
      toggle.focus({ preventScroll: true });
      toggle.scrollIntoView({ block: "center" });
    };
  }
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
$("#about").onclick = () => {
  $("#info").showModal();
  $("#info").scrollTop = 0;
};
$("#info .close").onclick = () => $("#info").close();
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
// Shared links need a receipt first. Avoid opening a competing connection
// to every relay for the hidden results list.
restoreReader();
if ($("#reader").open)
  $("#reader").addEventListener("close", () => fetchIndex(), { once: true });
else fetchIndex();
