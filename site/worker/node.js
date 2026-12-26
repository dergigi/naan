import { homedir } from "node:os";
import { join } from "node:path";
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
const key = live ? await identity(dir) : undefined;
if (live) {
  console.log("Public node key:", getPublicKey(key));
  console.log(
    "Processing public requests from the last 24 hours. Press Ctrl+C to stop.",
  );
}
const retryAfter = new Map();
do {
  try {
    await runBatch({ blossom, dir, key, retryAfter });
  } catch (error) {
    console.error(error.message);
    if (!live) process.exitCode = 1;
  }
  if (live) await sleep(60000);
} while (live);
