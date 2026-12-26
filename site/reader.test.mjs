import { chromium } from "playwright-core";
import { generateSecretKey, finalizeEvent } from "nostr-tools/pure";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const key = generateSecretKey(),
  pages = {},
  events = [];
for (const [i, d] of [
  "2025-03-03T11:00Z",
  "2025-09-11T12:00Z",
  "2025-09-11T12:30Z",
  "2025-11-18T10:21Z",
].entries()) {
  const html =
    "<html><style>body{min-height:300vh;padding:5%;font:24px Georgia}</style><body><h1>Archive test " +
    (i + 1) +
    '</h1><a href="https://blocked.invalid">link</a><script>window.top.location="https://blocked.invalid"<\/script><img src="https://blocked.invalid/test"></body></html>';
  const url = "https://fixture.invalid/" + i;
  pages[url] = html;
  const alternate = "https://mirror.invalid/" + i;
  pages[alternate] = html;
  events.push(
    finalizeEvent(
      {
        created_at: +new Date(d) / 1000,
        kind: 4554,
        tags: [
          ["title", "Example page"],
          ["url", url],
          ["url", alternate],
          ["r", "https://example.org/"],
          ["x", createHash("sha256").update(html).digest("hex")],
        ],
        content: "",
      },
      key,
    ),
  );
}
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage({ viewport: { width: 980, height: 740 } });
  p.setDefaultTimeout(5000);
  let blocked = 0,
    downloads = 0;
  p.on("download", () => downloads++);
  p.on("pageerror", (err) => console.log(err));
  await p.route("https://blocked.invalid/**", (r) => {
    blocked++;
    return r.abort();
  });
  await p.route(/^https:\/\/(fixture|mirror)\.invalid\//, (r) =>
    r.fulfill({
      body: pages[r.request().url()],
      headers: {
        "Content-Type": "text/html",
        "Content-Disposition": "attachment",
        "Access-Control-Allow-Origin": "*",
      },
    }),
  );
  await p.routeWebSocket(/wss:.*/, (s) =>
    s.onMessage(() => {
      for (const e of events) s.send(JSON.stringify(["EVENT", "archive", e]));
      s.send('["EOSE","archive"]');
    }),
  );
  await p.goto(process.argv[2] || "http://localhost:4173");
  await p.fill("input[type=search]", "example.org");
  await p.press("input[type=search]", "Enter");
  await p.waitForSelector("#dates button");
  await p.waitForSelector("#calendar .multiple");
  await p.locator("#calendar .multiple").click();
  const check = async (i) =>
    p
      .frameLocator("iframe")
      .getByText("Archive test " + i)
      .waitFor();
  await check(3);
  await p.click("#newer");
  await check(4);
  await p.click("#older");
  await check(3);
  await p.click("#newer");
  await check(4);
  await p.selectOption("#chosen", "0");
  await check(1);
  await p.locator("#versions button").nth(1).click();
  await check(2);
  await p.setViewportSize({ width: 375, height: 790 });
  const frame = p.frames()[1];
  assert.equal(await p.locator("#back span").isVisible(), false);
  await frame.evaluate(() => scrollBy(0, 400));
  await p.waitForSelector("#reader.compact");
  assert((await p.locator(".toolbar").boundingBox()).height <= 48);
  await frame.evaluate(() => scrollBy(0, -120));
  await p.waitForSelector(".controls");
  await frame.evaluate(() => scrollBy(0, 380));
  await p.click("#show-tools");
  await p.waitForSelector(".controls");
  await p.goBack();
  await p.waitForSelector("#reader", { state: "hidden" });
  assert.equal(blocked, 0);
  assert.equal(downloads, 0);
  await p.setViewportSize({ width: 320, height: 760 });
  const row = p.locator("article").first();
  await row.locator(".receipt-toggle").click();
  assert(await row.locator(".open").isVisible());
  await row.locator(".expand").click();
  assert.equal(
    await row.locator("code").first().textContent(),
    events[0].pubkey,
  );
  assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.route("https://mirror.invalid/**", (r) => r.abort(), { times: 1 });
  await row.locator(".mirror").nth(1).click();
  await p.click("#retry");
  await check(4);
  assert.match(await p.locator("#verification").innerText(), /mirror\.invalid/);
  await p.click("#older");
  await check(3);
  await p.click("#newer");
  await check(4);
  assert.match(await p.locator("#verification").innerText(), /mirror\.invalid/);
  await p.click("#back");
  assert(await row.locator(".receipt").isVisible());
  assert.equal(downloads, 0);
  assert.equal(p.context().pages().length, 1);
  console.log("all mirror, version, back and isolation checks passed");
} finally {
  await b.close();
}
