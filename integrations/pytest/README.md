# 把 promptkit 接到现有 Python 测试

从仓库根目录在虚拟环境中运行，另需 Node.js 18 以上。调用随仓库提供的离线 CLI，无需模型或服务器。

```sh
python -m pip install pytest==8.4.2
python -m pytest -q integrations/pytest
```

把 [conftest.py](conftest.py) 中的 `check_reply` fixture 加入自己的测试目录，设置环境变量 `PROMPTKIT_CLI` 指向本仓库 `tools/promptkit.mjs` 的绝对路径。传入回复原文，不要先解析再转成 JSON，否则会丢失重复键和包裹信息。

```python
def test_warehouse(check_reply):
    report = check_reply(
        "version 1\nfield qty number required",
        '{"qty":84}',
        expected={"qty":84},
    )
    assert report["ok"]
```

默认拒绝附言和代码围栏。要接受可提取的包装，可显式传 `allow_wrappers=True`。每次用临时目录写入本地测试文件，用后清理。运行错误和业务失败分开处理。报告可能含原文，敏感业务不要把完整报告打印到 CI 日志。这是项目自建集成，未声称 pytest 项目或第三方用户采用。
