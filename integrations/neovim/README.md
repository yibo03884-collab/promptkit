# 在 Neovim 里验收一笔退款

需要 Neovim 0.11.5 和 Node.js 18 以上。在仓库根目录按[退款示例](../../examples/policy/README.md)打开两个文件。自动化验证用真实的 Neovim 进程，不改用户配置或保存缓冲区。

```sh
nvim --headless --noplugin -i NONE -u examples/policy/neovim.lua -O examples/policy/refund.pcontract examples/policy/refund.reply.json -c "luafile integrations/neovim/verify.lua"
```

自动测试等到 C018，补上凭证，改为取消单并确认 C019，写错条件触发 P020，再恢复规则、关闭文件并检查旧诊断已清除。失败时退出码非零。该命令只用于新启动的测试进程。
