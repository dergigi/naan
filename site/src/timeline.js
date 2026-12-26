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
  const focus = chart.querySelector("[aria-pressed=true]");
  chart.scrollLeft = focus
    ? focus.offsetLeft - chart.offsetLeft - chart.clientWidth / 2
    : chart.scrollWidth;
  const calendar = $("#calendar");
  calendar.replaceChildren();
  if (lookup && rows.length > 1) {
    const groups = new Map();
    for (const item of rows) {
      if (item.video || (month.value && !item.day.startsWith(month.value)))
        continue;
      const key = item.day.slice(0, 7);
      if (!groups.has(key)) groups.set(key, new Map());
      const days = groups.get(key);
      if (!days.has(item.day)) days.set(item.day, []);
      days.get(item.day).push(item);
    }
    for (const [key, days] of groups)
      calendar.append(calendarMonth(key, days, open));
  }
  const dates = $("#dates");
  dates.replaceChildren();
  if (lookup)
    for (const item of rows) {
      if (item.video || (month.value && !item.day.startsWith(month.value)))
        continue;
      const b = document.createElement("button");
      b.textContent =
        day(item.date) + " · " + item.date.toISOString().slice(11, 19);
      b.onclick = () => open(item);
      dates.append(b);
    }
}

// Each marked day opens its last capture. The reader lists every time in UTC.
function calendarMonth(key, days, open) {
  const grid = document.createElement("section");
  const date = new Date(key + "-01T00:00:00Z");
  const heading = document.createElement("h2");
  heading.textContent = date.toLocaleString("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  grid.append(heading);
  for (const name of "SMTWTFS") {
    const cell = document.createElement("small");
    cell.textContent = name;
    grid.append(cell);
  }
  while (date.toISOString().startsWith(key)) {
    const items = days.get(date.toISOString().slice(0, 10));
    const cell = document.createElement(items ? "button" : "span");
    cell.textContent = date.getUTCDate();
    if (date.getUTCDate() === 1)
      cell.style.gridColumnStart = date.getUTCDay() + 1;
    if (items) {
      cell.title =
        day(date) +
        " · " +
        items.length +
        (items.length === 1 ? " capture" : " captures");
      cell.setAttribute("aria-label", cell.title);
      cell.classList.toggle("multiple", items.length > 1);
      cell.onclick = () => open(items[0]);
    }
    grid.append(cell);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return grid;
}
