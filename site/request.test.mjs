// Intercept every relay connection. Never send a fixture to public relays.
import { chromium } from "playwright-core";
import {
  generateSecretKey,
  finalizeEvent,
  verifyEvent,
  getPublicKey,
} from "nostr-tools/pure";
import { requestedURL } from "./src/request-protocol.js";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 790 } });
  page.setDefaultTimeout(7500);
  const signer = generateSecretKey();
  await page.exposeFunction("signFixture", (draft) =>
    finalizeEvent(draft, signer),
  );
  await page.addInitScript(
    () => (window.nostr = { signEvent: window.signFixture }),
  );
  let accept = false,
    request,
    receipt;
  await page.routeWebSocket(/.*/, (socket) =>
    socket.onMessage((raw) => {
      const [type, data] = JSON.parse(raw);
      const send = (...args) => socket.send(JSON.stringify(args));
      if (type === "EVENT") {
        assert(verifyEvent(data));
        request = data;
        send("OK", data.id, accept, "");
      } else if (type === "REQ") {
        if (receipt) send("EVENT", data, receipt);
        send("EOSE", data);
      }
    }),
  );
  const origin = process.argv[2] || "http://localhost:4173";
  const url = "https://example.org/report";
  await page.goto(origin);
  await page.fill('input[type="search"]', url);
  await page.click("#request-open");
  assert.equal(await page.inputValue("#request-url"), url);
  assert(!request);
  if (process.env.NAAN_SCREENSHOT)
    await page.screenshot({ path: process.env.NAAN_SCREENSHOT });
  await page.fill("#request-url", "http://127.0.0.1/");
  await page.click("#request-form button");
  await page.getByText(/Use a public http/).waitFor();
  assert(!request);
  await page.fill("#request-url", url);
  await page.click("#request-form button");
  await page.getByText(/No relay confirmed/).waitFor();
  assert.notEqual(request.pubkey, getPublicKey(signer));
  accept = true;
  await page.check("#use-signer input");
  await page.click("#request-form button");
  await page.getByText(/relays accepted/).waitFor();
  assert.equal(request.pubkey, getPublicKey(signer));
  assert.equal(requestedURL(request), url);
  await page.click("#check-request");
  await page.getByText(/No new receipt/).waitFor();
  await page.reload();
  await page.click("#request-open");
  receipt = finalizeEvent(
    {
      kind: 4554,
      created_at: request.created_at,
      content: "",
      tags: [
        ["r", url],
        ["e", request.id],
        ["url", "https://mirror.invalid/report"],
      ],
    },
    generateSecretKey(),
  );
  await page.click("#check-request");
  await page.waitForSelector("#open-request");
  assert.equal(
    await page.getAttribute("#open-request", "href"),
    (process.env.NAAN_NSITE === "1" ? "#" : "") + "/archive/" + receipt.id,
  );
  for (const width of [320, 375, 1080]) {
    await page.setViewportSize({ width, height: 720 });
    assert(
      await page
        .locator("#request")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
  }
  await page.click("#request .close");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log(
    "Public URL checks, guest and signer requests, relay rejection, status and receipt passed",
  );
} finally {
  await browser.close();
}
