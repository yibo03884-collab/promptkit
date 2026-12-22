# 同一个模型，两种提示词，40 条回复

## 看一笔真实的回归

[离线报告](../../docs/review-run.html)可以下载后双击。打开时，浏览器在本机用 promptkit 的 WebAssembly 再检查 40 条已保存的回复。点「看下一处新增问题」切换样本，点「看工具的局限」检查第 09 条评分。

输入是为测试编写的 [20 条中文商品评论与两种提示词](inputs.json)，没有使用客户数据。输出是模型在本机逐条生成的[简短提示词回复](a.jsonl)和[详细提示词回复](b.jsonl)。每一行保留编号、推理库返回的 responseText 和停止原因。共 40 条，全部保留，均以 eogToken 正常结束。另有一组早期的[人工构造边界样本](../../docs/regression-report.md)，不计入本次统计。

| 按项目已有的评论摘要规则检查 | 简短提示词 A | 详细提示词 B |
|---|---:|---:|
| 无错误，允许警告 | 12 / 20 | 10 / 20 |
| 建议修复后无错误 | 12 / 20 | 10 / 20 |
| 有代码围栏提示 | 20 | 0 |
| 摘要过短 | 8 | 10 |

A 使用简短字段说明。B 同时增加类型说明、举例并提出更具体的摘要长度要求。两边使用同一份[既有检查标准](../contract/review.pcontract)，摘要长度均按 40 至 200 个 Unicode 码点计算。符合检查标准与完全遵循提示词有区别。A 中的代码围栏可识别并提取，因此只计警告。两边都有 7 条持续失败样本，严格比较按错误码和完整消息记录变化，其中 5 条出现新诊断，消息里的实际长度变化也会计入。

- 01、05、18 从通过变为失败。以 01 为例，摘要从 52 字缩到 39 字，刚好差一个字。工具没有自行编补内容。
- 08 从失败变为通过。摘要长度从 31 字增加到 49 字。
- 09 两次都通过了格式检查。原评论是 3.5 分，B 却输出 3 分。检查标准只要求评分是数字，因此这个错误需要额外对照输入。

同一小模型的这组观察不能说明详细提示词通常更差。例子、措辞、长度要求同时改变，未隔离各因素的影响。结果也不能推断线上正确率、实际用户量或其他模型表现。

## 无需下载模型即可复查

在仓库根目录执行以下命令。第一条预期退出 1，因为出现了三条新增失败。第二条检查离线报告是否与保存的输出和当前引擎一致。第三条运行包含逐项断言的集成测试。

    node tools/promptkit.mjs --compare examples/review-run/a.jsonl examples/review-run/b.jsonl examples/contract/review.pcontract --strict --summary
    node examples/review-run/build.mjs --check
    node --test tools/integration.test.mjs

若要重新生成报告，执行 node examples/review-run/build.mjs。需先在根目录构建好 dist/promptkit.wasm，仓库已附预构建文件。报告专门展示这两批已保存的样本。日常比较其他数据请使用[通用工作台](../../dist/promptkit.html)。

## 生成记录

2026-12-22，Windows x64，Node.js 26.14.0。模型来自 [Qwen 官方仓库的固定版本](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67)，文件 qwen2.5-0.5b-instruct-q4_k_m.gguf，SHA-256 为 74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db。权重未纳入本项目。

独立实验目录使用 node-llama-cpp 3.22.4、@node-llama-cpp/win-x64 3.22.4、stdout-update 4.0.1。CPU 四线程、上下文 1024、贪心解码、种子 42、每条最多 220 个生成 token。每条评论都新建会话，未使用约束语法、工具或重试。加载时推理库提示对词元 128247 的控制类型作了覆盖。完整独立复跑一次，两批 JSONL 与首轮逐字节一致。不同环境或版本的生成结果仍可能变化。

以下是采集脚本的记录。仅重做生成实验时，才需要单独准备以上推理环境，将模型另存为 qwen.gguf，并把 inputs.json 复制到空白实验目录。实验目录不得已有 a.jsonl 或 b.jsonl。该脚本未接入产品或自动测试，回放不需要推理依赖。

~~~js
import {getLlama,LlamaChatSession} from "node-llama-cpp";
import {appendFileSync,readFileSync,writeFileSync} from "node:fs";
const {system,prompts,reviews}=JSON.parse(readFileSync("inputs.json","utf8"));
const llama=await getLlama({gpu:false,build:"never",progressLogs:false});
const model=await llama.loadModel({modelPath:"qwen.gguf"});
const context=await model.createContext({contextSize:1024,threads:4});
const settings={temperature:0,seed:42,maxTokens:220,trimWhitespaceSuffix:false};
for(const key of ["a","b"]){
  const name=key+".jsonl";
  writeFileSync(name,"",{flag:"wx"});
  for(const [i,review] of reviews.entries()){
    const id=String(i+1).padStart(2,"0");
    const sequence=context.getSequence();
    const session=new LlamaChatSession({contextSequence:sequence,systemPrompt:system});
    const answer=await session.promptWithMeta(prompts[key]+"\n评论："+review,settings);
    appendFileSync(name,JSON.stringify({id,text:answer.responseText,stop:answer.stopReason})+"\n");
    console.log(key,id,answer.stopReason,answer.responseText.length);
    session.dispose({disposeSequence:true});
  }
}
await context.dispose();
await model.dispose();
await llama.dispose();
~~~
