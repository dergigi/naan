import { query, relays } from "../src/archive.js";

export function validId(id) {
  return typeof id === "string" && /^[a-f0-9]{64}$/i.test(id);
}

// Only request this exact signed event from NAAN's configured relays.
// Leave time for the reader to retry independently when relays are slow.
export function receipt(id) {
  return new Promise((resolve) => {
    let pending = relays.length;
    const finish = (item) => {
      clearTimeout(timer);
      cancel();
      resolve(item);
    };
    const timer = setTimeout(() => finish(), 2800);
    const cancel = query(
      "",
      finish,
      () => {
        if (!--pending) finish();
      },
      id,
    );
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
