import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { generateSecretKey, finalizeEvent } from "nostr-tools/pure";
import { parse } from "../src/archive.js";
import {
  collect,
  publish,
  requestedURL,
  now,
  windowSeconds,
} from "../src/request-protocol.js";
import { capture } from "./capture.js";

export async function identity(dir) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "node.key");
  try {
    await writeFile(
      path,
      Buffer.from(generateSecretKey()).toString("hex") + "\n",
      { flag: "wx", mode: 0o600 },
    );
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  if ((await stat(path)).mode & 0o077)
    throw Error("Make node.key private with chmod 600 before starting.");
  const key = (await readFile(path, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/i.test(key))
    throw Error("Invalid node.key. Restore your backup.");
  return new Uint8Array(Buffer.from(key, "hex"));
}

export async function pending(servers) {
  const events = await collect(
    { kinds: [17], "#t": ["naan"], since: now() - windowSeconds, limit: 100 },
    servers,
  );
  return events
    .filter(
      (e) =>
        requestedURL(e) && e.tags.some((t) => t[0] === "t" && t[1] === "naan"),
    )
    .sort((a, b) => a.created_at - b.created_at);
}

async function upload(server, bytes, hash, key) {
  const auth = finalizeEvent(
    {
      kind: 24242,
      content: "Upload NAAN snapshot",
      created_at: now(),
      tags: [
        ["t", "upload"],
        ["x", hash],
        ["expiration", String(now() + 300)],
      ],
    },
    key,
  );
  const response = await fetch(server + "/upload", {
    method: "PUT",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: {
      Authorization:
        "Nostr " + Buffer.from(JSON.stringify(auth)).toString("base64"),
      "X-SHA-256": hash,
      "Content-Type": "text/html",
    },
    body: bytes,
  });
  if (!response.ok) throw Error("Upload failed");
  const result = await response.json();
  const url = new URL(result.url);
  if (
    result.sha256 !== hash ||
    url.protocol !== "https:" ||
    url.username ||
    url.password
  )
    throw Error("Invalid upload response");
  return url.href;
}

// Do not let a few failing URLs monopolize every pass.
export async function runBatch({
  retryAfter = new Map(),
  servers,
  blossom,
  dir,
  key,
  load,
  log = console.log,
}) {
  const requests = await pending(servers);
  if (!key) {
    log(
      "Dry run. Found " +
        requests.length +
        " recent signed requests. No pages fetched or published.",
    );
    for (const event of requests.slice(0, 5))
      log(event.id.slice(0, 12) + "  " + new URL(requestedURL(event)).hostname);
    return;
  }
  const done = join(dir, "processed");
  await mkdir(done, { recursive: true, mode: 0o700 });
  for (const [id, time] of retryAfter) if (time <= now()) retryAfter.delete(id);
  let attempts = 0;
  for (const event of requests) {
    const url = requestedURL(event);
    if (retryAfter.has(event.id)) continue;
    const marker = join(done, event.id);
    try {
      if (
        await stat(marker).catch((e) => {
          if (e.code !== "ENOENT") throw e;
        })
      )
        continue;
      if (++attempts > 3) break;
      const records = await collect(
        {
          kinds: [4554, 30041],
          "#r": [url],
          since: event.created_at,
          limit: 10,
        },
        servers,
      );
      const existing = records.find(
        (e) => e.created_at >= event.created_at && parse(e)?.source === url,
      );
      if (existing) {
        await writeFile(marker, existing.id);
        continue;
      }
      const { title, bytes } = await capture(url, load);
      const hash = createHash("sha256").update(bytes).digest("hex");
      const uploads = await Promise.allSettled(
        blossom.map((s) => upload(s, bytes, hash, key)),
      );
      const urls = uploads
        .filter((u) => u.status === "fulfilled")
        .map((u) => ["url", u.value]);
      if (!urls.length) throw Error("No Blossom server accepted the file");
      const created_at = now();
      const receipt = finalizeEvent(
        {
          kind: 4554,
          created_at,
          content: "",
          tags: [
            ["r", url],
            ["e", event.id],
            ["p", event.pubkey, "", "requester"],
            ["x", hash],
            ["m", "text/html"],
            ["format", "html"],
            ["size", String(bytes.length)],
            ["title", title || new URL(url).hostname],
            ["archived-at", String(created_at)],
            ["tool", "naan"],
            ...urls,
          ],
        },
        key,
      );
      if (!(await publish(receipt, servers)))
        throw Error("No relay accepted the receipt");
      await writeFile(marker, receipt.id);
      log("Published " + receipt.id + " for " + new URL(url).hostname);
    } catch (error) {
      retryAfter.set(event.id, now() + 900);
      log("Request " + event.id.slice(0, 12) + " failed. " + error.message);
    }
  }
}
