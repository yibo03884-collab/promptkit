#!/usr/bin/env node
// tools/promptkit.mjs —— 薄薄一层 Node 壳：只负责读文件，然后调用 MoonBit 编译出的 CLI。
//
// 为什么需要它：MoonBit 的 core 没有文件系统包，而 `extern "js"` 在 wasm 后端是硬错误，
// 没法在同一个包里按目标门控。所以「读文件」这件事放在 Node 侧，判定逻辑仍然 100% 在 MoonBit 的库里。
//
// 用法：
//   node tools/promptkit.mjs examples/contract/news.pcontract examples/samples/messy.json
//   node tools/promptkit.mjs --demo
//
// 前置：moon build --target js  （生成 _build/js/debug/build/cmd/cli/cli.js）

import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const candidates = [
  join(root, "_build/js/debug/build/cmd/cli/cli.js"),
  join(root, "_build/js/release/build/cmd/cli/cli.js"),
];

const cli = candidates.find((p) => existsSync(p));
if (!cli) {
  console.error("找不到编译产物，先跑：moon build --target js");
  process.exit(2);
}

const argv = process.argv.slice(2);
const env = { ...process.env };

if (argv.length >= 2) {
  const [contractPath, outputPath] = argv;
  try {
    env.PK_CONTRACT = readFileSync(contractPath, "utf8");
    env.PK_OUTPUT = readFileSync(outputPath, "utf8");
  } catch (e) {
    console.error(`读文件失败：${e.message}`);
    process.exit(2);
  }
}

const r = spawnSync(process.execPath, [cli], { env, stdio: "inherit" });
process.exit(r.status ?? 1);
