# 对比两版模型，生成一份离线体检报告

## 不用写代码

1. [下载 ZIP](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip)，解压，打开 `demo.html`。选「体检报告」直接看实测结果。
2. 要重算，点「完整工作台 → 版本对比 → 试用 200 组实测」。程序在本机用 MoonBit 检查录下来的每一条回复。点「逐条核对」先看 H061，数字 3.5 对不上原单，也没有足够线索解释它。
3. 点「下一条」看 H082。原文是商品 1.5 分、客服 4 分，模型返回了 4。把副本里的 `4.0` 改成 `1.5` 再复查，副本通过数会从 185 变为 186。原始实验的 185 条通过记录不变。
4. 用自己的数据，点「恢复示例 → 样本、契约与严格模式」。选原版、新版、参考答案和可选的原始材料，填写契约后运行。点「查看体检报告 → 下载离线报告」。默认只导出统计，勾选明细会带上错误样本编号、原文、字段、参考值和实际值。复查进度文件另含两版回复与参考答案，恢复后需重新指定原始材料。

<img width="44%" alt="体检报告总览" src="health.png"> <img width="44%" alt="H082 对照" src="health-clue.png">

## 在命令行复现

在仓库根目录运行以下命令，需 Node.js，无需安装模型。

```sh
node tools/promptkit.mjs --compare examples/holdout/a.jsonl examples/holdout/b.jsonl examples/holdout/ratings.pcontract --reference examples/holdout/reference.jsonl --sources examples/holdout/sources.jsonl --report health.html
```

命令会先生成报告，再返回 **1**，表示发现了 3 条新增失败。打开新生成的 `health.html` 查看汇总。要导出明细，改用新的文件名并加 `--details`。程序不覆盖已有文件。示例自带的[报告](health.html)还按实验计划将 200 份输入分为四组。

```sh
node tools/promptkit.mjs --compare examples/holdout/a.jsonl examples/holdout/b.jsonl examples/holdout/ratings.pcontract --reference examples/holdout/reference.jsonl --sources examples/holdout/sources.jsonl --health --summary
```

`--health` 输出文字，搭配 `--json` 输出结构化数据，`--report` 隐含 `--health`。`--summary` 强制仅统计，不能与 `--details` 同用。原有普通对比命令仍然可用。文件可以是按文件名配对的目录，也可以是每行一个 `{"id":"...","text":"..."}` 的 JSONL。所有输入按编号逐一配对，顺序可以不同。原始材料必须与参考答案一起提供。

| 体检建议 | 判断条件 | 对比命令退出码 |
| --- | --- | --- |
| 先别换新版 | 发生从对变错，或严格模式下持续失败项出现新错误 | 1 |
| 还需要复核 | 没有触发上面条件，但仍有失败，或没有提供参考答案 | 0 |
| 本批核对全部通过 | 新版全部通过且提供了参考答案 | 0 |

输入错误或无法写报告返回 2。退出码回答的是「有没有触发对比规则」。`verdict` 还考虑剩余失败和核对范围。即使是 `pass` 也只覆盖这批样本里明确检查过的字段。

## 哪些错误能解释

[MoonBit 代码](../cmd/browser/health.mbt)按检查器报告的错值位置关联字段，保留长小数和大整数的原始数字。支持 JSON Pointer。重复键、缺字段、格式错误由原检查器报告，不从残缺文本猜值。

[线索规则](../cmd/browser/attribution.mbt)支持常见中英文评分、数量、实付金额和编号字段。它会比对显式标注的数值，检查是否与旧值、另一项的数值、均值、退换货之和或已取消的编号吻合。数字关系采用定点计算，仅处理非负普通小数，整数部分最多 12 位，小数部分最多 4 位。材料超过 4096 个 UTF-16 代码单元、标签含混或有多种符合的解释时放弃推断。类型不同则直接说明类型差异。线索只供复核，不参与评分或自动改写。

[第一轮](../examples/paired-run/)提供了设计提示词的依据。[第二轮](../examples/holdout/)测试的是提示词变化，解释规则在观察样本后还做过调整，因此这些结果不能用于估算解释器对未知数据的准确率。两轮分别保留 1,200 和 400 条回复。[独立应用](../integrations/ratings-ledger/)重复使用第一轮的 100 条，未额外计数。

## 离线复验

```sh
node examples/holdout/verify.mjs --check
node tools/health-example.mjs --check
node --test tools/health.test.mjs
node integrations/ratings-ledger/run.mjs --check
```

最后一条还需要 MoonBit 工具链。另可运行 `node integrations/ratings-ledger/run.mjs --registry --check` 从 Mooncakes 安装 0.2.24 后核对相同结果，需要网络。新增体检功能随源码、命令行和工作台提供，已发布的库版本保持不变。
