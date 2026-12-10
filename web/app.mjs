// web/app.mjs —— 页面这边只做三件事：抓输入、喂给编译出来的 cli.js、把输出贴回 DOM。
// 判定逻辑一行都没写在这里，全在 MoonBit 库里。

// 产物可能在三个位置：仓库自带的 dist（release）、release 构建、debug 构建。
// 按顺序找第一个能取到的 —— 只跑了 `moon build --target js --release` 的人不该看到 404。
const CLI_URLS = [
  "../dist/cli.js",
  "../_build/js/release/build/cmd/cli/cli.js",
  "../_build/js/debug/build/cmd/cli/cli.js",
];

let cliUrl = null;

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

// 能修好的那类：包围栏 + 数字写成字符串 + 缺一个带默认值的字段。
const REPAIRABLE_OUTPUT = `接口返回如下：
\`\`\`json
{
  "title": "月报",
  "views": "12",
  "tags": ["内部"],
  "kind": "news",
  "summary": "${"这是一段足够长的摘要，用来满足 minlen 50 的要求，说明这次回归测试确实跑到了长度规则。再补一点字，确保字符数超过五十个。"}"
}
\`\`\`
以上。`;

// 编译产物是一份自包含的普通脚本（没有 require / import），只通过 process.env 取输入。
// 注意：不能用 <script> src=... 反复注入 —— 第二次会撞上
// `Uncaught SyntaxError: Identifier '$PanicError' has already been declared`，
// 因为顶层 class 声明不能被同页面重复声明。所以先把源码抓成字符串，每次用
// new Function 开一个新的函数作用域来跑，天然互不干扰。
let cliSource = null;

async function loadCliSource() {
  if (cliSource) return cliSource;
  for (const url of CLI_URLS) {
    const res = await fetch(url);
    if (res.ok) {
      cliSource = await res.text();
      cliUrl = url;
      return cliSource;
    }
  }
  throw new Error(
    "找不到编译产物：先跑 `moon build --target js`（或 `moon build --target js --release`），再用 tools/serve.mjs 打开这个页面。",
  );
}

// 页面打开时探一次：三个候选路径里任意一个取得到就不提示。
async function preflight() {
  for (const url of CLI_URLS) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      if (res.ok) return true;
    } catch {
      // 单个候选失败不算错，继续试下一个
    }
  }
  return false;
}

async function runOnce(contract, output) {
  const lines = [];
  const realLog = console.log;
  let exitCode = null;

  let src;
  try {
    src = await loadCliSource();
  } catch (e) {
    return { lines, exitCode: null, failure: e.message };
  }

  console.log = (...args) => {
    lines.push(args.map((a) => String(a)).join(" "));
  };

  // 编译产物会检查 typeof process：给它一个假的就够了。
  // argv 里不带用户参数，它就会去读 PK_CONTRACT / PK_OUTPUT。
  const prevProcess = globalThis.process;
  globalThis.process = {
    argv: ["promptkit-web", "cli.js"],
    env: { PK_CONTRACT: contract, PK_OUTPUT: output },
    exit: (code) => {
      exitCode = code;
    },
    stdout: { write: (s) => lines.push(String(s)) },
  };

  let failure = null;
  try {
    // MoonBit 的 @env.exit 是「先记退出码，再 $panic()」，
    // 所以跑完必定抛一下 —— 那是正常收尾信号，不是失败。
    new Function(src)();
  } catch (e) {
    if (lines.length === 0) {
      failure = e && e.message ? e.message : String(e);
    }
  } finally {
    console.log = realLog;
    if (prevProcess === undefined) {
      delete globalThis.process;
    } else {
      globalThis.process = prevProcess;
    }
  }

  return { lines, exitCode, failure };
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

// 「先试自动修复」：从报告里取回修完的文本，换进输出框再复检一遍。
// CLI 把修完的文本夹在「（BEGIN）」和「（END）」之间打印，里面可以有换行。
function extractRepaired(text) {
  const begin = text.indexOf("（BEGIN）");
  if (begin < 0) return null;
  const from = text.indexOf("\n", begin);
  const end = text.indexOf("\n  （END）", from);
  if (from < 0 || end < 0) return null;
  return text.slice(from + 1, end);
}

async function doFix() {
  $hint.textContent = "正在调用 @repair.repair…";
  const repaired = extractRepaired($report.textContent);
  if (repaired === null) {
    $hint.textContent = "先点「体检」，拿到报告后再试自动修复。";
    return;
  }
  $output.value = repaired;
  $hint.textContent = "已换成修复后的文本，正在复检…";
  await submit();
  $hint.textContent = "";
}

$fix.addEventListener("click", doFix);

$sample.addEventListener("click", () => {
  $output.value = MESSY_OUTPUT;
  $hint.textContent = "换成了一份又包围栏、又有类型错、又超短的样本。";
});

// 首屏就给一组能直接点的数据；顺带自检编译产物在不在。
$contract.value = GOOD_CONTRACT;
$output.value = GOOD_OUTPUT;

// 深链接：?case=messy|repair&run=1[&fix=1]，用来截图 / 分享「长这样」。
const params = new URLSearchParams(location.search);
const kase = params.get("case");
if (kase === "messy") {
  $output.value = MESSY_OUTPUT;
}
if (kase === "repair") {
  $output.value = REPAIRABLE_OUTPUT;
}

preflight()
  .then((found) => {
    $hint.textContent = found
      ? ""
      : "找不到编译产物：先跑 `moon build --target js`，再用 tools/serve.mjs 打开这个页面。";
  })
  .finally(async () => {
    if (params.get("run") === "1") {
      await submit();
    }
    if (params.get("fix") === "1") {
      await doFix();
    }
  });
