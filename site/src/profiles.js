import { collect, endpoints, now } from "./request-protocol.js";

const cache = new Map();

function metadata(event) {
  try {
    const data = JSON.parse(event.content);
    const name = [data.display_name, data.name]
      .find((s) => typeof s === "string" && s.trim())
      ?.trim()
      .slice(0, 100);
    let picture;
    if (typeof data.picture === "string" && data.picture.length <= 2048) {
      try {
        const url = new URL(data.picture);
        if (url.protocol === "https:" && !url.username && !url.password)
          picture = url.href;
      } catch {
        // Keep the name when an avatar URL is malformed.
      }
    }
    return { name, picture };
  } catch {
    return {};
  }
}

// Batch both roles on first expansion. collect verifies every event signature.
export function profiles(keys) {
  const authors = [...new Set(keys)].filter(
    (key) => /^[0-9a-f]{64}$/.test(key) && !cache.has(key),
  );
  if (authors.length) {
    const batch = collect({ kinds: [0], authors, limit: 10 }, [
      "wss://purplepag.es",
      ...endpoints,
    ]).catch(() => []);
    for (const key of authors) {
      const result = batch.then((events) => {
        const latest = events
          .filter((e) => e.pubkey === key && e.created_at <= now() + 60)
          .sort(
            (a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id),
          )[0];
        if (latest) return metadata(latest);
        cache.delete(key);
        return {};
      });
      cache.set(key, result);
    }
  }
  return (key) => cache.get(key);
}
