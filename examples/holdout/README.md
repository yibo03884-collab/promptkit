# 提醒模型分清商品和物流，能放心换提示词吗？

**暂时保留原版。** 在 200 对新样本上，补充提示让模型多答对了 7 题，正确率从 89% 升到 92.5%。但它也答错了原来会做的 3 题，格式检查一题都没发现。按事先约定的「不能新增错答」规则，候选版未通过。

例如 [H082 的原文](sources.jsonl#L82)是「评价明细：商品编号 P9677，商品质量 1.5 分，客服服务 4 分。」[原版](a.jsonl#L82)给出 1.5，[候选版](b.jsonl#L82)给出 4。两个分数都在 1 到 5 之间，只有对照[参考答案](reference.jsonl#L82)才能发现商品分填错了。

## 用表格复核评分

[四列 CSV](scores.csv) 从原始回复和参考答案按 H 编号提取。用 `node tools/sheet-example.mjs --check` 核验来源，用 `node tools/promptkit.mjs --sheet number examples/holdout/scores.csv --summary` 核对评分。只查评分的结果与下面完整检查恰好逐行一致。本批商品编号都正确，超范围评分也都和参考值不符。其他数据可能不同，不能用评分表代替全部检查。演示的按钮「试算 200 组」使用这批数据，不新增模型调用。

## 在仓库根目录重算

只需 Node.js 和仓库自带的 MoonBit WebAssembly。无需联网、显卡或模型权重。

```sh
node examples/holdout/verify.mjs --check
```

这条命令核对实验摘要、输入、参考答案和全部原始回复，再按组重算[结果](results.json)。退出 0 表示回放与记录相符。下面两条命令分别演示格式检查和加上参考后的检查。

```sh
node tools/promptkit.mjs --compare examples/holdout/a.jsonl examples/holdout/b.jsonl examples/holdout/ratings.pcontract --summary
node tools/promptkit.mjs --compare examples/holdout/a.jsonl examples/holdout/b.jsonl examples/holdout/ratings.pcontract --reference examples/holdout/reference.jsonl --summary
```

第一条从 198 题合格变为 199 题，退出 0。第二条查出 **H061、H082、H094** 三处新增失败，按预期退出 1。两条命令都直接检查原始回复，不应用修复。

## 哪类题变好了？

[上一轮](../paired-run/)有 7 对商品评分在提示词更新后由对变错，单靠格式检查无法发现。这里用新材料检验一个具体改法。A 沿用上一轮商品评分的完整 B 版。B 仅在 A 后面加上这段话。

> 只看商品本身的分数，把物流、快递、客服和服务评分分开。若出现改分，直接抄最终生效的新分，不能将新旧分数取平均。

每组 50 题。答对需要同时满足[格式契约](ratings.pcontract)及参考中的商品编号和分数。契约允许完整的 Markdown 代码框，参考核对忽略额外字段。这里没有考核「不要代码块」等所有风格要求。

| 材料 | 编号 | A 答对 | B 答对 | 错变对 | 对变错 |
|---|---|---:|---:|---:|---:|
| 单一商品评分 | H001–H050 | 50 | 50 | 0 | 0 |
| 另有物流或服务评分 | H051–H100 | 38 | 36 | 1 | 3 |
| 商品改分 | H101–H150 | 48 | 50 | 2 | 0 |
| 商品改分且另有其他评分 | H151–H200 | 42 | 49 | 7 | 0 |
| 合计 | H001–H200 | 178 | 185 | 10 | 3 |

两版都对 175 题，都错 12 题。A 和 B 分别有 20 和 14 条格式合格但值错的回复，另有 2 和 1 条格式不合格。

- [H141](sources.jsonl#L141) 将商品分从 1 改到 3，A 给 2，恰好是平均值，B 给 3。[H171](sources.jsonl#L171) 将商品分从 4.5 改到 5，另有快递分 2.5，A 给 4.5，B 给 5。
- 新增错答全部出自第二组。[H094](sources.jsonl#L94) 的商品分是 3.5，B 给出的 4 和物流分相同。[H061](sources.jsonl#L61) 中商品 3 分、配送 5 分，B 却给出 3.5。材料不足以说明这个数字是怎么来的。
- 10 处改善中有 6 处集中在 H171–H180 的同一种句式。相同数值只能提供排查线索，无法证明模型的内部推理过程。

## 实验怎么做

- 生成回复前，先在本地固定[实验计划](plan.json)、[样本构造逻辑](study.mjs)、[生成脚本](generate.mjs)、输入、参考答案和契约，以 LF 换行计算 [SHA-256 清单](freeze.sha256)。[回放脚本](verify.mjs)内固定了清单摘要。这些文件便于核对内容，时间取自本机，未做第三方时间认证。
- 使用 20 种新句式，每种代入 10 组数值，包含升分、降分、先说新分后说旧分等情况。200 份合成输入的原文和商品编号均与上一轮不同，评分范围为 1–5，含半分。每个 JSONL 文件中，外层 `id` 是样本编号，`text` 是材料、参考答案或模型回复。
- 先跑完整组 A，再跑 B。每题每版仅生成一次，全部保存，包括错误和重复回复。[A 原始记录](a.jsonl)和 [B 原始记录](b.jsonl)共 400 条，按回复全文去重后有 319 种，全部以 `eogToken` 结束。与上一轮的 1,200 条分开统计。
- 只测了一种量化模型和一组参数。场景按组配平，题目共享模板，两项建议一同加入。不能据此估计实际业务的提升幅度，也无法区分每句话各自的作用。

## 可选的本机重新推理

复制本目录到仓库外的独立目录。将指定版本的 [Qwen2.5-1.5B-Instruct Q4_K_M 权重](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/blob/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf)放在副本中，在副本目录执行以下命令。权重不随仓库分发。生成脚本会校验权重摘要，并要求输出目录 `fresh` 尚不存在。

```sh
npm install --no-save node-llama-cpp@3.22.4 stdout-update@4.0.1
node generate.mjs qwen2.5-1.5b-instruct-q4_k_m.gguf fresh
```

本次运行使用 Windows x64、Node.js 26.14.0、RTX 5070 Laptop 和 Vulkan。并发 25 条，上下文 512，线程参数 6，温度 0，种子 42，最多生成 64 个 token。每次新建对话，结束后清空历史，不加输出语法限制。加载时推理库提示将编号 128247 视为控制标记。硬件和运行环境变化可能导致生成文本不同。要检查新回复，可将上面的两条 `--compare` 命令中的 A、B 文件路径换成 `fresh` 中的路径，保留原始记录。
