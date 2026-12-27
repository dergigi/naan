import { archiveLink, readerPath, homeLink } from "./routes.js";
import wand from "@fortawesome/fontawesome-free/svgs/solid/wand-magic-sparkles.svg?raw";
import undoIcon from "@fortawesome/fontawesome-free/svgs/solid/rotate-left.svg?raw";
import copyIcon from "./icon-copy.svg?raw";
import checkIcon from "@fortawesome/fontawesome-free/svgs/solid/check.svg?raw";
import { verifyEvent } from "nostr-tools/pure";
import { parse, query, variants, identity, relays } from "./archive.js";
const $ = (s) => document.querySelector(s);
const dialog = $("#reader"),
  versions = $("#versions"),
  select = $("#chosen"),
  template = $("iframe");
template.remove();
const stamp = (d) => d.toISOString().slice(11, 19);
export const day = (d) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
let selected,
  ordered = [],
  abort,
  cancel;
function compact(value) {
  dialog.classList.toggle("compact", value);
}
const tools = $("#view-tools"),
  mode = $("#mode"),
  zap = $("#zap"),
  undo = $("#undo"),
  note = $("#view-note");
zap.innerHTML = wand;
undo.innerHTML = undoIcon;
function command(action) {
  dialog
    .querySelector("iframe")
    ?.contentWindow.postMessage("naan:" + action, "*");
}
zap.onclick = () => command("zap");
undo.onclick = () => command("undo");
function picking(active) {
  zap.setAttribute("aria-pressed", String(active));
  note.textContent = active
    ? "Tap an element to hide it. Tap the wand again to cancel."
    : "";
}
dialog.addEventListener("cancel", (e) => {
  if (zap.getAttribute("aria-pressed") === "true") {
    e.preventDefault();
    command("zap");
  }
});
function resetTools() {
  tools.hidden = true;
  mode.onchange = null;
  undo.hidden = true;
  picking(false);
}
window.addEventListener("message", (event) => {
  if (
    !dialog.open ||
    event.origin !== "null" ||
    event.source !== dialog.querySelector("iframe")?.contentWindow
  )
    return;
  if (event.data === "naan:picking") picking(true);
  if (event.data === "naan:idle") picking(false);
  if (event.data === "naan:undo") undo.hidden = false;
  if (event.data === "naan:empty") undo.hidden = true;
  if (event.data === "naan:fallback") {
    mode.value = "clean";
    note.textContent = "No article found. Showing Clean view.";
  }
  if (
    event.data === "naan:collapse" &&
    zap.getAttribute("aria-pressed") !== "true"
  )
    compact(true);
  if (event.data === "naan:expand") compact(false);
});
$("#show-tools").onclick = () => {
  compact(false);
  select.focus({ preventScroll: true });
};
let copyTimer;
const copy = $("#copy-link");
function setCopied(copied) {
  clearTimeout(copyTimer);
  copy.firstElementChild.innerHTML = copied ? checkIcon : copyIcon;
  copy.classList.toggle("success", copied);
  $("#copy-status").textContent = copied ? "Link copied" : "";
}
copy.onclick = async () => {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    if (url !== location.href) return;
    setCopied(true);
    copyTimer = setTimeout(() => setCopied(false), 1700);
  } catch {
    window.prompt("Copy link to this capture", url);
  }
};

