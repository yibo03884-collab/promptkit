# 商品评分导入与低分跟进

两份清单都有 **34 条低分**，逐条对照才发现其中三条会送错商品。本例把 [Qwen2.5-1.5B 详细版提示词的 100 条实测回复](../../examples/paired-run/data/ratings-large-b.jsonl) 导入一个独立的 MoonBit 应用，用[原单](../../examples/paired-run/data/ratings-reference.jsonl)决定能否出报表。查看[逐条复核结果](evidence.json)和[数据来源](../../examples/paired-run/README.md)。

商品和业务流程均为模拟，回复来自此前的本机推理，复用了同一批样本。本例由项目维护者编写，无第三方采用或实际派单记录。

| 检查结果 | 直接采用回复 | 按原单统计 |
|---|---:|---:|
| 不同商品数 | 93 | 100 |
| 按评论计算的平均分 | 2.940 | 2.935 |
| 两星及以下评论 | 34 | 34 |

100 条都满足字段、类型和取值范围要求，仍有 8 条商品号和 5 条评分与原单不符。评论 017、047、077 各给了一星，分别应跟进商品 P2187、P4377、P6567，模型却都写成 P0002。程序暂存 87 条已核验记录的计数，其中有 31 条低分。另有 13 条待复核，整批暂停出表。

## 在仓库根目录运行

准备带 JS 后端的 MoonBit 工具链和 Node.js，确保能直接执行 `moon` 和 `node`。以下命令无需模型、API 密钥、npm 依赖或网络。

```sh
node integrations/ratings-ledger/run.mjs --check
```

这条命令编译独立应用，验证三条模拟评论、异常输入、100 条实测回复和 [evidence.json](evidence.json)。测试在内存中另建一份副本，模拟人工按原单确认 13 条待复核记录，重跑整批，逐一核对 100 个商品的明细和 34 条低分去向。正常导入不会替用户修改回复。加 `--evidence` 代替 `--check` 可在标准输出查看重算结果。

要看完整报表，先导入[三条模拟回复](sample/replies.jsonl)。它们与[原单](sample/originals.jsonl)顺序相反，其中两条属于同一商品。

```sh
node integrations/ratings-ledger/run.mjs integrations/ratings-ledger/sample/replies.jsonl integrations/ratings-ledger/sample/originals.jsonl
```

整批均分 3 星。P0001 的两条评论均分 2.25，P0002 的一条评论得 4.5。只有评论 a 需要跟进。

再导入实测回复，预期退出码为 1。输出中的 `quarantine` 列出 13 个待复核编号，`report` 为空。

```sh
node integrations/ratings-ledger/run.mjs examples/paired-run/data/ratings-large-b.jsonl examples/paired-run/data/ratings-reference.jsonl
```

## 接自己的数据

依次传入回复和原单的路径。两份 UTF-8 JSONL 每行一条，外层 `id` 是唯一评论编号，内层 `id` 是可重复的商品编号。按外层编号配对。示例中外层是 a，商品是 P0001。

```json
{"id":"a","text":"{\"id\":\"P0001\",\"score\":1}"}
```

原单的 `text` 需要包含恰好两个字段的 JSON 对象。商品号由 P 加四位数字组成，评分是 1 至 5 的数字，以半星为单位。回复允许单层 JSON 代码框和额外字段。请从可信数据源取得原单。程序只能判断与原单是否一致，无法发现原单自身的抄录错误。适用于可放入内存的小批次。

| 退出码 | 输出 | 下游处理 |
|---|---|---|
| 0 | `ready` | 读取 `report.average`、`report.byProduct` 逐商品明细和 `report.followUp` 低分名单。均分按评论加权。 |
| 1 | `hold` | 检查 `quarantine` 的评论编号和原因。核实后重交整批，禁止使用局部计数出表。 |
| 2 | `invalid` 或运行失败 | 检查原单、重复或缺失编号、输入路径和工具链。文件和构建错误写入标准错误。 |

`contract` 表示字段规则未通过，附带诊断代码。`half_star` 表示不能无损表示为半星。`mismatch` 表示值与原单不符，`fields` 标出错误的内层字段。程序只打印结果，不写数据库或发送工单。

## 脱离仓库使用 Mooncakes 包

[ledger.mbt](ledger.mbt) 实现配对、契约校验、原单核对、分组汇总和出表条件。[run.mjs](run.mjs) 负责读文件、在临时目录建立模块、编译和打印 JSON。默认用 `moon.work` 接入仓库的 `moon.mod` 和 `src`，CI 走这条离线路径。

要验证发布版，在仓库根目录执行下列命令。它在独立临时模块中运行 `moon add yibo03884-collab/promptkit@0.2.25`，检查安装版本，使用相同输入和断言。首次下载需要网络，后续可能使用 Mooncakes 本地缓存。

```sh
node integrations/ratings-ledger/run.mjs --registry --check
```

独立部署时只需把本目录里的 `ledger.mbt`、`moon.mod.in`、`moon.pkg.in` 和 `run.mjs` 复制到空目录，放入自己的两份 JSONL，再从该目录运行下列命令。`--check` 和 `--evidence` 另需本仓库的测试文件。

```sh
node run.mjs --registry replies.jsonl originals.jsonl
```
