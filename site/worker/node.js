import { homedir } from "node:os";
import { mkdir, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { isAbsolute, join, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { getPublicKey } from "nostr-tools/pure";
import { identity, runBatch } from "./queue.js";

const args = process.argv.slice(2);
if (
  args.length > 1 ||
  (args.length && !["--dry-run", "--publish"].includes(args[0]))
) {
  console.error("Usage: ./naan node [--dry-run | --publish]");
  process.exit(1);
}
const live = args[0] === "--publish";
const dir = process.env.NAAN_DATA || join(homedir(), ".naan");
const blossom = (
  process.env.NAAN_BLOSSOM ||
  "https://blossom.primal.net https://cdn.hzrd149.com"
)
  .trim()
  .split(/\s+/)
  .map((value) => {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.origin !== value.replace(/\/$/, ""))
      throw Error("Use space-separated HTTPS origins in NAAN_BLOSSOM.");
    return url.origin;
  });
if (live) {
  if (!isAbsolute(dir)) throw Error("Use an absolute directory for NAAN_DATA.");
  const root = await realpath(
    fileURLToPath(new URL("../../", import.meta.url)),
  );
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = await realpath(dir);
  if (path === root || path.startsWith(root + sep))
    throw Error("Keep NAAN_DATA outside the checkout and the public site.");
}
const key = live ? await identity(dir) : undefined;
if (live) {
  console.log("Back up the private node.key securely from", dir);
  console.log("Public node key:", getPublicKey(key));
  console.log(
    "Processing public requests from the last 24 hours. Press Ctrl+C to stop.",
  );
}
const retryAfter = new Map();
do {
  try {
    await runBatch({ blossom, dir, key, retryAfter });
    if (!live)
      console.log(
        "To process public requests and publish captures, run ./naan node --publish",
      );
  } catch (error) {
    console.error(error.message);
    if (!live) process.exitCode = 1;
  }
  if (live) await sleep(60000);
} while (live);
