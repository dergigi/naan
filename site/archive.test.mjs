import test from "node:test";
import assert from "node:assert/strict";
import { variants, parse, query, relays } from "./src/archive.js";
test("variants keep slashes before the query and reject credentials", () => {
  assert(variants("example.org/a?q=1#b").includes("http://example.org/a/?q=1"));
  assert.deepEqual(variants("https://me:password@example.org"), []);
});
test("legacy source and unsafe link handling", () => {
  const e = {
    kind: 4554,
    created_at: 10,
    tags: [
      ["page", "https://example.org"],
      ["r", "undefined"],
      ["url", "javascript:bad()"],
    ],
  };
  assert.equal(parse(e), undefined);
  e.tags.push(["url", "https://copy.example.org"]);
  assert.equal(parse(e).title, "example.org");
  assert.equal(parse(e).mirrors.length, 1);
});
test("cancel ignores late frames and closed subscriptions count as failures", () => {
  const sockets = [];
  globalThis.WebSocket = class {
    constructor() {
      sockets.push(this);
    }
    close() {}
  };
  const results = [];
  const run = () => query("", assert.fail, (_, ok) => results.push(ok));
  run()();
  for (const s of sockets) s.onmessage({ data: '["EOSE","archive"]' });
  assert.deepEqual(results, []);
  run();
  for (const s of sockets.slice(relays.length))
    s.onmessage({ data: '["CLOSED","archive","auth-required"]' });
  assert.deepEqual(
    results,
    relays.map(() => false),
  );
});

import { staticHTML, retrieve } from "./src/snapshot.js";
test("static replay preserves layout but drops active markup and navigation", () => {
  const html = staticHTML(
    '<html><head id=test><meta http-equiv=refresh content="0;url=https://example.com"><style>p{color:red}</style></head><body onload="bad()"><p>Hello</p><img src="data:image/png;base64,AA"><a href="https://example.com">link</a><script>bad()</script><iframe srcdoc="bad"></iframe></body></html>',
  );
  assert.match(html, /head><meta http-equiv="Content-Security-Policy"/);
  assert.match(html, /color:red/);
  assert.match(html, /data:image/);
  assert.doesNotMatch(html, /refresh|bad\(|example.com|<iframe/);
  assert.equal(html.match(/<script/g)?.length, 1);
  const nonce = html.match(/<script nonce="([^"]+)"/)[1];
  assert(html.includes("script-src 'nonce-" + nonce + "'"));
  assert(!staticHTML("<p>next</p>").includes(nonce));
});
test("attachments render from the first mirror that matches the receipt", async (t) => {
  const body = "<html>Saved page</html>";
  const hash = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)),
  ).toString("hex");
  const mirrors = ["https://first.invalid/a", "https://second.invalid/a"];
  t.mock.method(
    globalThis,
    "fetch",
    async (url) =>
      new Response(url === mirrors[0] ? "<html>Wrong</html>" : body, {
        headers: { "Content-Disposition": "attachment" },
      }),
  );
  const result = await retrieve(
    { hash, mirrors },
    new AbortController().signal,
    () => {},
  );
  assert.equal(result.html, body);
  assert.equal(result.host, "second.invalid");
});

import { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from "@zip.js/zip.js";
import { gzipSync } from "node:zlib";
import { unpack } from "./src/bundle.js";
async function zipFiles(files) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
  });
  for (const [name, value] of Object.entries(files))
    await writer.add(name, new Uint8ArrayReader(Buffer.from(value)));
  return writer.close();
}
test("WACZ uses indexed gzip ranges and resolves saved assets offline", async () => {
  const records = [],
    lines = [];
  let offset = 0;
  const base = "https://example.org/page/";
  for (const [path, mime, body] of [
    ["../banner.png", "image/png", "PNG"],
    ["", "text/html", '<html><img src="../banner.png"><p>Saved</p></html>'],
  ]) {
    const payload = "HTTP/1.1 200 OK\r\n\r\n" + body;
    const gz = gzipSync(
      "WARC/1.1\r\nWARC-Type: response\r\nContent-Length: " +
        payload.length +
        "\r\n\r\n" +
        payload +
        "\r\n\r\n",
    );
    records.push(gz);
    lines.push(
      "org,example) 20251024 " +
        JSON.stringify({
          url: new URL(path, base).href,
          status: 200,
          filename: "data.warc.gz",
          offset,
          length: gz.length,
          mime,
        }),
    );
    offset += gz.length;
  }
  const bytes = await zipFiles({
    "indexes/index.cdx": lines.join("\n"),
    "archive/data.warc.gz": Buffer.concat(records),
  });
  const html = await unpack(bytes, base, new AbortController().signal);
  assert.match(html, /data:image\/png;base64,UE5H/);
  assert.match(html, /Saved/);
});
test("HTML ZIP inlines styles and rejects non-page bundles", async () => {
  const signal = new AbortController().signal;
  const bundle = await zipFiles({
    "page/index.html": '<link rel="stylesheet" href="style.css"><p>Test</p>',
    "page/style.css": "p{color:red}",
  });
  assert.match(
    await unpack(bundle, "", signal),
    /<style>p\{color:red\}<\/style>/,
  );
  await assert.rejects(
    unpack(await zipFiles({ "readme.txt": "test" }), "", signal),
    /No HTML/,
  );
});
