// Run after make build. A fresh, private node on the usual loopback port.
// Refuse to share a running dashboard. Never enable public processing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { npubEncode } from "nostr-tools/nip19";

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
  const captures = [];
  let exampleJob;
  await p.route("**/api/archive", (route) => {
    const { URL } = route.request().postDataJSON();
    captures.push(URL);
    if (URL === "https://127.0.0.1/")
      return route.fulfill({ status: 400, body: "use a public website" });
    if (URL === "https://github.com/dergigi/naan") {
      exampleJob = { ID: "example", State: "queued", URL };
      return route.fulfill({ json: exampleJob });
    }
    return route.fulfill({
      json: { ID: "fixture", State: "saved", URL, Path: "/fixture.html" },
    });
  });
  let writes = 0;
  let lastWrite;
  await p.route("**/api/settings", (route) => {
    writes++;
    lastWrite = route.request().postDataJSON();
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
    if (await p.isVisible("#wizard-page")) {
      assert(await p.isHidden("dialog"));
      assert(await p.isHidden("#dashboard"));
      assert(
        await p.evaluate(
          () =>
            document.querySelector("#wizard-page").offsetHeight >=
              innerHeight - 1 &&
            document.querySelector(".bottom").getBoundingClientRect().bottom <=
              innerHeight + 1,
        ),
      );
    }
    if (process.env.NAAN_SCREENSHOTS)
      await p.screenshot({
        path: join(process.env.NAAN_SCREENSHOTS, name + ".png"),
      });
  }
  await p.goto("http://127.0.0.1:4554/#" + token);
  await p.waitForSelector("#customize");
  assert.equal(await p.innerText("#error"), "");
  assert.match(await p.innerText("#jobs"), /first capture/);
  const open = (name) =>
    p.locator("#review button").filter({ hasText: name }).click();
  const pattern =
    /^[A-Z][a-z]+ (Naan|Flatbread|Pita|Roti|Chapati|Paratha|Lavash) [1-9][0-9]{2}$/;
  const generated = await p.innerText("#node-name");
  assert.match(generated, pattern);
  await check("start");
  assert.equal(await p.locator("#dashboard #node").count(), 0);
  await click("#customize");
  assert(await p.isVisible("#wizard-page #access"));
  assert(await p.isHidden("#dashboard"));
  assert(await p.isHidden("dialog"));
  await p.goBack();
  await p.waitForSelector("#dashboard");
  assert(await p.isHidden("#wizard-page"));
  await click("#customize");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#dashboard");
  assert.equal(writes, 0);
  await click("#customize");
  assert(await p.isVisible("#access"));
  assert(await p.isChecked("[value=local]"));
  assert(await p.isHidden("#identity"));
  await check("scope");
  await next();
  assert.equal(await p.inputValue("#name"), generated);
  await click("#roll");
  const rolled = await p.inputValue("#name");
  assert.match(rolled, pattern);
  assert.notEqual(rolled, generated);
  await check("roll");
  await click("#skip");
  assert.match(await p.innerText("#review"), new RegExp(generated));
  assert.doesNotMatch(await p.innerText("#review"), /relays|Blossom/);
  await check("local-review");
  await click("#back");
  await click("#back");
  await p.check("[value=everyone]");
  assert(await p.isHidden("#identity"));
  assert.equal(await p.innerText("#back"), "Skip for now");
  await click("#back");
  await p.reload();
  await p.waitForSelector("#customize");
  assert.equal(await p.innerText("#settings-label"), "Settings");
  assert.equal(writes, 0);
  assert.equal(await p.innerText("#node-name"), generated);
  await click("#customize");
  await click("#run-setup");
  assert(await p.isChecked("[value=local]"));
  await p.check("[value=follows]");
  assert(await p.isVisible("#owner"));
  await next();
  assert.match(await p.innerText("#setup-error"), /npub/);
  await p.check("[value=local]");
  await next();
  await click("#skip");
  await next();
  assert.equal(writes, 0);
  assert(await p.isVisible("#example"));
  assert.equal(
    await p.inputValue("#example-url"),
    "https://github.com/dergigi/naan",
  );
  await check("example");
  await click("#back");
  assert.deepEqual(captures, []);
  assert(await p.isHidden("#setup"));
  await click("#customize");
  await open("Node name");
  await check("name");
  await p.fill("#name", "My bookshelf");
  await next();
  await open("Archive scope");
  await check("access");
  await p.check("[value=self]");
  await next();
  assert.match(await p.innerText("#setup-error"), /npub/);
  await click("#back");
  await next();
  await p.waitForSelector("#notice:not(:empty)");
  assert.equal(writes, 1);
  assert.equal(lastWrite.Profile.Name, "My bookshelf");
  assert.equal(lastWrite.Policy, "local");
  const original = lastWrite.Profile;
  await p.reload();
  await click("#customize");
  await open("Nostr relays");
  await p.fill("#Relays input[type=url]", "ws://relay.example.org");
  await click("#Relays .entry button");
  assert.match(await p.innerText("#setup-error"), /wss/);
  await p.fill("#Relays input[type=url]", "wss://relay.example.org/feed");
  await click("#Relays .entry button");
  await check("relays");
  await next();
  await open("Blossom servers");
  for (const item of await p.locator("#Mirrors input[type=checkbox]").all())
    await item.uncheck();
  await next();
  assert.match(await p.innerText("#setup-error"), /at least one/);
  await p.fill("#Mirrors input[type=url]", "https://blossom.example.org");
  await click("#Mirrors .entry button");
  await check("blossom");
  await next();
  await check("local");
  assert.equal(writes, 1);
  await next();
  await p.waitForSelector("#notice:not(:empty)");
  assert.deepEqual(lastWrite.Profile.Relays, [
    ...original.Relays,
    "wss://relay.example.org/feed",
  ]);
  assert.deepEqual(lastWrite.Profile.Mirrors, ["https://blossom.example.org"]);
  await p.reload();
  await click("#customize");
  await open("Nostr relays");
  assert.match(await p.innerText("#Relays"), /relay.example.org\/feed/);
  await click("#back");
  await open("Archive scope");
  await p.check("[value=everyone]");
  await next();
  await p.setViewportSize({ width: 320, height: 620 });
  await check("public");
  await next();
  assert.match(await p.innerText("#setup-error"), /Confirm/);
  assert.equal(writes, 2);
  await click("#close");
  await p.setViewportSize({ width: 980, height: 850 });
  await click("#customize");
  await check("edit");
  assert.match(await p.innerText("#review"), /Local only/);
  await click("#close");
  assert.equal(await p.innerText("#node-name"), "My bookshelf");
  await click("#customize");
  await open("Node name");
  await click("#roll");
  const replacement = await p.inputValue("#name");
  assert.match(replacement, pattern);
  await next();
  await next();
  await p.waitForSelector("#notice:not(:empty)");
  await p.reload();
  await p.waitForSelector("#customize");
  assert.equal(await p.innerText("#node-name"), replacement);
  assert.deepEqual(lastWrite.Profile.Mirrors, ["https://blossom.example.org"]);
  // Use different keys for the requester and the node signing the receipts.
  const account = npubEncode("a".repeat(64));
  await p.route("**/api/status", async (route) => {
    const s = await (await route.fetch()).json();
    s.Settings = { Policy: "self", Owner: account, Profile: null };
    s.Name = "Squishy Flatbread 888";
    s.Reachable = 3;
    s.Saved = 4;
    s.Jobs = [
      "Nostr Resources",
      "Run a relay on OpenBSD",
      "How the web remembers",
      "The last copy",
    ].map((Title, i) => ({
      Title,
      URL: "https://example.org/" + i,
      Path: "/fixture",
      State: i ? "published" : "saved",
    }));
    if (exampleJob) s.Jobs.unshift(exampleJob);
    await route.fulfill({ json: s });
  });
  await p.setViewportSize({ width: 448, height: 880 });
  await p.reload();
  await p.waitForSelector("article");
  await check("pixel");
  await p.setViewportSize({ width: 320, height: 640 });
  await check("narrow");
  await p.setViewportSize({ width: 448, height: 880 });
  assert.equal(await p.locator("article:visible").count(), 3);
  await click("#more");
  assert.equal(await p.locator("article:visible").count(), 4);
  await click("#customize");
  await check("self");
  await click("#node summary");
  assert(await p.isVisible("#key"));
  assert(await p.isVisible("#location"));
  assert(await p.isVisible("#pause"));
  await click("#node summary");
  await click("#run-setup");
  await p.setViewportSize({ width: 980, height: 850 });
  await check("wizard-desktop");
  await p.setViewportSize({ width: 320, height: 620 });
  await check("wizard-small");
  await p.setViewportSize({ width: 448, height: 880 });
  const owner = await p.inputValue("#owner");
  assert.equal(owner, account);
  assert.notEqual(owner, await p.textContent("#key"));
  assert(await p.isChecked("[value=self]"));
  await check("scope-self");
  await p.check("[value=follows]");
  await p.fill("#owner", "nostr:" + owner);
  await next();
  await click("#skip");
  assert.match(await p.innerText("#review"), /Me and people I follow/);
  assert.match(await p.innerText("#review"), /Blossom/);
  assert.match(await p.innerText("#review"), new RegExp(account.slice(-6)));
  await check("scope-follows");
  await next();
  assert.match(await p.innerText("#setup-error"), /Confirm/);
  await open("Archive scope");
  assert.equal(await p.inputValue("#owner"), owner);
  await p.check("[value=self]");
  await next();
  assert(await p.isHidden("#confirm-label"));
  await next();
  assert.equal(writes, 3);
  await p.fill("#example-url", "https://127.0.0.1/");
  await next();
  await p.getByText("use a public website").waitFor();
  await p.fill("#example-url", "https://example.org/article");
  await next();
  await p.waitForSelector("#example-download");
  await click("#back");
  await click("#customize");
  await open("Archive scope");
  assert(await p.isChecked("[value=self]"));
  await p.check("[value=local]");
  await click("#back");
  assert.match(await p.innerText("#review"), /Only me/);
  await open("Node name");
  await click("#roll");
  await next();
  assert(await p.isHidden("#confirm-label"));
  await open("Blossom servers");
  await p.locator("#Mirrors input[type=checkbox]").first().uncheck();
  await next();
  assert(await p.isVisible("#confirm-label"));
  await next();
  assert.match(await p.innerText("#setup-error"), /Confirm/);
  assert.equal(writes, 3);
  await click("#close");
  await click("#customize");
  await click("#run-setup");
  await next();
  await click("#skip");
  await open("Nostr relays");
  await p.locator("#Relays input[type=checkbox]").first().uncheck();
  await next();
  await open("Archive scope");
  await p.check("[value=local]");
  await next();
  assert.match(await p.innerText("#review"), /Nostr relays/);
  assert.doesNotMatch(
    await p.innerText("#review"),
    new RegExp(account.slice(-6)),
  );
  await click("#close");
  // Check a public save entirely in the browser. Do not send it to the daemon.
  let proposed;
  await p.route("**/api/settings", (route) => {
    proposed = route.request().postDataJSON();
    return route.fulfill({ json: proposed });
  });
  await click("#customize");
  await click("#run-setup");
  await p.check("[value=follows]");
  const lookups = [];
  await p.route("**/api/resolve-owner", (route) => {
    const input = route.request().postDataJSON().Owner;
    lookups.push(input);
    if (input === "missing.example")
      return route.fulfill({
        status: 400,
        body: "no NIP-05 entry for this name",
      });
    return route.fulfill({ json: { Owner: account } });
  });
  await p.fill("#owner", "nsec1secret@example.org");
  await next();
  assert.equal(lookups.length, 0);
  await p.fill("#owner", "missing.example");
  await next();
  await p.getByText("no NIP-05 entry for this name").waitFor();
  assert(await p.isHidden("#lookup"));
  await p.fill("#owner", "alice@example.org");
  await next();
  await p.waitForSelector("#lookup");
  await p.fill("#owner", "dergigi.com");
  assert(await p.isHidden("#lookup"));
  await next();
  await p.waitForSelector("#lookup");
  assert.equal(await p.inputValue("#owner"), "dergigi.com");
  assert.equal(await p.innerText("#next"), "Continue");
  assert(!(await p.innerText("#access")).includes(account));
  assert.equal(
    await p.locator("#lookup").evaluate((el) => getComputedStyle(el).color),
    "rgb(21, 115, 71)",
  );
  assert.match(await p.textContent("#owner-note"), /lookup successful/);
  assert.deepEqual(lookups, [
    "missing.example",
    "alice@example.org",
    "dergigi.com",
  ]);
  await check("resolved");
  await next();
  await click("#skip");
  assert(!proposed);
  await p.check("#confirm");
  await next();
  await p.waitForSelector("#wizard-notice");
  assert.deepEqual(captures, [
    "https://127.0.0.1/",
    "https://example.org/article",
  ]);
  await next();
  await p.getByText(/Queued for local capture/).waitFor();
  assert(await p.isHidden("#example-download"));
  exampleJob.State = "saved";
  exampleJob.Path = "/fixture.html";
  await p.waitForSelector("#example-download", { timeout: 8000 });
  assert.equal(captures.length, 3);
  assert.equal(captures[2], "https://github.com/dergigi/naan");
  await check("example-saved");
  await p.route("**/api/files/example", (route) =>
    route.fulfill({ body: "<html>NAAN</html>" }),
  );
  const download = p.waitForEvent("download");
  await click("#example-download");
  assert.equal((await download).suggestedFilename(), "github.com.html");
  await click("#back");
  assert.equal(proposed.Policy, "follows");
  assert.equal(proposed.Owner, account);
  assert.equal(proposed.Profile.Name, "Squishy Flatbread 888");
  assert.deepEqual(proposed.Profile.Relays, original.Relays);
  assert.deepEqual(proposed.Profile.Mirrors, original.Mirrors);
  assert.equal(writes, 3);
  console.log(
    "Setup, NIP-05, scope confirmation, local capture, download and activity passed.",
  );
} finally {
  if (browser) await browser.close();
  daemon.kill();
  await stopped;
  await rm(home, { recursive: true });
}
