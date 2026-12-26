import { createHash } from "node:crypto";
import { readBytes, retrieve } from "../src/snapshot.js";

// No arbitrary publisher-provided hosts, ports, paths, or redirects server-side.
export function previewMirrors(item) {
  return item.mirrors.filter((url) => {
    const match =
      /^https:\/\/(?:blossom\.primal\.net|cdn\.hzrd149\.com|haven\.dergigi\.com)\/([a-f0-9]{64})(?:\.(?:html?|zip|wacz))?$/i.exec(
        url,
      );
    return (
      match &&
      (!item.hash || item.hash.toLowerCase() === match[1].toLowerCase())
    );
  });
}
// Primal redirects public blobs to a hash-partitioned storage path.
// Never follow an arbitrary Location, even from a trusted mirror.
export async function fetchBlob(url, options) {
  const request = {
    ...options,
    redirect: "manual",
    signal: AbortSignal.any([options.signal, AbortSignal.timeout(3800)]),
  };
  const response = await fetch(url, request);
  if (response.status !== 302 || !url.startsWith("https://blossom.primal.net/"))
    return response;
  const hash = new URL(url).pathname.slice(1, 65);
  const base = `https://r2a.primal.net/uploads2/${hash[0]}/${hash.slice(1, 3)}/${hash.slice(3, 5)}/${hash}`;
  const target = response.headers.get("location");
  await response.body?.cancel();
  if (
    ![
      ".html",
      ".htm",
      ".bin",
      ".zip",
      ".wacz",
      ".jpg",
      ".jpeg",
      ".png",
      ".webp",
    ].some((suffix) => target === base + suffix)
  )
    throw Error("Unexpected storage redirect");
  return fetch(target, { ...request, redirect: "error" });
}

export async function savedPage(item, timeout = 7200) {
  const mirrors = previewMirrors(item);
  if (item.video || !mirrors.length) return;
  const { html, verified } = await retrieve(
    { ...item, mirrors },
    AbortSignal.timeout(timeout),
    () => {},
    fetchBlob,
  );
  if (verified) return html;
}

// Use signed poster references only. Never fetch the video for a social card.
export async function videoPoster(item) {
  const urls = new Set();
  for (const [name, ...values] of item.e.tags) {
    if (name === "image") urls.add(values[0]);
    if (name === "imeta")
      for (const entry of values) {
        if (typeof entry === "string" && entry.startsWith("image "))
          urls.add(entry.slice(6));
      }
  }
  const signal = AbortSignal.timeout(5500);
  let attempts = 0;
  for (const url of urls) {
    const match =
      typeof url === "string" &&
      /^https:\/\/(?:nostr\.download|blossom\.primal\.net|cdn\.hzrd149\.com|haven\.dergigi\.com)\/([a-f0-9]{64})\.(jpg|jpeg|png|webp)$/.exec(
        url,
      );
    if (!match) continue;
    if (++attempts > 3 || signal.aborted) break;
    try {
      const response = await fetchBlob(url, { signal });
      const bytes = Buffer.from(await readBytes(response, 4 * 1024 * 1024));
      if (createHash("sha256").update(bytes).digest("hex") !== match[1])
        continue;
      const type = match[2] === "jpg" ? "jpeg" : match[2];
      return "data:image/" + type + ";base64," + bytes.toString("base64");
    } catch {
      /* Try the next signed image. */
    }
  }
}
