import { defineConfig } from "vite";

const origin = new URL(process.env.NAAN_ORIGIN || "https://naan.dergigi.com");
if (
  !["http:", "https:"].includes(origin.protocol) ||
  origin.pathname !== "/" ||
  origin.username ||
  origin.password ||
  origin.search ||
  origin.hash
)
  throw Error("NAAN_ORIGIN must be the public http(s) origin of the viewer.");
export default defineConfig({
  plugins: [
    {
      name: "naan-origin",
      transformIndexHtml(html) {
        return html.replaceAll(
          "https://naan.dergigi.com/",
          origin.origin + "/",
        );
      },
    },
  ],
  build: { outDir: "dist" },
});
