# 在另一个 MoonBit 项目中核对评分

[main.mbt](main.mbt) 只调用 promptkit 的公开接口。回复取自 [B 版输出](../review-run/b.jsonl) 的第 09 条，[参考值](../review-run/ratings.jsonl)来自模拟评论的原评分。两段输入直接写在示例里，方便复制到自己的程序中试用。

## 从 Mooncakes 安装

在另一个已有的 MoonBit 项目根目录运行 `moon add yibo03884-collab/promptkit@0.2.24`。新建 `quickstart` 子目录，复制本目录的 `main.mbt` 和 `moon.pkg`，然后在项目根目录执行 `moon run quickstart`。输出应与下方的本地接入方式一致。

## 用两个本地模块运行

以下步骤使用本地源码，无需发布包。准备一个空目录，将下载的 promptkit 源码放入其中的 `library` 目录，确保能看到 `library/moon.mod`。在同一级创建 `client` 目录。

1. 在 `client/moon.mod` 写入下面的模块声明。

```moonbit
name = "sample/client"
version = "0.1.0"
import { "yibo03884-collab/promptkit@0.2.24", }
```

2. 创建 `client/quickstart`，把 [moon.pkg](moon.pkg) 和 [main.mbt](main.mbt) 原样复制进去。
3. 在包含 `library` 和 `client` 的目录运行以下命令。

```sh
moon work init library client
cd client
moon run quickstart
```

程序先打印 `rating is a number = true`，再显示评分与参考值不一致，最后输出 `sample 09 reduced = {"rating":3}`。试着只在新项目的 `main.mbt` 中将 `reply` 的 `"rating":3,` 改成 `"rating":3.5,`，再次运行 `moon run quickstart`。最后一行应当变为 `rating matches reference = true`。

## 换成自己的数据

- `@contract.compile_contract` 编译字段规则。多条回复可以复用同一份规则。
- `@check.check` 负责格式检查。`@check.Reference::parse` 解析你提供的参考答案，`reference.check` 只核对指定字段。
- `@suite.minimize_with_reference` 尝试缩小失败样本，同时保留规则和参考值诊断。缩减结果仍可能含原文，分享前请检查。

在 promptkit 仓库根目录运行 `node tools/consumer.mjs`，可以自动建立临时工作区，核对第 09 条原文，并在独立模块中分别运行两种评分。原始样本保持不变。
