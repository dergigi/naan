import { getCache } from "@vercel/functions";
import { verifyEvent } from "nostr-tools/pure";
import { parse, query, relays } from "../src/archive.js";

// Additional public receipt coverage for direct links only. Keep search
// terms and source URLs on the viewer's original relay list.
export const receiptRelays = [...relays, "relay.ditto.pub"];

export function validId(id) {
  return typeof id === "string" && /^[a-f0-9]{64}$/i.test(id);
}

// The HTML and PNG requests arrive separately. Share verified public receipts
// so a temporary relay failure between them cannot lose the preview.
export async function receipt(id) {
  let cache;
  try {
    cache = getCache({ namespace: "naan-receipts" });
    const event = await cache.get(id);
    if (event?.id === id && verifyEvent(event)) {
      const item = parse(event);
      if (item) return item;
    }
  } catch {
    /* The cache is optional. */
  }
  const item = await lookup(id);
  if (item && cache)
    await cache
      .set(id, item.e, { ttl: 86400, name: "Signed receipt" })
      .catch(() => {});
  return item;
}

// Only request this exact signed event from NAAN's configured relays.
// Leave time for the reader to retry independently when relays are slow.
function lookup(id) {
  return new Promise((resolve) => {
    const stops = [];
    let pending = receiptRelays.length;
    const finish = (item) => {
      for (const stop of stops) stop();
      resolve(item);
    };
    const timeout = setTimeout(() => finish(), 3200);
    stops.push(() => clearTimeout(timeout));
    function find(host, attempt) {
      const cancel = query(
        "",
        finish,
        (_, ok) => {
          // A completed subscription is definitive. Retry only failed connections,
          // independently so that a slow relay cannot block the others.
          if (!ok && attempt < 2) {
            const retry = setTimeout(
              () => find(host, attempt + 1),
              250 * (attempt + 1),
            );
            stops.push(() => clearTimeout(retry));
          } else if (!--pending) finish();
        },
        id,
        [host],
      );
      stops.push(cancel);
    }
    for (const host of receiptRelays) find(host, 0);
  });
}

export function details(item) {
  const host = item.source ? new URL(item.source).hostname : "";
  const date = item.date.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = item.date.toISOString().slice(11, 19) + " UTC";
  const type = item.video ? "Archived video" : "Archived page";
  const title =
    item.title
      .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ")
      .trim()
      .slice(0, 200) ||
    host ||
    type;
  return { title, host, date, time, type };
}
