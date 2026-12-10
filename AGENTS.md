# 本项目规矩（DSH 每回合都会读这个文件）

## 一、工作节奏

1. **一次只做一段。** 交付分三段（骨架 → 验证与修复 → 展示），
   每段做完停下报告，等我确认再往下。绝不一次性写完全部。
2. **每段开头先看 `PROGRESS.md`**，确认上次做到哪。别凭记忆假设。
3. **每段结束必须更新 `PROGRESS.md`**：这轮做了什么、没做什么、下一步做什么、卡在哪。

## 二、改动前必须说清

- 任何改动前先说：改哪个文件、为什么改、影响什么。
- 新增文件可以自主；**修改 `DESIGN.md` 里定死的 API 签名，必须先问**。
- 删文件、改目录结构、换技术方案，一律先问。

## 三、不许自作主张

- 不擅自扩大范围。第一版不做的事（语义判定、条件分支、循环、多语言、网络请求）
  **一条都不许加**，哪怕你觉得"顺手就能做"。
- 想加新功能，先说，等我点头。
- 不许为了"跑通"而把测试用例改宽松，或不许绕过失败用例。

## 四、验证标准

- **跑测试必须真跑**，贴真实输出。不许说"应该能过"、"逻辑上没问题"。
- 说"完成"之前，对着 `PROJECT.md` 里的**交付标准**逐条自查，缺哪条直说。
- 提交前跑完整 `moon test`，失败就停下修，不许 commit 半坏的代码。

## 五、上下文管理（大项目防遗忘）

- **决策写进文件，不要只留在对话里。** 定下一个设计，立刻落进 `DESIGN.md`。
- 每段结束落 `PROGRESS.md`。
- 上下文被压缩 / 新开会话时，开场就 `读 DESIGN.md 和 PROGRESS.md 再继续`。
- 每隔一段时间用三句话复述："项目现在是什么、做到哪、下一步做什么"——不许看上文。

## 六、范围里的"好项目"标准

评审不看功能多，看这四条：

1. **边界清晰** —— 一句话能说清输入输出
2. **可靠测试** —— 每条规则有正反用例
3. **完整文档** —— 别人五分钟能跑起来
4. **真实可用性** —— 删掉界面，库照样能用

## 七、提交习惯

- 每做完一个能跑通的小块就 commit 一次。
- commit message 写清做了什么，别写 "update"、"fix"。
- 不许攒一整天再提交。

## 八、诚实

- 卡住了就说卡在哪、哪条规则过不去、试过什么。不许糊。
- 做不到的当场说，不许硬编一个假实现骗过测试。
- 不确定的标出来，让我决定。

---

# Project Agents.md Guide

This is a [MoonBit](https://docs.moonbitlang.com) project.

You can browse and install extra skills here:
<https://github.com/moonbitlang/skills>

## Project Structure

- MoonBit packages are organized per directory; each directory contains a
  `moon.pkg` file listing its dependencies. Each package has its files and
  blackbox test files (ending in `_test.mbt`) and whitebox test files (ending in
  `_wbtest.mbt`).

- In the toplevel directory, there is a `moon.mod` file listing module
  metadata.

## Coding convention

- MoonBit code is organized in block style, each block is separated by `///|`,
  the order of each block is irrelevant. In some refactorings, you can process
  block by block independently.

- Try to keep deprecated blocks in file called `deprecated.mbt` in each
  directory.

## Tooling

- `moon fmt` is used to format your code properly.

- `moon ide` provides project navigation helpers like `peek-def`, `outline`, and
  `find-references`. See $moonbit-agent-guide for details.

- `moon info` is used to update the generated interface of the package, each
  package has a generated interface file `.mbti`, it is a brief formal
  description of the package. If nothing in `.mbti` changes, this means your
  change does not bring the visible changes to the external package users, it is
  typically a safe refactoring.

- In the last step, run `moon info && moon fmt` to update the interface and
  format the code. Check the diffs of `.mbti` file to see if the changes are
  expected.

- Run `moon test` to check tests pass. MoonBit supports snapshot testing; when
  changes affect outputs, run `moon test --update` to refresh snapshots.

- Prefer `assert_eq` or `assert_true(pattern is Pattern(...))` for results that
  are stable or very unlikely to change. For snapshot tests that record
  structured debugging output, derive `Debug` and use `debug_inspect`, rather
  than deriving `Show` for debugging. For solid, well-defined results (e.g.
  scientific computations), prefer assertion tests. You can use
  `moon coverage analyze > uncovered.log` to see which parts of your code are
  not covered by tests.
