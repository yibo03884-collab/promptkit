# PROGRESS

> 每段开工前先读这个文件。每段结束必须回来更新：做了什么、没做什么、下一步、卡在哪。

## 当前状态 · 0.3.0

见末尾第五十段、[验证记录](docs/validation.md) 和 [使用说明](README.md)。各段中的版本、测试数和分支状态均为当时记录。

## 早期开发记录

**第一段（骨架）已完成并跑通：`moon test --target js` 47/47 绿，`moon run cmd/cli` 输出四组结论，
R1–R5 全部实现，parser 带 line/column。已推到 <https://github.com/yibo03884-collab/promptkit>（7 个提交）。
第二段（R6–R8 / 修复 / 批量 / 最小收敛）尚未开始。**

### 仓库与推送方式（重要，后面每次提交都要用）

- 远端：`https://github.com/yibo03884-collab/promptkit`（团队账号，public）。
- **`git push` 在本机不通**：`github.com:443` 会被连接重置（`Recv failure: Connection was reset`）。
  所以提交用 GitHub REST API 走：先把本地提交导出成 `manifest.json + blobs/`（PowerShell 调 git，
  因为 node 里 spawn git 报 `EPERM`），再用 `downloads/push-via-api.js` 建 tree/commit 并更新 ref。
- 脚本对每次提交都**强校验 tree sha**：远端建出来的 tree 必须等于本地 `git rev-parse <c>^{tree}`，不等就报错退出。
- **GitHub 会重写 commit 对象**，所以远端 sha 与本地 sha 不同（本地 `24f99f7…`，远端 `d064d74…`）。
  这不是内容不一致（tree sha 完全一致），只是字节层不同。因此**不要指望 `git push` 式的快进**，
  每次发布走脚本的「追加」模式，远端历史保持只增不改。
- 令牌需要 `repo` + `workflow` 两个 scope：仓库里有 `.github/workflows/stable_check.yml`，
  少了 `workflow` 会让 `POST /git/trees` 直接返回 404（坑已踩过一次）。

## 第一段：骨架

### 本轮做了什么

- 落地 DESIGN §1 的目录：`src/{diag,contract,check,repair,suite,snapshot}`、`cmd/cli`、
  `examples/{contract,samples}`、`testdata/`。
- `src/diag`：`Pos` / `Severity` / `Diag`（`render` 形如 `error[C003] 3:5 缺少必需字段 "title"`）/
  `SourceMap`（字符偏移 → 1-based 行列，越界夹到末尾后一位）。
- `src/contract`：`.pcontract` 解析器 `compile_contract`，18 个错误码 P001–P018，
  **错误一次性收集后全返回**，每条带 line/column。
- `src/check`：手写 JSON 解析器（严格模式 + 围栏/说明文字识别 + 代理对处理）+ 规则引擎 R1–R5。
- `src/{repair,suite,snapshot}`：签名按 DESIGN 定死，实现是 `abort`（调用即炸，不假装成功）。
- `cmd/cli`：`moon run cmd/cli --target js` 跑内置示例；带两个参数时吃「契约 + 输出」两段文本；
  文本太脏（空格/引号/换行）时改用环境变量 `PK_CONTRACT` / `PK_OUTPUT`。
- 测试 47 个，覆盖：行列映射与越界、中文按字符计列、每个 P 码一个反例、P004 的精确列号、
  R1–R5 各自正反例、C004 的精确行列、多规则同时失败全部报出、`find_member` 重复键取第一个。
- `examples/contract/news.pcontract` + `examples/samples/{good,missing_title,messy}.json`（三个样本已真跑，见下）。

### 本轮没做什么（对，就是故意没做）

- R6 正则 / R7 禁用词 / R8 快照 —— 第二段。
- 自动修复五类、批量回归、delta debugging 最小收敛 —— 第二段。
- WASM 浏览器 demo 页面 —— 第三段（展示）。
- **CLI 自己读文件**：`moonbitlang/core` 没有 fs 包，而 `extern "js"` 在 wasm 后端是**硬错误**
  （源码里直接 `extern "js" is unsupported in wasm backend`），且 `moon.pkg` 不支持按目标门控单个文件
  （`supported_targets` 是 `moon.mod` 的模块级字段）。于是读文件放进 `tools/promptkit.mjs` 这层二十行 Node 壳，
  MoonBit 侧只吃文本（参数 / `PK_CONTRACT` / `PK_OUTPUT`）。判定逻辑 100% 仍在库里。
- CLI 新增了退出码约定：`0` 合规、`1` 有 Error、`2` 契约编不过。

### 验证（真实输出）

```
$ moon check --target js
Finished. moon: ran 2 tasks, now up to date        # 0 error 0 warning

$ moon build                      # 默认 wasm 目标
Artifacts:
  promptkit/promptkit/cmd/cli  wasm  ...\_build\wasm\debug\build\cmd\cli\cli.wasm

$ moon build --target js
Artifacts:
  promptkit/promptkit/cmd/cli  js  ...\_build\js\debug\build\cmd\cli\cli.js

$ moon test --target js
Total tests: 47, passed: 47, failed: 0.
```

`examples/` 里三个样本真跑（`PK_CONTRACT`/`PK_OUTPUT` 走环境变量，UTF-8 读文件）：

```
########## good.json           ── PASS  5/5 条规则通过
########## missing_title.json  ── FAIL  4/5
error[C003] 1:1 缺少必需字段 "title"（R2）
########## messy.json          ── FAIL  1/5
warning[C002] 3:1 输出被 ``` 代码围栏包裹，围栏内的 JSON 合法（R1）
error[C004] 5:12 字段 "views" 期望 number，实际是 string（R3）
error[C005] 7:11 字段 "kind" 的取值 "video" 不在白名单内（news/blog/docs）（R4）
error[C006] 8:14 字段 "summary" 长度 1 小于 minlen 50（R5）
```

`moon run cmd/cli --target js` 实际打印：

```
契约 OK：version 1，5 个字段

── good.json（完全合规）  PASS  5/5 条规则通过

── missing.json（缺 title）  FAIL  4/5 条规则通过
error[C003] 1:1 缺少必需字段 "title"（R2）

── bad_type.json（views 是字符串）  FAIL  4/5 条规则通过
error[C004] 1:23 字段 "views" 期望 number，实际是 string（R3）

── fenced.json（包着 ```json 围栏）  WARN  4/5 条规则通过
warning[C002] 3:1 输出被 ``` 代码围栏包裹，围栏内的 JSON 合法（R1）
```

### 两处偏离 DESIGN，需要拍板

1. **`Sample` 类型 DESIGN §3 用了但 §2 没定义**：已补最小实现
   `pub(all) struct Sample { id : String; text : String }`，放在 `src/contract`。
2. **顶层 `banned` / `pattern` 没有落点**（§2 的 `Contract` 没有对应字段）：已实现成
   **名字为 `"*"` 的伪字段**（`ty = TAny`, `required = false`），check 时整条跳过。
   这样做的好处是不用改 `Contract` 的类型；坏处是 `contract.fields.length()` 会比“人写的字段数”多 1。

另有两处小事：

3. **`field views number required min 0` 里的 `min`/`max`**：语法接受、第一版不校验（规则清单里没有数值区间规则）。
   字段还是 `Field` 现有那九个，没加新字段。
4. **文件名是 `moon.mod` 而不是 DESIGN 写的 `moon.mod.json`**：`moon new` 生成的就是 `moon.mod`，本版本工具链认这个。

### 卡在哪 / 待确认

- **`_probe/` 探针包**：我装工具链时用来验证 MoonBit API 的临时包，现在还在仓库里。
  按 AGENTS「删文件先问」，等你点头再删。
- **`README.mbt.md`**：`moon new` 生成的占位文件，内容只有一个 `# username/hello`。
  要不要删？也是「删文件先问」。
- **Git 未提交**：第一段的小块（diag / contract / check / cli / 测试）合起来才算一个能跑通的块，
  建议就作为**一个 commit**提交。要我提交吗？（没有你的话我不 commit。）
- **GitHub 仓库名/账号**：SUBMISSION.md 要填，还没定。
- **CLI 吃不了文件路径** → 已用 `tools/promptkit.mjs` 绕过（读文件在 Node 侧，判定在 MoonBit 侧）。
  真要 moon 版 CLI 自己读文件，得宿主注入读文件函数（第三段做 wasm demo 时顺带）。

### 踩过的两个坑（写下来省得再踩）

1. **`moon run ... -- <文本>` 会把参数按空格拆开**：`moon run` 转发参数时用空格拼接命令行，
   带空格的契约文本会被拆成好几个参数，CLI 拿到的就是残片。所以有了 `PK_CONTRACT`/`PK_OUTPUT` 这条路。
2. **`@env.args()` 在 wasm/js 下形状不同**：wasm 是 `[exe, ...]`，js 是 `[node, cli.js, ...]`。
   CLI 里用 `user_args()` 滤掉解释器和 `.js/.mjs/.cjs/.wasm` 脚本路径。
   另外 PowerShell 5.1 `Get-Content -Raw` 默认按 GBK 读 UTF-8 文件，读示例文件必须显式 `-Encoding UTF8`。

## 下一步（第二段，等你确认后开始）

