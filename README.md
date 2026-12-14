# promptkit

**给 LLM 的输出定一份契约，然后每条输出都过一遍体检。**

你让模型吐 JSON，它十次里有三次给你 ```json 围栏、少个字段、把数字写成字符串。
promptkit 把「该长什么样」写成一份 `.pcontract` 契约，然后：

- 告诉你这条输出**哪条规则没过**（精确到字符的行列）
- 批量跑一组样本，给出**通过率**
- 失败样本**收敛成最小复现**（第二段）
- 能自动修的部分**自动修**（第二段）

编译器用 [MoonBit](https://www.moonbitlang.com/) 写，编译到 **WASM（浏览器零上传）** 和 **JS（Node/CI）**。

> 注意：**界面只是壳**。删掉 `cmd/`，`src/` 里的包照样能被别的项目 import 并跑通测试。
> 判定逻辑全部返回数据结构（`Report` / `Diag`），拼字符串给人看是 CLI 的事。

---

## 五分钟跑起来

### 0. 要什么

- MoonBit 工具链（`moon` 在 PATH 上；没有就装：<https://www.moonbitlang.com/download/>）
- Node.js（只在 `--target js` 时需要）

```bash
moon version   # 本项目在 moon 0.1.20261207 上验证通过
```

### 1. 跑测试（119 个用例，全绿才算好）

```bash
moon test --target js
```

预期最后一行：

```
Total tests: 119, passed: 119, failed: 0.
```

### 2. 看它跑一次

```bash
moon run cmd/cli --target js
```

不传参数 = 跑内置示例，你会看到四组结论：完全合规的过 8/8，
缺字段的报 `error[C003]`，类型写错的报 `error[C004]`，被围栏包住的记一条 warning，
后面还会打印「自动修复」和「批量回归」两段。

### 3. 拿自己的文件检查一遍

```bash
moon build --target js
node tools/promptkit.mjs examples/contract/news.pcontract examples/samples/messy.json
```

```
── 本次检查  FAIL  4/8 条规则通过
warning[C002] 3:1 输出被 ``` 代码围栏包裹，围栏内的 JSON 合法（R1）
error[C004] 5:12 字段 "views" 期望 number，实际是 string（R3）
error[C005] 7:11 字段 "kind" 的取值 "video" 不在白名单内（news/blog/docs）（R4）
error[C006] 8:14 字段 "summary" 长度 1 小于 minlen 50（R5）

── 自动修复
  ✓ 剥掉代码围栏/前后说明文字，只留 JSON 片段
  ✓ 字段 "views" 的数字字符串转成数字
  修完还剩 2 个问题，修成这样（BEGIN）
{
  "title": "本月产品月报",
  "views": 128,
  "tags": ["月报"],
  "kind": "video",
  "summary": "短"
}
  （END）
```

修完的文本夹在 `（BEGIN）` / `（END）` 之间单独成块——里面可能有换行，塞进一行既难读也没法被工具稳定取走。

**退出码**（CI 直接用）：`0` 合规（最多只有 warning）／`1` 有 Error／`2` 契约本身编不过。

> `tools/promptkit.mjs` 是二十行 Node 壳，只干一件事：读文件，然后把文本交给 MoonBit 编出来的 CLI。
> 判定逻辑一行都不在 JS 里——`moonbitlang/core` 没有文件系统包，而 `extern "js"` 在 wasm 后端是硬错误，
> 所以「读文件」只能放在壳里。想绕开壳也行，用环境变量直接喂：

```powershell
$env:PK_CONTRACT = Get-Content examples\contract\news.pcontract -Raw -Encoding UTF8
$env:PK_OUTPUT   = Get-Content examples\samples\messy.json -Raw -Encoding UTF8
moon run cmd/cli --target js
```

三个示例文件的实跑结果：

| 样本 | 结果 | 诊断 |
| --- | --- | --- |
| `good.json` | PASS 8/8 · exit 0 | 无 |
| `missing_title.json` | FAIL 7/8 · exit 1 | `C003 1:1 缺少必需字段 "title"（R2）` |
| `messy.json` | FAIL 4/8 · exit 1 | `C002 3:1` 围栏 + `C004 5:12` 类型 + `C005 7:11` 枚举 + `C006 8:14` 长度 |

