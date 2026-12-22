# promptkit · 模型输出契约与版本回归测试库

**参赛方向**　开发者工具与基础组件

**项目仓库**　https://github.com/yibo03884-collab/promptkit

**0.2.3 代码与演示**　[开发分支](https://github.com/yibo03884-collab/promptkit/tree/feature/jsonl) · [离线网页](dist/promptkit.html)

**版本与许可**　0.2.3 · Apache-2.0

## 问题

一批订单抽取结果从四条通过两条变为通过三条，能放心上线吗？新版修好了两条，第四条金额却从数字改成了字符串。只看汇总比例容易漏掉这次变化。

## 方法

使用 MoonBit 编写契约解析、JSON 检查、正则匹配、修复和失败样本缩减。使用者提供一份契约和两组已保存的输出，按文件名或 JSONL 编号配对。工具定位原先通过、现在失败的样本，给出错误位置与可复查的修复建议。命令行可以在持续集成中阻止新增失败，严格模式还能发现原先就失败的样本里新增的错误。浏览器端用 WebAssembly 在本地运行，默认只导出统计。项目不调用模型，不判断语义正确性。

## 技术与验证

- 0.2.2 用 1,000 组构造样本验证了按编号对比。两批通过率都是 50%，仍识别出 250 条新增失败。详见[验证记录](docs/validation.md)。
- JSON Pointer 定位嵌套对象和数组。正则使用 Thompson NFA，重复分组通过状态去重处理。缩减过程保留诊断码、消息与重复次数。对 160 条构造的单行 JSON，结构缩减后总字节数从 14,925 降至 4,105，全部保留原诊断。
- 0.2.1 在 [Windows 和 Linux](https://github.com/yibo03884-collab/promptkit/actions/runs/51065073613) 上的 JS、Wasm、Wasm-GC、Native 调试版和发布版均通过 142 项测试。另有 12 项集成测试和独立 MoonBit 模块接入验证。
- 从公开的 Hermes 合成训练集提取 500 条工具调用，另构造 500 条错误变体。对非空函数名及参数对象的结构检查与 JSON.parse 加 Ajv 判定一致。另加围栏的 100 条示例均准确还原。详见 [验证记录](docs/validation.md)。

## 演示与归属

双击 dist/promptkit.html，点击「一键修复并复查」，再切换至「版本对比」查看订单 04 的变化。也可粘贴两列订单，检查缺失金额和重复编号。也可按 README 使用 CLI 或生成离线 HTML。

项目由参赛者使用 AI 辅助开发。结构规则参考 JSON Schema 与 JSON Pointer，缩减参考 delta debugging。编译产物包含 MoonBit 标准库，随附根目录与 third_party/moonbit-core 下的归属声明及许可证。外部语料不随项目分发。
