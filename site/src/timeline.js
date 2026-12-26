import { day } from "./reader.js";
const $ = (s) => document.querySelector(s);
export function timeline(rows, lookup, month, open) {
  $("#history").hidden = !rows.length;
  if (!rows.length) return;
  const oldest = rows.at(-1),
    newest = rows[0];
  $("#period").textContent =
    (lookup ? "Capture history" : "Archive activity") +
    " · " +
    day(oldest.date) +
    (oldest.day === newest.day ? "" : " – " + day(newest.date));
  $("#clear").hidden = !month.value;
  $("#clear").onclick = () => {
    month.value = "";
    month.onchange();
  };
  const chart = $("#chart");
  chart.replaceChildren();
  const number = (d) => d.getUTCFullYear() * 12 + d.getUTCMonth();
  const start = number(oldest.date),
    end = number(newest.date);
  const byMonth = new Map();
  const bins = Math.max(4, Math.min(31, Math.floor(230 / (end - start + 1))));
  let peak = 1;
  for (const item of rows) {
    const key = number(item.date);
    if (!byMonth.has(key)) byMonth.set(key, Array(bins).fill(0));
    const index = Math.floor(((item.date.getUTCDate() - 1) * bins) / 31);
    peak = Math.max(peak, ++byMonth.get(key)[index]);
  }
  for (let m = start; m <= end; m++) {
    const d = new Date(0);
    d.setUTCFullYear(Math.floor(m / 12), m % 12, 1);
    const value = d.toISOString().slice(0, 7);
    const button = document.createElement("button");
    button.disabled = !byMonth.has(m);
    const bars = document.createElement("div");
    const values = byMonth.get(m) || [];
    for (const n of values) {
      const bar = document.createElement("i");
      bar.style.height = n ? Math.max(8, Math.sqrt(n / peak) * 100) + "%" : "0";
      bars.append(bar);
    }
    const label = d.toLocaleDateString("en", {
      month: "short",
      timeZone: "UTC",
    });
    button.title =
      label +
      " " +
      d.getUTCFullYear() +
      " · " +
      values.reduce((a, b) => a + b, 0) +
      " captures";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(month.value === value));
    button.append(
      bars,
      label +
        (m % 12 === 0 || m === start
          ? " " + String(d.getUTCFullYear()).slice(-2)
          : ""),
    );
    button.onclick = () => {
      month.value = month.value === value ? "" : value;
      month.onchange();
    };
    chart.append(button);
  }
  chart.scrollLeft = chart.scrollWidth;
  const dates = $("#dates");
  dates.replaceChildren();
  if (lookup)
    for (const item of rows.toReversed()) {
      if (item.video || (month.value && !item.day.startsWith(month.value)))
        continue;
      const b = document.createElement("button");
      b.textContent =
        day(item.date) + " · " + item.date.toISOString().slice(11, 19);
      b.onclick = () => open(item);
      dates.append(b);
    }
}
