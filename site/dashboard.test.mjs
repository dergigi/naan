// Run after make build. A fresh, private node on the usual loopback port.
// Refuse to share a running dashboard. Never enable public processing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const home = await mkdtemp(join(tmpdir(), "naan-dashboard-"));
const daemon = spawn(new URL("../bin/naand", import.meta.url).pathname, [], {
  env: { ...process.env, NAAN_HOME: home },
});
const stopped = once(daemon, "exit");
let browser;
try {
  const [log] = await once(daemon.stderr, "data");
  assert.match(log.toString(), /NAAN listening/);
  const token = (await readFile(join(home, "token"), "utf8")).trim();
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage({
    viewport: { width: 375, height: 760 },
    isMobile: true,
  });
  p.setDefaultTimeout(4000);
  let writes = 0;
  await p.route("**/api/settings", (route) => {
    writes++;
    if (route.request().postDataJSON().Policy !== "local") return route.abort();
    return route.continue();
  });
  const click = (selector) => p.click(selector);
  const next = () => click("#next");
  async function check(name) {
    assert(
      await p.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.querySelector("dialog").scrollWidth <=
            document.querySelector("dialog").clientWidth,
      ),
    );
    if (process.env.NAAN_SCREENSHOTS)
      await p.screenshot({
        path: join(process.env.NAAN_SCREENSHOTS, name + ".png"),
      });
  }
  await p.goto("http://127.0.0.1:4554/#" + token);
  await p.waitForSelector("#customize");
  assert.equal(await p.innerText("#error"), "");
  assert.match(await p.innerText("#jobs"), /first capture/);
  await check("start");
  await click("#customize");
  await check("name");
  await p.fill("#name", "Temporary name");
  await click("#close");
  await click("#customize");
  assert.equal(await p.inputValue("#name"), "My archive");
  await p.fill("#name", "My bookshelf");
  await next();
  await check("access");
  await p.check("[value=self]");
  await next();
  assert.match(await p.innerText("#setup-error"), /npub/);
  await p.check("[value=local]");
  await next();
  await p.fill("#Relays input[type=url]", "ws://relay.example.org");
  await click("#Relays .entry button");
  assert.match(await p.innerText("#setup-error"), /wss/);
  await p.fill("#Relays input[type=url]", "wss://relay.example.org/feed");
  await click("#Relays .entry button");
  await check("relays");
  await next();
  for (const item of await p.locator("#Mirrors input[type=checkbox]").all())
    await item.uncheck();
  await next();
  assert.match(await p.innerText("#setup-error"), /at least one/);
  await p.fill("#Mirrors input[type=url]", "https://blossom.example.org");
  await click("#Mirrors .entry button");
  await check("blossom");
  await next();
  await check("local");
  assert.equal(writes, 0);
  await next();
  await p.getByText("My bookshelf", { exact: true }).first().waitFor();
  await p.reload();
  await click("#customize");
  assert.match(await p.innerText("#review"), /relay.example.org\/feed/);
  assert.match(await p.innerText("#review"), /blossom.example.org/);
  await click('[aria-label="Edit Access"]');
  await p.check("[value=everyone]");
  await next();
  await p.setViewportSize({ width: 320, height: 620 });
  await check("public");
  await next();
  assert.match(await p.innerText("#setup-error"), /Confirm/);
  assert.equal(writes, 1);
  await click("#close");
  await p.setViewportSize({ width: 980, height: 850 });
  await click("#customize");
  await check("edit");
  assert.match(await p.innerText("#review"), /Local only/);
  console.log(
    "New node, cancel, validation, local save, reload, edit and public confirmation passed.",
  );
} finally {
  if (browser) await browser.close();
  daemon.kill();
  await stopped;
  await rm(home, { recursive: true });
}
