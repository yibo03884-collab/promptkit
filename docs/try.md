# 试试 promptkit

**[下载演示 ZIP](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip)**　·　**[在 GitHub 反馈](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml)**　·　[English](#english)

## 先试两笔订单

1. 在电脑上解压 ZIP，双击里面的 `demo.html`。下载后可断网操作，无需安装或填密钥。
2. 点 **逐笔核对**。两版都答对一笔，但新版把耳机实付的 **13.18 元**写成了 **13.81 元**。
3. 保留预填的 `13.18`，点 **复查副本**。副本两笔都通过，原始结果保留。

## 想换成自己的场景？

- **先核对一条**。展开「用自己的两版回答试试」，填正确值、旧版回复和新版回复，点「核对这条」。例如正确值和旧版是 `13.18`，新版是 `13.81`。编号有前导零时选「文字或编号」。核对多个字段时选 JSON，正确值只写要核对的字段。点「清空」移除本次输入。
- **批量核对**。在演示里打开 **完整工作台 → 版本对比 → 样本、契约与严格模式**。给「原版本」和「新版本」各选一组同名文本文件，每个文件放一条回复。按自己的字段修改「对比契约」，点 **运行对比**。要核对具体值，再选一组同名的「参考答案」。文件留在本机。
- **在 MoonBit 项目里接入**。从 [Mooncakes](https://mooncakes.io/docs/yibo03884-collab/promptkit) 安装包，按[接入示例](../README.mbt.md)导入并运行测试。只下载了包选「还没跑起来」，只跑过仓库示例选「只试了内置示例」。

## 不好用也欢迎说

[打开试用反馈](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml)，用 GitHub 登录后选三项。按实际体验选进度和结果，再决定是否允许作者在公开文档中匿名引用你的补充。卡住、看不懂、结果不对或不适用都可以直接选。补充说明可留空。

**反馈会公开你的 GitHub 账号和内容**，即使选择不允许引用也一样。请勿提交原始材料、模型回复、日志、密钥、个人信息或截图。

## English

1. [Download the ZIP](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip), extract it and double-click `demo.html`. Click **逐笔核对** to spot the incorrect amount (13.81 instead of 13.18). Keep 13.18 and click **复查副本** to recheck a copy. Both orders should pass.
2. For one pair, open **用自己的两版回答试试** and enter a reference, an old answer and a new answer. The selector supports numbers, text and JSON objects. Click **核对这条**. For a batch, open **完整工作台 → 版本对比 → 样本、契约与严格模式**. Select matching filenames for the two versions, adjust the contract and click **运行对比**. Supply matching reference files to check values. For MoonBit integration, see the [package example](../README.mbt.md).
3. [Leave feedback](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml) with your GitHub account. Choose how far you got, what happened and whether we may quote your optional note. Errors and negative feedback are welcome. **Your account and issue are public**, even if you decline quotation. Leave out data, model replies, logs, keys, personal information and screenshots.
