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
