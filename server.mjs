#!/usr/bin/env node
/* Tiny static server: gzip, correct MIME, SPA fallback, port 3000 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createGzip } from "node:zlib";
import { extname, join, normalize } from "node:path";
import { realpathSync } from "node:fs";

const ROOT = realpathSync(new URL("./", import.meta.url).pathname);
const PORT = 3000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const server = createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname); }
  catch { res.writeHead(400).end("Bad request"); return; }

  let filePath = normalize(join(ROOT, urlPath));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403).end("Forbidden"); return; }

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(ROOT, "index.html"); // SPA fallback
  }

  const ext = extname(filePath).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const size = statSync(filePath).size;
  const canGzip = /\.(html|css|js|mjs|json|svg|txt)$/.test(ext);

  const headers = {
    "Content-Type": type,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  };

  const acceptsGzip = canGzip && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
  if (acceptsGzip) headers["Content-Encoding"] = "gzip";
  res.writeHead(200, headers);

  const stream = createReadStream(filePath);
  if (acceptsGzip) stream.pipe(createGzip({ level: 6 })).pipe(res);
  else stream.pipe(res);

  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.end("Server error");
  });

  console.log(`${new Date().toISOString()} ${req.method} ${req.url} -> ${ext || "html"} ${acceptsGzip ? "(gzip)" : ""} ${size}b`);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Jan Aushadhi Explorer serving on http://0.0.0.0:${PORT}`);
});