### 4. 在浏览器里点一点（不联网、不上传）

![浏览器 demo：一份同时包围栏、类型错、枚举错、长度错的输出，四条错误一次报全](docs/demo-check.png)

```bash
moon build --target js      # 先生成 _build/js/.../cli.js
node tools/serve.mjs        # 打开 http://127.0.0.1:8787/web/index.html
```

页面找产物时按 `dist/cli.js` → `_build/js/release/…` → `_build/js/debug/…` 的顺序试第一个能取到的，
所以「只跑了 `--release`」或者「压根没装 MoonBit、仓库自带 `dist/cli.js`」这两种情况也能直接点开。

页面上左边写契约、右边贴模型原文，点「体检」就出报告。跑的还是**同一份 MoonBit 代码**——
`moon build --target js` 的产物不依赖 `require` / `Buffer`，页面只是给它塞了个假的 `process`
（`argv` + `PK_CONTRACT` / `PK_OUTPUT` 环境变量），然后把 `console.log` 收上来贴到 DOM 里。

点「先试自动修复」会拿报告里修复后的文本回填、再复检一次：

![自动修复：剥掉围栏、把 "12" 转成数字，复检 PASS 8/8](docs/demo-repair.png)

判定逻辑、错误码、退出码全在库里；`web/app.mjs` 与 `tools/serve.mjs` 一共两百多行，只做搬运。
`tools/serve.mjs` 是二十几行的静态服务器，只读仓库目录，连 `../` 都挡住了。

两个可直接分享的深链接：`?case=messy&run=1`（坏样本自动体检）、
`?case=repair&run=1&fix=1`（自动修复后复检）。

### 5. 批量跑一组样本，看通过率

```bash
node tools/promptkit.mjs --suite examples/regression examples/contract/review.pcontract
```

一个文件 = 一个样本，文件名就是样本 id：

```
── 批量回归：20 个样本
  ✓ 01_airpods_ok.txt  8/8
  …
  ✗ 18_banned_word.txt  7/8
通过率：13/20 = 65.0%

失败样本：
  ✗ 18_banned_word.txt（1 个问题）
    error[C008] 6:14 字段 "summary" 命中禁用词 "绝对"（R7）
    最小复现：{ … 只剩触发问题的那几行 … }
```

这 20 个样本是一份**电商评论摘要**场景的真实形态样本（围栏、类型错、枚举越界、摘要太短、
说广告法禁用词、纯散文没 JSON …）。完整结果、每个失败样本破的是哪条规则、自动修复能救回多少，
都在 [docs/regression-report.md](docs/regression-report.md)：13/20 直接过，修一遍能到 14/20。

### 6. 不装 MoonBit 也能跑（`npx` / 打包）

仓库里躺着一份 release 构建产物 `dist/cli.js`（**同一份 MoonBit 代码编出来的**，只是省掉装编译器）：

```bash
npm pack                                        # 打出 promptkit-cli-0.1.0.tgz（约 80 kB，36 个文件，含 NOTICE 与 third_party/）
tar -xzf promptkit-cli-0.1.0.tgz -C /tmp/pk      # 解压即用，不需要 moon
node /tmp/pk/package/tools/promptkit.mjs --demo
```

装了 MoonBit 的话，从仓库直接跑：

```bash
npx --yes github:yibo03884-collab/promptkit --demo
```

> 诚实标注：`npx github:` 这条路径**没在这台机器上验证过**（github.com:443 直连不稳定）。
> 已验证的是「`npm pack` → 解压 → 直接跑 bin」这条等价路径：包内自带 `dist/cli.js`，
> 解压后无 `_build`、无 `moon` 也能跑出完整报告。`npx` 安装后执行的正是同一个 bin。

`dist/cli.js` 会过期，所以有两个配套命令：

```bash
node tools/sync-dist.mjs          # 用最新 release 构建刷新 dist/cli.js
node tools/sync-dist.mjs --check  # 只比对，不一致就 exit 1（CI 里跑，防止忘了刷）
```

