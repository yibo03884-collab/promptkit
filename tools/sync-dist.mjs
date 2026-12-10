#!/usr/bin/env node
// tools/sync-dist.mjs —— 把 release 构建产物放进 dist/，并检查它有没有过期。
//
// 为什么仓库里要躺一份构建产物：`npx github:yibo03884-collab/promptkit --demo`
// 走的是一次性安装，目标机器上不一定装了 MoonBit 工具链；把 cli.js 放进去，
// 判定逻辑仍然是 MoonBit 编出来的同一份代码，只是省掉了「先装编译器」这一步。
//
// 用法：
//   node tools/sync-dist.mjs          复制 _build/js/release/.../cli.js → dist/cli.js
//   node tools/sync-dist.mjs --check  只比对；dist 与最新构建不一致就 exit 1（CI 用）

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const built = join(root, "_build/js/release/build/cmd/cli/cli.js");
const dist = join(root, "dist/cli.js");
const check = process.argv.includes("--check");

if (!existsSync(built)) {
  console.error("找不到 release 产物，先跑：moon build --target js --release");
  process.exit(2);
}

const fresh = readFileSync(built);
if (check) {
  if (!existsSync(dist)) {
    console.error("dist/cli.js 不存在，跑 node tools/sync-dist.mjs 生成");
    process.exit(1);
  }
  const old = readFileSync(dist);
  if (Buffer.compare(old, fresh) !== 0) {
    console.error(
      `dist/cli.js 已过期：dist ${old.length} B，最新构建 ${fresh.length} B。` +
        "跑 node tools/sync-dist.mjs 更新并提交。",
    );
    process.exit(1);
  }
  console.log(`dist/cli.js 与最新构建一致（${fresh.length} B）`);
  process.exit(0);
}

mkdirSync(dirname(dist), { recursive: true });
writeFileSync(dist, fresh);
console.log(`dist/cli.js 已更新（${fresh.length} B）`);
