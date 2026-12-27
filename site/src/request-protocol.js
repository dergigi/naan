import { verifyEvent } from "nostr-tools/pure";
import { relays } from "./archive.js";

export const endpoints = relays.map((host) => "wss://" + host);
export const now = () => Math.floor(Date.now() / 1000);
export const windowSeconds = 24 * 3600;

export function publicURL(value) {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    !/^https?:\/\//i.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (
      url.port ||
      url.username ||
      url.password ||
      !url.hostname.includes(".") ||
      /(?:^|\.)(?:localhost|local|internal|home|lan|onion)\.?$/i.test(
        url.hostname,
      ) ||
      /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
    )
      return;
    url.hash = "";
    return url.href;
  } catch {
    return;
  }
}
export function requestEvent(url) {
  if (!publicURL(url))
    throw Error(
      "Enter a public web address starting with https:// or http://.",
    );
  return {
    kind: 17,
    created_at: now(),
    content: "📚",
    tags: [
      ["i", publicURL(url)],
      ["k", "web"],
      ["r", publicURL(url)],
    ],
  };
}

export function requestedURL(event) {
  if (
    event.kind !== 17 ||
    event.content !== "📚" ||
    !Number.isSafeInteger(event.created_at) ||
    event.created_at < now() - windowSeconds ||
    event.created_at > now() + 60
  )
    return;
  const urls = event.tags.filter(([key]) => key === "i" || key === "r");
  if (
    urls.some(([key]) => key === "i") &&
    !event.tags.some(([key, value]) => key === "k" && value === "web")
  )
    return;
  if (urls.length && urls.every((t) => t[1] === urls[0][1]))
    return publicURL(urls[0][1]);
}

// A relay connection alone is not an acknowledgement of publication.
function exchange(address, message, receive) {
  return new Promise((resolve) => {
    let socket;
    try {
      socket = new WebSocket(address);
    } catch {
      return resolve(false);
    }
    const timeout = setTimeout(() => end(false), 7000);
    let count = 0;
    function end(ok) {
      clearTimeout(timeout);
      socket.onclose = socket.onerror = socket.onmessage = null;
      socket.close();
      resolve(ok);
    }
    socket.onerror = socket.onclose = () => end(false);
    socket.onopen = () => socket.send(JSON.stringify(message));
    socket.onmessage = ({ data }) => {
      if (typeof data !== "string" || data.length > 128000 || ++count > 300)
        return end(false);
      try {
        const [type, id, value] = JSON.parse(data);
        if (receive) {
          if (id !== "naan") return;
          if (type === "EOSE" || type === "CLOSED") return end(type === "EOSE");
          if (type === "EVENT" && verifyEvent(value)) receive(value);
        } else if (type === "OK" && id === message[1].id) end(value === true);
      } catch {
        /* Ignore malformed frames. */
      }
    };
  });
}
export async function publish(event, servers = endpoints) {
  if (!verifyEvent(event)) throw Error("Invalid signature.");
  const results = await Promise.all(
    servers.map((server) => exchange(server, ["EVENT", event])),
  );
  return results.filter(Boolean).length;
}
export async function collect(filter, servers = endpoints) {
  const events = new Map();
  const results = await Promise.all(
    servers.map((server) =>
      exchange(server, ["REQ", "naan", filter], (event) => {
        if (filter.kinds.includes(event.kind)) events.set(event.id, event);
      }),
    ),
  );
  if (!events.size && !results.some(Boolean)) throw Error("No relay answered.");
  return [...events.values()];
}
