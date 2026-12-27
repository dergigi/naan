import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "parse5";
import { archiveHTML } from "./api/archive.js";
import { previewMirrors, savedPage, videoPoster } from "./server/blob.js";
import { createHash } from "node:crypto";

const id = "a".repeat(64),
  origin = "https://naan.dergigi.com";
const template = await readFile("index.html", "utf8");
const item = {
  e: { id, content: "</body><script>alert(1)</script>" },
  title: '</title><script>bad()</script> " & <',
  date: new Date("2025-01-03T14:01:05Z"),
  source: "https://example.org/about",
};
function metadata(html) {
  const tree = parse(html).childNodes.find((n) => n.tagName === "html");
  const head = tree.childNodes.find((n) => n.tagName === "head");
  const values = {};
  for (const node of head.childNodes) {
    const attr = Object.fromEntries(
      (node.attrs || []).map((a) => [a.name, a.value]),
    );
    if (node.tagName === "meta")
      values[attr.property || attr.name] = attr.content;
    if (attr.rel === "canonical") values.canonical = attr.href;
    if (node.tagName === "title") values.title = node.childNodes[0].value;
  }
  assert.equal(values.title, values["og:title"]);
  assert.equal(values.canonical, values["og:url"]);
  assert.equal(values["twitter:card"], "summary_large_image");
  for (const key of ["title", "image", "description", "image:alt"]) {
    assert.ok(values["og:" + key]);
    assert.equal(values["og:" + key], values["twitter:" + key]);
  }
  return values;
}

test("index, page, mirror and video share complete crawler metadata safely", () => {
  const home = metadata(template);
  assert.equal(home["og:image"], origin + "/naan-preview.png");
  for (const key of ["title", "og:title", "og:image:alt"]) {
    assert.match(home[key], /Nostr Autonomous Archiving Node/);
  }
  for (const mirror of [undefined, "2"]) {
    const html = archiveHTML(template, id, mirror, item);
    assert.equal(html.match(/<script/g).length, 1);
    const meta = metadata(html);
    assert.equal(meta.title, item.title + " · NAAN");
    assert.equal(
      meta.canonical,
      origin + "/archive/" + id + (mirror ? "/mirror/2" : ""),
    );
    assert.equal(meta["og:image"], origin + "/preview/" + id + ".png");
    assert.match(meta.description, /example.org.*3 January 2025.*14:01:05 UTC/);
  }
  assert.match(
    metadata(archiveHTML(template, id, null, { ...item, video: true }))
      .description,
    /Archived video/,
  );
  assert.match(metadata(archiveHTML(template, id)).title, /NAAN/);
});

test("preview fetches only approved hash paths and checks the actual bytes", async (t) => {
  const body = "<html><title>Fixture</title></html>";
  const hash = createHash("sha256").update(body).digest("hex");
  const url = "https://blossom.primal.net/" + hash + ".html";
  const record = {
    hash,
    mirrors: [
      url,
      "https://other.invalid/" + hash,
      url + "?x",
      url.replace(hash, id),
      url.replace("net/", "net:123/"),
    ],
  };
  assert.deepEqual(previewMirrors(record), [url]);
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(body),
  );
  assert.equal(await savedPage(record), body);
  mock.mock.mockImplementation(async () => new Response(body + "!"));
  await assert.rejects(savedPage(record), /match/);
  mock.mock.mockImplementation(async () =>
    Response.redirect("https://other.invalid/"),
  );
  await assert.rejects(savedPage(record), /redirect/);
  assert.equal(mock.mock.callCount(), 3);
});

test("video cards only use hash-matched posters from the receipt", async (t) => {
  const hash = createHash("sha256").update("poster").digest("hex");
  const url = "https://nostr.download/" + hash + ".jpg";
  const video = {
    e: {
      tags: [
        [
          "imeta",
          "url https://nostr.download/" + id + ".mp4",
          "image https://untrusted.invalid/" + hash + ".jpg",
          "image " + url,
        ],
      ],
    },
  };
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("poster"),
  );
  assert.equal(await videoPoster(video), "data:image/jpeg;base64,cG9zdGVy");
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(mock.mock.calls[0].arguments[0], url);
  mock.mock.mockImplementation(async () => new Response("corrupt"));
  assert.equal(await videoPoster(video), undefined);
});

import { receipt, receiptRelays } from "./server/receipt.js";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";

test("a relay outage retries only the failed lookup and accepts a signed receipt", async (t) => {
  const event = finalizeEvent(
    {
      kind: 4554,
      created_at: 1700000000,
      content: "",
      tags: [
        ["r", "https://example.org"],
        ["url", "https://example.org/file"],
      ],
    },
    generateSecretKey(),
  );
  const attempts = {};
  const original = globalThis.WebSocket;
  t.after(() => {
    globalThis.WebSocket = original;
  });
  globalThis.WebSocket = class {
    constructor(url) {
      const host = new URL(url).hostname;
      attempts[host] = (attempts[host] ?? 0) + 1;
      queueMicrotask(() => {
        if (host === receiptRelays[0]) {
          if (attempts[host] === 1) return this.onerror();
          return this.onmessage({
            data: JSON.stringify(["EVENT", "archive", event]),
          });
        }
        this.onmessage({ data: '["EOSE","archive"]' });
      });
    }
    close() {}
  };
  assert.equal((await receipt(event.id)).source, "https://example.org");
  assert.equal((await receipt(event.id)).e.id, event.id);
  assert.deepEqual(
    receiptRelays.map((host) => attempts[host]),
    [2, 1, 1, 1, 1],
  );
});

test("deep links keep the independently hosted viewer origin", () => {
  const html = archiveHTML(
    template.replaceAll(origin, "https://archive.example.org"),
    id,
    null,
    item,
  );
  const meta = metadata(html);
  assert.equal(meta.canonical, "https://archive.example.org/archive/" + id);
  assert.equal(
    meta["og:image"],
    "https://archive.example.org/preview/" + id + ".png",
  );
});