CI 的 `moon test` 之后会跑一次 `--check`：改了 MoonBit 代码却忘了刷 `dist` 时它会给出提示
（`continue-on-error`，因为不同工具链版本可能产生不同字节，误报不该把 CI 拦红）。

### 7. 体积与速度：JS 版 vs WASM 版

同一份代码、同一契约、同一批样本，只换后端（完整方法与原始采样见 [docs/bench.md](docs/bench.md)）：

| 指标 | JS（node） | WASM（moonrun） | 谁占优 |
| --- | --- | --- | --- |
| 契约编译（8 字段，单次平均） | 53 µs | **45 µs** | WASM 1.18× |
| 20 样本批量回归（每轮） | **1.861 ms** | 2.471 ms | JS 1.33× |
| `cli.js` / `cli.wasm` | 340,367 B | **120,353 B** | WASM 小 2.83× |

计时在 MoonBit 程序内部用 `@bench.monotonic_clock_start/end` 做，排除宿主启动
（node ~40–70 ms、moonrun 更贵），否则量到的只是谁起得快。
读法：体积上 WASM 明显赢，批量回归上 node 跑 JS 产物更快——但那是宿主差异，不代表浏览器里 WASM 慢。
两边一次性批量回归都在 3 ms 以内，选型看部署形态就够。

---

## 一份契约长什么样

`examples/contract/news.pcontract`：

```
version 1

field title   string required
field views   number required min 0
field tags    array  optional
field kind    string required enum news,blog,docs
field summary string required minlen 50 maxlen 300

banned 竞品A
banned 竞品B
```

行式语法，一行一条指令，`#` 后面是注释：

| 指令 | 含义 |
| --- | --- |
| `version 1` | 必填，目前只认 1 |
| `field <名字> <类型> required\|optional` | 声明一个字段 |
| `  minlen N` / `  maxlen N` | 字符串长度上下限（按**字符**算，不是字节） |
| `  enum a,b,c` | 只允许这几个取值 |
| `  pattern <正则>` | 该字段的字符串必须匹配此正则（R6）。必须是该字段最后一个修饰符 |
| `  default <值>` | 第二段配合自动修复使用 |
| `banned a,b` | 顶层禁用词，对所有字符串字段生效（R7）；字段里也能写 `banned x,y` 只作用于该字段 |
| `pattern <正则>` | 顶层正则，对所有字符串字段生效（R6） |
| `snapshot "<文本>"` | 逐字快照比对（R8），多行用 `\n` |
| `semantic <名字> [参数...]` | 解析但**恒为 Skipped**——第一版不做语义判定 |

解析失败会给你**行号、列号、以及人话**：

```
error[P004] 2:13 未知类型 "strng"，可用类型：string/number/bool/array/object/null/any
```

---

## 库怎么用

```moonbit
// 1) 编译契约，失败时拿到一批带位置的诊断
let contract = match @contract.compile_contract(source) {
  Ok(c) => c
  Err(diags) => { /* @diag.render_all(diags) 直接打印 */ }
}

// 2) 体检一条输出
let report = @check.check(contract, llm_output)
//    report.ok      —— 有没有 Error 级诊断
//    report.passed  —— 通过的规则条数
//    report.failed  —— 未通过的规则条数
//    report.diags   —— 每条带 code / 人话 / 行列 / 严重度

// 3) 不合规就先试着自动修
let fixed = @repair.repair(contract, llm_output)
//    fixed.output    —— 修完的文本
//    fixed.applied   —— 修了哪几处（人话，直接可以回给用户）
//    fixed.leftover  —— 修不动的诊断

// 4) 一批样本跑回归，失败样本自动压到最短复现
let suite = @suite.run_suite(contract, samples)   // Array[@contract.Sample]
//    suite.total / suite.passed / suite.passrate（0.0–1.0）
//    suite.failures[i].diags    —— 这个样本的问题
//    suite.failures[i].minimal  —— 最小复现文本

// 5) 只要最小复现的话
let m = @suite.minimize(contract, failing_sample)
```

