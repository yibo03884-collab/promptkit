> 历史记录 · 0.1.0。以下体积和耗时不适用于 0.2.0。当前版本见 [验证记录](validation.md)。

# 体积与速度对比：JS 后端 vs WASM 后端

> 同一份 MoonBit 代码、同一份契约、同一批样本，只换后端。数字是现跑的。

## 怎么量的

比较「速度」最容易比错的地方是**宿主启动**：`node` 启动约 40–70 ms，`moonrun` 启动一个
33 MB 的原生 runner 更贵。如果拿「进程墙钟」去比，量到的其实是两个宿主谁起得快。

所以计时放在 MoonBit 程序内部（`cmd/perf/main.mbt`，用 `@bench.monotonic_clock_start/end`）：

- 负载一：把 `examples/contract/review.pcontract`（8 字段）编译 301 次，取平均（`PK_CITER=300`）
- 负载二：对 20 条样本跑一次完整批量回归（8 条规则 × 20 样本，含 7 条失败样本的最小收敛），
  预热 1 轮后连跑 200 轮，取平均（`PK_ITER=200`）
- 每个后端起 5 个进程，取中位数；两个后端的 `checksum` 必须相同，用来证明两边做的是同一份活
- 构建：`moon build --release` / `moon build --target js --release`
- WASM 侧宿主：`moonrun`（`moon 0.1.20261207` 自带）

复现命令在最后一节。

## 结果

| 指标 | JS（node 直接执行产物） | WASM（moonrun 执行产物） | 谁占优 |
| --- | --- | --- | --- |
| 契约编译（8 字段，单次平均） | **53 µs** | **45 µs** | WASM 快 1.18× |
| 20 样本批量回归（每轮） | **1.861 ms** | **2.471 ms** | JS 快 1.33× |
| 单样本平均（由上一行摊算） | 93 µs | 124 µs | JS 快 1.33× |
| `cli.js` / `cli.wasm` 体积 | 340,367 B | **120,353 B** | WASM 小 2.83× |
| `perf.js` / `perf.wasm` 体积 | 329,690 B | **122,439 B** | WASM 小 2.69× |

5 次采样原始数据（每轮 ms）：

```
JS   1.843, 1.853, 1.861, 1.900, 1.903      中位 1.861
WASM 2.351, 2.405, 2.471, 2.493, 2.508      中位 2.471
```

checksum 两边都是 `6413`（= 20 样本 × 8 规则的上限 × 200 轮的量级，实际通过/失败计数之和），
说明两个后端跑的是同一批工作。

## 结论怎么读

- **体积**：WASM 优势明显，`cli.wasm` 只有 `cli.js` 的 35%。浏览器里做零上传 demo 时这一条最要紧。
- **批量回归**：JS 快 1.3×。原因是宿主——V8 会把热点编译成机器码，而这里 WASM 走的是 `moonrun`
  的引擎。**这不等于「浏览器里的 WASM 慢」**：浏览器自带 wasm 引擎，与 moonrun 不是一回事，
  这份数据只说明「在 CLI/CI 场景下用 node 跑 JS 产物更快」。
- **契约编译**：WASM 略快，量级都在几十微秒，属于噪声与实现的混合，别过度解读。
- **绝对量级**：一次完整批量回归 1.9–2.5 ms，20 条样本的 CI 检查连 3 ms 都不到。
  对「提交前跑一遍」这个用途来说，两个后端都远远够快，选型该看部署形态，不是看这 0.6 ms。

## 复现

```bash
moon build --release && moon build --target js --release
```

`PK_SUITE` 是 `[{"id":"…","text":"…"}]`，用 PowerShell 拼最省事：

```powershell
$root = "D:\workspace\default-workspace\promptkit"
$env:PK_CONTRACT = [IO.File]::ReadAllText("$root\examples\contract\review.pcontract", [Text.Encoding]::UTF8)
$items = @()
foreach ($f in (Get-ChildItem "$root\examples\regression\*.txt" | Sort-Object Name)) {
  $items += [ordered]@{ id = $f.Name; text = [IO.File]::ReadAllText($f.FullName, [Text.Encoding]::UTF8) }
}
$env:PK_SUITE = ConvertTo-Json $items -Compress
$env:PK_ITER = "200"; $env:PK_CITER = "300"

node   "$root\_build\js\release\build\cmd\perf\perf.js"
moonrun "$root\_build\wasm\release\build\cmd\perf\perf.wasm"
```

`cmd/perf` 只打印 `key=value` 行（`compile_us` / `suite_ms_per_run` / `checksum` …），
不做判定、不碰文件——它和 `cmd/cli` 一样是可执行包，判定逻辑仍然全在 `src/` 里。
