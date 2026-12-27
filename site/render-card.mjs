// Run node render-card.mjs from site/ to refresh the social preview.
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";

const logo = await readFile("public/naan.svg", "utf8");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
  });
  await page.setContent(`<!doctype html>
    <style>
      body { margin:0; background:#f1f5fa; color:#17284b; font-family:"Avenir Next","Segoe UI",sans-serif }
      main { height:560px; display:flex; align-items:center; justify-content:center; gap:48px }
      main svg { width:300px }
      strong { display:block; text-align:center; font-size:198px; font-weight:900; letter-spacing:-.025em; line-height:1 }
      span { display:block; font-size:39px; font-weight:600; color:#2456ac; text-align:center }
      footer { position:absolute; bottom:0; background:#17284b; width:100%; height:58px }
      footer svg { position:absolute; bottom:100%; display:block }
    </style>
    <main>${logo}<div><strong>NAAN</strong><span>Nostr Autonomous Archiving Node</span></div></main>
    <footer><svg viewBox="0 0 1200 100" width="1200" height="100">
      ${Array.from({ length: 120 }, (_, i) => {
        const height =
          8 + Math.round(45 * Math.sin(i * 0.18) ** 2 * Math.cos(i * 1.3) ** 2);
        return `<rect x="${10 * i}" y="${100 - height}" width="7" height="${height}" fill="#91b3df"/>`;
      }).join("")}
      <path d="M804 100V32" stroke="#17284b" stroke-width="7"/>
      <circle cx="804" cy="27" r="15" fill="#ffcf60" stroke="#17284b" stroke-width="6"/>
    </svg></footer>`);
  await page.screenshot({ path: "public/naan-preview.png" });
} finally {
  await browser.close();
}
