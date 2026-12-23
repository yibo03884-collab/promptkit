# 0.2.15 逐条修改后复查

在「逐条核对」中编辑当前失败样本。编辑不会自动采用其他样本的修复建议。后台线程使用本次对比的原契约和同一编号的参考答案复查编辑文本，只在该条通过后把文本和复查结果一起放进会话中的修改记录。已通过的样本不能通过此入口改写。评分示例第 09 条提供快捷试改，用户文件只支持主动输入。

副本从原始比较结果或用户已选的批量试修结果合成，逐条修改优先。复用未变的检查结果，按原严格模式重新统计新增失败、持续失败中的新错误和通过率。可撤销最近一次手动修改，也可以暂时返回原结果。更换输入、切换模式或重新运行会结束本次对比。默认统计只增加修改数量，下载副本才保存完整样本。MoonBit 公共接口与命令行不变。

# 0.2.14 按原因逐条核对

在工作台的版本对比中，直接使用当前比较结果建立待核对列表。新版未通过的样本按新增失败、持续失败中出现新问题、其他持续失败分组，组内沿用对比表顺序。按错误码筛选时，同一条样本在同一原因下只算一次。警告不计入。原始统计仍按诊断次数汇总，不改命令行和 MoonBit 接口。

清单会同时显示当前输出及已提供的参考答案。下载只导出当前原因下的样本编号和输出原文，按新版输入顺序保存，不附带参考文件或原版输出。关闭或更新输入后清空清单。工作台可将随包的两版评论回复、参考评分和契约载入空白示例，在本机走与用户文件相同的检查流程。

# 0.2.13 数字试修前核对精度

旧版修复会保留数字的原始写法，但下游按双精度读取时可能舍入。新增 @check.is_repairable_number，复用参考答案的十进制规范化逻辑。将原数字与 Double 转回的十进制写法比较，数值不一致、非有限值、超过安全整数范围或无法规范化时，保留原字符串。数字类型的默认值也使用相同条件。转换成功时仍写入原数字字面量，保留小数位和指数写法。

类型不符仍报 C004，可能损失精度时补充人工核对提示。已是数字的值按原有规则校验，min/max 仍使用双精度。这个检查针对十进制读写往返，不保证后续运算精确。既有公共接口签名不变。

# 0.2.12 在副本上批量试修

浏览器工作线程按编号对齐两版样本，再用同一个 MoonBit Wasm 实例逐条复查新版失败项的修复建议。仅当输出确有改动且再次通过契约和所给参考答案时，才将改动写入内存副本。原版结果和未改动的检查结果可以复用。复查完成后按原严格模式重新计算回退与新增错误。输入变化会使整次对比失效。

表格按原版顺序显示，JSONL 副本按新版输入顺序导出，只含 id 和 text。副本报告在 preview 中标注试修数量与原始统计，避免把修复后的结果算进原始通过率。导出原文需要单独点击。MoonBit 公共接口与命令行行为不变。

# 0.2.11 保存核对报告

首次核对时保留一份 MoonBit 核对结果。逐笔或批量更正后复用这份初始结果，与当前结果按订单号配对。更正只影响金额不符的行，已更正数由初始与当前金额不符笔数之差得出。撤销最后一步后，当前状态即初始状态。手动修改或更换表格会重置起点。

报告模块只读核对结果。默认统计视图只读取 counts，不序列化订单行、金额、原始表格或撤销记录。用户勾选明细后才按编号展示结果，所有文本都经过 HTML 转义。预览使用隔离的 iframe，下载直接使用相同的 HTML，不依赖脚本或外部资源。关闭预览时清除预览内容。

# 0.2.10 可撤销的订单更正

工作台先列出两张表中编号相同且金额不同的订单，初始不勾选。确认时按当前两张表重新核对，从原单提取所选金额。一次遍历只修改对应行的金额文本，使用 MoonBit 复查整张候选表。选中编号重复、缺失或已匹配，或复查发现匹配数增量不等于所选数时，整批不写回。

每次成功操作只在内存中保存变动行的位置和前后文本。撤销之前验证对应行仍与记录匹配，恢复原有金额写法、行序和分隔符后重新核对。手动输入或更换表格时丢弃记录。命令行仍只读。

