import { ZipReader, Uint8ArrayReader } from "@zip.js/zip.js";
import { parse, serialize } from "parse5";

const MAX = 32 * 1024 * 1024;
const decoder = new TextDecoder();
const types = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  css: "text/css",
  html: "text/html",
  htm: "text/html",
};
function mime(url, type) {
  const ext = new URL(url).pathname.split(".").pop().toLowerCase();
  return Object.hasOwn(types, ext)
    ? types[ext]
    : Object.values(types).find((t) => t === type);
}
function resolve(path, base) {
  try {
    const u = new URL(path, base);
    u.hash = "";
    return u.href;
  } catch {
    return "";
  }
}
function dataURL({ bytes, type }) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 16384)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return "data:" + type + ";base64," + btoa(parts.join(""));
}

// A CDX row identifies one independently gzipped WARC record by byte range.
async function response(record, warc, collect) {
  const offset = Number(record.offset),
    length = Number(record.length);
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 1 ||
    offset + length > warc.length
  )
    throw Error("Invalid WARC record range");
  const stream = new Blob([warc.subarray(offset, offset + length)])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const block = await collect((writer) => stream.pipeTo(writer));
  let start = 0;
  function headers() {
    for (let i = start; i < Math.min(block.length - 3, start + 65536); i++) {
      if (
        block[i] === 13 &&
        block[i + 1] === 10 &&
        block[i + 2] === 13 &&
        block[i + 3] === 10
      ) {
        const text = decoder.decode(block.subarray(start, i));
        start = i + 4;
        return text;
      }
    }
    throw Error("Invalid WARC headers");
  }
  const warcHead = headers();
  const size = Number(/^Content-Length:\s*(\d+)/im.exec(warcHead)?.[1]);
  const end = start + size;
  if (!Number.isSafeInteger(size) || end > block.length)
    throw Error("Invalid WARC length");
  if (/^WARC-Type:\s*response/im.test(warcHead)) headers();
  return block.subarray(start, end);
}

export async function unpack(bytes, source, signal) {
  // Bound actual output, including nested gzip streams, independently of ZIP metadata.
  let remaining = MAX;
  async function collect(write) {
    const chunks = [];
    const writer = new WritableStream({
      write(chunk) {
        signal.throwIfAborted();
        remaining -= chunk.byteLength;
        if (remaining < 0) throw Error("Expanded archive exceeds 32 MiB");
        chunks.push(chunk.slice());
      },
    });
    await write(writer);
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }
  const zip = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
  });
  const files = new Map(),
    assets = new Map();
  async function read(entry) {
    if (!entry || entry.encrypted)
      throw Error("Missing or encrypted ZIP entry");
    if (entry.uncompressedSize > remaining)
      throw Error("Expanded archive exceeds 32 MiB");
    return collect((writer) =>
      entry.getData(writer, { signal, checkSignature: true }),
    );
  }
  try {
    let count = 0;
    for await (const entry of zip.getEntriesGenerator()) {
      signal.throwIfAborted();
      if (++count > 2048) throw Error("Too many files in archive");
      if (!entry.directory) files.set(entry.filename, entry);
    }
    const index =
      files.get("indexes/index.cdx") || files.get("indexes/index.cdxj");
    let base;
    if (index) {
      const rows = decoder.decode(await read(index)).split(/\r?\n/, 4097);
      if (rows.length > 4096) throw Error("Archive index is too large");
      const records = new Map();
      for (const line of rows) {
        if (!line.trim()) continue;
        const row = JSON.parse(line.slice(line.indexOf("{")));
        if (!/^https?:\/\//i.test(row.url) || Number(row.status) !== 200)
          continue;
        const url = resolve(row.url);
        const type = url && mime(url, row.mime);
        if (type) records.set(url, { ...row, type });
      }
      const pages = [...records.keys()].filter(
        (url) => records.get(url).type === "text/html",
      );
      base =
        pages.find((url) => url === resolve(source)) ||
        pages.find(
          (url) =>
            url.replace(/\/$/, "") === resolve(source).replace(/\/$/, ""),
        ) ||
        (pages.length === 1 && pages[0]);
      if (!base) throw Error("No matching HTML page in this web archive");
      const warcs = new Map();
      for (const [url, row] of records) {
        if (row.type === "text/html" && url !== base) continue;
        const path = "archive/" + row.filename;
        if (!warcs.has(path)) warcs.set(path, await read(files.get(path)));
        const body = await response(row, warcs.get(path), collect);
        assets.set(url, { bytes: body, type: row.type });
      }
    } else {
      const root = "https://archive.invalid/";
      for (const [path, entry] of files) {
        const url = resolve(path, root);
        if (!url.startsWith(root)) continue;
        const type = mime(url);
        if (type) assets.set(url, { type, bytes: await read(entry) });
      }
      const pages = [...assets.keys()].filter(
        (url) => assets.get(url).type === "text/html",
      );
      base =
        pages.find((url) => url === root + "index.html") ||
        pages.find((url) => /\/index\.html?$/i.test(url)) ||
        (pages.length === 1 && pages[0]);
      if (!base) throw Error("No HTML entry page in this ZIP");
    }
    return inline(assets, base);
  } finally {
    await zip.close();
  }
}

// Resolve only saved assets. Never request live replacements from the original site.
function inline(assets, base) {
  const doc = parse(decoder.decode(assets.get(base).bytes));
  let budget = MAX;
  function asset(path, from) {
    const file = assets.get(resolve(path, from));
    if (!file || !/^(image|font)\//.test(file.type)) return "";
    file.src ??= dataURL(file);
    budget -= file.src.length;
    if (budget < 0) throw Error("Embedded assets exceed 32 MiB");
    return file.src;
  }
  function css(text, from) {
    return text.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/gi, (all, path) => {
      const data = asset(path.trim(), from);
      return data ? 'url("' + data + '")' : all;
    });
  }
  const pending = [doc];
  while (pending.length) {
    const el = pending.pop();
    const attr = (name) => el.attrs?.find((a) => a.name === name);
    if (
      el.tagName === "link" &&
      attr("rel")?.value.toLowerCase() === "stylesheet"
    ) {
      const url = resolve(attr("href")?.value, base);
      const file = assets.get(url);
      if (file?.type === "text/css") {
        budget -= file.bytes.length;
        if (budget < 0) throw Error("Embedded styles exceed 32 MiB");
        const value = css(decoder.decode(file.bytes), url).replace(
          /<\/style/gi,
          "<\\/style",
        );
        el.tagName = el.nodeName = "style";
        el.attrs = el.attrs.filter((a) => a.name === "media");
        el.childNodes = [{ nodeName: "#text", value, parentNode: el }];
      }
    } else if (el.tagName === "style") {
      for (const n of el.childNodes)
        if (n.nodeName === "#text") n.value = css(n.value, base);
    }
    const style = attr("style");
    if (style) style.value = css(style.value, base);
    for (const name of ["src", "poster"]) {
      const a = attr(name);
      if (a) a.value = asset(a.value, base) || a.value;
    }
    if (el.childNodes) for (const child of el.childNodes) pending.push(child);
  }
  return serialize(doc);
}
