#!/usr/bin/env node
// tools/promptkit.mjs —— 薄薄一层 Node 壳：只负责读文件，然后调用 MoonBit 编译出的 CLI。
//
// 为什么需要它：MoonBit 的 core 没有文件系统包，而 `extern "js"` 在 wasm 后端是硬错误，
// 没法在同一个包里按目标门控。所以「读文件」这件事放在 Node 侧，判定逻辑仍然 100% 在 MoonBit 的库里。
//
// 用法：
//   node tools/promptkit.mjs examples/contract/news.pcontract examples/samples/messy.json
//   node tools/promptkit.mjs --suite examples/regression examples/contract/review.pcontract
//   node tools/promptkit.mjs --demo
//
// 前置：moon build --target js --release（生成 _build/js/release/build/cmd/cli/cli.js；debug 产物也认）
//
// 退出码：0 合规 / 1 有 Error（批量模式下 = 有样本没通过）/ 2 契约或输入读不了

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const candidates = [
  join(root, "dist/cli.js"),
  join(root, "_build/js/release/build/cmd/cli/cli.js"),
  join(root, "_build/js/debug/build/cmd/cli/cli.js"),
];

const cli = candidates.find((p) => existsSync(p));
if (!cli) {
  console.error("找不到编译产物，先跑：moon build --target js");
  process.exit(2);
}

const argv = process.argv.slice(2);
const env = { ...process.env };
for (const key of ["PK_SUITE", "PK_CONTRACT", "PK_OUTPUT"]) delete env[key];

function die(msg) {
  console.error(msg);
  process.exit(2);
}

function readText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (e) {
    die(`读文件失败：${path}（${e.message}）`);
  }
}

if (argv[0] === "--suite") {
  const dir = argv[1];
  const contractPath = argv[2];
  if (!dir || !contractPath) {
    die("用法：node tools/promptkit.mjs --suite <样本目录> <契约文件>");
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    die(`样本目录不存在：${dir}`);
  }
  // 目录里每个文件就是一个样本，文件名排序即顺序；id 用文件名。
  const names = readdirSync(dir)
    .filter((n) => !n.startsWith(".") && statSync(join(dir, n)).isFile())
    .sort();
  if (names.length === 0) {
    die(`样本目录是空的：${dir}`);
  }
  env.PK_CONTRACT = readText(contractPath);
  env.PK_SUITE = JSON.stringify(
    names.map((n) => ({ id: n, text: readText(join(dir, n)) })),
  );
} else if (argv[0] === "--demo" || argv.length === 0) {
  // 什么都不传：交给 CLI 跑内置示例。
} else if (argv.length >= 2) {
  env.PK_CONTRACT = readText(argv[0]);
  env.PK_OUTPUT = readText(argv[1]);
} else if (argv.length === 1) {
  die("只给了一个文件。检查一份输出要两个参数：<契约> <输出>");
}

const r = spawnSync(process.execPath, [cli], { env, stdio: "inherit" });
if (r.error) die(r.error.message);
process.exit(r.status ?? 2);
