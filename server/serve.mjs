import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { handleOnlineRoom, isOnlineRoomUrl } from "./onlineRoomApi.ts";

const root = resolve("dist");
const port = Number(process.env.PORT || 4173);
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};

// Safe file path inside dist, or null when the request walks out
function distFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split("?")[0] || "/")).replace(/^(\.\.[/\\])+/, "");
  const file = resolve(root, "." + (clean === "/" ? "/index.html" : clean));
  if (!file.startsWith(root)) return null;
  return file;
}

// Serve the Grok build and the online-room API
createServer((req, res) => {
  if (isOnlineRoomUrl(req.url)) {
    void handleOnlineRoom(req, res);
    return;
  }
  const requested = distFile(req.url || "/");
  const file = requested && existsSync(requested) && statSync(requested).isFile()
    ? requested
    : join(root, "index.html");
  res.statusCode = 200;
  res.setHeader("content-type", types[extname(file)] || "application/octet-stream");
  createReadStream(file).pipe(res);
}).listen(port, "127.0.0.1");
