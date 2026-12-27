#!/usr/bin/env node
// tools/serve.mjs —— 20 行静态服务器，只为把 web/ 页面在浏览器里打开。
// 不参与判定，也不碰任何用户数据：只把仓库目录当静态站点读出来。
//
//   node tools/serve.mjs          # 默认 http://127.0.0.1:8787/web/index.html
//   node tools/serve.mjs 9000

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.argv[2] || 8787);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
};

createServer(async (req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (url === "/") {
    res.writeHead(302, { Location: "/web/index.html" });
    res.end();
    return;
  }
  const assets = new Set(["/examples/review-run/a.jsonl","/examples/review-run/b.jsonl",
    "/examples/review-run/ratings.jsonl","/examples/contract/review.pcontract","/docs/review-run.html","/web/index.html","/web/worker.mjs","/web/engine.mjs","/web/app.mjs","/web/health.mjs",
    "/examples/holdout/a.jsonl","/examples/holdout/b.jsonl","/examples/holdout/sources.jsonl","/examples/holdout/reference.jsonl","/examples/holdout/ratings.pcontract","/web/samples.mjs","/web/orders.mjs","/web/order-report.mjs","/dist/promptkit.wasm","/NOTICE","/LICENSE","/third_party/moonbit-core/LICENSE"]);
  if (!assets.has(url)) {res.writeHead(404).end("not found");return;}
  const path = resolve(join(root, url));
  // 只允许读仓库内的文件，别让 ../ 跑到外面去。
  if (!path.startsWith(root + sep)) {
    res.writeHead(403).end("forbidden");
    return;
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, {
      "Content-Type": MIME[extname(path)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`promptkit demo: http://127.0.0.1:${port}/web/index.html`);
});
