// Local and self-hosted deployments expose only the built site and reader routes.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import sirv from "sirv";
import archive from "../api/archive.js";
import card from "../api/card.js";

const files = sirv(fileURLToPath(new URL("../dist/", import.meta.url)), {
  etag: true,
});
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "127.0.0.1";
createServer(async (req, res) => {
  try {
    if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end();
    const { pathname } = new URL(req.url, "http://localhost");
    const page =
      /^\/archive\/([a-f0-9]{64})(?:\/mirror\/([1-9]\d{0,4}))?$/i.exec(
        pathname,
      );
    const image = /^\/preview\/([a-f0-9]{64})\.png$/i.exec(pathname);
    if (!page && !image) return files(req, res);
    req.query = { id: (page || image)[1], mirror: page?.[2] };
    await (page ? archive : card)(req, res);
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end("Could not load this capture.");
  }
}).listen(port, host, () =>
  console.log("NAAN viewer listening on", host, port),
);