# 0.2.9 订单金额核对

`@suite.reconcile_orders` 接收两份已拆列的数据。网页和命令行用 web/orders.mjs 识别表头、检查订单号字符和处理格式。MoonBit 独立拒绝空表、超过 500 笔、空白或重复编号以及不符合金额格式的输入。按编号精确匹配，先输出原单顺序，再追加多单。保留金额原文，缺失的一侧在 JSON 报告中为 null。

金额使用 Int64 的分值。每笔整数部分最多 12 位，小数部分最多 2 位。500 笔的单侧合计最多 49,999,999,999,999,500 分。多写累计每行正差，少写累计负差绝对值，净差等于多写金额减去少写金额。缺失的一侧仅计算差值时按零计，是否通过由订单号和逐行金额共同决定。每次更正都对当前两张表重新计算。整表合计和差值不进入仅统计导出。

# 0.2.5 按样本核对指定字段

新增独立的 @check.check_reference，六个既有库接口签名保持不变。输入为参考对象和原始回复。参考对象按字段或 JSON Pointer 选择标量，参考值不参与生成或修复。无效参考以 Err 返回，模型回复不符合参考时返回带错误位置的报告。解析器保留的数字原文用来规范化符号、有效数字和十进制指数，避免浮点舍入掩盖细微差异。

Wasm 接口使用 Unicode 码点数分隔两段输入。命令行与网页共用同一评估函数，显式提供参考答案时增加一组检查。修复建议仍由原契约生成，候选结果必须通过参考复查。0.2.5 中禁用带参考值的缩减。0.2.6 起支持，详见下文。原单核对、未提供参考答案的调用不受影响。

# 0.2.4 原单核对

网页和命令行共用 web/orders.mjs。每张表先走已有订单检查，通过 MoonBit 校验和可复查的格式转换后再配对。按订单号精确匹配，保留前导零和大小写。两位以内的小数在右边补零，以十进制文本比较，不舍入、不求浮点差值。输入存在歧义时中止。仅在用户逐笔确认后更正页面里的 AI 表格，原单只读，保留上一次更正前的表格以供撤销。命令行只读，汇总报告通过白名单构造。六个库接口保持不变。

# 0.2.3 订单检查入口

网页将两列表格逐行映射到固定的订单契约。输入适配层负责列数、编号重复、可复制字符以及小数位。MoonBit 负责校验对象和尝试数字字符串转换。只有转换通过复查且金额逐字匹配去掉包装的候选值，页面才显示建议。确认后仅替换目标单元格，再对整批复查。金额不舍入、不汇总、不猜测退款含义。订单模式限制每批 500 笔，使用独立引擎实例，版本对比与单条检查继续在 Worker 内运行。六个库接口不变。

# 0.2.2 批量输入

目录仍按文件名配对，JSONL 按 id 配对。web/samples.mjs 为命令行和页面提供同一个读取器。只解析外层记录，把原始 text 直接送给 MoonBit，保留不完整的输出和原始排版。空文件或重复编号中止检查，防止误用内置演示或覆盖样本。对齐后沿用同一套检查、修复、严格比较和统计逻辑，六个库接口保持不变。

# 0.2.1 设计增补

校验保持原有六个函数签名。契约编译拒绝重复修饰符与等价路径。检查遇到多段候选 JSON 时保守拒绝。数字转换和默认值插入在提交建议前检查错误多重集，已有错误可保留，新增错误会否决这一步。

失败样本先按行缩减，再利用 JSON 解析器保留的字符位置，尝试删除成员或数组尾项。数组只删尾部，以免改变其余元素的索引。结构阶段最多复查 96 个候选，每次成功后重新解析。保留错误级别、编码和消息的多重集，不要求位置不变。

版本比较默认只阻止通过变为失败，严格模式额外检查持续失败样本里的新增错误。网页导出默认只保留统计，使用白名单建立新的报告对象。

# 0.2.0 设计增补 · 2026-12-22

保留原有六个库函数签名。Field 增加可选 minimum 和 maximum，使用 Field::new 构造可获得默认值，手写记录需补上两个字段。R3 同时检查数值闭区间。新增以斜杠开头的 JSON Pointer，普通字段名保持字面意义。

