# promptkit

**两版都答对一半，该换新版吗？** promptkit 是用 MoonBit 写的模型输出测试库。它能按编号对比两版回复，检查格式和指定的参考值，找出原本答对、后来答错的样本。

**[▶ 观看实操视频（3 分 24 秒）](https://cdn.jsdelivr.net/gh/yibo03884-collab/promptkit@9e4b85a7c8895ea203893d0aa42e51bd22d634cb/docs/promptkit-demo.mp4)**　·　[下载 MP4（GitHub，约 18 MB）](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/docs/promptkit-demo.mp4)

改了提示词，答对的题更多了，为什么还要保留原稿？从 00:16 跟着核对三条商品评分，00:54 查错答线索，01:14 看补例子后的复测结果。跟着视频操作时，下载下方互动演示，解压后打开 `demo.html`，往下滚动到「用一张表，批量核对两版回答」。

**[下载互动演示](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip)**　·　[用自己的数据试试](docs/try.md)　·　[试用反馈](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml)　·　[English](README.en.md)　·　[Mooncakes](https://mooncakes.io/docs/yibo03884-collab/promptkit)　·　[验证数据](docs/validation.md)　·　[项目说明](SUBMISSION.md)　·　[设计](DESIGN.md)

![两版各答对一笔。新版改对了水杯，却把耳机实付 13.18 元抄成 13.81 元。点击复查，试改副本两笔都通过。](docs/demo.gif)

下载后解压，双击 `demo.html`，点 **逐笔核对**，再点 **复查副本**。也可以把金额改成 `13.19` 试试。单个文件包含工作台、实验记录和评分应用的复核结果，断网可用，无需安装或填写密钥。

### 收货盲测 · 新版到底多过 14 单，还是少过 53 单？

打开演示，点「翻开原单」切换两种收货规则。200 张模拟原单由同一本地模型各答两次。要求原文能直接读成 JSON 时，通过数从 135 降到 82。允许去掉代码围栏，再核对单号和数量时，从 142 升到 156。点开 **R067**，原单的 84 件被填成 80 件，两种规则都能抓到。

![R067 的原单、模型原始回复与两版结果](docs/receipts.png)

[逐条对比 Python jsonschema](examples/receipts/)时，两边拿到相同格式约束和相同参考值，控制围栏处理方式后，400 条判定全部一致。promptkit 还会按编号指出新版改坏了哪几单，保留原文供复查。数据来自预先固定的模板和单个模型，不能用来推断一般准确率。

```sh
node examples/receipts/replay.mjs --check
```

**118 张不合格的单子，都要人工看吗？** 这批新版回复中，74 张去掉包装后通过了格式和参考值复查。剩下 44 张保留原文，R067 也在其中。[重现这次清洗](examples/receipts/#把通过项与待核对项分开)只需本地文件。处理后的结果单独计数，原始成绩仍为 82/200。

本仓库的命令行检查、`--suite`、`--clean` 和 `--compare` 可加 `--reject-wrappers`，把外层说明或围栏警告 C002 当成错误。与 `--strict` 各自独立，不能与 `--health` 或导出 HTML 合用。已有 [pytest 测试](integrations/pytest/)可直接调用命令行，编辑时可用 [Neovim 实时诊断](integrations/neovim/)。这些是项目提供的接入示例。

### 用自己的任务试试

**退款单缺凭证，能提前发现吗？** [用五笔订单试试](examples/policy/)。写下「已付款且退款时必须有凭证」，在编辑器里就能看到漏项。批量处理会另存修好的副本和待核对清单，单条检查还能搜索最短复现。

**有一张表就能试。** 点「试算 200 组」，再点 **H082**。手机上先展开「用一张表，批量核对两版回答」，点「试算 200 组评分」。商品得了 1.5 分，新版填了 4 分，刚好是客服的分数。要核对自己的记录，点「返回输入 → 清空」，从 Excel 复制「编号、正确值、旧版、新版」四列和表头，点「核对整张表」。[表格示例](examples/holdout/scores.csv) · [表格用法](docs/try.md#表格核对)

想检查自己的回答，展开 **用自己的两版回答试试**。填入正确值、旧版和新版，点「核对这条」。可选数字、文字和 JSON 字段，输入只在当前页面处理。[反馈表](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml)是公开的，不会自动带入样本。

订单金额是手写的模拟案例。切换到「商品评分」或「退货工单」可以查看模型实测原文。每个场景特选一组退步和一组改善，50% 只代表这两组。试改仅在副本中生效。

## 正确率从 89% 升到 92.5%，为什么先别换？

![表格按原顺序标记 200 组评分，H061、H082 和 H094 从对变错。点 H082 可核对商品和客服的分数。](docs/sheet.png)

表格只核对评分。下载演示后点 **体检报告**，还能检查商品编号和评分范围。我们根据上一轮的错答补了一句提示，要求分清商品和服务评分，改分时只取最终值。再用 200 份新材料让同一个模型各答两次。新版多答对 7 条，却把原本答对的 3 条答错了。只查格式，三条都发现不了。

| 打开演示后试一试 | 看到的结果 |
| --- | --- |
| **完整工作台 → 版本对比 → 试用 200 组实测** | 在本机重算 400 条回复。点「逐条核对 → 下一条」，H082 应为商品分 1.5，模型填了与客服评分相同的 4。 |
| **同样是 34 条低分，为什么还要复查？** | 独立评分应用回放前一轮的 100 条回复。发现 3 条一星评价会派给错误的商品，暂停出表，保留 13 条待复核记录。 |

[200 组对照与原始回复](examples/holdout/) · [独立 MoonBit 应用](integrations/ratings-ledger/) · [报告用法与复验命令](docs/health.md)

<details>
<summary>预览体检报告与逐条复查</summary>

<img alt="200 组对比，10 条改善，3 条退步，12 条持续失败" width="46%" src="docs/health.png"> <img alt="H082 的原始材料、参考评分、实际输出和线索" width="46%" src="docs/health-clue.png">

</details>

输入是合成材料，回复来自本机模型。评分应用由本项目作者用公开的 Mooncakes 包接入，未对外派单。报告只核对指定字段，对证据不足的错答明确标出「线索不足」。

安装 Node.js 后，在仓库根目录运行下面的命令即可核对同一张表，无需安装 MoonBit。示例会找出 3 条新增错答，因此按预期返回退出码 1。默认输出统计。自己的表格没有新增错答时返回 0，输入错误返回 2。

```sh
node tools/promptkit.mjs --sheet number examples/holdout/scores.csv --summary
```

## 安装与快速验证

安装 [MoonBit 工具链](https://www.moonbitlang.com/download/)，用 `moon version --all` 查看编译器。本项目用 `moonc v1.0.0-rc3` 验证。下载[源码压缩包](https://github.com/yibo03884-collab/promptkit/archive/refs/heads/main.zip)，解压并进入含 `moon.mod` 的目录。运行 `moon run examples/quickstart`，看到 `C017` 就复现了评分抄错的例子。

在自己的 MoonBit 项目中运行 `moon add yibo03884-collab/promptkit@0.3.0` 安装指定版本，再按[库示例](README.mbt.md)导入契约与检查包。

[Mooncakes 包页](https://mooncakes.io/docs/yibo03884-collab/promptkit) · [库的用法](README.mbt.md) · [独立项目接入](examples/quickstart/) · [自动检查](https://github.com/yibo03884-collab/promptkit/actions/workflows/stable_check.yml)

## 1,200 条回复里，格式检查漏掉了什么？

在 300 条模拟输入上，用同系列两款本地模型分别回答两版提示词。详细版答对 **520 / 600**，简短版答对 **423 / 600**。总数变好，仍有 **12 组从对变错**，其中 7 组的新版格式完全合格。例如第 016 条，商品得了 3 分，详细版却填了快递的 3.5 分。

[下载离线报告](https://github.com/yibo03884-collab/promptkit/raw/main/docs/paired-run.html)后双击，点「下一条」看其他失败。点「查看错值」可复查 85 组里格式合格却填错的 129 条回复。也可查看[实验方法和原文](examples/paired-run/)或在源码根目录离线重算。

```sh
node examples/paired-run/report.mjs --check
```

## 30 秒看一次评分复查

1. 打开[评分演示文件](docs/review-run.html)，点 GitHub 右上角的下载按钮 **Download raw file**，双击下载的文件即可离线使用。
2. 点 **按原评分复查**。第 09 条的原评分为 3.5 分，详细提示词的回复却写成 3 分。只看格式时，这条能通过。
3. 点 **试改为 3.5 分**。工具会在副本上复查全部 40 条回复。详细提示词从 9 条通过变为 10 条通过，仍有 3 条原本通过的摘要太短。点 **撤销试改** 即可退出试验。

![第 09 条的评分差异和副本复查结果](docs/rating-trial.png)

20 条评论由项目模拟，40 条回复由同一个本机模型生成并保存。演示只重放这些数据，不调用模型。原始统计始终保留，试改没有改变模型的实际成绩。可查阅[提示词和实验记录](examples/review-run/)，也可在[离线工作台](dist/promptkit.html)顶部点「体验评分复查」。

## 用 MoonBit 复现第 09 条

安装 MoonBit 后，在源码仓库根目录运行以下命令。默认使用 Wasm，无需网页、Node.js 或模型密钥。

```sh
moon run examples/quickstart
```

```text
rating is a number = true
reference = {"rating":3.5}
rating matches reference = false
C017 字段 rating 与参考答案不一致
sample 09 reduced = {"rating":3}
```

[示例源码](examples/quickstart/main.mbt)只要求评分是数字，3 和 3.5 都能通过。加上参考答案后，程序会从整条回复中删掉商品名、摘要等无关字段，留下仍能复现错误的 `{"rating":3}`。想在自己的项目里用，可按[独立模块接入说明](examples/quickstart/)操作。

## 两版都是 50%，为什么还要拦下来？

打开[离线工作台](dist/promptkit.html)，点 **版本对比 → 样本、契约与严格模式 → 试试订单号对比**。两笔模拟订单都要求订单号为三位数字。

| 样本 | 旧版 | 新版 | 结果 |
| --- | --- | --- | --- |
| 订单-01 | `123` | `12X` | 新增失败 |
| 订单-02 | `45X` | `456` | 已解决 |

点 **逐条核对** 查看订单-01。工具不会猜测 X 应该换成哪个数字。示例只检查格式，若要确认三位数字是否抄对，还需要原单作参考。示例里使用 `^[^\D]{3}$` 复现取反规则，日常可直接写 `^[0-9]{3}$`。

## 把同一类问题放在一起看

打开[离线工作台](dist/promptkit.html)，点 **版本对比 → 核对实测回复**。第 09 条会直接显示原评分 3.5 分和 AI 写的 3 分。点「长度不符」可逐条翻看 10 条摘要。20 条新版回复中有 11 条未通过，第 20 条同时有长度和类型问题，所以各类数量不能直接相加。

![逐条核对中第 09 条的评分差异](docs/failure-review.png)

用自己的文件时，运行对比后点 **逐条核对**。全部列表先显示新增失败，再显示原有失败中新出现错误的样本，最后显示其他持续失败。试修后只列副本中仍未通过的样本。即使没有新增失败，旧问题也能在这里找到。

点 **手动修改**，编辑一条未通过的回复，再点 **复查并保存到副本**。工具按原规则和已提供的参考答案检查这条回复。未通过时保留草稿，原始成绩和副本都不变。通过后点「继续核对」即可处理剩余问题。内置评分示例第 09 条也可以点「试改为 3.5 分」，[查看修改前后](docs/review-edit.png)。

可在对比页撤销最近一次手动修改。「返回原结果」暂时显示原始成绩，点「查看修改副本」可继续。没有提供参考答案时，复查通过仅代表满足规则。

### 找到金额里写错的那一位

在[离线工作台](dist/promptkit.html)点 **单条检查 → 金额差一位**。模拟原单是 89.90 元，AI 抄成了 89.99 元。点 **定位首处差异** 选中第 44 列的 9，或点 **改回 89.90 并复查**，检查通过后可以撤销。

[查看金额示例](docs/snapshot.png) · 这个改回按钮只用于内置模拟订单。核对自己的数据时，逐字对比会把空格和字段顺序变化也算作差异。只关心金额时，使用参考答案核对指定字段。

### 原样核对含引号和换行的回复

在「单条检查」里把以下三行粘贴到「输出契约」，清空可选的参考答案。

~~~text
version 1
field note string required
snapshot {"note":"他说\"收到\"\n保存到 C:\\temp"}
~~~

将第三行从左花括号到右花括号的内容原样粘贴到「待检查的输出」，点「开始检查」应通过。再把 `\n` 改为 `\\n`，检查会指出第一处变化。前者在 JSON 中表示换行，后者表示字面上的反斜杠和字母 n。

直接粘贴单行 JSON 对象时，保留字符串内的转义。整份快照另加一对双引号时，须按契约语法再转义一层。快照按原文比较，即使解析后含义相同，字段顺序、空格和数字写法也会影响结果。

### 误点重新运行后找回修改

在[离线工作台](dist/promptkit.html)点 **版本对比 → 试修并复查 → 运行对比**。这时看到的是原始结果，四笔示例订单中三笔通过。点页面上方的 **找回副本**，复查完成后会回到四笔通过的修改副本。[查看找回入口](docs/recovery.png)

在同一个标签页重新运行、换输入、恢复示例或切换模式时，工作台会在内存中暂存最近 3 份不同的修改副本。未修改的对比不会占用名额。有多份时先从列表中选择。恢复一份时，当前已修改的副本也会暂存。「移除这份暂存」只清掉选中的内存记录，不影响已下载的文件。

### 关掉页面后继续核对

1. 在「逐条核对」窗口点 **保存进度**，下载 promptkit-review.json。这里保存会记住当前分组和样本。也可在对比页保存整次对比。
2. 下次打开[离线工作台](dist/promptkit.html)，点 **版本对比 → 打开进度**，选刚才的文件。工作台会重新检查输入和已保存的修改，再[恢复对比与撤销记录](docs/review-progress.png)。若有参考答案，可在恢复后补选原始材料，匹配成功后直接点「逐条核对」。已有修改和撤销记录会保留。进度文件不含原始材料。
3. **刷新或关闭页面会清空暂存**。要长期保留，请先手动保存进度。未通过复查的草稿不会暂存或写入文件。

### 旧进度里有一条改错了，其他的还能用吗？

点 **版本对比 → 样本、契约与严格模式 → 试试恢复旧进度**。示例中有 3 笔模拟订单，旧版接受了 `45X`，但规则要求三位数字。点 **恢复通过的修改** 后，第 1、3 笔修改保留，第 2 笔回到原始回复 `45`，等你核对。点 **取消** 或按 Esc 会保留当前页面。

- 手动修改要重新通过规则及已提供的参考答案。自动修复还要和本次计算的结果逐字相同。
- 如果只剩部分修改可用，工作台会列出将跳过的样本编号。确认后可另存进度，新文件不会带回跳过的修改。原文件不会被改写。
- 如果上次核对的位置已失效，确认后返回对比页。编号缺失、修改记录冲突或所有修改都无法恢复时，工作台会拒绝导入，当前工作保持不变。

**进度文件含两版原文、契约、参考答案及已确认的修改，请妥善保管。** 只要处理好的新版输出时，选「下载副本」，每条只含 id 和 text。只分享统计时，使用默认的「导出 JSON」。

**下载这组** 会按新版顺序保存所选原因下的全部样本，每行只有 id 和 text。文件含输出原文，不附加参考答案或原版本。它是一个子集，可用于单独测试。重新做两版对比时，两边和参考文件的编号必须一致。

## 一次试修多条输出

打开[离线工作台](dist/promptkit.html)，点 **版本对比 → 试修并复查**。示例中，第 4 笔金额从字符串 "5" 改成数字 5，新版通过数从 3/4 增至 4/4。点 **返回原结果** 就能看到模型原先的表现。

- 只在副本中替换复查通过的输出。已通过的、无法修复的、与参考答案冲突的都原样保留。没给参考答案时只能确认符合规则。
- **导出 JSON** 默认只含统计，试修报告里同时保留原始统计。**下载副本（含原文）** 会保存全部新版样本，按新版顺序每行保留 id 和 text 两个字段。可以把这个 JSONL 文件重新选为新版本。请妥善保管其中的原文。

[查看试修后的对比表](docs/repair-preview.png)

### 为什么有些数字不自动修？

在「版本对比」的默认示例中点 **试试长小数 → 试修并复查**。[两笔模拟金额](docs/precision.png)都带引号，只有第一笔会转换。

| 原文 | 副本 | 原因 |
| --- | --- | --- |
| "89.90" | 89.90 | 双精度读写后数值相等，转换时保留末尾的 0 |
| "89.900000000000001" | "89.900000000000001" | 读成双精度再输出会得到 89.9，保留原文供人工核对 |

MoonBit 项目可用 @check.is_repairable_number(raw) 预检一个数字字符串。类型不符依然报 C004，有精度风险时会补充说明。

## 用参考答案抓住格式正确的错值

只想试一条时，在[离线工作台](dist/promptkit.html)中打开「单条检查」，点击「评分抄错示例」。参考答案只含一个字段，模型回复可以有更多字段。把输出的 3 改成 3.50 再点「开始检查」，就能看到核对通过。

    {"rating":3.5}

在「版本对比」中展开「样本、契约与严格模式」，分别选择 [a.jsonl](examples/review-run/a.jsonl)、[b.jsonl](examples/review-run/b.jsonl) 和 [ratings.jsonl](examples/review-run/ratings.jsonl)，将[评论检查规则](examples/contract/review.pcontract)粘贴到「对比契约」后运行。命令行可以复现相同实验。

    node tools/promptkit.mjs --compare examples/review-run/a.jsonl examples/review-run/b.jsonl examples/contract/review.pcontract --reference examples/review-run/ratings.jsonl --strict --summary

预期结果是 4 条新增失败，退出码 1。去掉 --reference 和紧跟它的路径即可对比原有的 3 条新增失败。--suite 也可以使用同一份参考文件。单条检查使用 --reference 指定一个 JSON 对象文件。批量模式使用目录或 JSONL，每个编号对应一个参考对象，编号集合须与待测样本完全相同。

- 对象的键可以是顶层字段名，也可以是 JSON Pointer。比如 {"/items/0/price":19.9,"available":true} 同时核对嵌套价格和顶层布尔值。值支持字符串、数字、布尔值和 null，保留类型差别。
- 在路径中，键名里的 `~` 写成 `~0`，`/` 写成 `~1`。例如要核对 `{"a/b":{"~1":2}}`，参考答案写成 `{"/a~1b/~01":2}`。路径只解码一次。写错转义时会提示修正规则或参考答案，避免误判模型。[验证示例](docs/validation.md)
- 数字按原始十进制值核对，3.50 等于 3.5，字符串 "3.5" 与数字不同。数值必须先通过既有有限数解析，显式指数绝对值上限为 1,000,000。缺失字段报 C016，值不同报 C017。空对象、重复路径、互相冲突的路径或其他无效参考输入会中止检查并返回 2。
- 核对按样本增加一组检查。修改建议须通过同一份参考答案复查，工具不会直接复制标准答案。启用参考核对后，完整报告里有两种可选结果。**参考字段摘录**（`referenceExcerpt`）只复现参考值错误，可能省略其他必填项。**精简样本**（`minimal`）同时保留原契约和参考核对的全部诊断。无法缩短时对应项为 `null`。只核对指定字段，参考值本身仍需核实。普通比较仍只拦截从通过变成失败的样本，严格模式也会拦截原来就失败的样本新增的错误诊断。
- MoonBit 调用方可使用 @check.check_reference(expected, output)。Err 表示参考无效，Ok 内的报告描述输出是否符合参考。可运行 [独立接入示例](tools/consumer.mjs) 复查。

## 两版都没通过，怎么看出新版更差？

[这笔订单](examples/missing-fields/)的原版漏了订单号，新版还漏了金额。两边通过率都是 0%，普通对比报告新问题，严格模式会拦截这次变化。在工作台「版本对比」里展开设置，分别选择 before.jsonl、after.jsonl 和 expected.jsonl，把 rule.pcontract 的内容粘贴到「对比契约」，勾选「严格模式」并运行。也可以执行下方命令。

    node tools/promptkit.mjs --compare examples/missing-fields/before.jsonl examples/missing-fields/after.jsonl examples/missing-fields/rule.pcontract --reference examples/missing-fields/expected.jsonl --strict

预期退出码为 1。「本次新增」只标在金额旁。样本原先就没通过，所以「新增失败」条数仍为 0。

![订单号原先就缺失，金额是新漏填的字段](docs/missing-fields.png)

## 一笔订单写了两个金额，能自动修吗？

下载并打开[离线工作台](dist/promptkit.html)，点 **版本对比 → 看看金额冲突**。两笔模拟订单会在副本里自动复查。

- 订单 01 的回复是 `{"金额":"89"},"金额":99`。即使参考金额是 89，工具也会保留两处金额，提示人工核对。点 **逐条核对** 查看原文。
- 订单 02 只有格式错误。工具把字符串 `"36"` 转成数字 `36`，复查通过。点 **返回原结果** 可看修改前的两条回复。

## 双击体验订单检查

[打开离线版文件](dist/promptkit.html)，点 GitHub 右上方的 **Download raw file**，下载后双击即可使用。页面内置四组订单示例，不需要安装开发工具。也可以从源码压缩包中直接打开 dist/promptkit.html。

![四条示例订单的通过率从 50% 上升到 75%，第四条却出现新的类型错误](docs/compare.png)

### 合计一样，订单金额也一定正确吗？

打开[工作台](dist/promptkit.html)点「看金额对调示例」。[原单](examples/compare/original.tsv)和[对调后的表](examples/compare/swapped.tsv)各合计 152.20 元。A02 少写了 16.30 元，A03 多写了 16.30 元，合计差值为零。点「批量更正」，勾选「全选」，确认两笔金额后点「确认更正 2 笔」。工作台会按原单复查整张表，点「撤销上一步」可将这两笔一起恢复。

![选择两笔需要更正的订单，对照当前金额和原单金额](docs/batch-correction.png)

你也可以只勾选一笔，或点「取消」保留现状。只有两边都有且金额不符的订单可选。漏单和多单需要单独核实。每次确认算一步，可以连续撤销。点「返回表格」查看原文不会清空撤销记录，手动编辑表格、更换示例或刷新页面会清空记录。操作只在当前页面生效。

![两笔订单金额对调，原单和 AI 表合计相同](docs/swapped.png)

    node tools/promptkit.mjs --reconcile examples/compare/original.tsv examples/compare/swapped.tsv --json

退出码为 1。完整报告中的 `totals` 给出原单合计、AI 表合计、多写、少写和净差。每行的 `delta` 等于 AI 金额减原单金额。漏单的金额计入少写，多单的金额计入多写。金额为零的漏单或多单仍会报错。所有差值保留两位小数，以字符串传递。用 `--summary` 时不输出金额或编号。

MoonBit 项目可直接调用 `@suite.reconcile_orders(original, observed)`，每张表是订单号与纯数字金额字符串组成的二元组数组，金额单位为元。接入示例见[独立客户端](tools/consumer.mjs)。

### 怎样保存核对结果？

在「原单核对」里点「保存核对报告」，可预览并下载独立的 HTML 文件。默认只保存笔数。勾选「包含订单号和金额明细」才会列出每笔订单的原单金额、第一次核对时的金额和当前金额。明细含敏感数据，分享前请检查。关闭预览后再次打开，默认恢复为只含统计。

报告展示保存时的结果。撤销的更正不计入已更正笔数。手动改表或重新粘贴后，下一次核对会成为新的起点。下载[示例报告](docs/order-report.html)即可离线查看或打印。

![模拟订单报告，初次有两笔差异，更正后四笔一致](docs/order-report.png)

### 有两张表，怎么找出 AI 抄错的金额？

打开「原单核对」，点「开始核对」。A02 的金额原本是 36.80，AI 写成了 63.80。两边都是合法数字，只有对照原单才能找出差异。确认后点「改为 36.80」，工具会重新核对两张表，可以撤销上一次更正。

![核对原单后定位 A02 的金额差异](docs/reconcile.png)

要换成自己的数据，点击「粘贴我的两张表」。按订单号精确配对，区分大小写和前导零，忽略行序。两边均须有订单号和金额两列，每张表最多 500 笔。重复编号、缺值、负数等会暂停核对。5、5.00 和 5元 的金额相同。差异清单区分错金额、漏单和多单。漏单与多单需要在表格里手动核实。金额一致只能证明与所给原单相符。

命令行也能使用[原单](examples/compare/original.tsv)和 [AI 表格](examples/compare/output.tsv)。示例有一笔差异，预期退出码为 1。全部相符返回 0，无法核对返回 2。加 --summary 仅输出数量和状态。加 --json 输出完整记录，可能含敏感数据。

    node tools/promptkit.mjs --reconcile examples/compare/original.tsv examples/compare/output.tsv --summary

### 只有一张表，怎么检查格式？

打开「订单检查」，点击「一键修复并复查」。示例订单 A04 的金额从文字 "5" 改为数字 5，可以撤销。想检查自己的表格时，点「粘贴我的订单」，从 Excel 或 AI 回复中复制订单号、金额两列。也可以直接粘贴这三行。

    A01 89.90
    A02 36元
    A03 -20

工具会建议把 36元 改为 36。负数可能是退款，需要对照原单。点「去修改」可以定位原文。所有格式通过后再点「复制到表格」。保留长编号或开头的 0 时，先将目标表格的订单号列设为文本。

![订单检查示例，第四笔的金额需要去掉引号](docs/orders.png)

每次最多 500 笔。支持制表符、空格分列或简单的两列 Markdown 表格。可用「订单号」和「金额」作为表头。金额单位为元，限非负数，整数部分至多 12 位，小数部分至多 2 位。只建议去掉成对的英文双引号、全角 ￥ 或尾部的「元」。重复订单号、缺值、超范围和无法确定的内容留给用户核对。通过检查只表示格式符合这些规则，实际金额仍须核对。

## 在本机启动网页

从仓库根目录运行，只需要 Node.js 18 或更新版本。无需安装包或配置模型密钥。

```sh
node tools/serve.mjs
```

打开 [本地工作台](http://127.0.0.1:8787/web/index.html)，点「版本对比」。示例中订单 02、03 修好了，04 的金额却从数字变成了字符串。打开 04，点击「在单条检查中打开」和「应用修复并复查」。修复只会更新输入框，原文件不变。

双击离线文件也可以演示。以下命令生成包含引擎、界面与许可的单个 HTML，输出路径可改。

```sh
node tools/offline.mjs promptkit.html
```

## 命令行

以下命令在仓库根目录运行。默认使用本地文件。也可以先 `npm pack --offline`，再用 `npx --offline --yes --package=./promptkit-cli-0.3.0.tgz promptkit --demo` 运行自己打的包。

```sh
node tools/promptkit.mjs --demo
node tools/promptkit.mjs examples/contract/news.pcontract examples/samples/good.json
node tools/promptkit.mjs --suite examples/regression examples/contract/review.pcontract
node tools/promptkit.mjs --compare examples/compare/v1 examples/compare/v2 examples/compare/receipt.pcontract --json
```

| 模式 | 退出 0 | 退出 1 |
| --- | --- | --- |
| 单文件 | 无错误，允许警告 | 有校验错误 |
| --suite | 所有样本通过 | 至少一条失败。示例故意保留 7 个失败 |
| --compare | 没有从通过变成失败的样本 | 有新增失败。示例故意引入 04 的错误 |

退出 2 表示用法、文件读取、契约或样本配对有问题。目录只取非隐藏的普通文件，不递归。两组必须非空，文件名或样本 ID 集合必须一致。对比依据是通过状态变化，两个版本都失败的样本归入持续失败，即使错误类型不同。需要阻止任何失败时用 --suite。

三种文件模式均支持 --json。报告包含位置、诊断、建议修复及复查结果。比较报告还含 before、after、regressions、improvements、unchangedFailures 和通过率差值 delta。**完整报告可能含输入内容。** 网页默认导出「仅统计」，CLI 使用 --summary 输出同类汇总，只保留数量、错误码分布、通过状态等信息，不含文件名、诊断消息或样本原文。修复和缩减后的文本也可能保留敏感信息，不能用于匿名化。

### 带 BOM 的文件怎么核对？

网页和命令行都接受带或不带 UTF-8 BOM 的契约、参考答案和样本文件。独立文件开头的一个编码标记不参与比较。把同一条回复分别保存成这两种编码，逐字核对也应通过。

正文里的 U+FEFF 仍然算一个字符。例如订单号中间多出一个不可见字符，快照或参考答案会发现它。网页的差异高亮会显示 U+FEFF，保存进度保留原文。JSONL 的 `text` 是已保存的回复，开头的 U+FEFF 也算正文。

### 每个版本只用一个文件

批量检查和版本对比都支持 UTF-8 的 .jsonl 文件。在「版本对比」页展开「样本、契约与严格模式」，原版本选 [v1.jsonl](examples/compare/v1.jsonl)，新版本选 [v2.jsonl](examples/compare/v2.jsonl)，点击「运行对比」。新版特意倒序排列，仍能找到第 04 号订单。

    node tools/promptkit.mjs --compare examples/compare/v1.jsonl examples/compare/v2.jsonl examples/compare/receipt.pcontract --summary

每行写一个 JSON 对象，id 是不含控制字符的非空字符串，text 是模型原始输出字符串。把原始文本放在 text 里，空回复、换行和损坏的 JSON 都能原样接受检查。

    {"id":"04","text":"{\"order\":{\"id\":\"A04\",\"total\":5},\"status\":\"paid\"}"}
    {"id":"05","text":"回复被截断了\n{"}

按 id 精确匹配，忽略行序。空行、重复编号、同一记录含重复的顶层键、缺失配对或格式错误会中止检查。输入文件必须是有效 UTF-8。记录的 id 和 text 中不能含孤立的 Unicode 代理码元。text 里保存的模型原文仍可包含不合法的 JSON，工具会按样本报告错误。可将一个目录与一个 JSONL 文件对比，此时 id 必须包含对应文件的扩展名。只检查一批数据时，用 --suite 传入 JSONL 路径和契约路径。

### 发现持续失败样本里的新问题

两个版本都失败，仍可能有新的问题。比如旧订单只缺金额，新版同时缺少编号。默认对比会列出这类变化。加 --strict，或勾选网页中的「严格模式」，还会阻止它通过。比较依据是错误码、消息和出现次数，忽略行列和警告。如果实际值改变导致错误消息变化，也会视为新问题。完整报告在 newErrors 里列出这些样本和新增诊断。

    node tools/promptkit.mjs --compare examples/compare/v1 examples/compare/v2 examples/compare/receipt.pcontract --strict --summary

网页支持按文件名和变化类型筛选。点击「查看」对照新版和原版首处不同的行，空片段用 ∅ 显示。单条检查支持撤销刚刚应用的修复，编辑输入、切换模式或更换示例会清空撤销记录。

将下列步骤放进已有的 GitHub Actions 作业，准备好 Node 和两个版本的同名文件后即可阻止新增失败。仓库内的对比示例专门演示失败，请按实际目录调整路径。

```yaml
- name: Check for new output failures
  run: node tools/promptkit.mjs --compare samples/base samples/current rules.pcontract --json > comparison.json
```

## 编写契约

```text
version 1
field /order/id string required pattern ^A[0-9]+$
field /order/total number required min 0 max 10000
field /items/0/name string optional minlen 1
field status string required enum paid,pending
banned 机密,内部专用
```

每行一条指令，整行注释用 #。字段要显式写 required 或 optional。类型支持 string、number、bool、array、object、null、any。

| 规则 | 行为 |
| --- | --- |
| R1 格式 | 顶层为 JSON 对象。识别到围栏或附言时给 C002 警告。重复键报 C013。多余括号、独立字段或单独出现的第二个 JSON 值报 C014 |
| R2 字段 | 普通名字按原样取键。斜杠开头使用 JSON Pointer，数组下标从 0 开始。~1 表示斜杠，~0 表示波浪号 |
| R3 类型和范围 | number 可写 min 与 max，包含端点。按双精度浮点数比较，超出范围报 C012 |
| R4 枚举 | string 可写 enum，值用逗号分隔 |
| R5 长度 | minlen、maxlen 按 Unicode 码点计算 |
| R6 正则 | pattern 放在行尾，默认搜索局部，完整匹配加 ^ 和 $。顶层 pattern 作用于声明过的字符串字段 |
| R7 禁用词 | 字段 banned 检查指定字符串。全局 banned 递归检查所有字符串值，包括未声明字段和数组成员 |
| R8 快照 | snapshot "文本" 只声明一次。比较整段输出，CRLF 视作 LF，忽略末尾换行。C009 标出首处差异，行列从 1 开始，按 Unicode 码点计数。支持 \n 转义 |

**0.3.0 的兼容性变化**　契约文件继续兼容。手写 `Contract` 记录需增加 `conditions: []`。单独一行由多个连续的 JSON 值构成时（例如 `truefalse` 或 `"a""b"`），按多份答案处理并保留原文，带说明的 `truefalse examples` 仍按普通文字处理。

**0.2.25 的兼容性变化**　`enum`、`minlen`、`maxlen`、`pattern` 和字段级 `banned` 只接受 `string` 或 `any`。对 `any` 只检查字符串值。其他声明会报 P006，避免悄悄跳过规则。字段列表用英文逗号分隔，各项内不含空白或逗号。可对单项加英文双引号，例如 `banned "secret",内部`。连续逗号和尾部逗号产生的空项会被忽略，整张列表不能为空。`null` 类型的默认值只能是 `null`。

`pattern` 支持 `\uXXXX` 和成对的 UTF-16 代理项，例如 `^[\u4e00-\u9fa5]`。不支持的字母转义和损坏的代理项会报 C011。CLI 与网页在契约中标出模式的起始位置。库调用方可用 `@check.compile_checked` 一并验证语法和正则。

`\d` 是 ASCII 数字，`\w` 是 ASCII 字母、数字或下划线，`\s` 是 ASCII 空白。大写的 `\D`、`\W`、`\S` 分别表示补集，在方括号内外都生效。区间端点只能是单个字符，`[A-\d]` 会报 C011。若要匹配 A、连字符或数字，可以写 `[A\d-]`。

自带的 Thompson NFA 支持分组、选择、字符类、锚点、常用转义与量词。点号匹配任意单个字符。无捕获、反向引用或环视。分组最多 48 层，单个量词计数最多 4096，模式长度最多 8192 个 UTF-16 单元，另有展开规模上限。

## 使用边界

- 本工具不请求模型，不评估事实准确性或语义。semantic 仅保留记录。对比前应固定样本 ID、输入任务和模型条件。
- 自动修复尝试移除包装、统一结构引号、转换数字字符串、补上明确给定的顶层 default。default 使用单个无空白参数，嵌套路径不支持补值。补入默认值或转换数字会先复查，不接受引入新错误的建议。数值绝对值超过 2^53−1、双精度读写前后十进制值不一致或指数超出支持范围时，跳过数字字符串转换和 number 默认值填充。已是数字的字段及 min/max 仍按双精度校验。复查通过只代表契约满足，仍需核对业务含义。
- 提取包裹中的 JSON 时，程序会拦截额外结构、独立成行的数值串、引号字段、逗号后形如 `y:2` 的字段和已声明或已出现的顶层键的冒号赋值。用等号代替冒号、缺少分隔符且从未声明或出现过的裸键仍可能被视作说明。含逗号和冒号的说明也可能被保守地留给人工核对。中文逗号、不可见分隔符等也会参与边界判断。说明中的 `"字段":` 也可能报 C014，请保留原文核对。普通叙述中的数字仍视作说明，无法判断自然语言是否与 JSON 矛盾。
- 警告不令样本失败。报告的 passed 是通过的规则组数，未启用的组按通过计，格式解析失败则提前结束。整组样本的 passed 是通过的样本数。
- 默认快速缩减与[可选的最短搜索](examples/policy/)分开。无参考时，首个非空白字符就不合语法的纯散文可缩到报错字符为止，要求位置与诊断完全相同。结构化回复先尝试逐行删除，保留数组元素的起始行，再按原始位置删除 JSON 成员或数组末项，第二步最多试 96 次。有参考时只做结构删除，每种结果各试至多 96 次。保留诊断级别、错误码、消息及重复次数，不承诺全局最短。网页和文件模式对超过 100 行或 16,384 个 UTF-16 单元的输入跳过缩减。网页任务 10 秒超时。
- CLI 文件模式和网页运行同一份 WebAssembly。--demo 使用编译后的 JS。两个引擎都由 MoonBit 源码构建。

## 从源码验证

完整构建和测试请在源码仓库运行。`python tools/check-engines.py` 在两个后端跑相同的 20 条构造样本，核对整份报告，随后复查 7 条缩短后的失败样本。加 `--timing` 可在本机复测耗时。

| 0.3.0 发布构建 | 命令行产物（字节） | 每轮 20 条耗时（毫秒） |
| --- | ---: | ---: |
| JavaScript | 536,254 | 1.893 |
| WebAssembly | 154,120 | 2.239 |

以上是一次 Windows 本机测量。各后端先预热，每组跑 100 轮，取 5 组平均耗时的中位数。只计批量检查与失败缩减，排除进程启动、文件读取和契约编译。体积为 `_build` 中未经压缩的 CLI，浏览器模块另计。工具版本和复测方法见[验证记录](docs/validation.md)。

参考工具链为 moon 0.1.20261218。Native 目标另需 C 编译器。

```sh
moon check --deny-warn
moon test --target js
moon test --target wasm
moon test --target wasm-gc
moon build --target js --release
moon build cmd/browser --target wasm --release
node tools/sync-dist.mjs --check
node tools/offline.mjs --check
node --test tools/integration.test.mjs tools/health.test.mjs tools/release.test.mjs
node tools/consumer.mjs
node integrations/ratings-ledger/run.mjs --check
node examples/holdout/verify.mjs --check
node tools/health-example.mjs --check
```

修改代码后先重建两个目标，再运行 `npm run sync-dist` 和 `npm run check-dist`，同步并检查引擎、工作台和实测报告。跨工具链版本可能有字节差异。独立接入示例 [consumer.mjs](tools/consumer.mjs) 在独立模块中导入源码库，使用 Wasm 和 JS 分别验证示例的原始回复与修正副本。

使用 Python 3 和 Node.js 运行 `npm run sync-dist` 可以同时更新两份演示页面和 ZIP 下载。持续集成会核对生成的页面、压缩包和实际样本。

使用 Python 3.12 或更新版本运行 `python tools/check-npm-package.py`，可检查 npm 包中两种语言的首页链接、命令行和独立客户端。运行 `python tools/check-package.py`，可在临时目录解压 `moon package` 的产物，验证文件清单、库测试、示例输出，并在另一模块编译包说明中的代码。全过程无需发布权限。

## 许可证

Apache-2.0。JS 与 Wasm 均包含 MoonBit 标准库的编译代码。再分发请保留 [LICENSE](LICENSE)、[NOTICE](NOTICE) 和 [上游声明与许可证](third_party/moonbit-core/)。离线 HTML 内嵌声明。外部测试语料不随项目分发。
