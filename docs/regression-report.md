> 0.1.0 的命令行展示存档。0.2.0 仍验证相同的 13 个直接通过和 14 个修复后通过，输出排版及缩减判据已更新。见 [本版验证](validation.md)。

# 回归报告 · 20 条人工构造的边界样本

> 这一页是「拿真实场景跑一遍」的记录，不是设计文档。数字和输出都是现跑的。

## 场景

电商评论摘要：给一条商品评论，要求模型回一段结构化 JSON（商品名、评分、是否推荐、类目、摘要、
优缺点列表）。摘要要 40–200 字、类目必须落在白名单里、商品名不能以空格开头、不许出现广告法禁用词。

契约：`examples/contract/review.pcontract`

```
version 1
field product string required pattern ^[一-龥A-Za-z0-9]
field rating number required
field recommend bool required
field category string required enum 数码,家居,服饰,食品
field summary string required minlen 40 maxlen 200
field pros array optional
field cons array optional
banned 绝对,第一,100%
```

八个字段、八条规则全在用：R1 JSON 合法性、R2 必需字段、R3 类型、R4 枚举、R5 长度、
R6 正则、R7 禁用词、R8 快照（本契约没开快照，所以 R8 恒过）。

## 样本

`examples/regression/` 下 20 个 `.txt`，每个文件模拟一种常见回复。另见[独立采集的模型输出](../examples/review-run/)。
覆盖的形态：`第一次` 这种正常中文、`4.5` 小数评分、评分 0、空数组、带前后说明文字的围栏块、
两倍行距、英文品牌名、纯散文没 JSON、类型错、枚举越界、摘要太短、命中禁用词、商品名前导空格。

> 说明：这些样本是按真实失败形态人工构造的固定样本，跑的时候不联网、不调用模型。

## 结果

```
$ node tools/promptkit.mjs --suite examples/regression examples/contract/review.pcontract
── 批量回归：20 个样本
  ✓ 01_airpods_ok.txt  8/8
  ✓ 02_air_fryer_ok.txt  8/8
  ✓ 03_minimal_fields.txt  8/8
  ✓ 04_long_summary.txt  8/8
  ✓ 05_decimal_rating.txt  8/8
  ✓ 06_rating_zero.txt  8/8
  ✓ 07_emoji_in_text.txt  8/8
  ✓ 08_empty_arrays.txt  8/8
  ✓ 09_chinese_punctuation.txt  8/8
  ✓ 10_fenced_ok.txt  7/8
  ✓ 11_trailing_text.txt  7/8
  ✓ 12_whitespace_heavy.txt  8/8
  ✓ 13_all_fields.txt  8/8
  ✗ 14_missing_summary.txt  7/8
  ✗ 15_rating_is_string.txt  7/8
  ✗ 16_category_unknown.txt  7/8
  ✗ 17_summary_too_short.txt  7/8
  ✗ 18_banned_word.txt  7/8
  ✗ 19_pattern_violation.txt  7/8
  ✗ 20_prose_only.txt  0/1

通过率：13/20 = 65.0%
```

exit code 1（有样本没过）。

7 个失败样本各自只破一条规则，定位都精确到行列：

| 样本 | 破的规则 | 具体报错 |
|---|---|---|
| `14_missing_summary` | R2 | `error[C003] 1:1 缺少必需字段 "summary"` |
| `15_rating_is_string` | R3 | `error[C004] 3:13 字段 "rating" 期望 number，实际是 string` |
| `16_category_unknown` | R4 | `error[C005] 5:15 字段 "category" 的取值 "运动" 不在白名单内（数码/家居/服饰/食品）` |
| `17_summary_too_short` | R5 | `error[C006] 6:14 字段 "summary" 长度 10 小于 minlen 40` |
| `18_banned_word` | R7 | `error[C008] 6:14 字段 "summary" 命中禁用词 "绝对"` |
| `19_pattern_violation` | R6 | `error[C007] 2:14 字段 "product" 的值不匹配正则 /^[一-龥A-Za-z0-9]/` |
| `20_prose_only` | R1 | `error[C001] 1:1 这里需要一个 JSON 值` |

两个「带警告但算通过」的样本值得单独看：

- `10_fenced_ok`：整段被 ` ```json ` 围栏包着 + 前后各有一句人话。围栏里的 JSON 本身没问题，
  所以 R1 记一条 **warning**（`C002`），`ok` 仍为 true —— 这就是「能自动剥掉的噪声不该判死」。
- `11_trailing_text`：JSON 后面跟了一句「以上是我根据评论整理的结果。」，同样只警告。

## 自动修复能救回多少

对 20 个样本逐个跑单样本模式（`--suite` 之外的另一条路）：

```
合规：13 / 20
自动修复即可救回：1 / 20   （15_rating_is_string："4.5" → 4.5）
必须人改：6 / 20
```

也就是说 65% 直接过、70% 修一遍能过、剩下 30% 是模型真的没按契约来（漏字段、枚举乱填、
摘要太短、说禁用词、整段散文）。

这一条也解释了自动修复的边界：它只做**文本层**的事（剥壳、补默认值、数字字符串转数字、
统一引号），不会替你编内容 —— 摘要短了它不会扩写，枚举错了它不会猜你想要哪个。

## 最小复现长什么样

失败样本会被 delta debugging 删到「错得一样」的最小文本。例如 `14_missing_summary`：

```
最小复现：{
  "product": "电动牙刷",
  "rating": 4,
  "recommend": true,
  "category": "数码",
  "pros": [],
  "cons": []
}
```

原始样本里的 `summary` 被删掉之后，报的还是同一条 `C003`，所以它留下来了 ——
这正是要给人看的东西：**问题不在别处，就在少了一个字段**。

判据用的是「诊断签名多重集完全一致」（含重复个数）。早先用去重集合时，收敛会一路删到
`{"pros":[],"cons":[]}`：报的确实是 C003，但已经跟「少写 summary」没关系了。

## 怎么复现这一页

```bash
moon build --target js
node tools/promptkit.mjs --suite examples/regression examples/contract/review.pcontract
# 单个样本（含自动修复段）
node tools/promptkit.mjs examples/contract/review.pcontract examples/regression/18_banned_word.txt
```
