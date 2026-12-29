# 退款单里少了一张凭证

模拟订单 A02 已付款，顾客申请退款。客服写了「尺码不合」，但没填审核凭证。打开 [契约](refund.pcontract) 和 [回复](refund.reply.json) 可以看到，单独检查每个字段的类型会漏掉这个问题。

在离线工作台的单条检查中选择「退款缺凭证」。给回复在最后一个 `}` 前加上 `,"review":{"code":"R1"}`，重新检查，缺凭证的提示应消失。下面的命令从仓库根目录执行。

## 写两条规则

```text
when all action=refund paid=true require reason /review/code
when any action=sale action=cancel forbid reason
```

- 第一行要求两个条件都成立才检查。缺少原因或凭证时，每个缺项各报一次 C018。第二行只需命中一种操作，发现原因字段就报 C019，即使它的值为 `null`。
- 条件以空格分隔，等号两侧不加空格。条件和目标均须按 `field` 声明的原名书写，包括 JSON Pointer。条件只接受 string、number、bool、null。字符串为单个无空白词，可加一对双引号。数值条件限 128 字符以内的有限 JSON 数字，指数绝对值至多 1,000,000，按十进制数值比较。缺失或类型不符的字段不会匹配条件。原有字段检查照常执行。
- 各行独立生效。规则语法有误或字段未声明会报 P020。请避免同时要求和禁止同一字段，编译器不会证明任意多条规则之间没有冲突。手动构造 MoonBit `Contract` 记录时需补 `conditions: []`，通过编译函数读取旧契约无需改动。

## 一次处理五笔订单

```sh
node tools/promptkit.mjs --clean examples/policy/batch.jsonl examples/policy/refund.pcontract refund-output
```

也可将输入换成样本目录，或加 `--reference` 和对应的目录或 JSONL。输出目录必须是全新的，重跑请换名字。原件不变，副本包含原始业务数据，请保留在本地。

| 新文件 | 预期结果 |
| --- | --- |
| cleaned.jsonl | 五笔全保留。A01 的金额由字符串转成数字并复查通过，A04 原本合规 |
| accepted.jsonl | 仅含复查通过的 A01 与 A04。按当前契约和选项判断，需要拒绝外层包装时加 `--reject-wrappers` |
| review.jsonl | 只剩 A02 缺凭证、A03 取消却填了原因、A05 金额有歧义。每个编号仅出现一次 |
| groups.json | 按错误码列出编号，同一笔可以出现在多个组。修复前 1 笔通过，修复后 2 笔通过 |

有待核对项返回 1（本例预期），全部通过返回 0，输入或写入失败返回 2。`--json` 输出汇总。只采用复查通过的改动，有参考值时还须与参考值相符。

## 找最短复现

```sh
node tools/promptkit.mjs --shortest examples/policy/narrow.pcontract examples/policy/narrow.reply.json --strings --json
```

结果 `{"x":""}` 仍触发相同的类型错误。去掉 `--strings` 会保留 `"abc"`。库入口为 `@suite.shortest_replay`，可传入 `strings`、`limit` 和 `reference`。也可在工作台单条检查后选择「找最短复现」。

1. 搜索对象为失败的单个 JSON 对象，先去掉字符串外的空白。不支持快照、重复键、外层包装或损坏的 JSON。CLI 可用 `--reference 文件` 同时保持参考值诊断。
2. 每次删除一个对象成员或一个数组末项。加 `--strings` 允许删除字符串值中的 Unicode 字符。不会重写数字或挪动数组下标。参考值不匹配（C017）时锁定相应的错误值，不能靠删掉其中的字符或成员来凑出更短的错误。分别保留契约和参考值的诊断级别、错误码、消息与出现次数，位置可以变化。
3. 按 Unicode 码点数选最短。只有 `complete: true` 才表示穷尽上述删除组合（返回 0），不涵盖改写为其他等价 JSON 的方案。`--limit 1` 可演示预算耗尽，返回 1 和当前最短候选。默认 4096 个候选，上限 65536，另有累计长度与计算量限制。输入上限 16384 个 UTF-16 单元。输入不适用或参数错误返回 2。原有批量缩减仍采用快速策略。

## 编辑时直接检查

有 Node 和 Neovim 的用户可在单独的编辑器进程中试用，无需改个人配置。

```sh
nvim -u examples/policy/neovim.lua -O examples/policy/refund.pcontract examples/policy/refund.reply.json
```

同时打开这两个文件，回复中应显示 C018。补上凭证后提示自动消失，无需保存。改错契约中的字段名可查看契约诊断。用 `:qa!` 退出这次演示并丢弃试改。

其他支持 LSP 的编辑器可配置 `node /绝对路径/tools/promptkit-lsp.mjs --stdio`，或使用本地 npm 包的 `promptkit-lsp --stdio`。同一个服务实例中，同时打开同目录同名的 `名字.pcontract` 和 `名字.reply.json`。只打开契约时可检查语法和补全关键字。使用全文同步和 UTF-16 位置，单条消息不超过 4 MiB，单份文档最多 131072 个 UTF-16 单元。服务只处理编辑器发来的内容，不扫描目录，也不保存文件。
