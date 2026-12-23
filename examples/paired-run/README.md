# 详细提示词提高总分后，哪些样本反而错了？

下载[离线报告](../../docs/paired-run.html)后在浏览器打开。报告默认展示新增失败，优先显示格式合格的错值。试着切换模型、任务，或点「查看错值」。页面回放保存的结果，不请求网络服务。

在仓库根目录使用 Node.js 重算，不用安装推理库。第一条命令检查分组统计、原文摘要值、参考文件、规则和报告是否一致。第二条只比较小模型的商品评分，预期出现 6 条新增失败并退出 1。

```sh
node examples/paired-run/report.mjs --check
node tools/promptkit.mjs --compare examples/paired-run/data/ratings-small-a.jsonl examples/paired-run/data/ratings-small-b.jsonl examples/paired-run/data/ratings.pcontract --reference examples/paired-run/data/ratings-reference.jsonl --summary
```

## 结果

每行 100 对。A 是简短版，B 是详细版。「变好」指 A 未通过、B 通过，「变差」反之。最后一列按两版的回复条数计。

| 模型 | 任务 | A 答对 | B 答对 | 变好 | 变差 | 格式合格但值错 |
|---|---|---:|---:|---:|---:|---:|
| 0.5B | 订单实付 | 38 | 89 | 51 | 0 | 13 |
| 0.5B | 退货数量 | 73 | 86 | 13 | 0 | 41 |
| 0.5B | 商品评分 | 63 | 70 | 13 | 6 | 40 |
| 1.5B | 订单实付 | 83 | 92 | 9 | 0 | 8 |
| 1.5B | 退货数量 | 89 | 96 | 11 | 4 | 1 |
| 1.5B | 商品评分 | 77 | 87 | 12 | 2 | 26 |
| 合计 | 600 对 | 423 | 520 | 109 | 12 | 129 |

总计 411 对都答对，68 对都未通过。格式合格但参考值不符的 129 条分布在 85 对里，其中 7 对此前答对。实际例子见[小模型 A](data/ratings-small-a.jsonl)和[小模型 B](data/ratings-small-b.jsonl)第 016 行。商品分是 3，B 填成了快递分 3.5。

## 怎么计数

- [输入生成器](cases.mjs)为每种任务写了 10 种句式，每种替换 10 组参数。输入和参考值来自同一组变量。每条模拟输入交给两个尺寸的模型，各按 A、B 作答一次。以任务、尺寸、版本和编号定位回复。编号只在单个文件内唯一。
- [原始记录](data/)保存推理库返回的文本和停止原因。1,200 条全部保留，均以 eogToken 结束，按完整回复文本去重后有 675 种。没有计入调试、测速或之前的评论实验。样本共享句式且重复测量，不能视作 1,200 位用户或独立业务案例。
- [回放脚本](report.mjs)使用发布版 MoonBit WebAssembly。先按契约检查必要字段、类型、编号模式和数值范围，再核对指定的编号与数值。两项均通过才算答对。额外字段不参与参考值核对，也不要求输出字节完全相同。格式检查允许 Markdown 代码框，不衡量提示词中所有风格要求。
- [结果文件](results.json)的 raw 统计未经手工修改的回复。观察到大量代码框后，又在副本中只去掉完整的单层 JSON 代码框，得到 unwrapped。共去掉 1,002 个框，逐条分类不变。两次分析共用同一批回复。摘要计算前统一文件换行为 LF。需要重新生成派生文件时显式使用 --write。
- 结论仅描述两款同系列量化模型在这批模拟输入上的结果。详细版同时改变了多项要求，不能据此认定某一句提示单独产生了效果。两款模型使用的推理后端也不同。

## 可选的本机重新推理

评分回放可单独运行。若要重新生成回复，把 [generate.mjs](generate.mjs) 和 [cases.mjs](cases.mjs) 复制到空目录，另行下载以下模型。仓库不含权重。脚本启动时检查 SHA-256。

| 文件 | 官方来源及固定版本 | SHA-256 |
|---|---|---|
| small.gguf | [Qwen2.5-0.5B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf) | 74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db |
| large.gguf | [Qwen2.5-1.5B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/blob/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf) | 6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e |

在上述独立目录中执行，使用全新的输出目录。中断后只在模型、输入、推理配置完全相同时继续。脚本按已有编号跳过之前的批次。

```sh
npm install --no-save node-llama-cpp@3.22.4 stdout-update@4.0.1
node generate.mjs small small.gguf fresh cpu 12
node generate.mjs large large.gguf fresh vulkan 25
```

本次使用 Windows x64、Node.js 26.14.0，0.5B 在 CPU 上并发 12 条，1.5B 在 RTX 5070 Laptop 上通过 Vulkan 并发 25 条。上下文 512，线程参数 6，温度 0，随机种子 42，最多生成 64 个 token。每次新建对话，结束后清空序列，没有限制输出语法。加载时推理库提示将编号 128247 视为控制标记。不同硬件、后端或批次可能产生不同文本。如需对新输出评分，在仓库副本中替换对应的 12 份回复文件，再运行回放脚本的 --write 模式，保留原始数据以便比较。