R6 采用 Thompson NFA 搜索，无捕获。R7 的全局规则递归访问字符串值。重复键保留在解析树中并在校验时拒绝。缩减保留错误码和消息的多重集。输入是已保存输出，模型调用与语义评估不在范围内。

cmd/browser 导出 push、compile、evaluate 和 at，经 Unicode 码点传递输入及报告。每个实例保存一份当前契约，编译失败即清空。Node 与网页共用 web/engine.mjs，主机负责按文件名配对及统计，所有单条判定由 MoonBit 执行。批量比较只阻止新增失败，严格模式使用 --suite。

以下为 0.1.0 历史设计，当前规则以 README 与测试为准。

# DESIGN.md —— promptkit 设计定稿

> 本文件里的 **API 签名** 和 **契约格式** 是先定死的。要改，先问我。

## 1. 项目结构

```
promptkit/
├── AGENTS.md              # 协作规矩
├── PROJECT.md             # 项目背景与赛事信息
├── DESIGN.md              # 本文件：设计定稿
├── PROGRESS.md            # 进度日志（每段追加）
├── SUBMISSION.md          # 报名文案
├── README.md              # 对外说明
├── moon.mod.json
├── src/
│   ├── diag/              # 诊断：错误码、位置、人可读渲染
│   ├── contract/          # 契约解析：.pcontract → Contract
│   ├── check/             # 规则引擎：8 条可判定规则
│   ├── repair/            # 自动修复
│   ├── suite/             # 批量回归 + 收敛
│   └── snapshot/          # 快照对比 + diff
├── cmd/
│   └── cli/               # 命令行入口
├── web/                   # WASM demo（第三段才做）
├── examples/
│   ├── contract/          # 示例契约
│   └── samples/           # 示例样本
└── testdata/
```

## 2. 核心数据类型

```moonbit
pub struct Pos {
  offset : Int      // 0-based 字符偏移
  line   : Int      // 1-based
  column : Int      // 1-based
}

pub enum Severity { Error; Warning; Info }

pub struct Diag {
  code    : String   // 如 "P001"、"C003"
  msg     : String
  pos     : Pos?
  severity: Severity
}

pub struct Field {
  name     : String
  ty       : FieldType
  required : Bool
  default  : String?        // 修复时填的默认值
  enumvals : Array[String]? // 枚举取值
  minlen   : Int?
  maxlen   : Int?
  pattern  : String?        // 正则
  banned   : Array[String]? // 禁用词
}

pub enum FieldType { TString; TNumber; TBool; TArray; TObject; TNull; TAny }

pub struct Contract {
  version  : String
  fields   : Array[Field]
  snapshot : String?        // 逐字快照
  semantic : Array[SemanticStub]  // 第一版恒 returns Skipped
}

pub struct Report {
  ok       : Bool
  passed   : Int
  failed   : Int
  diags    : Array[Diag]
}

pub struct SuiteReport {
  total    : Int
  passed   : Int
  passrate : Double
  failures : Array[Failure]
}

pub struct Failure {
  sample_id : String
  diags     : Array[Diag]
  minimal   : String?   // 收敛后的最短复现
}

pub struct RepairResult {
  output   : String
  applied  : Array[String]   // 做了哪些修复
  leftover : Array[Diag]     // 修不了的
}

pub struct DiffEntry {
  kind : DiffKind   // FirstDiff | Equal
  pos  : Pos
  old  : String
  new  : String
}
```

## 3. 对外 API（定死）

```moonbit
pub fn compile_contract(source : String) -> Result[Contract, Array[Diag]]
pub fn check(contract : Contract, output : String) -> Report
pub fn repair(contract : Contract, output : String) -> RepairResult
pub fn run_suite(contract : Contract, samples : Array[Sample]) -> SuiteReport
pub fn minimize(contract : Contract, failing : Sample) -> Sample
pub fn diff_snapshot(old : String, new : String) -> Array[DiffEntry]
```

- 返回**数据结构**，不返回拼好的字符串。
- 渲染成人可读文本是 CLI 那一层的事。

## 4. 契约文件格式（第一版）

`*.pcontract`，极简行式语法，不用 YAML（避免引依赖）：