function show(item) {
  const mirror =
    item.mirrorIndex === undefined ? "" : "/mirror/" + (item.mirrorIndex + 1);
  history.replaceState(history.state, "", archiveLink(item.e.id, mirror));
  document.title = item.title + " · NAAN";
  setCopied(false);
  dialog.classList.remove("resolving");

  compact(false);
  $("#show-tools span").textContent =
    day(item.date) + " · " + stamp(item.date) + " UTC";

  selected = item;
  draw();
  abort?.abort();
  abort = new AbortController();
  const signal = abort.signal;
  resetTools();
  dialog.querySelector("iframe, video")?.remove();
  $("#video-title").hidden = !!item.source;
  $("#video-title").textContent = item.title;
  $("#original").hidden = !item.source;
  $("#original").href = item.source || "";
  $("#original").textContent = item.source;
  $("#original").title = "Open live page in a new tab";
  $("#verification").textContent = "";
  $("#loading").hidden = false;
  $("#loading p").textContent = "Opening archive…";
  $("#retry").hidden = true;
  async function load() {
    if (item.video) {
      const mirrors = item.mirrors
        .map((url) => new URL(url))
        .filter((url) => url.protocol === "https:");
      if (!mirrors.length) throw Error("No HTTPS video mirror");
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-label", item.title);
      let index = 0;
      function playSource() {
        const url = mirrors[index];
        $("#verification").textContent = url.hostname;
        video.src = url.href;
      }
      video.onerror = () => {
        if (signal.aborted) return;
        if (++index < mirrors.length) {
          playSource();
          return;
        }
        video.remove();
        $("#loading").hidden = false;
        $("#loading p").textContent =
          "This video could not play. Try another capture or mirror.";
        $("#retry").hidden = false;
      };
      signal.addEventListener(
        "abort",
        () => {
          video.onerror = null;
          video.pause();
          video.removeAttribute("src");
          video.load();
        },
        { once: true },
      );
      dialog.append(video);
      $("#loading").hidden = true;
      playSource();
      return;
    }
    const { retrieve, staticHTML } = await import("./snapshot.js");
    const { html, host, verified } = await retrieve(item, signal, (n) => {
      $("#loading p").textContent =
        "Loading archive from mirror " + n + " of " + item.mirrors.length + "…";
    });
    if (signal.aborted) return;
    function mount(source = "") {
      if (signal.aborted) return;
      compact(false);
      picking(false);
      undo.hidden = true;
      zap.hidden = mode.value === "original";
      // Replace the frame without adding a browser history entry.
      const frame = template.cloneNode();
      frame.srcdoc = staticHTML(html, mode.value, source);
      frame.sandbox.add("allow-scripts");
      frame.hidden = false;
      dialog.querySelector("iframe")?.remove();
      dialog.append(frame);
    }
    mode.value = "clean";
    mount();
    tools.hidden = false;
    mode.onchange = async () => {
      if (mode.value !== "reader") return mount();
      note.textContent = "Loading Reader…";
      try {
        const { default: source } =
          await import("@mozilla/readability/Readability.js?raw");
        if (mode.value === "reader") mount(source);
      } catch {
        if (signal.aborted || mode.value !== "reader") return;
        mode.value = "clean";
        mount();
        note.textContent = "Reader unavailable. Showing Clean view.";
      }
    };
    $("#loading").hidden = true;
    $("#verification").textContent =
      (verified ? "SHA-256 verified" : "No file hash") + " · " + host;
  }
  load().catch((error) => {
    if (signal.aborted) return;
    $("#loading p").textContent =
      error.message + ". Try another capture or check the receipt in Results.";
    $("#retry").hidden = false;
  });
}
function draw() {
  const active = ordered.indexOf(selected);
  dialog.classList.toggle("single", ordered.length === 1);
  select.disabled = ordered.length === 1;
  $("#older").disabled = active <= 0;
  $("#newer").disabled = active >= ordered.length - 1;
  select.replaceChildren();
  versions.replaceChildren();
  const counts = new Map();
  for (const i of ordered) counts.set(i.day, (counts.get(i.day) || 0) + 1);
  ordered.forEach((item, index) => {
    const label = day(item.date) + " · " + stamp(item.date) + " UTC";
    select.add(new Option(label, index, false, item === selected));
    const button = document.createElement("button");
    button.textContent = day(item.date);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(item === selected));
    if (counts.get(item.day) > 1) button.textContent += " " + stamp(item.date);
    button.onclick = () => show(item);
    versions.append(button);
  });
  versions.children[active]?.scrollIntoView({
    block: "nearest",
    inline: "center",
  });
}
export function openReader(item, known) {
  const matches = variants(item.source || "");
  const all = new Map([[identity(item), item]]);
  function add(i) {
    if (
      i.video === item.video &&
      matches.includes(i.source) &&
      !all.has(identity(i))
    )
      all.set(identity(i), i);
  }
  for (const i of known) add(i);
  let done = 0,
    ok = 0;
  function update() {
    ordered = [...all.values()].sort((a, b) => a.date - b.date);
    $("#total").textContent =
      ordered.length +
      (ordered.length === 1 ? " capture" : " captures") +
      (!item.source
        ? " · No source URL"
        : done < relays.length
          ? " · Checking history…"
          : ok < done
            ? " · Partial history"
            : "");
  }
  update();
  if (!dialog.open) {
    dialog.showModal();
    history.pushState({ reader: true }, "");
  }
  show(item);
  if (!item.source) return;
  cancel = query(item.source, add, (_, success) => {
    done++;
    if (success) ok++;
    const changed = ordered.length !== all.size;
    update();
    if (changed) draw();
  });
}

$("#older").onclick = () => show(ordered[ordered.indexOf(selected) - 1]);
$("#newer").onclick = () => show(ordered[ordered.indexOf(selected) + 1]);
select.onchange = () => show(ordered[select.value]);
let resolving = false;
$("#retry").onclick = () => (resolving ? restoreReader() : show(selected));
$("#back").onclick = () => dialog.close();

function stop() {
  abort?.abort();
  cancel?.();
  resetTools();
  dialog.querySelector("iframe, video")?.remove();
}

const initialTitle = readerPath().startsWith("/archive/")
  ? "NAAN — Nostr Autonomous Archiving Node | Archive Search"
  : document.title;
export function restoreReader() {
  const match =
    /^\/archive\/([0-9a-f]{64})(?:\/mirror\/([1-9]\d{0,4}))?$/i.exec(
      readerPath(),
    );
  if (!match) {
    if (dialog.open) dialog.close();
    return;
  }
  stop();
  resolving = true;
  compact(false);
  dialog.classList.add("resolving");
  if (!dialog.open) dialog.showModal();
  $("#loading").hidden = false;
  $("#loading p").textContent = "Finding the signed archive receipt…";
  $("#retry").hidden = true;
  const id = match[1].toLowerCase();
  let finished = 0;
  function fail(message) {
    $("#loading p").textContent = message;
    $("#retry").hidden = false;
  }
  function found(item) {
    cancel?.();
    if (match[2]) {
      const index = Number(match[2]) - 1;
      if (!item.mirrors[index])
        return fail("This receipt does not list that mirror.");
      item = { ...item, mirrorIndex: index, mirrors: [item.mirrors[index]] };
    }
    resolving = false;
    openReader(item, []);
  }
  const embedded = document.body.dataset.receipt;
  delete document.body.dataset.receipt;
  if (embedded) {
    let item;
    try {
      const event = JSON.parse(embedded);
      if (event.id === id && verifyEvent(event)) item = parse(event);
    } catch {
      /* Fetch a fresh receipt below. */
    }
    if (item) return found(item);
  }
  cancel = query(
    "",
    found,
    () => {
      if (++finished === relays.length)
        fail("Could not find this capture on the available relays.");
    },
    id,
  );
}
window.addEventListener("popstate", restoreReader);
dialog.onclose = () => {
  if (dialog.open) return;
  stop();
  resolving = false;
  document.title = initialTitle;
  if (history.state?.reader) history.back();
  else if (readerPath().startsWith("/archive/"))
    history.replaceState(null, "", homeLink());
};
