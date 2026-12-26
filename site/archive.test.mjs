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
