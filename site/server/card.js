import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { staticHTML } from "../src/snapshot.js";
import { details } from "./receipt.js";

let executable;
async function launch() {
  if (!process.env.VERCEL)
    return chromium.launch(
      process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: "chrome" },
    );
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

export async function render(item, preview) {
  const logo = await readFile(
    new URL("../public/naan.svg", import.meta.url),
    "utf8",
  );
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
    #mark.poster{inset:42px 62px 0 0;background:#091831}
    #mark img{width:100%;height:100%;object-fit:contain;position:absolute}
    #mark.poster:after{content:"";position:absolute;bottom:18px;left:25px;border:16px solid transparent;border-left:26px solid #ffcf60}
    </style>
    <main><header>${logo}NAAN</header><section><div id="type"></div><h1></h1><div id="host"></div></section>
    <footer><span id="date"></span><span id="time"></span></footer></main>
    <aside><div id="bar"><i></i><i></i><i></i></div><div id="mark">${logo}</div></aside>`);
    const info = details(item);
    if (item.video && preview) {
      await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const mark = document.querySelector("#mark");
        mark.className = "poster";
        mark.replaceChildren(img);
      }, preview);
    } else if (preview) {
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
        staticHTML(preview),
      );
      const frame = page.frames()[1];
      const savedTitle = await frame.title();
      if (info.title === info.host && savedTitle.trim())
        info.title = details({ ...item, title: savedTitle }).title;
      await frame.evaluate(() => {
        const heading = document.querySelector(
          "article h1,main h1,h1,article h2",
        );
        if (heading && heading.getBoundingClientRect().top > 360)
          scrollBy(0, heading.getBoundingClientRect().top - 135);
      });
    }
    if (
      /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(info.title)
    ) {
      // The serverless browser ships without Japanese glyphs. Serve only
      // requested font subsets from the installed package, never a CDN.
      const fontRoot = new URL(
        "../node_modules/@fontsource-variable/noto-sans-jp/",
        import.meta.url,
      );
      await page.route(
        /^https:\/\/card\.invalid\/files\/[a-z0-9-]+\.woff2$/,
        async (route) => {
          if (route.request().frame() !== page.mainFrame())
            return route.abort();
          const file = new URL(route.request().url()).pathname.slice(1);
          await route.fulfill({
            body: await readFile(new URL(file, fontRoot)),
            contentType: "font/woff2",
          });
        },
      );
      const css = await readFile(new URL("index.css", fontRoot), "utf8");
      await page.addStyleTag({
        content:
          css +
          'h1{font-family:"Avenir Next","Open Sans",Arial,"Noto Sans JP Variable",sans-serif}',
      });
      await page.evaluate(
        (text) =>
          document.fonts
            .load('700 52px "Noto Sans JP Variable"', text)
            .then(() => true),
        info.title,
      );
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
