import http from "node:http";
import https from "node:https";
import { resolve4 } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { parse, serialize } from "parse5";
import { publicURL } from "../src/request-protocol.js";
import { staticHTML } from "../src/snapshot.js";

// Resolve once and connect to that same public address. Never follow a redirect
// or load a subresource without running the checks again.
export function allowedAddress(address) {
  return (
    ipaddr.IPv4.isValid(address) && ipaddr.parse(address).range() === "unicast"
  );
}
export async function download(input, signal, limit) {
  let url = input;
  for (let n = 0; n < 5; n++) {
    signal.throwIfAborted();
    if (!publicURL(url)) throw Error("Unsupported archive address");
    const target = new URL(url);
    const addresses = await resolve4(target.hostname);
    if (!addresses.length || !addresses.every(allowedAddress))
      throw Error("Non-public address");
    const transport = target.protocol === "https:" ? https : http;
    const response = await new Promise((resolve, reject) => {
      transport
        .get(
          target,
          {
            signal,
            agent: false,
            family: 4,
            lookup: (_host, _opts, done) => done(null, addresses[0], 4),
            headers: {
              "User-Agent": "NAAN/1.0 (+https://github.com/dergigi/naan)",
              "Accept-Encoding": "identity",
            },
          },
          resolve,
        )
        .on("error", reject);
    });
    const status = response.statusCode;
    if (status !== 200) {
      response.destroy();
      if (
        [301, 302, 303, 307, 308].includes(status) &&
        response.headers.location
      ) {
        url = new URL(response.headers.location, target).href;
        continue;
      }
      throw Error("Source returned HTTP " + status);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > limit) throw Error("File too large");
      chunks.push(chunk);
    }
    const type = response.headers["content-type"]
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    return { type, data: Buffer.concat(chunks), url: target.href };
  }
  throw Error("Too many redirects");
}

// The lightweight worker saves static HTML. Do not execute code from requested sites.
export async function capture(url, load = download) {
  const signal = AbortSignal.timeout(30000);
  const page = await load(url, signal, 5 * 1024 * 1024);
  if (page.type !== "text/html") throw Error("Only HTML pages are supported");
  const doc = parse(page.data.toString("utf8"));
  const nodes = [doc],
    assets = [];
  let title = "",
    text = false;
  for (const node of nodes) {
    if (["script", "noscript", "template"].includes(node.tagName)) continue;
    if (node.tagName === "title")
      title = node.childNodes[0]?.value?.trim().slice(0, 300) || "";
    if (
      node.nodeName === "#text" &&
      node.value.trim() &&
      !["title", "style"].includes(node.parentNode.tagName)
    )
      text = true;
    if (node.tagName === "img" || node.tagName === "link") assets.push(node);
    if (node.childNodes) for (const child of node.childNodes) nodes.push(child);
  }
  if (!text || /^Just a moment\.\.\.|^Attention Required!/i.test(title))
    throw Error("No readable page");
  let remaining = 12 * 1024 * 1024,
    attempts = 0;
  for (const node of assets) {
    if (remaining < 1024 || attempts >= 24 || signal.aborted) break;
    const css = node.tagName === "link";
    const attr = (name) => node.attrs.find((a) => a.name === name);
    if (css && attr("rel")?.value !== "stylesheet") continue;
    const ref = attr(css ? "href" : "src");
    if (!ref?.value || ref.value.startsWith("data:")) continue;
    try {
      const asset = new URL(ref.value, page.url);
      if (asset.origin !== new URL(page.url).origin) continue;
      attempts++;
      const { type, data } = await load(
        asset.href,
        signal,
        Math.min(remaining, 2 * 1024 * 1024),
      );
      remaining -= data.length;
      if (css && type === "text/css") {
        node.nodeName = node.tagName = "style";
        node.attrs = [];
        node.childNodes = [
          {
            nodeName: "#text",
            value: data.toString().replace(/<\/style/gi, "<\\/style"),
            parentNode: node,
          },
        ];
      } else if (!css && /^image\/(png|jpeg|webp|gif|avif)$/.test(type))
        ref.value = "data:" + type + ";base64," + data.toString("base64");
    } catch {
      /* Keep the page if an optional asset is unavailable. */
    }
  }
  return { title, bytes: Buffer.from(staticHTML(serialize(doc), "passive")) };
}
