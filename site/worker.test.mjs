import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { WebSocketServer } from "ws";
import {
  generateSecretKey,
  finalizeEvent,
  verifyEvent,
  getPublicKey,
} from "nostr-tools/pure";
import {
  requestEvent,
  publicURL,
  publish,
  requestedURL,
} from "./src/request-protocol.js";
import { identity, runBatch } from "./worker/queue.js";
import { allowedAddress } from "./worker/capture.js";
import { parse } from "./src/archive.js";

test("reject private addresses, stale and ambiguous requests", () => {
  for (const host of [
    "127.0.0.1",
    "169.254.169.254",
    "10.1.1.1",
    "192.168.0.1",
    "172.16.0.1",
    "100.64.1.1",
    "::1",
  ])
    assert.equal(allowedAddress(host), false);
  for (const url of [
    "https://localhost",
    "http://[::1]",
    "http://0x7f000001",
    "http://secret.local",
    "https://secret:token@site.org",
    "https://site.org:8443",
    "file:///foo",
  ])
    assert.equal(publicURL(url), undefined);
  const event = requestEvent("https://example.org/#private");
  assert.equal(requestedURL(event), "https://example.org/");
  assert.deepEqual(event.tags.slice(0, 2), [
    ["i", "https://example.org/"],
    ["k", "web"],
  ]);
  assert.equal(
    requestedURL({ ...event, tags: event.tags.slice(0, 2) }),
    "https://example.org/",
  );
  assert.equal(
    requestedURL({ ...event, tags: event.tags.slice(2) }),
    "https://example.org/",
  );
  assert.equal(requestedURL({ ...event, created_at: 0 }), undefined);
  assert.equal(
    requestedURL({
      ...event,
      tags: [...event.tags, ["r", "https://other.example"]],
    }),
    undefined,
  );
});

test("signed request to verified receipt across a local relay and Blossom fixture", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "naan-"));
  const events = [];
  let uploads = 0;
  const local = createServer(async (req, res) => {
    const auth = JSON.parse(
      Buffer.from(req.headers.authorization.split(" ")[1], "base64"),
    );
    assert(verifyEvent(auth));
    assert.equal(auth.kind, 24242);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    assert.equal(auth.tags.find((t) => t[0] === "x")[1], sha256);
    assert.match(bytes.toString(), /data:image\/png/);
    assert.doesNotMatch(bytes.toString(), /<script/);
    uploads++;
    res.end(
      JSON.stringify({ sha256, url: "https://mirror.invalid/" + sha256 }),
    );
  });
  const relay = new WebSocketServer({ server: local });
  relay.on("connection", (s) =>
    s.on("message", (raw) => {
      const [type, data, filter] = JSON.parse(raw);
      const send = (...args) => s.send(JSON.stringify(args));
      if (type === "EVENT") {
        assert(verifyEvent(data));
        events.push(data);
        send("OK", data.id, true, "");
      } else {
        for (const event of events)
          if (filter.kinds.includes(event.kind)) send("EVENT", data, event);
        send("EOSE", data);
      }
    }),
  );
  await new Promise((resolve) => local.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    relay.close();
    local.close();
    await rm(dir, { recursive: true });
  });
  const address = "127.0.0.1:" + local.address().port;
  const servers = ["ws://" + address];
  const url = "https://example.org/news";
  const request = finalizeEvent(requestEvent(url), generateSecretKey());
  assert.equal(await publish(request, servers), 1);
  events.push({ ...request, id: "a".repeat(64), sig: "b".repeat(128) });
  const options = {
    dir,
    servers,
    blossom: ["http://" + address],
    log: () => {},
    load: async (link) =>
      link === url
        ? {
            url,
            type: "text/html",
            data: Buffer.from(
              '<title>Report</title><article>Local test</article><img src="/test.png"><script>bad()</script>',
            ),
          }
        : { url: link, type: "image/png", data: Buffer.from("photo") },
  };
  await runBatch(options);
  assert.equal(uploads, 0);
  await assert.rejects(stat(join(dir, "node.key")), /ENOENT/);
  const key = await identity(dir);
  assert.deepEqual(await identity(dir), key);
  assert.equal((await stat(join(dir, "node.key"))).mode & 0o777, 0o600);
  await runBatch({ ...options, key });
  assert.equal(uploads, 1);
  const receipt = events.find((e) => e.kind === 4554);
  assert.equal(receipt.pubkey, getPublicKey(key));
  assert.equal(receipt.tags.find((t) => t[0] === "e")[1], request.id);
  assert.equal(parse(receipt).requester, request.pubkey);
  assert.equal(parse(receipt).source, url);
  await runBatch({ ...options, key });
  assert.equal(uploads, 1);
});
