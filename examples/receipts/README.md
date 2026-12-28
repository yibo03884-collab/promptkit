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

在仓库根目录运行。第一条只用 Node 和随包引擎，最后一条同时核对两种工具的逐条结果。Python 建议使用干净虚拟环境。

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

- [预先固定的计划](plan.json)、[构造脚本](study.mjs)、[清单](freeze.sha256)在本地提交 32d722e 中先于本轮推理。时间来自本机，无第三方时间认证。每组 5 个模板各 10 条，共 4 组。模型生成时不提供参考值，开发者知道模板与规则。这是一轮预先固定的留出测试，没有独立人员双盲。未用结果重新调提示词或重跑挑选批次。
- 按编号先跑 A 再跑 B，每条每版一次。全部 400 条正常结束。Windows x64，Node 26.14.0，node-llama-cpp 3.22.4，Vulkan，25 个并行序列，温度 0，种子 42，上限 64 token。加载器将编号 128247 视作控制标记。参照[上轮模型安装说明](../holdout/README.md)准备相同权重和依赖，在本目录外的副本运行 `node generate.mjs 模型路径 新目录`。不同环境下重新推理可能有差异。只复验记录不需要模型。
- [分组明细](results.json)和[横向对照](comparison.json)分别由两个脚本生成。取值范围、句式与单个模型限制了外推。每一组同时改变几处提示，不能将效果归因到某一句话。