1. `src/check` 补 R6 正则 / R7 禁用词（正则引擎要自己写最小子集，或用 core 里的）。
2. `src/repair`：五类修复（剥壳、提取 JSON 片段、数字字符串转数字、统一引号、补默认值），
   每类都要「修好后 check 通过」的正例 + 「修不动，leftover 有条目」的反例。
3. `src/suite`：`run_suite` 通过率 + `minimize` 逐行删除收敛。
4. `src/snapshot`：逐字 diff + 首个差异位置。
5. CLI 增加 `suite` / `repair` 子命令，喂 `examples/samples/` 全部样本。

## 三句话复述（不看上文也能答）

1. **项目是什么**：MoonBit 写的 LLM 输出契约 + 回归库——给模型输出定一份 `.pcontract`，
   每条输出过一遍规则体检，给通过率、精确到字符的错误、自动修复和最小复现。
2. **做到哪**：第一段骨架完成，R1–R5 可用，47 个测试全绿，CLI 能演示四种典型失败。
3. **下一步**：第二段补 R6–R8、五类自动修复、批量回归与最小收敛。

---

## 第二段 第 2 轮（2026-12-10 晚）：R6 / R7 / R8 落地

### 这轮做了什么

- `src/check/regex.mbt`：自带回溯正则引擎（core 没有 regex 包）。支持 `^ $ . * + ? {n,m} [] [^] ( ) | \d \w \s` 与控制字符转义；
  不支持反向引用 / lookahead / `(?i)`，写了会在体检时以 `C011` 报出来。
- `src/check/check.mbt`：接入 R6（`C007` 不匹配 / `C011` 正则写坏）与 R7（`C008` 命中禁用词，字段级 + 顶层都查，一次全报）。
- `src/snapshot/snapshot.mbt`：`diff_snapshot` 实装。只归一化行尾（CRLF→LF、末尾换行不计），报第一处不同的行号。
- `src/check/check.mbt`：接入 R8（`C009`），快照差异带上首处不同的行号与两行预览（超过 30 字符截断）。
- `src/contract/parse.mbt`：补字段级 `banned a,b` 修饰符（`P019` 空列表报错）。DESIGN §2 的 `Field.banned` 之前没有语法入口。
- 规则条数从 5 条变 8 条，`Report.passed/failed` 的数变了，测试期望同步改。

### 真实输出

```
moon test --target js   → Total tests: 78, passed: 78, failed: 0.
moon check --deny-warn  → 0 error 0 warning
```

CLI 实跑（`node tools/promptkit.mjs examples/contract/news.pcontract examples/samples/messy.json`）：

```
── 本次检查  FAIL  4/8 条规则通过
warning[C002] 3:1 输出被 ``` 代码围栏包裹，围栏内的 JSON 合法（R1）
error[C004] 5:12 字段 "views" 期望 number，实际是 string（R3）
error[C005] 7:11 字段 "kind" 的取值 "video" 不在白名单内（news/blog/docs）（R4）
error[C006] 8:14 字段 "summary" 长度 1 小于 minlen 50（R5）
```

带 pattern / banned 的契约：

```
── 本次检查  FAIL  6/8 条规则通过
error[C007] 1:10 字段 "title" 的值不匹配正则 /^[一-龥]/（R6）
error[C008] 1:29 字段 "summary" 命中禁用词 "竞品A"（R7）
error[C008] 1:29 字段 "summary" 命中禁用词 "内部资料"（R7）
```

### 没做的事

- `repair`（五类自动修复）还是 abort 占位。
- `run_suite` / `minimize` 还是 abort 占位。
- R8 只在输出能解析成 JSON 时才评估（JSON 都坏了就先报 C001，不叠加快照差异，免得噪声盖住根因）。

### 踩坑

- 新类型不能再叫 `Node`：`src/check/json.mbt` 里已有 `pub(all) struct Node`（JSON 值节点），重名导致一串
  `Expr Type Mismatch has type : Node wanted : Value`。改名 `RxNode`。
- `String::substring(a, b)` 已废弃且签名变了，切片用 `s[a:b]` 得 `StringView`，再 `.to_owned()`；
  `.to_string()` 在 StringView 上也已废弃，CI 的 `--deny-warn` 会挂。

### 下一步

`repair` 五类修复 → `suite` 批量回归 → `minimize` 最小收敛 → testdata 边界用例。
---

## 第二段 第 3 轮（2026-12-10 晚）：repair / suite / minimize 实装，第二段收口

### 这轮做了什么

- `src/repair/repair.mbt`：五类自动修复全部实装。每修一处都重新解析再找下一处，避免位置偏移算错。
  - 剥壳/提取：`parse_json_document` 认出片段后，用 `scan_value_end` 切出 JSON 本体
  - 统一引号：单引号 `'`、中文引号 `“ ”` → `"`，只在原样解析不通时尝试，改完重新解析验证
  - 数字字符串转数字：契约要 `number`、值是 `"12"` 才转；`"12px"` 这种不动
  - 补默认值：契约有 `default` 且字段缺失时插进去，按字段类型渲染（string 加引号，number/bool 裸写）
  - `leftover` = 修完再跑一遍 check 剩下的诊断
- `src/suite/suite.mbt`：`run_suite` 算通过率 + 失败清单（每个失败样本带 `minimal`）；`minimize` 是逐行删的 delta debugging。
- `cmd/cli/main.mbt`：demo 增加「自动修复」与「批量回归」两段输出；单次检查时也会顺带打印修复建议。
- `src/check/boundary_test.mbt`：11 个边界用例（BOM、CRLF、转义反斜杠、emoji 代理对、深层嵌套、值里含 ```、```markdown 围栏、1000 项数组、空对象、未闭合字符串、纯数字输出）。

### 一处设计判断（重要）

`minimize` 的"还值得留着"判据不是"还失败就行"，而是**错误码集合与原样本一模一样**。
理由：只要求"还失败"的话，删到空串也是失败、删成语法错误也是失败，最小复现会退化成
一段和原问题无关的垃圾。加上错误码集合约束后，最小复现说的还是同一件事（比如始终是 C006）。

### 真实输出

```
moon check --deny-warn --target js   → 0 error 0 warning
moon test --target js                → Total tests: 108, passed: 108, failed: 0.
```

CLI demo（`node tools/promptkit.mjs`）后半段：

```
── 自动修复
  ✓ 剥掉代码围栏/前后说明文字，只留 JSON 片段
  修完合规：{"title":"月报","views":12,"tags":["内部"],"kind":"news","summary":"…"}

── 自动修复
  ✓ 字段 "views" 的数字字符串转成数字
  修完合规：{"title":"月报","views":12,"tags":[],"kind":"news","summary":"…"}

── 批量回归：2/3 通过
  ✗ missing.json（1 个问题）
    最小复现：{"views":12,"tags":[],"kind":"news","summary":"…"}
```

### 没做的事

- 没有接 `moon test --target all` 的 wasm/c 后端（本机没有 C 编译器，CI 上有）。
- 没有做 DESIGN 里明确排除的语义判定、条件分支、循环、网络请求。
- `testdata/` 仍是空目录（边界样本改成内联在 `boundary_test.mbt`，比放在文件里更好跑）。

### 踩坑

- `guard` 在 MoonBit 里是关键字，不能当变量名（`let mut guard = 0` 直接 parse error）。改成 `rounds`。
- `@check.parse_json_document` 的 `ParsedDoc` 只有节点位置、没有结束位置，修复切片段得自己写
  `scan_value_end` 扫括号配对（认字符串与转义）。

### 下一步（第三段：展示）

WASM 网页 demo / 更完整的示例集 / SUBMISSION 材料收尾。等确认再动。
---

## 第三段 第 1 轮（2026-12-10 晚）：自检 + 浏览器 demo

### 自检发现并修掉的两个真问题

1. **深嵌套直接爆栈**。手工喂 5000 层 `[[[…]]]` 时，`cli.js` 抛
   `RangeError: Maximum call stack size exceeded` —— 递归下降解析器没有深度上限，
   畸形输出能把体检工具本身弄崩。修法：`Parser` 加 `depth` 计数，`max_json_depth() = 200`，
   超过就报 `C001 JSON 嵌套层数超过 200 层，疑似异常输出`。补了两个用例（100 层正常、10000 层报错不崩）。
2. **错误信息把整行原文回显**。契约里塞一行 2 MB 的 JSON 时，`P001 未知指令 "…"`
   会把整行 2 MB 全打出来，终端直接刷爆。修法：`@diag.clip(text, limit)` 裁剪到 24 字符
   并标注「共 N 字符，已截断」，用在 P001 / P004 / P006 / P011 四处。补了两个用例。

### 自检通过的部分

```
moon check --deny-warn --target js   → 0 error 0 warning
moon check --deny-warn               → 0 error 0 warning（wasm 目标）
moon test --target js                → 112 passed / 0 failed
moon test --target wasm              → 112 passed / 0 failed
moon test --target wasm-gc           → 112 passed / 0 failed
moon test --target all               → 本机缺 C 编译器（no system C compiler found），CI 上有
git status                           → 干净
```

性能：1.9 MB 的单对象输出（6 万个元素）整轮体检 0.59 秒（含 node 启动）。
残留的 `abort(` 全部在测试文件里（断言用），没有生产代码残留。