```
# 注释行
version 1
field title    string required
field views    number required min 0
field tags     array  optional
field kind     string required enum news,blog,docs
field summary  string required minlen 50 maxlen 300
banned 竞品A
banned 竞品B
pattern ^[\u4e00-\u9fa5].*
snapshot "示例快照内容"
```

解析失败必须给出 `line` / `column` 和人能看懂的话。

## 5. 第一版规则清单（8 条，一条不多一条不少）

| 编号 | 规则 | 说明 |
|---|---|---|
| R1 | JSON 合法性 | 识别前后多余包裹（```json 围栏、说明文字） |
| R2 | 必需字段 | required 的字段必须出现 |
| R3 | 类型 | string / number / bool / array / object / null |
| R4 | 枚举 | 取值在白名单内 |
| R5 | 长度 | 字符数 minlen / maxlen |
| R6 | 正则 | pattern 完全匹配 |
| R7 | 禁用词 | 出现即失败 |
| R8 | 快照 | 逐字对比，给出首个差异位置 |

## 6. 自动修复能力（只做能确定修的）

| 修复 | 例子 |
|---|---|
| 剥壳 | `` ```json {...} ``` `` → `{...}` |
| 提取 JSON 片段 | 说明文字里夹着的 `{...}` 抽出来 |
| 数字字符串转数字 | `"views": "12"` → `"views": 12` |
| 统一引号 | 中文引号 → 英文引号（仅在 JSON 结构内） |
| 补默认值 | 有 `default` 的缺失字段补上 |

修不了的一律进 `leftover`，不许乱猜。

## 7. 最小收敛策略

以样本为单位，逐行删除后重跑：
- 删除某行仍失败 → 保留删除
- 删除某行后通过了 → 该行必须保留

迭代到不再变化为止。这是经典的 delta debugging，简单可靠。

## 8. 技术边界

- **不联网**，不调用任何模型，不读环境变量里的密钥
- **无第三方依赖**（除 MoonBit 标准库），自己写 lexer / parser
- 不引入 JSON 库以外的任何生态依赖

## 9. 待定（等我拍板，别自己定）

- 包名与模块名最终叫什么
- 仓库挂在哪个账号下
- 是否需要 web demo（第三段再议）

## 带参考值的失败样本精简

`@check.Reference::parse` 校验一次参考答案，`Reference::check` 可反复检查候选回复。`@suite.minimize_with_reference(Some(contract), sample, expected)` 分别比较原契约和参考检查的诊断，逐组保留严重性、错误码、消息和重复次数，位置允许改变。传入 `None` 时只比较参考诊断，适合做摘录。接入示例见 [consumer.mjs](tools/consumer.mjs)。

两个模式都只尝试删除对象成员和数组末项，沿用原文切片。错误值若为容器，锁定整个值。每次接受删除后重新解析位置，每次调用最多尝试 96 个候选。语法错误、重复键等无法可靠定位的数据保留原文。网页与 CLI 仅在存在值冲突且成功缩短时展示摘录。汇总不含摘录。

## 离线复查演示

独立报告与工作台使用同一个页面生成函数。工作台只内嵌一份 Wasm，打开演示时才把引擎放入隔离的演示页面。演示仅读取随包发布的模拟评论、模型输出与手工整理的参考值，无法读取工作台表单。

「试改」只为固定的 09 号详细提示词回复提供。先确认该条能逐字往返 JSON 编解码，再在副本上改变评分，重新调用同一个批量比较函数。原始结果和副本分开显示。其他数据依旧通过现有工作台、CLI 和 MoonBit 库核对。

## 批量输入与参考诊断

网页和 CLI 分开保留原契约、参考检查两组结果。合并时用原契约已有的错误码和位置识别共同的解析诊断。每个缺失字段均定位到根对象，必须保留完整的 C016 列表。严格比较继续按错误码、消息和出现次数识别新增错误，忽略行列移动。

JSONL 先由 JSON.parse 验证语法，再比较顶层键数与原文顶层分隔冒号的数量，检测包括转义别名在内的重复字段。只对外层记录做这项检查。模型正文留给 MoonBit 处理。文件读取严格校验 UTF-8。向 Wasm 传入字符前先校验两段文本，避免传入部分数据后才发现孤立代理码元。
