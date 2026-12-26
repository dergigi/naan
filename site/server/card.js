import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { retrieve, staticHTML } from "../src/snapshot.js";
import { details } from "./receipt.js";

// No arbitrary publisher-provided hosts, ports, paths, or redirects server-side.
export function previewMirrors(item) {
  return item.mirrors.filter((url) => {
    const match =
      /^https:\/\/(?:blossom\.primal\.net|cdn\.hzrd149\.com|haven\.dergigi\.com)\/([a-f0-9]{64})(?:\.(?:html?|zip|wacz))?$/i.exec(
        url,
      );
    return (
      match &&
      (!item.hash || item.hash.toLowerCase() === match[1].toLowerCase())
    );
  });
}
// Primal redirects public blobs to a hash-partitioned storage path.
// Never follow an arbitrary Location, even from a trusted mirror.
export async function fetchBlob(url, options) {
  const request = {
    ...options,
    redirect: "manual",
    signal: AbortSignal.any([options.signal, AbortSignal.timeout(3800)]),
  };
  const response = await fetch(url, request);
  if (response.status !== 302 || !url.startsWith("https://blossom.primal.net/"))
    return response;
  const hash = new URL(url).pathname.slice(1, 65);
  const base = `https://r2a.primal.net/uploads2/${hash[0]}/${hash.slice(1, 3)}/${hash.slice(3, 5)}/${hash}`;
  const target = response.headers.get("location");
  await response.body?.cancel();
  if (
    ![".html", ".htm", ".bin", ".zip", ".wacz"].some(
      (suffix) => target === base + suffix,
    )
  )
    throw Error("Unexpected storage redirect");
  return fetch(target, { ...request, redirect: "error" });
}

export async function savedPage(item) {
  const mirrors = previewMirrors(item);
  if (item.video || !mirrors.length) return;
  const { html, verified } = await retrieve(
    { ...item, mirrors },
    AbortSignal.timeout(7200),
    () => {},
    fetchBlob,
  );
  if (verified) return staticHTML(html);
}

let executable;
async function launch() {
  if (!process.env.VERCEL) return chromium.launch({ channel: "chrome" });
  const { default: binary } = await import("@sparticuz/chromium");
  executable ??= binary.executablePath();
  const executablePath = await executable;
  const { HOME, PATH, LD_LIBRARY_PATH, FONTCONFIG_PATH } = process.env;
  return chromium.launch({
    executablePath,
    env: { HOME, PATH, LD_LIBRARY_PATH, FONTCONFIG_PATH },
    args: [
      "--disable-gpu",
      "--disable-webgl",
      "--no-zygote",
      "--host-resolver-rules=MAP * ~NOTFOUND",
    ],
    timeout: 6000,
  });
}

export async function render(item, html) {
  const logo = await readFile("public/naan.svg", "utf8");
  const browser = await launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      offline: true,
      serviceWorkers: "block",
    });
    await page.route("**/*", (route) => route.abort());
    page.setDefaultTimeout(4500);
    await page.route(
      "https://card.invalid/",
      (route) =>
        route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
      { times: 1 },
    );
    await page.goto("https://card.invalid/");
    await page.setContent(`<!doctype html><meta charset="UTF-8">
    <style>
    *{box-sizing:border-box}
    body{margin:0;background:#142749;color:#fff;font-family:"Avenir Next","Open Sans",Arial,sans-serif}
    main{padding:57px 0 57px 60px;width:580px;height:630px;display:flex;flex-direction:column}
    header{display:flex;align-items:center;font-size:44px;font-weight:900;letter-spacing:-2px;gap:12px}
    header svg{width:75px}
    section{margin:auto 0}
    h1{font-size:52px;line-height:1.13;letter-spacing:-1px;text-wrap:balance;margin:12px 0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
    #type{color:#ffcf60;font-weight:600;font-size:24px}
    #host{font-size:25px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#c2d6f9}
    footer{font-size:23px;border-top:2px solid #45638f;padding-top:22px}
    #time{color:#adc9f5;margin-left:12px}
    aside{position:absolute;left:632px;top:57px;width:630px;height:516px;border-radius:20px;overflow:hidden;background:#eff4fc;box-shadow:-12px 18px 0 #31518a,-24px 36px 0 #203c70}
    #bar{height:42px;display:flex;align-items:center;gap:8px;padding:0 20px}
    i{width:12px;height:12px;border-radius:50%;background:#90abd3}
    i:first-child{background:#ffbc46}
    iframe{width:946px;height:790px;border:0;background:white;transform-origin:top left;transform:scale(.6)}
    #mark{position:absolute;inset:0 60px 0 0;display:grid;place-items:center}
    #mark svg{width:320px}
    </style>
    <main><header>${logo}NAAN</header><section><div id="type"></div><h1></h1><div id="host"></div></section>
    <footer><span id="date"></span><span id="time"></span></footer></main>
    <aside><div id="bar"><i></i><i></i><i></i></div><div id="mark">${logo}</div></aside>`);
    const info = details(item);
    if (html) {
      await page.evaluate(
        (src) =>
          new Promise((resolve) => {
            const frame = document.createElement("iframe");
            frame.sandbox.add("allow-scripts");
            frame.onload = () => resolve();
            setTimeout(resolve, 3000);
            frame.srcdoc = src;
            document.querySelector("#mark").replaceWith(frame);
          }),
        html,
      );
      const frame = page.frames()[1];
      const savedTitle = await frame.title();
      if (info.title === info.host && savedTitle.trim())
        info.title = savedTitle.trim().slice(0, 200);
      await frame.evaluate(() => {
        const heading = document.querySelector(
          "article h1,main h1,h1,article h2",
        );
        if (heading && heading.getBoundingClientRect().top > 360)
          scrollBy(0, heading.getBoundingClientRect().top - 135);
      });
    }
    await page.evaluate((info) => {
      for (const field of ["type", "host", "date", "time"])
        document.getElementById(field).textContent = info[field];
      const title = document.querySelector("h1");
      title.textContent = info.title;
      for (
        let size = 52;
        title.scrollHeight > size * 1.13 * 4 + 3 && size > 36;
        size -= 2
      )
        title.style.fontSize = size - 2 + "px";
    }, info);
    return await page.screenshot({ animations: "disabled", timeout: 4500 });
  } finally {
    await browser.close();
  }
}