### 这轮新增：浏览器 demo

- `web/index.html`：两块 textarea + 「体检 / 先试自动修复 / 换一组坏样本」+ 报告区。
- `web/app.mjs`：给编译产物塞一个假的 `process`（`argv` 里不带参数 → 它读 `PK_CONTRACT` / `PK_OUTPUT`），
  每次运行重新注入 `<script>`，把 `console.log` 收上来贴到 DOM。
- `tools/serve.mjs`：二十几行静态服务器，只读仓库内文件，`../` 直接 403。

关键事实（是这招能成立的原因）：`moon build --target js` 的产物里
`require(` / `Buffer` / `module.exports` / `import` / `export` 出现次数 **全是 0**，
所有 Node 依赖都包在 `typeof process !== "undefined"` 判断后面。

### 一个坑：`@env.exit` 在 JS 后端是「先记退出码再 panic」

`exit` 的实现是 `exit__internal(code); $panic();`，所以脚本跑完必定抛一个空错误。
`web/app.mjs` 里必须把这个空错误当正常收尾：只有「一行输出都没有」时才算真失败。

### 真实输出（HTTP + 沙箱里跑同一份产物）

```
index.html 200 3453 字节
app.mjs    200 text/javascript; charset=utf-8
cli.js     200 337540 字节

--- 合规 | exit=0 | panic="" ---        ── 本次检查  PASS  8/8 条规则通过
--- 坏样本 | exit=1 | panic="" ---      ── 本次检查  FAIL  6/8 条规则通过
                                        warning[C002] 3:1 …（R1）
                                        error[C004] 3:10 字段 "title" 期望 string，实际是 number（R3）
--- 契约坏 | exit=2 | panic="" ---      契约解析失败：error[P004] 2:9 … / error[P010] 1:1 …
```

### 没做到的事（诚实记一笔）

本机没有可控浏览器宿主（内置浏览器面板不可用、侧栏不接受 127.0.0.1），
所以页面**没有做点按截图验证**，只做了三件事：HTTP 取页面与产物、`node --check` 两个 JS 文件、
在 vm 沙箱里按页面的方式（假 process + 捕获 console.log）真跑一遍并核对退出码与文案。
要人工确认就 `node tools/serve.mjs` 然后开浏览器点一下。

### 下一步

浏览器 demo 已可用；剩下展示层收尾：截图/动图进 README、SUBMISSION 补 demo 说明。等确认。
---

## 第三段 第 2 轮（2026-12-10 深夜）：截图、演示流程、两处演示层修补

### 做了什么

1. **真截图**：本机没有可控浏览器（内置面板 quarantined、侧栏不接受 127.0.0.1），
   改用 Edge 无头模式 `--headless=new --screenshot` 出图（沙箱默认权限下 Edge 启动即崩，
   要 `danger-full-access` 才行：crashpad `OpenProcess: 拒绝访问`）。
   产出 `docs/demo-check.png`（1280×900，体检报告）与 `docs/demo-repair.png`（1280×700，修复后复检）。
2. **深链接**：`?case=messy|repair&run=1[&fix=1]`，页面自己跑完并渲染，方便截图/分享。
3. **README**：第 3 节示例输出补上修复段（BEGIN/END 块）、第 4 节插入两张截图与深链接说明。
4. **SUBMISSION**：新增「现场演示怎么走（30 秒版）」五步，含两张图与「删掉界面库照样能用」的收尾。

### 截图当场抓出的两个真问题

1. **第二次跑同一个产物就崩**：`Uncaught SyntaxError: Identifier '$PanicError' has already been declared`。
   原因是页面用「反复注入 `<script src>`」重启编译产物 —— 顶层 `class` 声明在同一页面不能重复声明。
   修法：把产物源码 `fetch` 成字符串，每次 `new Function(src)()` 开新函数作用域执行。
   这条只有在**连点两次**时才会暴露，纯 node 测试测不到，是截图的副产品。
2. **「先试自动修复」拿不到用户输入的修复结果**：CLI 的单次检查模式原来只打印报告，
   修复段只在 demo 模式打印内置样本。修法：单次检查模式也调 `print_repair`，
   并把修完的文本用 `（BEGIN）` / `（END）` 包成独立块（里面有换行，塞一行既难读也没法被稳定解析），
   `web/app.mjs` 的 `extractRepaired()` 按这两个标记取文本。

### 真实输出

单次检查模式（`PK_CONTRACT` / `PK_OUTPUT` 喂 examples/samples/messy.json）：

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
{ … "views": 128, "kind": "video", "summary": "短" … }
  （END）
