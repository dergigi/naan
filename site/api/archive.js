import { savedPage } from "../server/blob.js";
import { readFile } from "node:fs/promises";
import { parse, serialize } from "parse5";
import { validId, receipt, details } from "../server/receipt.js";

export function archiveHTML(template, id, mirror, item) {
  const doc = parse(template);
  const html = doc.childNodes.find((node) => node.tagName === "html");
  const head = html.childNodes.find((node) => node.tagName === "head");
  // Use the canonical build origin for share links, never an incoming Host header.
  const canonical = head.childNodes.find((node) =>
    node.attrs?.some((a) => a.name === "rel" && a.value === "canonical"),
  );
  const origin = new URL(canonical.attrs.find((a) => a.name === "href").value)
    .origin;
  const url = origin + "/archive/" + id + (mirror ? "/mirror/" + mirror : "");
  const image = origin + "/preview/" + id + ".png";
  let title = "Archived capture · NAAN",
    description = "Open this capture in NAAN and browse its archive timeline.";
  if (item) {
    const info = details(item);
    title = info.title + " · NAAN";
    description =
      info.type +
      (info.host ? " from " + info.host : "") +
      " · " +
      info.date +
      " at " +
      info.time +
      (mirror ? " · Mirror " + mirror : "") +
      ". Open the capture and explore its history on NAAN.";
  }
  // Serialize all publisher-controlled strings as text or attribute values.
  const values = {
    title,
    description,
    image,
    url,
    "image:alt": title + " — " + description,
  };
  for (const node of head.childNodes) {
    if (node.tagName === "title") node.childNodes[0].value = title;
    const attr = (name) => node.attrs?.find((a) => a.name === name);
    if (attr("rel")?.value === "canonical") attr("href").value = url;
    if (node.tagName !== "meta") continue;
    const key = (attr("name") || attr("property"))?.value.replace(
      /^(og|twitter):/,
      "",
    );
    if (Object.hasOwn(values, key)) attr("content").value = values[key];
  }
  // Avoid a second relay lookup. The browser verifies the event before use.
  if (item)
    html.childNodes
      .find((n) => n.tagName === "body")
      .attrs.push({ name: "data-receipt", value: JSON.stringify(item.e) });
  return serialize(doc);
}

export default async function archive(req, res) {
  const { id, mirror } = req.query;
  if (
    !validId(id) ||
    (mirror !== undefined &&
      (typeof mirror !== "string" || !/^[1-9]\d{0,4}$/.test(mirror)))
  )
    return res.status(404).end();
  const [template, item] = await Promise.all([
    readFile(new URL("../dist/index.html", import.meta.url), "utf8"),
    receipt(id.toLowerCase()).catch(() => null),
  ]);
  // Older receipts often contain only the hostname. Prefer the actual saved
  // document title when it is available within a short time budget.
  if (
    item &&
    !item.video &&
    item.source &&
    item.title === new URL(item.source).hostname
  ) {
    const saved = await savedPage(item, 1800).catch(() => null);
    if (saved) {
      const head = parse(saved)
        .childNodes.find((n) => n.tagName === "html")
        ?.childNodes.find((n) => n.tagName === "head");
      const title = head?.childNodes.find((n) => n.tagName === "title")
        ?.childNodes[0]?.value;
      if (title?.trim()) item.title = title;
    }
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Cache-Control",
    item ? "public, s-maxage=3600, stale-while-revalidate=86400" : "no-store",
  );
  res.end(archiveHTML(template, id.toLowerCase(), mirror, item));
}
