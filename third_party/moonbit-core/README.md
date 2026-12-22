# third_party/moonbit-core

| 项 | 内容 |
|---|---|
| 上游 | `moonbitlang/core`（MoonBit 标准库） |
| 版本 | `1.0.0-rc2+ca74ebe6d`（随 MoonBit 工具链 `moon 0.1.20261207` 安装，见上游 `moon.mod` 与 `moon version`） |
| 来源 | <https://github.com/moonbitlang/core> |
| 许可证 | Apache-2.0（`LICENSE` 为上游许可证逐字副本，`NOTICE` 为上游 NOTICE 逐字副本） |
| 本仓库改了什么 | 上游源码未改。构建后统一 JS 十次幂常量表中指数的前导零，详见 [验证记录](../../docs/validation.md) |

浏览器和 Node 文件检查使用的 `dist/promptkit.wasm` 同样编入了 MoonBit 标准库。发布时随附根目录和此目录的声明与许可证。

## 为什么这里要放一份上游声明

`dist/cli.js` 是 `moon build --target js --release` 的发布版本，里面既编进了本项目的代码，也编进了它调用的标准库代码。
标准库里有若干移植自第三方的实现，它们的归属声明原本只写在标准库源码的 `NOTICE` 里，并不会随 `dist/cli.js` 一起走：

- `core/internal/strconv/strconv_eisel_lemire*.mbt` —— Eisel-Lemire 十进制↔浮点转换，改编自 Go 1.26.2 的 `internal/strconv/atofeisel.go` 与 `pow10tab.go`（BSD-3-Clause，Copyright 2009 The Go Authors）
- `bigint/arith_wide.mbt`、`bigint/bigint_wide.mbt` —— 改编自 Go 的 `math/big`
- `double/`、`float/`、`math/` 下的若干文件 —— 改编自 musl、fdlibm、V8、FreeBSD（MIT / Sun / BSD 类许可）
- `random/random.mbt` —— 改编自 Go 的 `math/rand/v2`
- `async/websocket/utf8_dfa.mbt` —— 改编自 Orson Peters 的 Shift-DFA（Zlib）

按 Apache License 2.0 第 4 条（尤其是 4(d)：若上游作品带有 NOTICE 文件，衍生作品分发时必须随附其中的归属声明），
本仓库把上游 `NOTICE` 的**完整可读副本**随附在：

- 仓库根 `NOTICE`（顶部是本项目自己的声明，分隔线之后是上游 NOTICE 全文，未删改）
- 本目录 `NOTICE`（上游 `NOTICE` 逐字副本）
- 本目录 `LICENSE`（上游 Apache-2.0 许可证逐字副本）
- `dist/cli.js` 文件头的 banner（指向上述文件）

这三个路径都已写进 `package.json` 的 `files`，随 `npm pack` 的 tarball 一起分发。

## 怎么复核

```bash
# 本目录 NOTICE 与上游是否一致（把 <MOON_HOME> 换成你的 MoonBit 安装目录）
fc /b third_party\moonbit-core\NOTICE <MOON_HOME>\lib\core\NOTICE
# dist/cli.js 里确实编进了标准库
grep -c -i "eisel" dist/cli.js
```
