import { query, variants, identity, relays } from "./archive.js";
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
window.addEventListener("message", (event) => {
  if (
    !dialog.open ||
    event.origin !== "null" ||
    event.source !== dialog.querySelector("iframe")?.contentWindow
  )
    return;
  if (event.data === "naan:collapse") compact(true);
  if (event.data === "naan:expand") compact(false);
});
$("#show-tools").onclick = () => {
  compact(false);
  select.focus({ preventScroll: true });
};
function show(item) {
  compact(false);
  $("#show-tools span").textContent =
    day(item.date) + " · " + stamp(item.date) + " UTC";

  selected = item;
  draw();
  abort?.abort();
  abort = new AbortController();
  const signal = abort.signal;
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
    // Mount a new document so changing dates does not add iframe history entries.
    const frame = template.cloneNode();
    frame.srcdoc = staticHTML(html);
    frame.sandbox.add("allow-scripts");
    frame.hidden = false;
    dialog.append(frame);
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
  dialog.showModal();
  history.pushState({ reader: true }, "");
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
$("#retry").onclick = () => show(selected);
$("#back").onclick = () => dialog.close();
window.addEventListener("popstate", () => {
  if (dialog.open) dialog.close();
});
dialog.onclose = () => {
  abort?.abort();
  cancel?.();
  dialog.querySelector("iframe, video")?.remove();
  if (history.state?.reader) history.back();
};
