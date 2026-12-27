# 试试 promptkit

**[下载演示 ZIP](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip)**　·　**[在 GitHub 反馈](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml)**　·　[English](#english)

## 先试两笔订单

1. 在电脑上解压 ZIP，双击里面的 `demo.html`。下载后可断网操作，无需安装或填密钥。
2. 点 **逐笔核对**。两版都答对一笔，但新版把耳机实付的 **13.18 元**写成了 **13.81 元**。
3. 保留预填的 `13.18`，点 **复查副本**。副本两笔都通过，原始结果保留。

## 表格核对

在演示顶部点 **试算 200 组**。小屏幕请展开 **用一张表，批量核对两版回答**，点 **试算 200 组评分**。每个标记对应一行，顺序和原表相同。点红叉看改错的那一行，点「改错」查看所有从对变错的行。可用方向键切换标记。点 **H082** 看模拟原文，商品分是 1.5，新版填了和客服评分一样的 4。

想核对自己的记录，点「返回输入 → 清空」。可以直接复制下面三行，连表头一起粘贴，选「数字或金额」，点 **核对整张表**。

```csv
编号,正确值,旧版,新版
A01,13.18,13.18,13.81
A02,42.21,42.12,42.21
```

两版都答对一笔。A01 从对变错，A02 从错变对。点 A01 定位到输入框中的这一行，试把最后一个数改为 13.18，再核对一次。原文件保持不变。点击「下载统计报告」得到一份可离线打开的 HTML，只含统计和建议，分享前仍应确认数字可以公开。

### 从 Excel 复制或选文件

- 复制四列时要带表头，列名和顺序与上面相同。也可用 `id,expected,before,after`。编号用于识别这一行，不能重复。每行只核对一个正确值。要比对多个字段，请用下方的 JSON 或完整工作台。
- 从表格软件直接粘贴，或选择 UTF-8 的 CSV、TSV、TXT。Excel 工作簿可以另存为 CSV UTF-8。支持双引号包裹字段，字段内一个双引号写成两个。文件可以有 BOM，支持 CRLF、LF 和 CR。空行跳过，编号和正确值不能为空。列数不符时按记录的起始行报错。
- 数字按十进制值核对，使用英文小数点，可以用科学计数法。请去掉千位逗号、货币符号和单位。编号、带前导零的值用「文字或编号」。长编号请先在表格软件中设为文本，已被软件舍入的数字无法恢复。忽略首尾空白，文字按剩下的内容逐字比较。
- 空回复或数字模式下的非数字回复都计错。保留空单元格所在的列。题目缺少正确值会暂停整表核对。更改内容或核对方式后，需重新核对。自带模拟原文只随内置试算出现，自有表格即便同名也不会关联。
- 每批最多 500 条，每格最多 4,096 个 UTF-16 代码单元，整张表最多 131,072 个，包含表头、分隔符和换行。文件读取上限 512 KiB。浏览器的文本框会统一换行，文件直接导入时沿用原换行，手动编辑后按文本框核对。

### 命令行和自动检查

在仓库根目录运行，使用 Node.js 和随仓库分发的 MoonBit WebAssembly。无需登录或调用模型。

```sh
node tools/promptkit.mjs --sheet number examples/holdout/scores.csv --summary
```

示例只比较商品评分，沿用原有实验的 400 条回复。预期 178 → 185，新增失败 3 条，退出码 1。没有新增失败时返回 0，即使仍有两版都错的行。输入或写文件失败返回 2。文本比较把 `number` 换成 `text`。默认仅输出统计。使用 `--report new.html` 另存到新文件。`--details` 会附上新版失败明细，可能包含私人信息，不能与 `--summary` 合用。

## 想换成自己的场景？

- **先核对一条**。展开「用自己的两版回答试试」，填正确值、旧版回复和新版回复，点「核对这条」。例如正确值和旧版是 `13.18`，新版是 `13.81`。编号有前导零时选「文字或编号」。核对多个字段时选 JSON，正确值只写要核对的字段。点「清空」移除本次输入。
- **批量核对**。在演示里打开 **完整工作台 → 版本对比 → 样本、契约与严格模式**。给「原版本」和「新版本」各选一组同名文本文件，每个文件放一条回复。按自己的字段修改「对比契约」，点 **运行对比**。要核对具体值，再选一组同名的「参考答案」。文件留在本机。
- **在 MoonBit 项目里接入**。从 [Mooncakes](https://mooncakes.io/docs/yibo03884-collab/promptkit) 安装包，按[接入示例](../README.mbt.md)导入并运行测试。只下载了包选「还没跑起来」，只跑过仓库示例选「只试了内置示例」。

## 不好用也欢迎说

[打开试用反馈](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml)，用 GitHub 登录后选三项。按实际体验选进度和结果，再决定是否允许作者在公开文档中匿名引用你的补充。卡住、看不懂、结果不对或不适用都可以直接选。补充说明可留空。

**反馈会公开你的 GitHub 账号和内容**，即使选择不允许引用也一样。请勿提交原始材料、模型回复、日志、密钥、个人信息或截图。

## English

**Spreadsheet comparison.** Select **试算 200 组** for the recorded scores or **用一张表，批量核对两版回答** to paste your own rows. Include the header `id,expected,before,after`. Paste from a spreadsheet or choose a UTF-8 CSV or TSV file. Each ID must be unique and each reference nonempty. Use **数字或金额** for decimal numbers or **文字或编号** for exact text and leading zeros. Outer whitespace is trimmed. A blank reply fails. Click **核对整张表**, then an ID to locate the corresponding line. Up to 500 records, 4,096 UTF-16 units per cell and 131,072 per sheet. Browser exports contain aggregate statistics only.

The command `node tools/promptkit.mjs --sheet number examples/holdout/scores.csv --summary` returns 1 for new failures, 0 for none, or 2 for bad input. Use `text` for strings. Only use `--details` if private failure data may be shared. It conflicts with `--summary`.

1. [Download the ZIP](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip), extract it and double-click `demo.html`. Click **逐笔核对** to spot the incorrect amount (13.81 instead of 13.18). Keep 13.18 and click **复查副本** to recheck a copy. Both orders should pass.
2. For one pair, open **用自己的两版回答试试** and enter a reference, an old answer and a new answer. The selector supports numbers, text and JSON objects. Click **核对这条**. For a batch, open **完整工作台 → 版本对比 → 样本、契约与严格模式**. Select matching filenames for the two versions, adjust the contract and click **运行对比**. Supply matching reference files to check values. For MoonBit integration, see the [package example](../README.mbt.md).
3. [Leave feedback](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml) with your GitHub account. Choose how far you got, what happened and whether we may quote your optional note. Errors and negative feedback are welcome. **Your account and issue are public**, even if you decline quotation. Leave out data, model replies, logs, keys, personal information and screenshots.
