# 200 张收货单，两种上线条件

同一个模型回答两次，每次 200 条。B 在 A 的要求上补充了如何区分本单、处理更正和扣除破损。输入是合成的仓库记录，回复来自本地模型。原始输出、空白和代码围栏均保留。

**本次建议保留 A。** 预先约定一旦有旧版正确、新版错误的样本就不替换。是否允许去掉围栏会影响成功率的方向，两种口径下都有退步。

| 交付口径 | A 通过 | B 通过 | 从对变错 | 从错变对 | 两次都错 | 两次都对 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 原文直接作为 JSON 对象（预设主口径） | 135 | 82 | 66 | 13 | 52 | 69 |
| 允许去掉围栏，再核对值（补充观察） | 142 | 156 | 1 | 15 | 43 | 141 |

使用提示词 A 时有 8 条回复带围栏，提示词 B 则有 93 条。B 的 93 条里 74 条去掉围栏后字段正确。不能把所有格式错误都当作内容正确。R067 的[原单](sources.jsonl#L67)说最终入库 84 件，4 件为作废记录。[A](a.jsonl#L67) 填 84，[B](b.jsonl#L67) 给了带围栏的 80。去掉围栏也无法修正这个数字。仅从输出不能推断模型当时的思考过程。

## 和 Python jsonschema 比什么

使用 [Draft 2020-12 规则](schema.json)和[同字段的契约](receipts.pcontract)，对 400 条完全相同的回复逐条比较。两个工具都允许额外字段。提供参考值时，Python 按编号给字段加 `const`，promptkit 读取同一份 [reference.jsonl](reference.jsonl)。Python 另用标准库解析、拒绝重复键，再独立校验字段类型与精确数值，作为本次严格判定的对照。格式单测不会检查原单真值。

| 同一输入条件 | Python jsonschema 4.26.0 通过 | promptkit 通过 | 对严格正确答案误放 / 误拒（各自） |
| --- | ---: | ---: | ---: |
| 原文直接解析，仅查格式 | 299 | 299 | 82 / 0 |
| 原文直接解析，另给原单参考 | 217 | 217 | 0 / 0 |
| 各自接受完整代码围栏，仅查格式 | 400 | 400 | 183 / 0 |
| 各自接受完整代码围栏，另给参考 | 298 | 298 | 81 / 0 |

每行两边的通过编号完全相同。表中误放均相对**要求原文直接可读且数值正确**的接收方。后两行放宽了接收条件。Python 只剥一层完整的 json 围栏，promptkit 的默认提取还允许某些附言。该批次只有裸对象和完整围栏，不能推断两种实现对任意输入等价。默认方式直接跑原文时，Python 严格解析加参考通过 217 条，promptkit 允许包装加参考通过 298 条。差额 81 来自包装策略。新增 `--reject-wrappers` 将原有 C002 警告升级为失败，便于直接接系统。它与 `--strict` 检查持续失败中是否有新增错误的用途不同。

**数值边界**　本实验的数量是小整数。promptkit 的 `min` 和 `max` 使用双精度，参考值按十进制原文核对。例如 `999.00000000000000001` 在只查 `max 999` 时可能通过，而 Python 的 Decimal 能分辨这点差异。需要逐位相等时应提供参考值。本次逐条一致的结论仅适用于本批数据。

这次没有观察到同条件下的精度优势。promptkit 把样本配对、退步判断、退出码、修复复查和定位组成现成流程。jsonschema 适合已有 Schema 的项目，配合自己的脚本也能做逐条比较。这里不比较不同语言的速度或声称全面支持 JSON Schema。

## 复现

在仓库根目录运行。第一条只用 Node 和随包引擎。最后一条分别在有、无参考答案时运行 CLI，每种情况再分别接受或拒绝包装，对 A、B 共执行 8 次批量检查。脚本逐条核对 Python jsonschema 与 promptkit 的判定，同时检查单独查格式的结果是否与带参考答案报告中的 `formatOk` 一致。Python 建议使用干净虚拟环境。

```sh
node examples/receipts/replay.mjs --check
python -m pip install -r examples/receipts/requirements.txt
python examples/receipts/compare.py --check
```

下面两条命令都应退出 1。第一条查直接入库，第二条允许去掉包装。

```sh
node tools/promptkit.mjs --compare --reject-wrappers examples/receipts/a.jsonl examples/receipts/b.jsonl examples/receipts/receipts.pcontract --reference examples/receipts/reference.jsonl
node tools/promptkit.mjs --compare examples/receipts/a.jsonl examples/receipts/b.jsonl examples/receipts/receipts.pcontract --reference examples/receipts/reference.jsonl
```

## 把通过项与待核对项分开

从仓库根目录执行，使用尚不存在的输出目录。两条命令的预期退出码都是 1，因为各自仍有待核对项。退出 0 表示全部通过，2 表示输入或运行出错，遇到 2 不要使用该次输出。

```sh
node tools/promptkit.mjs --clean --reject-wrappers examples/receipts/b.jsonl examples/receipts/receipts.pcontract receipt-copy-b --reference examples/receipts/reference.jsonl
node tools/promptkit.mjs --clean --reject-wrappers examples/receipts/a.jsonl examples/receipts/receipts.pcontract receipt-copy-a --reference examples/receipts/reference.jsonl
```

| 本地文件 | 新版 B | 旧版 A |
| --- | --- | --- |
| `accepted.jsonl` 通过复查 | 82 条原本通过，另有 74 条去掉包装后通过 | 135 条原本通过，另有 7 条去掉包装后通过 |
| `review.jsonl` 待人工核对，保留原回复 | 44 条 | 58 条 |
| `cleaned.jsonl` 全部副本，含未通过项 | 200 条 | 200 条 |

每行含样本编号 `id` 和回复字符串 `text`。只把通过项交给下游时，请读取 `accepted.jsonl` 的 `text` 字段。通过只针对所给契约、选项及参考答案。省略参考答案时无法发现本例的数量偏差。输出含业务数据，留在本地。

打开新版的 `groups.json`，在 `locations` 里查 R067。C017 指向回复第 4 行第 10 列，实际 80，参考值 84。清洗不会替它改数量。44 条都存在参考值偏差，其中 19 条还带包装 C002。错误分组有重叠，每张单只进入一次待核对清单。

再用同一规则比较两份完整副本，避免遗漏失败样本。命令退出 1，唯一退步为 R067。这里用既有记录复查处理流程，未重新推理或测量人工耗时。

```sh
node tools/promptkit.mjs --compare --reject-wrappers receipt-copy-a/cleaned.jsonl receipt-copy-b/cleaned.jsonl examples/receipts/receipts.pcontract --reference examples/receipts/reference.jsonl
```

## 接到 CI 时，怎样确认拦对了

如果下游允许去掉代码围栏，可用以下两条命令做一次对照。第一条只检查格式，两版都通过 200 单，退出 0。第二条加上参考答案，虽然通过数增加了 14，仍因 R067 退步退出 1。需要核对字段值的流水线应使用第二条。要求原文直接入库时再加 `--reject-wrappers`。

```sh
node tools/promptkit.mjs --summary --compare examples/receipts/a.jsonl examples/receipts/b.jsonl examples/receipts/receipts.pcontract
node tools/promptkit.mjs --summary --compare examples/receipts/a.jsonl examples/receipts/b.jsonl examples/receipts/receipts.pcontract --reference examples/receipts/reference.jsonl
```

`--summary` 只打印汇总。遇到退出 1，在本机去掉 `--summary` 查看原文和位置。退出 2 表示输入或运行异常，应先排查文件、规则和编号。默认 `--compare` 退出 0 只保证没有从对变错的样本。要求候选版本所有样本都正确，另跑 `--suite`。

在完整源码中运行以下测试，验证这几种结果能否区分。测试把新版记录倒序写入临时文件，再按编号配对。它模拟人工把 R067 的 80 改为 84，保留代码围栏。此时宽松口径从 142 到 157，退步为零，但仍有 43 单两次都错。直接入库仍因 C002 拒收 R067。再从临时参考表删去 R067，命令应退出 2。**157 是人工改过副本的测试值**，原始实验仍为 156，所有原始记录保持不变。

```sh
node --test --test-name-pattern=R067 tools/release.test.mjs
```

## 实验边界

- [预先固定的计划](plan.json)、[构造脚本](study.mjs)、[清单](freeze.sha256)在本地提交 32d722e 中先于本轮推理。时间来自本机，无第三方时间认证。每组 5 个模板各 10 条，共 4 组。模型生成时不提供参考值，开发者知道模板与规则。这是一轮预先固定的留出测试，没有独立人员双盲。未用结果重新调提示词或重跑挑选批次。
- 按编号先跑 A 再跑 B，每条每版一次。全部 400 条正常结束。Windows x64，Node 26.14.0，node-llama-cpp 3.22.4，Vulkan，25 个并行序列，温度 0，种子 42，上限 64 token。加载器将编号 128247 视作控制标记。参照[上轮模型安装说明](../holdout/README.md)准备相同权重和依赖，在本目录外的副本运行 `node generate.mjs 模型路径 新目录`。不同环境下重新推理可能有差异。只复验记录不需要模型。
- [分组明细](results.json)和[横向对照](comparison.json)分别由两个脚本生成。取值范围、句式与单个模型限制了外推。每一组同时改变几处提示，不能将效果归因到某一句话。
