// web/app.mjs —— 页面这边只做三件事：抓输入、喂给编译出来的 cli.js、把输出贴回 DOM。
// 判定逻辑一行都没写在这里，全在 MoonBit 库里。

const CLI_URL = "../_build/js/debug/build/cmd/cli/cli.js";

const $contract = document.getElementById("contract");
const $output = document.getElementById("output");
const $report = document.getElementById("report");
const $verdict = document.getElementById("verdict");
const $hint = document.getElementById("hint");
const $run = document.getElementById("run");
const $fix = document.getElementById("fix");
const $sample = document.getElementById("sample");

const GOOD_CONTRACT = `version 1
field title string required
field views number required
field tags array optional
field kind string required enum news,blog,docs
field summary string required minlen 50 maxlen 300
banned 竞品A
`;

const GOOD_OUTPUT =
  '{"title":"月报","views":12,"tags":["内部"],"kind":"news","summary":"' +
  "这是一段足够长的摘要，用来满足 minlen 50 的要求，说明这次回归测试确实跑到了长度规则。" +
  "再补一点字，确保字符数超过五十个，不然自己就过不了自己的规则。" +
  '"}';

const MESSY_OUTPUT = `好的，这是结果：
\`\`\`json
{
  "title": 123,
  "views": "12",
  "kind": "video",
  "summary": "太短"
}
\`\`\`
希望有帮助。`;

// 每次运行都重新注入 <script>，让编译产物重新执行一遍。
// cli.js 本身是自包含的（没有 require / import），只通过 process.env 取输入。
function runOnce(contract, output) {
  return new Promise((resolve) => {
    const lines = [];
    const realLog = console.log;
    let exitCode = null;
    let failure = null;

    console.log = (...args) => {
      lines.push(args.map((a) => String(a)).join(" "));
    };

    // 编译产物会检查 typeof process：给它一个假的就够了。
    // argv 里不带用户参数，它就会去读 PK_CONTRACT / PK_OUTPUT。
    globalThis.process = {
      argv: ["promptkit-web", "cli.js"],
      env: { PK_CONTRACT: contract, PK_OUTPUT: output },
      exit: (code) => {
        exitCode = code;
      },
      stdout: { write: (s) => lines.push(String(s)) },
    };

    // MoonBit 的 @env.exit 在 JS 后端是「先记退出码，再 panic」，
    // 所以脚本跑完必定抛一个空错误 —— 那是正常收尾信号，不是失败。
    const onError = (ev) => {
      const msg = ev.message || String(ev.error || ev);
      if (lines.length === 0 && msg) {
        failure = msg;
      }
    };
    window.addEventListener("error", onError);

    const script = document.createElement("script");
    script.src = `${CLI_URL}?t=${Date.now()}`;
    script.onload = () => {
      console.log = realLog;
      window.removeEventListener("error", onError);
      script.remove();
      resolve({ lines, exitCode, failure });
    };
    script.onerror = () => {
      console.log = realLog;
      window.removeEventListener("error", onError);
      script.remove();
      resolve({
        lines,
        exitCode: null,
        failure: "加载编译产物失败：先在本目录跑 `moon build --target js`",
      });
    };
    document.body.appendChild(script);
  });
}

function verdictOf(exitCode) {
  if (exitCode === 0) return ["ok", "合规（退出码 0）"];
  if (exitCode === 1) return ["bad", "有 Error（退出码 1）"];
  if (exitCode === 2) return ["bad", "契约本身编不过（退出码 2）"];
  return ["warn", "没拿到退出码"];
}

async function submit() {
  $run.disabled = true;
  $fix.disabled = true;
  $verdict.textContent = "跑着…";
  $verdict.className = "";
  $report.textContent = "";

  const res = await runOnce($contract.value, $output.value);

  $run.disabled = false;
  $fix.disabled = false;

  if (res.failure && res.lines.length === 0) {
    $verdict.textContent = "出错";
    $verdict.className = "bad";
    $report.textContent = res.failure;
    return;
  }

  const [cls, text] = verdictOf(res.exitCode);
  $verdict.textContent = text;
  $verdict.className = cls;
  $report.textContent = res.lines.join("\n") || "(没有输出)";
}

$run.addEventListener("click", submit);

// 「先试自动修复」：把输出换成修完的文本，再跑一次体检。
$fix.addEventListener("click", async () => {
  $hint.textContent = "正在调用 @repair.repair…";
  const res = await runOnce($contract.value, $output.value);
  const text = res.lines.join("\n");
  const marker = "修完合规：";
  const at = text.indexOf(marker);
  if (at >= 0) {
    $output.value = text.slice(at + marker.length).split("\n")[0];
    $hint.textContent = "已换成修复后的文本，正在复检…";
    await submit();
    $hint.textContent = "";
  } else {
    $hint.textContent = "这份输出没有能自动修的地方（或者修完还不合规），看下面的报告。";
    await submit();
  }
});

$sample.addEventListener("click", () => {
  $output.value = MESSY_OUTPUT;
  $hint.textContent = "换成了一份又包围栏、又有类型错、又超短的样本。";
});

// 首屏就给一组能直接点的数据；顺带自检编译产物在不在。
$contract.value = GOOD_CONTRACT;
$output.value = GOOD_OUTPUT;
fetch(CLI_URL, { method: "HEAD" })
  .then((r) => {
    $hint.textContent = r.ok
      ? ""
      : "找不到编译产物：先跑 `moon build --target js`，再用 tools/serve.mjs 打开这个页面。";
  })
  .catch(() => {
    $hint.textContent = "找不到编译产物：先跑 `moon build --target js`，再用 tools/serve.mjs 打开这个页面。";
  });
