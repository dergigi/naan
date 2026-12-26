import { retrieve } from "../src/snapshot.js";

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
    ![".html", ".htm", ".bin", ".zip", ".wacz"].some(
      (suffix) => target === base + suffix,
    )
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
