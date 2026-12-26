import { readFile } from "node:fs/promises";
import { receipt, validId } from "../server/receipt.js";
import { savedPage, videoPoster } from "../server/blob.js";
import { render } from "../server/card.js";

export default async function card(req, res) {
  const id = req.query.id;
  if (!validId(id)) return res.status(404).end();
  let image,
    full = false;
  try {
    const item = await receipt(id.toLowerCase());
    if (item) {
      const preview = await (
        item.video ? videoPoster(item) : savedPage(item)
      ).catch(() => null);
      image = await render(item, preview);
      full = !!preview;
    }
  } catch (error) {
    console.error(
      "Preview unavailable",
      error.name,
      error.message.slice(0, 250),
    );
  }
  res.setHeader("Content-Type", "image/png");
  res.setHeader(
    "Cache-Control",
    full ? "public, max-age=3600, s-maxage=604800" : "public, max-age=60",
  );
  res.end(
    image ||
      (await readFile(new URL("../public/naan-preview.png", import.meta.url))),
  );
}
