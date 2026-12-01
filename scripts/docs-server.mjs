#!/usr/bin/env node
// Serve docs/ over http. The design canvases (docs/design/*-canvas, docs/handover/build/canvas)
// need a real origin: they fetch their manifest and load each board as a relative iframe.
//
//   pnpm docs:serve            → http://127.0.0.1:4321/
//   PORT=5000 pnpm docs:serve  → another port
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "docs");
const port = Number(process.env.PORT || 4321);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  let file = path.join(root, decodeURIComponent(url.pathname));

  if (!file.startsWith(root)) {
    response.writeHead(403).end("Forbidden");
    return;
  }

  fs.stat(file, (error, stat) => {
    if (!error && stat.isDirectory()) file = path.join(file, "index.html");
    fs.readFile(file, (readError, body) => {
      if (readError) {
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found: " + url.pathname);
        return;
      }
      response.writeHead(200, {
        "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
        "cache-control": "no-store",
      });
      response.end(body);
    });
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`docs on http://127.0.0.1:${port}/`);
  console.log(`  navigation canvas: http://127.0.0.1:${port}/design/navigation-canvas/`);
});