`passed` / `failed` 数的是**规则条数**（当前共 R1–R8 八条），不是样本条数。
`ok` 只看有没有 Error——所以「被 ``` 围栏包住」这条只发 warning：R1 记一次失败，但输出本身仍是合法的，`ok` 为 `true`。

### 规则清单

| 编号 | 规则 | 状态 |
| --- | --- | --- |
| R1 | 输出是纯 JSON，顶层是对象（能识别围栏与前后说明文字） | ✅ 第一段 |
| R2 | 必需字段都在 | ✅ 第一段 |
| R3 | 字段类型对 | ✅ 第一段 |
| R4 | 枚举取值在白名单内 | ✅ 第一段 |
| R5 | 字符串长度在 minlen/maxlen 之间（按字符） | ✅ 第一段 |
| R6 | 正则 pattern（自带回溯小引擎，子集见下） | ✅ 第二段 |
| R7 | 禁用词（字段级 + 顶层） | ✅ 第二段 |
| R8 | 逐字快照比对（只归一化行尾） | ✅ 第二段 |

### 包结构

```
src/diag      位置、诊断、行列映射 → 所有人共用
src/contract  .pcontract 解析器 + 契约数据结构
src/check     手写 JSON 解析器 + 规则引擎 R1–R8 + 自带正则引擎
src/repair    五类自动修复（剥壳 / 统一引号 / 数字字符串 / 补默认值）
src/suite     批量回归通过率 + delta debugging 最小复现
src/snapshot  快照逐行 diff（R8 用）
cmd/cli       命令行壳：只负责把结果拼成给人看的字
```

第一版的功能已经全了：检查、修复、回归、最小化四件事都能用。语义判定（`semantic`）按设计留空，恒返回 `Skipped`。

---

## 开发

```bash
moon check --target js    # 编译检查
moon test --target js     # 108 个用例
moon fmt                  # 格式化
moon info                 # 刷新各包 pkg.generated.mbti
```

交付标准与路线见 `PROJECT.md`，设计定稿见 `DESIGN.md`，做到哪了见 `PROGRESS.md`。

## License

Apache-2.0（`LICENSE`）。

`dist/cli.js` 是 `moon build --target js --release` 的完整输出，里面编进了 MoonBit 标准库
`moonbitlang/core`（Apache-2.0）的代码，其中包括源自 Go 的 `internal/strconv` Eisel-Lemire 数值转换，
以及 musl / fdlibm / FreeBSD / V8 的若干算法。按 Apache-2.0 第 4(d) 条随附的上游归属声明见：

- 仓库根 [`NOTICE`](NOTICE)：本项目声明 + 上游 `moonbitlang/core` NOTICE 全文（逐字）
- [`third_party/moonbit-core/NOTICE`](third_party/moonbit-core/NOTICE) 与 [`LICENSE`](third_party/moonbit-core/LICENSE)：上游逐字副本
- [`third_party/moonbit-core/README.md`](third_party/moonbit-core/README.md)：上游版本、来源与复核方法

`NOTICE` 与 `third_party/moonbit-core/` 都在 `package.json` 的 `files` 里，随 npm 包一起分发；
`dist/cli.js` 文件头也有一段指向它们的 banner。

## 正则子集（R6）

契约里的 `pattern` 由一个自带的回溯引擎执行，不依赖外部库、不依赖 JS 正则。
**已支持**：

- 字面量、`.`（任意一个字符）
- 锚点 `^` `$`（只认整串首尾，没有多行模式）
- 转义类 `\d \D \w \W \s \S`、控制字符 `\n \t \r`
- 字符类 `[abc]` `[a-z]` `[^0-9]`（类内可用 `\d \w \s`、`\-`、`\]`）
- 分组 `(...)`、选择 `|`
- 量词 `*` `+` `?` `{n}` `{n,}` `{n,m}`（贪婪，失败会回溯）

**不支持**（写了会报 `C011` 并给出原因）：反向引用 `\1`、lookahead / lookbehind、`(?i)` 这类内联标志、
命名分组、`\b` 单词边界。契约里的正则基本都是 `^[一-龥].*` 这种，够用。

匹配语义是**搜索**：文本里找得到一处匹配就算过。要整串匹配，自己写 `^...$`。