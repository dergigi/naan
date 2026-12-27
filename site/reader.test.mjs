import { chromium } from "playwright-core";
import { generateSecretKey, finalizeEvent } from "nostr-tools/pure";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const nsite = process.env.NAAN_NSITE === "1";
const route = (url) =>
  nsite ? new URL(url).hash.slice(1) : new URL(url).pathname;
const profile = (key, name, created_at = 100) =>
  finalizeEvent(
    {
      kind: 0,
      created_at,
      tags: [],
      content: JSON.stringify({
        display_name: name,
        picture: "https://avatar.invalid/image",
      }),
    },
    key,
  );
const requester = profile(generateSecretKey(), "Gigi");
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
    "</h1>" +
    (i === 2
      ? `
      <style>body{overflow:hidden}</style>
      <header style="position:fixed;top:0">Subscribe</header>
      <div id="onetrust-banner-sdk" style="position:fixed;inset:0">Cookie policy</div>
      <div class="newsletter-popup" role="dialog">Sign up</div>
      <aside style="position:fixed;bottom:0"><span>Unusual obstruction</span></aside>
      <article><p>${"Here is an article about cookies, with several sentences of text. ".repeat(10)}</p></article>
    `
      : "") +
    '<a href="https://blocked.invalid">link</a><script>window.top.location="https://blocked.invalid"<\/script><img src="https://blocked.invalid/test"></body></html>';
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
          ["p", requester.pubkey, "", "requester"],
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
for (const i of [1, 2]) {
  events.push(
    finalizeEvent(
      {
        created_at: 1750000000 + i * 86400,
        kind: 34235,
        content: "",
        tags: [
          ["title", "Test video " + i],
          ["r", "https://example.org/"],
          [
            "imeta",
            "url https://unavailable.invalid/video",
            "fallback https://video.invalid/" + i,
          ],
        ],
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
  const publisher = profile(key, "NAAN");
  await p.route("https://avatar.invalid/**", (r) =>
    r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>',
    }),
  );
  await p.routeWebSocket(/wss:.*/, (s) =>
    s.onMessage((raw) => {
      const [, sub, filter] = JSON.parse(raw);
      if (sub === "naan" && filter?.kinds?.includes(0)) {
        for (const e of [
          publisher,
          requester,
          profile(key, "Old", 10),
          { ...profile(key, "Forged", 200), sig: "0".repeat(128) },
        ])
          s.send(JSON.stringify(["EVENT", sub, e]));
        s.send(JSON.stringify(["EOSE", sub]));
        return;
      }
      for (const e of events) s.send(JSON.stringify(["EVENT", "archive", e]));
      s.send('["EOSE","archive"]');
    }),
  );
  await p.goto(process.argv[2] || "http://localhost:4173");
  await p.fill("input[type=search]", "example.org");
  await p.press("input[type=search]", "Enter");
  await p.click('button[value="pages"]');
  await p.waitForSelector("#dates button");
  await p.click("#about");
  await p.locator("#info summary").first().click();
  assert.match(
    await p.locator("#info details[open]").innerText(),
    /three copies/,
  );
  await p.click("#inspect");
  const example = p.locator(".receipt-toggle:focus");
  assert.equal(await example.getAttribute("aria-expanded"), "true");
  await example.click();
  await p.click("#about");
  await p.keyboard.press("Escape");
  assert(await p.locator("#info").isHidden());
  await p.waitForSelector("#calendar .multiple");
  await p.locator("#calendar .multiple").click();
  const check = async (i) =>
    p
      .frameLocator("iframe")
      .getByText("Archive test " + i)
      .waitFor();
  await check(3);
  const replay = p.frameLocator("iframe");
  const popup = replay.locator("#onetrust-banner-sdk");
  await replay.locator("header").waitFor();
  assert.equal(await popup.count(), 0);
  assert.equal(await replay.locator(".newsletter-popup").count(), 0);
  assert.equal(
    await replay
      .locator("body")
      .evaluate((el) => getComputedStyle(el).overflowY),
    "auto",
  );
  await p.click("#zap");
  await p.waitForSelector("#zap[aria-pressed=true]");
  await replay.getByText("Unusual obstruction").click();
  await p.waitForSelector("#undo");
  assert.equal(await replay.locator("aside").count(), 0);
  for (const width of [320, 375, 980]) {
    await p.setViewportSize({ width, height: 740 });
    const buttons = await p
      .locator(".reader-actions button")
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x, y, width, height];
        }),
      );
    const [[left, top]] = buttons;
    assert.deepEqual(
      buttons,
      [0, 1, 2].map((i) => [left + i * 44, top, 44, 44]),
    );
    assert(left + 132 <= width);
  }
  await p.click("#undo");
  await replay.locator("aside").waitFor();
  await p.selectOption("#mode", "original");
  await popup.waitFor();
  assert(await p.locator("#zap").isHidden());
  await p.selectOption("#mode", "reader");
  await replay.locator("main p").first().waitFor();
  assert.match(
    await replay.locator("main").innerText(),
    /article about cookies/,
  );
  assert.equal(await popup.count(), 0);
  assert.equal(route(p.url()), "/archive/" + events[2].id);
  await p.click("#newer");
  await check(4);
  await p.selectOption("#mode", "reader");
  await p.getByText("No article found. Showing Clean view.").waitFor();
  assert.equal(await p.inputValue("#mode"), "clean");
  assert.equal(route(p.url()), "/archive/" + events[3].id);
  await p.click("#older");
  await check(3);
  await p.click("#newer");
  await check(4);
  await p.selectOption("#chosen", "0");
  await check(1);
  await p.locator("#versions button").nth(1).click();
  await check(2);
  await p.setViewportSize({ width: 375, height: 790 });
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const copy = p.getByRole("button", { name: "Copy link to this capture" });
  const initial = await copy.boundingBox();
  const icon = await copy.locator("path").getAttribute("d");
  await copy.click();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), p.url());
  assert.notEqual(await copy.locator("path").getAttribute("d"), icon);
  assert.deepEqual(await copy.boundingBox(), initial);
  assert.equal(await copy.innerText(), "");
  await p.waitForSelector("#copy-link:not(.success)");
  assert.equal(await copy.locator("path").getAttribute("d"), icon);
  const frame = p.frames()[1];
  assert.equal(await p.locator("#back span").isVisible(), false);
  await frame.evaluate(() => scrollBy(0, 400));
  await p.waitForSelector("#reader.compact");
  await p.waitForFunction(
    () => document.querySelector(".toolbar").offsetHeight <= 48,
  );
  assert((await p.locator(".toolbar").boundingBox()).height <= 48);
  await frame.evaluate(() => scrollBy(0, -120));
  await p.waitForSelector(".controls");
  await p.waitForFunction(
    () => document.querySelector(".tool-tray").getAnimations().length === 0,
  );
  await p.emulateMedia({ reducedMotion: "reduce" });
  await frame.evaluate(() => scrollBy(0, 380));
  await p.waitForSelector("#reader.compact");
  assert.equal(
    await p.locator(".tool-tray").evaluate((el) => el.getAnimations().length),
    0,
  );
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
  await row.locator(".avatar img").nth(1).waitFor();
  assert.deepEqual(await row.locator(".person bdi").allTextContents(), [
    "@NAAN",
    "@Gigi",
  ]);
  await row.getByRole("button", { name: "Copy Requester" }).click();
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    requester.pubkey,
  );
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
  const share = p.url();
  assert.equal(route(share), "/archive/" + events[3].id + "/mirror/2");
  await p.click("#back");
  assert(await row.locator(".receipt").isVisible());
  assert.equal(downloads, 0);
  // Record a short, silent local clip to exercise native playback without public media.
  const clip = await p.evaluate(async () => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const stream = canvas.captureStream(10);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const data = new Promise((resolve) => {
      recorder.ondataavailable = async (e) =>
        resolve(Array.from(new Uint8Array(await e.data.arrayBuffer())));
    });
    recorder.start();
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(i * 20, 0, 20, 20);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
    return data;
  });
  await p.route("https://unavailable.invalid/**", (r) => r.abort());
  await p.route("https://video.invalid/**", (r) =>
    r.fulfill({
      body: Buffer.from(clip),
      contentType: "video/webm",
      headers: { "Content-Disposition": "attachment" },
    }),
  );
  await p.click('button[value="videos"]');
  await row.locator("h2 button").click();
  await p.waitForFunction(
    () => document.querySelector("video")?.readyState >= 1,
  );
  const player = await p.locator("video").elementHandle();
  await player.evaluate((v) => v.play());
  assert.equal(
    await player.evaluate((v) => v.currentSrc),
    "https://video.invalid/2",
  );
  await p.click("#older");
  assert(await player.evaluate((v) => v.paused && !v.hasAttribute("src")));
  await p.waitForFunction(
    () =>
      document.querySelector("video")?.currentSrc === "https://video.invalid/1",
  );
  await p.click("#back");
  await row.getByText("Open video").click();
  await p.waitForSelector("#reader video");
  await p.click("#back");
  await p.waitForSelector("video", { state: "detached" });
  assert.equal(await p.locator("video").count(), 0);
  assert.equal(downloads, 0);
  assert.equal(p.context().pages().length, 1);
  await p.goto("about:blank");
  await p.goto(share);
  await check(4);
  assert.match(await p.locator("#verification").innerText(), /mirror\.invalid/);
  await p.click("#back");
  await p.waitForURL((u) => !u.hash && u.pathname === "/");
  await p.goto(
    new URL((nsite ? "#" : "") + "/archive/" + events[3].id, share).href,
  );
  await check(4);
  assert.equal(route(p.url()), "/archive/" + events[3].id);
  await p.click("#back");
  await p.waitForURL((u) => u.pathname === "/" && !u.hash);
  await p.goto(share.replace(events[3].id, "0".repeat(64)));
  await p.waitForSelector("#retry");
  assert.equal(await p.locator("iframe").count(), 0);
  assert.equal(downloads, 0);
  console.log(
    "mirror, version, back, playback, isolation and direct link checks passed",
  );
} finally {
  await b.close();
}
