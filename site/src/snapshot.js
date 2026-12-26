import { replay } from "./replay.js";
import { parse, serialize } from "parse5";

const MAX_BYTES = 32 * 1024 * 1024;
const policy =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'";
const blocked = new Set([
  "base",
  "script",
  "meta",
  "link",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "template",
  "portal",
  "fencedframe",
  "animate",
  "set",
  "animatetransform",
  "animatemotion",
]);

// Parse without a browser document so untrusted markup cannot start live requests.
export function staticHTML(html, mode = "clean", readability = "") {
  const doc = parse(html);
  const pending = [doc];
  while (pending.length) {
    const el = pending.pop();
    if (el.tagName === "head") el.attrs = [];
    if (el.attrs)
      el.attrs = el.attrs.filter(({ name, value }) => {
        if (
          /^on|^(?:action|formaction|ping|autofocus|srcset|target|download|srcdoc|background)$/i.test(
            name,
          )
        )
          return false;
        if (name === "href") return value.startsWith("#");
        if (name === "src" || name === "poster")
          return /^data:(image|video|audio)\//i.test(value);
        return true;
      });
    if (el.childNodes) {
      el.childNodes = el.childNodes.filter(
        (n) =>
          !blocked.has(n.tagName?.toLowerCase()) && n.nodeName !== "#comment",
      );
      for (const child of el.childNodes) pending.push(child);
    }
  }
  const output = serialize(doc);
  if (!output.includes("<head>")) throw Error("Missing document head");
  if (mode === "passive")
    return output.replace(
      "<head>",
      () =>
        `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`,
    );
  // Keep the frame on an opaque origin. Only trusted viewer code may run.
  // Never interpolate archive data into this script. Install its policy before all archived markup.
  const nonce = crypto.randomUUID();
  const csp = policy.replace(
    "script-src 'none'",
    "script-src 'nonce-" + nonce + "'",
  );
  const tools =
    mode === "original"
      ? ""
      : `(function(){${readability}\n(${replay.toString()})(${readability ? "Readability" : ""})})();`;
  const head =
    '<head><meta http-equiv="Content-Security-Policy" content="' +
    csp +
    '">' +
    '<script nonce="' +
    nonce +
    '">(' +
    observeScroll.toString() +
    ")();" +
    tools +
    "</script>";
  return output.replace("<head>", () => head);
}

// This function is serialized into the isolated reader and has no dependencies.
function observeScroll() {
  let last = 0,
    height = innerHeight;
  addEventListener(
    "scroll",
    () => {
      const y = Math.max(scrollY, 0);
      // A taller viewport can reduce scrollY near the end of a capture.
      const growth = innerHeight - height;
      height = innerHeight;
      if (
        growth > 0 &&
        last > y &&
        last - y <= growth + 1 &&
        y + height >= document.scrollingElement.scrollHeight - 1
      ) {
        last = y;
        return;
      }
      if (Math.abs(y - last) < 30 && y > 10) return;
      parent.postMessage(
        y > last && y > 80 ? "naan:collapse" : "naan:expand",
        "*",
      );
      last = y;
    },
    { passive: true },
  );
}

export async function readBytes(response, limit = MAX_BYTES) {
  if (!response.ok || !response.body) throw Error("Mirror unavailable");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit)
      throw Error(
        "This archive exceeds the " +
          limit / (1024 * 1024) +
          " MB reader limit",
      );
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function retrieve(
  { hash, mirrors, source },
  signal,
  progress,
  request = fetch,
) {
  let problem = "No accessible HTTPS mirror";
  for (const [index, url] of mirrors.entries()) {
    signal.throwIfAborted();
    if (new URL(url).protocol !== "https:") continue;
    progress(index + 1);
    try {
      const response = await request(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(14000)]),
      });
      const bytes = await readBytes(response);
      const expected =
        hash ||
        new URL(url).pathname.match(/\/([0-9a-f]{64})(?:\.[^/]*)?$/i)?.[1];
      if (expected) {
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const actual = Array.from(new Uint8Array(digest), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
        if (expected.toLowerCase() !== actual)
          throw Error("File does not match the receipt");
      }
      const html =
        bytes[0] === 80 && bytes[1] === 75
          ? await (await import("./bundle.js")).unpack(bytes, source, signal)
          : new TextDecoder().decode(bytes);
      if (
        !/<(?:!doctype html|html|head|body|title|main|article|div|p)\b/i.test(
          html,
        )
      )
        throw Error("The saved file is not HTML");
      return { html, host: new URL(url).hostname, verified: !!expected };
    } catch (err) {
      signal.throwIfAborted();
      if (err.name === "Error" && err.message !== "Mirror unavailable")
        problem = err.message;
      else if (problem === "No accessible HTTPS mirror")
        problem = "The mirrors did not return a readable file";
    }
  }
  throw Error(problem);
}