```

截图里看到的页面结论：`FAIL 4/8`、`有 Error（退出码 1）`；修复后 `PASS 8/8`、`合规（退出码 0）`。

### 没做的事

- 没做动图（GIF）：两张静图已经能说清「报错 → 修好」两态，录屏收益不大。
- 页面没有做移动端适配之外的额外打磨（窄屏会单列，已能用）。

### 下一步

第三段（展示）到此可以收；剩下的是把「20 条真实样本的通过率报告」补上（SUBMISSION 验收项里那条），
这属于新一轮工作量，等确认再开。
---

## 第四段 第 1 轮（2026-12-10）：20 条真实形态样本 + 通过率报告

### 做了什么

1. **场景**：电商评论摘要 → 结构化 JSON。新契约 `examples/contract/review.pcontract`
   （8 个字段，R1–R7 全在用；R8 没开快照）。顶层 `banned 绝对,第一,100%`。
2. **20 个样本**：`examples/regression/*.txt`，一个文件一段「模型原文」，覆盖围栏、
   前后说明文字、两倍行距、小数评分、评分 0、空数组、纯散文、类型错、枚举越界、
   摘要太短、命中禁用词、商品名前导空格。人工构造的固定样本，不联网、不调用模型。
3. **CLI 批量模式**（新）：`PK_SUITE` 环境变量收一份 `[{"id","text"}]` JSON，
   `cmd/cli/main.mbt` 新增 `samples_from_json` / `print_suite` / `percent_text`，
   逐样本打 ✓/✗、末尾通过率与失败清单（含最小复现）。
   `tools/promptkit.mjs` 新增 `--suite <样本目录> <契约>`：读目录、按文件名排序、拼 JSON 给 CLI。
4. **报告**：`docs/regression-report.md`（场景、样本形态、完整输出、7 个失败各破哪条规则、
   自动修复能救回多少、最小复现示例、复现命令）。

### 真实输出

```
── 批量回归：20 个样本
  ✓ 01_airpods_ok.txt  8/8
  …
  ✓ 12_whitespace_heavy.txt  8/8
  ✓ 13_all_fields.txt  8/8
  ✗ 14_missing_summary.txt  7/8
  ✗ 15_rating_is_string.txt  7/8
  ✗ 16_category_unknown.txt  7/8
  ✗ 17_summary_too_short.txt  7/8
  ✗ 18_banned_word.txt  7/8
  ✗ 19_pattern_violation.txt  7/8
  ✗ 20_prose_only.txt  0/1

通过率：13/20 = 65.0%
```

单样本模式逐个跑一遍的统计：合规 13/20，自动修复能再救回 1 个（`"4.5"` → `4.5`），
剩 6 个必须人改。`10_fenced_ok` 与 `11_trailing_text` 是「只报 warning、`ok` 仍为 true」，所以算过。

### 这批样本当场抓出来的两个 bug

1. **顶层 `banned` 不切逗号**。`parse_global_banned` 原来把整行当成一个词，
   `banned 绝对,第一,100%` 于是变成"绝对,第一,100%"这一个怪词，什么都匹配不上 ——
   R7 对这份契约完全失效（`18_banned_word` 一开始 8/8 通过）。改成和字段级一致：逗号切分 + trim + 丢空段。
2. **最小复现收敛过头**。判据原来比"错误码去重集合"，删掉 `"product"` 会多报一条 C003，
   集合仍是 `{C003}`，于是继续删，最后剩 `{"pros":[],"cons":[]}` —— 报的确实是 C003，
   但已经跟"少写 summary"无关。改成比**多重集**（保留重复个数）：删字段立刻改变签名，收敛停在骨架。

同时补了 7 个测试：`src/contract/parse_banned_test.mbt`（6 个：逗号切分、单词、多行累加、
空格与空段、P014 两个反例）、`src/suite/suite_test.mbt` 里"漏字段时不会把别的字段一起删光"。

### 测试

```
moon test --target js  → Total tests: 119, passed: 119, failed: 0.
moon check --deny-warn --target js → 干净
```

### 踩坑

- 禁用词 `第一` 与日常中文（"第一次用"）冲突：三个本该通过的样本被它判死。
  这不是库的 bug，是**契约写得宽**的问题；样本改成"装机先烤了""建图一次就记住""开箱只冲了热水"，
  同时把这件事写进报告（禁用词表的粒度是需要人决定的）。
- PowerShell 里循环跑 20 次 CLI 取退出码，`$LASTEXITCODE` 要在 `node` 之后立刻读，不能先拼字符串。

### 下一步

第一版功能与展示都齐了。剩下是可选打磨：给 `--suite` 加 `--json` 输出（CI 消费）、
把 20 样本接进 `moon test`（需要 fs，得走壳），以及 PR/issue 演示仓库协作流程。
## 第五段 · 体积/速度对比与「不装编译器也能跑」（2026-12-10）

补的是 `PROJECT.md:100`（附 `npx` 用法）与 `PROJECT.md:102`（体积与速度对比）两条细项。

### 做了什么

- 新增 `cmd/perf`（可执行包，只打印 `key=value`，不碰文件、不做判定）：
  计时放在 MoonBit 程序内部（`@bench.monotonic_clock_start/end`），排除宿主启动开销。
  负载一 = 契约编译 301 次取平均；负载二 = 20 样本批量回归（含 7 条失败样本的最小收敛）连跑 200 轮取平均。
- 实测（各起 5 个进程取中位）：契约编译 JS 53 µs / WASM 45 µs；批量回归 JS 1.861 ms / WASM 2.471 ms；
  产物 `cli.js` 340,367 B / `cli.wasm` 120,353 B。两个后端 checksum 都是 6413，证明做的是同一份活。
  结果与读法写进 `docs/bench.md`，README 加第 7 节。
- 新增 `package.json` + `dist/cli.js`（release 构建产物提交进仓库）+ `tools/sync-dist.mjs`：
  `npm pack` 出来的包 73.7 kB / 32 文件，**解压后无 `_build`、无 `moon` 也能跑出完整报告**（已实测）。
- `tools/promptkit.mjs` 的产物查找顺序改为 `dist/cli.js` → `_build/js/release` → `_build/js/debug`。
- CI 增加两步：`moon build --target js --release` + `node tools/sync-dist.mjs --check`
  （`continue-on-error`，因为不同工具链版本可能产生不同字节，误报不该把 CI 拦红）。
- `SUBMISSION.md` 验收表补三行（体积与速度、不装工具链也能验、持续集成），测试数改成 119。

### 没做 / 不确定

- `npx github:yibo03884-collab/promptkit --demo` **没在本机验证**（github.com:443 不稳定，`npx` 卡在联网解析）。
  已验证的是等价路径「`npm pack` → 解压 → 直接跑 bin」，包内自带 `dist/cli.js`。README 里已如实标注。
- `dist/cli.js` 提交进仓库意味着「代码改了但忘了刷」会有一致性风险，靠 `sync-dist.mjs --check` 兜。

### 踩坑

- `@bench.monotonic_clock_end` 在这个工具链上返回**微秒**而不是秒：标定方法是 `PK_ITER=300` 时
  raw 合计 555,538、整进程墙钟 641 ms（减去 node 启动即吻合）；若按秒解释，编译一份 8 字段契约要 42 分钟。
- 包名叫 `cmd/bench` 会和 `moonbitlang/core/bench` 的隐式别名 `@bench` 撞车（`Blackbox tests implicitly
  import … as @bench`），改目录名 `cmd/perf` 解决。
- `@string.parse_int` 是 raise 函数，不能在普通 `fn` 里直接 `match`，要 `try { … } catch { … }`。
- `npm` 默认缓存 `D:\tools\.npm-cache` 在沙箱外，`npm pack` 报 `EPERM`；用 `npm_config_cache` 指到
  `D:\workspace\default-workspace\downloads\npm-cache` 才行。
## 第六段 · 独立方法复核（2026-12-10）

用户要求「别信自己的结论，换不同方法再验」。这段不算新功能，只做交叉验证，方法互不重叠。

### 用了哪几种方法，各自结论

| 方法 | 做法 | 结果 |
|---|---|---|
| 远端真实性 | 拉 GitHub 的 `main` commit 与 tree，跟本地 `HEAD^{tree}` 逐 blob 比 sha | tree 都是 `27e215b295974d76a76f78f00d2cdd1c26c41be4`，92 个 blob sha 全一致 |
| 干净检出重建 | `git archive HEAD` 导出 92 个文件到空目录（无 `_build`、无未跟踪文件），从零构建 | `moon build` Finished，`moon test --target js` 119/119 |
| 双后端对拍 | 同一批 20 样本分别用 `cli.js` 与 `cli.wasm` 跑完整批量回归，比 stdout | 两次输出 2462 字符，sha256 都是 `CFA0CC2E…477A3`，逐字节相同 |
| 独立实现交叉验证 | 用 Python 标准库另写一份规则判定（自己解析 `.pcontract`、自己抠 JSON），跑同样 20 个样本 | 20/20 逐条结论一致（PASS 13 / FAIL 7，且失败规则归属也一致） |
| 变异测试 | 对干净副本做 5 处语义变异，看测试会不会红 | 全部被杀：minlen 失效挂 5 个、`C004` 改名挂 5 个、通过率分子 +1 挂 2 个、`P009` 改名挂 1 个、maxlen 失效挂 1 个；还原后 119/119 |
| 黑盒契约测试 | 只通过 `cli.js` + 环境变量驱动，不 import 库，断言错误码/退出码/修复块 | 63 条断言全过（首轮 4 条失败是我夹具写错：`summary` 只有 1 字符却期望只报 R2，库报 C006 是对的） |
| 随机化不变式 | 随机破坏样本 200 例，检查退出码集合、`exit 0 ⟺ 无 error`、修复块可解析 | I1/I2/I3 各 0 违反。I3 首版写强了（修复是尽力而为，允许留问题），改判据后 0 |
| 文档一致性 | 报告里列的失败样本 vs 实跑；dist 是否引用宿主 API；`serve.mjs` 目录穿越；`npm pack` 体积 | 7 个失败样本全对上；dist 里 `require(` 0 次、`ArrayBuffer` 里的 "Buffer" 不算 Node Buffer；四种穿越写法全 403；包 74,840 B / 32 文件 |

### 这轮真改了一处代码

`web/app.mjs` 原来把产物路径写死成 `_build/js/debug/…/cli.js`，只跑了 `--release` 或只用仓库自带
`dist/cli.js` 的人打开页面会看到「找不到编译产物」。改成按 `dist/cli.js` → `release` → `debug`
顺序找第一个能取的，并把打开页面时的探测也换成同一套候选。

验证方式：从 `git archive` 出来的干净目录（没有 `_build`、只有 `dist`）起 `tools/serve.mjs`，
用 Edge 无头截 `?case=messy&run=1` —— 报告正常渲染，`FAIL 4/8`，退出码 1。截图见了才算数。

### 没做的

- Linux/macOS 本地跑不了，跨平台只有 GitHub Actions 那两行绿（ubuntu + windows）能作证。
- `npx github:` 仍未验证（`github.com:443` 在这台机器上不稳）。

### 教训

- 先入为主地把「不变式」写得比设计还强，会把自己的实现判成错（I3 那 34 条「违反」全是这个）。
  复核时先确认「期望」本身对不对，再怀疑代码。
- 黑盒脚本首轮 4 条失败同样是夹具问题：断言「只报一条错误」却给了会触发两条错误的输入。
## 第七段 · 初审驳回与合规修复（2026-12-14）

**驳回理由（原文）**：分发的 `dist/cli.js` 未附所含 MoonBit 标准库的适用 NOTICE 声明。
`package.json` 明确把该产物纳入发布，产物内含 `core/internal/strconv` 的 Eisel-Lemire 数值转换实现；
提交中没有上游归属声明，未满足 Apache-2.0 第 4(d) 条。
（邮件还写明：可在赛事群公布的报名截止时间前修改报名表并提交最新信息，会重新审核。）

### 根因

`dist/cli.js` 是 `moon build --target js --release` 的**完整**输出，把标准库 `moonbitlang/core`
（Apache-2.0，`1.0.0-rc2+ca74ebe6d`，随 `moon 0.1.20261207`）也编了进去；
标准库里 `internal/strconv/strconv_eisel_lemire*.mbt` 等文件移植自 Go / musl / fdlibm / FreeBSD / V8，
它们的归属声明只在上游 `NOTICE` 里。此前仓库只有自己的 `LICENSE`，没有把上游 NOTICE 带进分发物。

### 改了什么

- 新增 `NOTICE`（根）：本项目声明 + 上游 `moonbitlang/core` NOTICE 全文（逐字，182 行）
- 新增 `third_party/moonbit-core/NOTICE`、`LICENSE`（上游逐字副本）、`README.md`（版本/来源/移植清单/复核方法）
- `package.json` `files` 增加 `NOTICE`、`third_party/moonbit-core/`
- `tools/sync-dist.mjs`：给 `dist/cli.js` 前置一段 banner 注释（指向上述 NOTICE），`--check` 比对含 banner 的产物
- `LICENSE` 附录占位符 `[yyyy] [name of copyright owner]` 填成 `Copyright 2026 promptkit contributors`
- `README.md` License 段、`SUBMISSION.md` 验收表补充说明；npm 包体积由 74 kB/32 文件变为约 80 kB/36 文件

### 验证

- `node tools/promptkit.mjs --suite ...` 仍 13/20；`node --check dist/cli.js` 通过
- `npm pack` 36 文件，tar 内含 `package/NOTICE`、`package/LICENSE`、`package/third_party/moonbit-core/{NOTICE,LICENSE,README.md}`、`package/dist/cli.js`
- `moon check --deny-warn --target js` Finished 0 error；`moon test --target js` 119/119
- 远端 main `a0fa2bd`（本地 `8fce50c`），tree `e2e63f9…` 与本地一致；GitHub Actions `a0fa2bd` 双平台 success
- 下一步（要用户做）：在赛事群公布的截止时间前到飞书报名表点「修改」→ 重新提交；可回复那封初审邮件说明已补 NOTICE

### 教训

- `dist/cli.js` 不是「我的代码的编译产物」，而是「整个 MoonBit 标准库 + 我的代码」的编译产物；
  只要分发编译产物，上游 NOTICE 就必须跟着走（Apache-2.0 §4(d)），哪怕自己仓库是 Apache-2.0。
## 第八段 · 0.2.0 本地验收

- 在 GitHub 版本 3d56637 基础上开发，原 DSH 版本 b101294 与其文件树相同。
- 修复转义、数值边界、重复键及全局禁用词漏检。新增嵌套路径、成对比较、JSON 报告、Wasm 页面和独立离线演示。
- 正则切换为 Thompson NFA。六种目标与配置组合各通过 134 项测试，另有 8 项 Node 集成测试和独立模块示例。对照实验记录在 docs/validation.md。
- 本地尚未运行 Native。线上验收、复审、实际外部用户试用均需另外的凭据。之后优先跟进实际反馈和跨平台 CI。

## 第九段 · 0.2.1 独立复查

验证了会把通过样本改坏的冲突默认值，以及散落在正文与围栏里的多份 JSON。加入修复保护、结构缩减、严格比较、汇总导出、网页筛选和撤销。三个目标的调试和发布模式各通过 142 项测试。Node 集成测试 12 项全部通过。独立模块和 Edge 页面均做了本地复查。

0.2.0 代码保留在 8f3564e。外部试用、远端 CI 与赛事进度要单独核实，不计入本地测试结果。下一步优先验证其他机器上的全新安装，按实际试用反馈修正使用流程。

## 第十段 · GitHub 双平台验证与离线交付

已将 0.2.1 上传至 feature/acceptance 并保留 main。首次 CI 在 [Windows 与 Linux](https://github.com/yibo03884-collab/promptkit/actions/runs/51065073613) 跑通四种目标的全部调试与发布测试，包括本机缺少编译器的 Native。复查发现 Linux 的 JS 常量表有 11 字节格式差异，现已固定指数格式，并将构建差异改为强制检查。

仓库和 npm 打包清单内都包含可双击的 dist/promptkit.html。更新页面或引擎后运行 npm run sync-dist，再运行 npm run check-dist。后续仍需实际用户试用和赛事方反馈。

## 第十一段 · 0.2.2 批量输入

命令行、网页与离线版现在都可以按 JSONL 的 id 配对。两组示例中第二组顺序相反，目录和 JSONL 的完整对比报告一致。新增 1,000 组人工样本，验证通过率相同时仍能发现新增失败。详见[验证记录](docs/validation.md)。

本机 JS、Wasm、Wasm-GC 调试版和发布版各通过 142 项测试，16 项 Node 集成测试、独立模块接入及发布文件一致性检查通过。离线网页用模拟 DOM 和内嵌的真实 WebAssembly 复查了导入、筛选、查看原文和重复编号报错。Edge 启动权限审核超时，尚未在真实浏览器复查这个版本。原 0.2.1 的双平台 CI 结果不计入本版。下一步核实本版远端检查，继续收集使用反馈。

## 第十二段 · 0.2.3 订单检查

首屏提供可粘贴的订单表格，金额格式修复前展示候选值，确认后复查整批，可撤销。重复订单号、负值和缺失内容需要用户核对。原版本对比和单条检查保留在顶部，旧版 JSONL 也已在真实浏览器补测。

Windows 本机三种编译目标的调试版和发布版各通过 142 项，Node 集成测试通过 19 项，独立模块接入通过。对照数据的 500 条正例和 500 条负例与 Ajv 判定一致，100 条围栏样本全部还原。Edge 验证本地服务器与离线页面，覆盖窄屏、筛选、纠错、撤销和复制降级处理。尚无外部用户试用结论。下一步核实 GitHub 双平台检查并根据使用反馈调整。

## 第十三段 · 0.2.4 原单核对

0.2.3 的[双平台检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51076175578)已通过。本版在首屏和命令行加入两表核对，按订单号找出金额差异、漏单和多单。允许逐笔确认更正、重新检查和撤销上一步。只用用户提供的原单作参照，不猜测真实金额。六个库接口不变。

本机 JS、Wasm、Wasm-GC 的调试与发布测试各通过 142 项，24 项集成测试、独立模块导入、构建一致性和公开语料对照通过。Edge 已测试新旧四个页面，含更正、复制、撤销、输入报错定位和 375 像素宽度。下一步核对远程 CI，继续收集真实使用反馈，赛事结果尚未核实。

## 第十四段 · 0.2.4 上线与真实模型回放

[开发分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51080034933)通过后，main 从 3d56637 快进至 2adde0e，原提交历史保留。[主分支复查](https://github.com/yibo03884-collab/promptkit/actions/runs/51084076505)的 Linux 和 Windows 均已通过。

另在开发分支补充 20 条模拟评论、两种提示词及 40 条真实模型回复，使用现有评论契约做独立对比。详情见[实验记录](examples/review-run/README.md)。本机重新生成的结果与首轮逐字节一致。断网打开交互报告，逐个切换 20 组样本并检查原文，通过。原 20 条人工样本继续用来做边界回归。实验服务于验证，不在产品中加入模型依赖，未收集客户数据。实际外部用户反馈和赛事状态仍需单独确认。

## 第十五段 · 0.2.5 参考字段核对

在[上一轮复查](https://github.com/yibo03884-collab/promptkit/actions/runs/51085651683)通过的基础上，加入独立的 MoonBit 字段核对函数。命令行与网页可以按样本提供逐条参考答案，交互报告支持切换。按原文逐条验证 20 个评分，重放原有 40 条模型回复，新增失败数从 3 变为 4，第 09 条在复查时被标出。覆盖高精度小数、空值、错误输入、修复候选复查和隐私汇总。核对依赖用户提供准确参考，未对未标注的字段作语义判断。

本机三种编译目标调试版及发布版各通过 148 项，集成测试 28 项和外部 MoonBit 模块接入通过。Edge 实际复查单条、批量、导入、导出、交互报告全部样本和原有入口。接下来核实远端检查，后续再评估带参考的样本缩减。当前只在无参考模式提供缩减结果。

## 第十六段 · 0.2.6 带参考值的失败样本精简

[0.2.5 双平台复查](https://github.com/yibo03884-collab/promptkit/actions/runs/51099491069)通过。新版支持分别查看参考字段摘录和保留全部诊断的精简样本。第 09 条在 124 个字符中保留 12 个字符即可复现评分差异。完整契约要求保留其余字段，工具在这一条上不会给出破坏原有检查的精简样本。

本机三种编译目标调试版与发布版各通过 154 项，集成测试 30 项、外部模块导入和既有基准通过。Edge 实测网页和交互报告，覆盖 20 组数据、两种检查模式与 375 像素宽度。精简保留原始值，分享时仍需注意隐私。下一步核对远端检查，验收材料与公开首页可按最终选定的版本统一。

## 第十七段 · 0.2.7 评分试改演示

[0.2.6 双平台复查](https://github.com/yibo03884-collab/promptkit/actions/runs/51101535794)通过。工作台现可在本地直接打开评分演示。在副本上把详细提示词的第 09 条改回 3.5 分后，重新比较 40 条回复，新增失败从 4 条降为 3 条。原始数据与统计保持不变。试改仅适用于这个固定案例。

已对照 PROJECT.md 复核构建、独立模块、浏览器演示、CLI 和实测数据。评论输入是模拟的，回复是已有的 40 条模型输出。本机三种目标调试和发布模式各通过 154 项测试，集成测试 33 项通过。重新生成含新版引擎的两个离线页面并复核内容。Edge 在断网和本地服务器方式下试改、撤销、返回工作台，验证手机宽度和未保存的输入。下一步复核远端与压缩包。未代交最终验收。

## 第十八段 · 0.2.8 多项缺失和批量输入检查

[0.2.7 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51105121376)通过。随后复现了网页和 CLI 的漏报。原版缺一项、新版再缺一项时，两条 C016 的位置相同，旧版合并诊断后只剩一条。现保留每个字段的问题，严格模式拦截新增缺失，网页标注「本次新增」。批量输入拒绝顶层重复键、无效 UTF-8 与不完整的 Unicode 字符，保留原始模型文本交给检查器。

修复前 4 项新增集成测试均失败。修复后本机三种目标调试与发布模式各通过 155 项，39 项集成测试通过，包括 256 种字段变化、独立文件复现、无效输入和汇总隐私。已对照 PROJECT.md 复核构建、库接入、CLI、浏览器和实测数据。Edge 断网导入模拟订单，验证两种模式、错误标注和导入错误。原 40 条模型回复保持不变。下一步核对远端检查及演示包，尚未提交最终验收。

## 第十九段 · 0.2.9 按订单号计算金额差异

[0.2.8 开发分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51109085724)通过。新增 MoonBit 库函数 reconcile_orders，按编号匹配并用整分计算总额、多写、少写、净差和单笔差值。网页和命令行共用实现，新增一组模拟订单。两表合计都是 152.20 元，仍能定位两笔对调的金额。仅统计模式继续隐藏金额和编号。

对照 PROJECT.md 复查三种目标的调试版与发布版，各通过 161 项测试。42 项集成测试、外部 MoonBit 客户端、原有基准和 40 条保存回复的复查均通过。Edge 断网测试覆盖逐笔修改、撤销、保留个人输入和窄屏显示。已知限制是每张表最多 500 笔，不支持负数退款，核对结果依赖原单质量。下一步复核远端检查和交付包。未提交赛事材料。

## 第二十段 · 0.2.10 批量更正与撤销

[0.2.9 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51210326208)通过。工作台增加逐项勾选、全选、整表复查和多次撤销。候选金额只来自原单，不增加或删除订单。用户手动编辑后清空记录。新增[页面示例](docs/batch-correction.png)和[验证记录](docs/validation.md)。

已核对 PROJECT.md 的构建、实测、离线演示和命令行交付项。本机三种目标的调试与发布模式各通过 161 项，集成测试 45 项，外部客户端和原有基准通过。断网浏览器复查含 320 像素宽度。500 笔测试验证一批更正和一次撤销。撤销记录仅在本次页面会话内可用。下一步复核 GitHub 与压缩包，未提交赛事材料。

## 第二十一段 · 0.2.11 保存订单核对报告

[0.2.10 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51211339418)通过。工作台新增报告预览和本地 HTML 下载，默认只保存笔数。用户主动选明细后可查看原单、初次核对和当前金额。撤销后重算。手动修改表格后下一次检查重新建立起点。示例使用模拟订单，用户表格没有随项目发布。

已对照 PROJECT.md 核对构建、库接入、演示、命令行和已有实测数据。本机三种目标的调试和发布模式各通过 161 项，49 项集成测试通过。浏览器断网下载并重新打开报告，验证默认统计、明细选择、撤销与 320 像素视口。导出的明细需要妥善保管。下一步核对远端和压缩包。没有提交赛事材料。

## 第二十二段 · 0.2.12 批量试修并复查

[0.2.11 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51217726670)通过。「版本对比」可在副本上试修新版输出，按原契约和可选参考答案复查。只替换通过的建议，严格模式仍会拦截新增错误。可返回原结果、导出含原始统计的试修报告，或单独下载含原文的 JSONL 副本。示例与边界见[验证记录](docs/validation.md)。

本机三种目标的调试和发布模式各通过 161 项，集成测试 53 项，外部客户端与基准通过。断网浏览器验证下载、恢复、输入变更后失效及 320 像素布局。已按 PROJECT.md 复查构建、演示、CLI 与实测记录。已有 20 条模拟评论对应 40 条真实模型输出，本轮未重新生成。下一步核对 GitHub 和压缩包，未提交赛事材料。

## 第二十三段 · 0.2.13 数字试修精度保护

[0.2.12 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51223353435)通过。旧版会把 "89.900000000000001" 去掉引号，后续读成双精度时末位丢失。MoonBit 检查和修复现在共用十进制往返核对，跳过可能舍入的字符串和 number 默认值。「版本对比」中可点「试试长小数」。已有数值范围判断仍用双精度，详见[验证记录](docs/validation.md)。

本机三种目标的调试和发布模式各通过 165 项，集成测试 56 项。3,000 个十进制样本与独立核对结果一致。外部客户端、原有基准、断网试修、下载及手机宽度通过。按 PROJECT.md 复查构建、命令行、演示与原有 20 条模拟评论对应的 40 条模型回复。下一步核对远端和压缩包。未提交赛事材料。

## 第二十四段 · 0.2.14 按原因逐条核对

[0.2.13 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51232184813)通过。现在可在「版本对比」按原因逐条核对失败项、筛选下载，试修后清单随副本变化。默认示例新增「核对实测回复」，直接加载原有 20 条模拟评论对应的 40 条模型回复，先展示第 09 条的评分差异。没有重新生成回复。见[验证记录](docs/validation.md)。

本机三种目标调试与发布模式各通过 165 项，集成测试 59 项，外部客户端和基准通过。断网浏览器实测原因筛选、翻页、原文下载、恢复、320 像素宽度及空清单。按 PROJECT.md 检查构建、CLI、演示和已有实测数据。筛选下载包含当前输出原文，需要妥善保管。下一步复查远端及压缩包，未提交赛事材料。

## 第二十五段 · 0.2.15 逐条修改后复查

[0.2.14 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51235042054)通过。可直接修改待核对的失败回复。仅当复查通过时更新副本，保留原结果并允许连续撤销。演示复用原有 40 条模型回复，示例 09 试改评分后副本从 9 条通过增至 10 条。未重新调用模型。副本仅在本次对比中保留，切换或重新运行前需要下载保存。见[验证记录](docs/validation.md)。

本机三种目标调试与发布模式各通过 165 项，集成测试 62 项，独立客户端与基准通过。断网测试覆盖错误草稿、参考冲突、取消、混合试修、两次撤销、下载和 320 像素窄屏。已按 PROJECT.md 核对构建、CLI、离线演示与已有实测报告。下一步复核远端与压缩包，未提交赛事材料。

## 第二十六段 · 0.2.16 离线保存与恢复核对进度

[0.2.15 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51245707724)通过。版本对比与逐条核对可手动下载进度文件。重新打开时校验全部输入和已确认的修改，恢复筛选位置、原结果与副本及撤销顺序。文件含原文和参考答案，未通过的草稿不会保存。详见[验证记录](docs/validation.md)。

本机三种目标调试与发布模式各通过 165 项，集成测试 66 项，独立客户端与基准通过。断网关闭页面后复查恢复到样本 05，另验证错误文件不覆盖原结果、自动与手动混合撤销及 320 像素布局。按 PROJECT.md 复查构建、命令行、离线演示及原有 40 条模型回复。下一步核对 GitHub 与压缩包。没有提交赛事材料。

## 第二十七段 · 0.2.17 找回修改副本

[0.2.16 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51248938560)通过。工作台在当前页面内存中保留最近三份已修改的对比。重新运行、改动输入或切换模式后可找回，恢复时会重新核对并保留当前修改。刷新和关闭前仍应下载进度文件。详情见[验证记录](docs/validation.md)。

浏览器回归中复现切换窗口和宽度后报告预览偶发空白，改为在窗口显示后重新创建带沙箱限制的预览框。修复后连续 15 次切换窗口及 320 像素布局正常，完整断网浏览器流程通过。三种目标调试和发布模式各通过 165 项，集成测试 69 项，外部客户端和基准通过。按 PROJECT.md 核对构建、命令行、离线演示与原有 40 条回复。下一步复核 GitHub 与压缩包。未提交赛事材料。

### 0.2.17 · 适配 MoonBit RC3

[开发分支首次检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51281593647)发现 RC3 将全部字段均为私有的公开结构视作警告。将 Reference 声明为不透明类型，保留 parse 和 check 的对外签名。严格检查与测试标准不变。使用 moon 0.1.20261218 和 moonc 1.0.0-rc3+59b6157b9 重新构建，更新标准库声明。复测三种目标各两种构建模式均通过 165 项，集成测试 69 项、独立客户端、基准与断网浏览器流程通过，小屏报告预览连续 15 次正常。

## 第二十八段 · 0.2.18 修复字段路径误判

[0.2.17 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51282844777)通过。旧版把无效路径 /~~01 当作有效路径，甚至可能与实际键名匹配。新增三项 MoonBit 测试在修复前均失败。规则解析、参考答案和直接查找现共用按原文检查转义的函数，已有函数签名不变。详见[验证记录](docs/validation.md)。

本机 Wasm、Wasm GC、JS 调试和发布模式各通过 168 项，集成测试 71 项通过。独立校验 3,906 种路径，外部客户端与基准通过。按 PROJECT.md 复查构建、快速入门、命令行与原有 40 条模型回复，断网演示和 320 像素布局通过。下一步核对 GitHub 和压缩包。未提交赛事材料。

按文档实际操作时发现，网页只显示规则错误的行号和消息。现已补齐错误编号与列号，参考答案输入错误也显示定位。断网在 1200 和 320 像素宽度下逐一复核通过、缺少字段、规则错误以及改正后重试。完整集成测试增至 72 项，均通过。

## 第二十九段 · 0.2.19 快照定位与金额演示

[0.2.18 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51320290520)通过。复现长行差异始终报第 1 列、两段预览截断后相同，以及重复 snapshot 覆盖前一份基准的问题。三项新增用例先失败后通过。现在按 Unicode 码点给出首个差异，保留原始偏移。末尾换行一次扫描去除。单条检查可选中首处差异，内置模拟订单演示 89.99 改回 89.90 并复查。同步修正离线页旧版号，添加版本一致性检查。

按 PROJECT.md 复查快速入门、构建、命令行、40 条模型回复和断网演示。本机三种目标调试与发布模式各通过 173 项，75 项集成测试含 400 组独立定位对照，另通过外部客户端和基准验证。1200、375、320 像素宽度下验证选中错误数字和表情、复查与撤销。详见[验证记录](docs/validation.md)。下一步复查 GitHub 和压缩包，未提交赛事材料。

## 第三十段 · 0.2.20 快照保留 JSON 原文

[0.2.19 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51322579771)通过。复现原样粘贴含换行、反斜杠、引号的对象被误报，以及字面反斜杠加 n 被当成换行而误通过。修复前有三项新增测试失败。现在只在 JSON 字符串外处理契约的排版转义，多行命令参数直接按原文编译。原有单行命令参数及整份带引号的写法仍有测试覆盖。

按 PROJECT.md 核对构建、快速入门、原有 40 条模型回复和断网演示。三种目标调试与发布模式各通过 177 项，78 项集成测试包含 2,000 组快照对照。外部客户端与基准通过。中英文示例在 1200 与 320 像素宽度实测通过，另核对 42 个本地链接目标和许可文件。下一步验证独立源码包、演示包与 GitHub 检查。未提交赛事材料。

## 第三十一段 · 0.2.21 批量检查区分编码标记和正文

[0.2.20 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51341194645)通过。复现同一份带 UTF-8 BOM 的输出文件在网页通过、命令行误报 C009，以及规则或参考文件带 BOM 时被拒绝。新增三项 MoonBit 用例在修复前均失败。现在按输入类型在文档边界处理一次，正文中的 U+FEFF 保留并在快照诊断和网页差异中标明。未改动已有库接口。

按 PROJECT.md 复核构建、命令行、断网演示与 40 条模型回复。三种目标调试和发布模式各通过 180 项，集成测试 81 项。独立客户端和基准验证通过。1200 和 320 像素宽度实测独立文件、混合 JSONL、严格比较、隐藏字符、保存和恢复、重复文件头及更换文件后重试。详情见[验证记录](docs/validation.md)。下一步核对独立源码包和公开版。未提交赛事材料。

## 第三十二段 · 0.2.22 在试修前拦截多余字段

[0.2.21 主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51345486950)通过。复现提取第一个 JSON 时丢弃第二个金额，导致试修误通过。三项新增 MoonBit 测试在修复前失败。现在对候选两侧的可疑片段报告 C014，复查副本和失败样本导出保留冲突原文。工作台「版本对比 → 看看金额冲突」使用两笔模拟订单展示独立试修。未改动公开接口。

按 PROJECT.md 复核构建、命令行、离线演示和原有 40 条回复。三种目标在调试与发布模式各通过 184 项，集成测试通过 84 项，独立客户端和基准验证通过。在 1200 和 320 像素宽度检查试修、保存进度、恢复、拒绝错值、提交正确修改及撤销。下一步复核独立包和 GitHub 检查。未提交赛事材料。

## 第三十三段 · 0.2.22 独立 MoonBit 模块复现实测评分

[上一轮主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51347920821)通过。补充一条无需浏览器的快速入门。独立模块测试读取说明里的依赖声明、按编号核对第 09 条回复与参考答案，实际执行示例，再将临时副本的评分改为 3.5 重跑。原始数据、公开接口和发布产物保持不变。

按 PROJECT.md 复核构建、40 条回复的演示产物、命令行和基准。三种目标调试和发布模式各通过 184 项，集成测试通过 84 项。Wasm 和 JS 独立模块都能复现 C017，在评分改回后均通过。另用含中文和空格的空目录按文档操作，核对首页输出。下一步检查独立源码包和 GitHub 两个平台。未提交赛事材料。

## 第三十四段 · 0.2.23 订单号校验与相同通过率下的新增失败

[独立接入示例的主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51351056984)通过。复现数字规则把 12X 当作数字、跨行字符类拒绝正常文本和区间端点转义解析不一致。修复前新增 4 组测试均失败。现在字符类内外共用转义解析，区间端点必须是单个字符。两笔模拟订单按固定样本 ID 对比，原版与新版都通过一笔，仍能指出订单-01 新增失败。未改变公开接口。

按 PROJECT.md 核对构建、命令行、独立接入与原有 40 条回复。三种目标在调试和发布模式各通过 188 项，集成测试 87 项，新增 2,112 组正则对照。1200 和 320 像素宽度复核等通过率演示、错误输入、更正、撤销、切换和进度保存。下一步复查独立解压包和 GitHub 双平台结果。未提交赛事材料。

## 第三十五段 · 0.2.24 旧进度中的有效修改可单独恢复

[上一版主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51353768657)通过。用 0.2.22 的检查器和进度写入程序生成三笔模拟订单。0.2.23 识别出 45X 不符合数字要求，导致整份进度无法恢复。新版会先逐条验证，显示将跳过的编号，用户确认后恢复另外两笔。失效的修改不会写回新文件。严格恢复接口和文件格式不变。

按 PROJECT.md 核对构建、命令行、40 条模型回复、独立接入和基准。三种目标调试与发布模式各通过 188 项，集成测试通过 91 项。1200 和 320 像素宽度验证取消、按 Esc、保留当前副本、重新保存、重新打开、撤销顺序和定位失效。下一步复查打包文件与 GitHub 自动检查。未提交赛事材料。

## 第三十六段 · 0.2.24 双模型实测与离线复查

[上一版主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51360281136)通过。新增三类模拟任务共 300 条输入，两个尺寸的 Qwen2.5 Instruct 分别使用两版提示词，保留全部 1,200 条模型回复。共有 675 种不同原文。600 对中，详细版比简短版多答对 97 组，仍有 12 组新增失败，其中 7 组新版的格式检查通过。详见[数据和复现步骤](examples/paired-run/)。

未改核心库或公开接口。三种目标调试和发布模式各通过 188 项，集成测试通过 92 项。重算报告后按六个分组与命令行核对，复查既有 40 条评分实验、基准和独立接入示例。断网浏览器在 320 至 1340 像素五种宽度验证报告，覆盖筛选、翻页、空分组及原文对照。下一步检查 GitHub 双平台构建和独立解压包。未上传模型权重或提交赛事材料。

## 第三十七段 · 0.2.24 复查 MoonBit 库的发布包

[双模型实测主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/51371314486)通过。使用 moonc v1.0.0-rc3 复查。此前 moon package 会带上网页和实测数据，包说明只有标题。现在归档保留库、测试、评分示例、说明和许可证，共 51 个文件。新增归档检查，解压后在临时目录编译，验证评分示例，并将包说明中的两段代码放在独立模块中测试。修复格式化工具改写代码块标记后不能识别示例的问题。

本机三种目标调试和发布模式各通过 188 项，集成测试通过 92 项，复算 1,200 条模型回复。归档内 187 项测试及 1 项独立客户端测试通过，仓库中的额外一项是工具链探针。公开接口不变。此阶段只验证本地归档，尚未发布。下一步根据 Mooncakes 账号核对模块路径和版本，并在发布后从注册表安装复测。

## 第三十八段 · 0.2.24 已发布到 Mooncakes

[发布前检查](https://github.com/yibo03884-collab/promptkit/actions/runs/52079121099)通过。2026 年 12 月 27 日将 [yibo03884-collab/promptkit](https://mooncakes.io/docs/yibo03884-collab/promptkit) 的 0.2.24 版发布到公共注册表，替换本地示例此前的占位路径。已有本地接入需同步修改包导入路径。规则和公开函数签名不变。

在不使用本地工作区的空白项目执行 `moon add yibo03884-collab/promptkit@0.2.24`，注册表返回指定版本。下载的 51 份文件与上传归档逐一对比，内容一致。只复制 quickstart 的 main.mbt 和 moon.pkg，Wasm 和 JS 两个目标均复现 C017，并将差异缩至 `{"rating":3}`。三种目标调试与发布模式各 188 项通过，集成测试 92 项通过，1,200 条回复回放结果不变。下一步复查 GitHub 双平台构建。未提交赛事表格。

## 第三十九段 · 首页动图与离线互动演示

[上次主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/52098402130)通过。GitHub 首页用实际操作录制的动图展示两版通过率相同却错在不同位置的情况。下载 ZIP 后打开 demo.html 即可离线核对、修改副本、复查和撤销。金额场景是手写示例，评分与退货场景各选两组实测记录。页面内嵌完整工作台、配对报告和 MoonBit 引擎，用户输入不离开本机。未开启 Pages，未改动发布到 Mooncakes 的库。

三个目标调试和发布模式各通过 188 项，集成测试 94 项通过，发布包内的 187 项与外部调用示例通过。断网浏览器在 320 至 1280 像素的七种宽度复查三个案例、错误值、精度、撤销和切换，另从演示打开工作台和实测报告。下一步核对公开下载与 GitHub 自动检查。

## 第四十段 · 离线体检、错值线索与独立接入

[上次主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/52101200842)通过。新增 CLI 与工作台共用的[体检报告](docs/health.md)，默认仅统计，明细单独选择。MoonBit 只解释参考检查判定不符的字段，证据冲突或缺失时保留未知。实测原版可从报告进入逐条核对并试改副本。

在 200 条新模拟材料上保存了 400 条真实模型回复。改提示词后多通过 7 条，但 3 条从对变错，保留原版。H082 和 H094 的数值与另一项相同，H061 线索不足。解释规则参考过新样本，不据此宣称未知样本上的准确率。独立评分应用用本地源码和 Mooncakes 0.2.24 都复现 13 条隔离、3 条低分商品号错误。该应用由项目作者编写，未向外发送工单。

本地 Wasm、Wasm GC、JS 三种目标调试与发布模式各通过 200 项，Native 静态检查通过，集成测试通过 105 项。发布包内 187 项与独立接入测试通过。断网 Edge 复查了 320 至 1280 像素排版、统计和明细下载、切换复查、H082 修改后 185 → 186、清空原始材料。下一步核对两平台流水线和公开 ZIP。库与 Mooncakes 版本保持不变，未开通 Pages，未提交表格。

## 第四十一段 · 同行核对、单条粘贴与试用反馈

[上次主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/52142005886)通过。离线演示按行对齐两版回复，核对时显示原值和批注，配套更新工作台、报告和首页实际操作动图。新增数字、文本和 JSON 三种粘贴核对方式。数字沿用 MoonBit 精确比对，输入不会写回示例或附加到反馈链接。

[试用说明](docs/try.md)与 GitHub 表单区分只试示例、用自己的数据试过、在项目中实际运行。公开提交由体验者自行选择。当前没有可以核实的第三方接入记录，独立评分应用仍标为作者的接入验证。没有发出邀请，未启用 Pages，未更新 Mooncakes。

本地三种目标调试与发布各 200 项通过，集成测试 108 项通过。断网浏览器复验了 320 到 1280 像素下的三个案例、超长小数、含标记的文字、JSON 错值、清空、报告下载和副本复查。下一步核对 GitHub 双平台自动检查和公开下载。收到真实反馈后按公开许可处理。

## 第四十二段 · 在一张表里对比新旧回复

[上次主分支检查](https://github.com/yibo03884-collab/promptkit/actions/runs/52145986241)通过。MoonBit 读取四列 CSV 或 TSV，检查行列与编号。离线页面支持粘贴、文件导入、筛选改错和改对的行、定位原始输入、只导出统计。命令行 `--sheet` 与演示共用核对代码，返回原有对比退出码。模块与已发布的 Mooncakes 0.2.24 接口保持不变。未开通 Pages 或发布试用邀请。

试算沿用 200 组已有商品评分，原始回复与参考答案都可查。单独核对评分和完整实验的 400 个通过状态逐条相同。用户表格不会依据编号关联内置评论。新增合成边界测试，Python 生成表格并独立核对读取结果和评分变化。4,096 张表共 32,739 行，均通过。没有新增模型回复。

本机三个目标的调试与发布模式各 209 项通过，115 项集成测试通过。打包库内 187 项、跨模块示例通过。断网浏览器验证了 320 到 1280 像素排版、示例原文、个人输入隔离、行号、错误提示、键盘切换、导出文件与重导入。后续核对公开下载、源码包和两个平台的自动检查。表格每行只比对一个值，不能代替多字段检查。

## 第四十三段 · 0.2.25 反例复验

用独立审查找到的反例检查契约、输出、修复、报告和离线包。新增 C014 边界、正则 Unicode 转义、类型与约束组合、带引号的枚举和禁用词、行尾位置、空清单及控制字符编号测试。用户补选原始材料后可继续复查进度。保留原有库接口，新增 `@check.compile_checked` 给需要契约内正则位置的调用方。

本地 JS、Wasm、Wasm-GC 调试与发布各 224 项全部通过，Node 集成测试 124 项通过。MoonBit 包核对 51 个文件，包内 202 项及独立客户示例通过。两种语言首页在 npm 打包后都可访问本地示例。三种入口的结果见[复验步骤](docs/validation.md)。20 条构造样本中的 7 个失败均已缩短并复查。离线 Edge 复查演示和工作台，覆盖补选材料、旧进度、同编号换数据、撤销、超长数字、错误文件及导出。未做实机测试。

已有 200 组评分仍检出 3 条新增错答。额外验证 4,096 张合成表格、32,739 行，未增加模型回复数。后续核对双平台 CI、公开下载和 Mooncakes 发布版的独立安装。未开启 Pages 或发布邀请。

## 第四十四段 · 0.3.0 退款规则与复现验证

已实现组合条件、批量另存与分组、可选最短复现搜索、编辑器标准输入输出服务。[可运行样例](examples/policy/)包括条件命中和不命中、缺项、禁止项、歧义和可修复记录。保留快速缩减，只有搜完规定范围才能声明范围内最短。不做语义判断、编辑器自动改写或原件覆盖。

本机 moonc 1.0.0-rc3。JS、Wasm 和 Wasm GC 各跑调试与发布两种模式，每次 238/238；Node 133/133。Mooncakes 本地归档 56 个文件，解包测试 216/216。重放 20 条构造样本，双后端一致。复查了粘连标量、游离字段、指数边界、未配对引号、切换示例、关闭语言服务和参考错值保留。原有演示与新示例均在断网浏览器中复核。复查步骤见[验证记录](docs/validation.md)。下一步核对远端双平台检查和正式包安装。

## 第四十五段 · 固定收货盲测

0.3.0 主分支双平台和正式包回装已通过。固定四种仓库场景、每种五个模板、每模板十条。下一步使用本地模型推理并保留全部结果，再接入对照工具、编辑器及离线演示。先固定计划，尚无结果。

## 第四十六段 · 同口径比较与工具接入

收货单 A、B 各保留 200 条回复。严格核对从 135 降到 82，允许包装从 142 升到 156。两种工具在同一条件下逐条一致。新增命令行包装检查选项、pytest 和 Neovim 进程验证，优化编辑器单行多错误时的定位。4,096 组组合与 2,000 组十进制对比通过。下一步把两种口径放在同一演示中，交叉复验。未改已发布库。

## 第四十七段 · 收货单离线复查

演示在本地重新检查两版原文，可切换接收规则、按结果筛选并查看原始回复。首轮检查发现小屏幕溢出，调整后 320 至 1,180 像素七种宽度通过，浏览器无外部请求。新增同条件对照、打包验证和接入文档。核心版本仍为 0.3.0。下一步按原申报书和通用要求独立复查并核对双平台 CI。

复验补充　独立重算 200 份参考答案相符。加上手机端入口与数值精度说明。pytest 缓存可能带入安装包，已限定接入文件清单并加入自动检查。校验时需要先运行 pytest 产生缓存再打包。Mooncakes 0.3.0 的 56 份发布文件与本地逐一相同。

## 第四十八段 · 收货回归检查与人工复核副本

[同条件对照](examples/receipts/README.md)现在分别执行有、无参考答案的命令，交叉核对是否接受包装，两版共 8 次批量检查。逐行结果、汇总数和退出码通过，已有 400 条回复及统计保持不变。新增 R067 回归测试，验证乱序配对、格式检查放行、参考值拦截、拒绝自动改错值、人工复核副本、缺少参考编号等情况。副本允许包装时通过 157 单，无新增退步，但整批仍有 43 单失败。原始新版仍为 156 单通过。

本地检查、构建通过。JS、Wasm、Wasm GC 调试和发布各 238/238，Node 137/137，pytest 6/6。JS 和 Wasm 的 20 条样例报告一致，7 条缩减失败重新核对通过。离线 npm 打包、独立客户程序和评分导入复验通过。Native 目标缺本机 C 编译器，未执行。本轮未改库接口、发布产物或验收包，未推送。下一步在带 C 编译器的环境补测 Native，再用经授权的脱敏样本记录漏检、误报与人工复核时间。

## 第四十九段 · Native 复测与跨后端客户程序

Windows 上用 MSVC 补齐 Native。四个后端调试与发布各 238/238。JS、Wasm 和 Native 的 20 条 CLI 报告与 C017 最小示例一致。新增独立客户测试，只使用本地打包后解压的库，在四个后端分别对照 400 条既有模型回复，验证格式、包装、参考值和 R067 位置。临时副本中重复编号、改动 R067 数量均触发预期失败。详见[复测步骤](docs/validation.md)。

本地 CI 配置已加入两项检查，尚未在远端运行。未改发布包、原始实验和库接口。下一步用获授权的脱敏样本对照人工复核，记录漏检、误报和复核耗时。现有客户程序由项目自建。

## 第五十段 · 历史输出清洗与入库复查

命令行清洗可以沿用拒收包装的规则。每次清洗都另存通过项和待核对项，后者在分组文件中保留错误位置。按[收货清洗步骤](examples/receipts/#把通过项与待核对项分开)重放原有回复，B 版原始通过 82 条，另有 74 条去掉包装后通过，44 条未通过的原文留给人工。重新清洗同一副本没有进一步改动。与用相同办法处理过的 A 版对比，唯一退步仍是 R067。

本地复测四个后端的调试与发布测试各 238/238，Node 139/139，pytest 6/6。离线 npm 包用 Python 逐笔核对通过项及保留的原文，MoonBit 包中的独立客户程序重新验证 400 条回复。没有更改 MoonBit 库接口或发布新包。这次统计的是复核单数，人工时间和外部使用效果仍需另行测量。

独立复查发现 npm 包内两篇说明的 9 处链接缺少 5 个目标。已补齐浏览器源码、测试及其依赖，并从各文档所在目录检查包内 19 份 Markdown 的相对链接。解压 npm 包后 139 项 Node 测试通过。CI 将多个外部命令拆成单独步骤，避免 Windows 后一条命令成功掩盖前一条失败。离线 Edge 验证了去围栏、数字转换、撤销、枚举报错，期间没有 HTTP 请求。
