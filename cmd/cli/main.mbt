// cmd/cli —— 命令行入口：只做「拼字符串给人看」，判定逻辑全在库里。
//
// 用法：
//   moon run cmd/cli                     # 跑内置示例（默认）
//   moon run cmd/cli -- <契约> <输出>     # 直接传两段文本，\n 表示换行

///|
fn demo_contract_source() -> String {
  "# 内置示例契约（与 examples/contract/news.pcontract 一致）\n" +
  "version 1\n" +
  "field title string required\n" +
  "field views number required min 0\n" +
  "field tags array optional\n" +
  "field kind string required enum news,blog,docs\n" +
  "field summary string required minlen 50 maxlen 300\n" +
  "banned 竞品A\n"
}

///|
fn demo_summary() -> String {
  "这是一段足够长的摘要，用来满足 minlen 50 的要求，说明这次回归测试确实跑到了长度规则。" +
  "再补一点字，确保字符数超过五十个，不然自己就过不了自己的规则。"
}

///|
fn demo_good() -> String {
  "{\"title\":\"月报\",\"views\":12,\"tags\":[\"内部\"],\"kind\":\"news\",\"summary\":\"" +
  demo_summary() +
  "\"}"
}

///|
fn demo_missing() -> String {
  "{\"views\":12,\"tags\":[],\"kind\":\"news\",\"summary\":\"" +
  demo_summary() +
  "\"}"
}

///|
fn demo_bad_type() -> String {
  "{\"title\":\"月报\",\"views\":\"12\",\"tags\":[],\"kind\":\"news\",\"summary\":\"" +
  demo_summary() +
  "\"}"
}

///|
fn demo_fenced() -> String {
  "好的，这是结果：\n```json\n" +
  demo_good() +
  "\n```\n希望有帮助。"
}

///|
/// 把命令行里的 `\n` 还原成换行。
fn decode_escapes(text : String) -> String {
  let buf = StringBuilder()
  let cs = text.to_array()
  let mut i = 0
  while i < cs.length() {
    if cs[i] == '\\' && i + 1 < cs.length() {
      match cs[i + 1] {
        'n' => {
          buf.write_char('\n')
          i = i + 2
        }
        't' => {
          buf.write_char('\t')
          i = i + 2
        }
        '\\' => {
          buf.write_char('\\')
          i = i + 2
        }
        _ => {
          buf.write_char(cs[i])
          i = i + 1
        }
      }
    } else {
      buf.write_char(cs[i])
      i = i + 1
    }
  }
  buf.to_string()
}

///|
/// 打印一份人体检报告，返回「这份输出算不算通过」（给进程退出码用）。
fn print_report(
  label : String,
  contract : @contract.Contract,
  output : String,
) -> Bool {
  let report = @check.check(contract, output)
  let verdict = if !report.ok {
    "FAIL"
  } else if report.failed > 0 {
    "WARN"
  } else {
    "PASS"
  }
  println(
    "── " +
    label +
    "  " +
    verdict +
    "  " +
    report.passed.to_string() +
    "/" +
    (report.passed + report.failed).to_string() +
    " 条规则通过",
  )
  if report.diags.length() > 0 {
    println(@diag.render_all(report.diags))
  }
  println("")
  report.ok
}

///|
fn run_demo() -> Unit {
  let source = demo_contract_source()
  match @contract.compile_contract(source) {
    Err(diags) => {
      println("契约解析失败：")
      println(@diag.render_all(diags))
    }
    Ok(contract) => {
      let mut declared = 0
      for f in contract.fields {
        if f.name != @contract.wildcard_name() {
          declared = declared + 1
        }
      }
      println(
        "契约 OK：version " +
        contract.version +
        "，" +
        declared.to_string() +
        " 个字段",
      )
      println("")
      // 示例只演示，不看返回值。
      let _ = print_report("good.json（完全合规）", contract, demo_good())
      let _ = print_report(
        "missing.json（缺 title）",
        contract,
        demo_missing(),
      )
      let _ = print_report(
        "bad_type.json（views 是字符串）",
        contract,
        demo_bad_type(),
      )
      let _ = print_report(
        "fenced.json（包着 ```json 围栏）",
        contract,
        demo_fenced(),
      )
      ignore(contract)
    }
  }
}

///|
/// 后缀判断（argv 里要滤掉解释器和脚本路径）。
fn ends_with(text : String, suffix : String) -> Bool {
  let cs = text.to_array()
  let ss = suffix.to_array()
  if ss.length() > cs.length() {
    return false
  }
  let mut i = 0
  while i < ss.length() {
    if cs[cs.length() - ss.length() + i] != ss[i] {
      return false
    }
    i = i + 1
  }
  true
}

///|
/// 命令行参数在 wasm / js 两种后端下长得不一样：
///   wasm: [exe, arg1, arg2...]
///   js  : [node, cli.js, arg1, arg2...]
/// 统一滤掉「解释器本身」和「脚本路径」，只留用户给的参数。
fn user_args(args : Array[String]) -> Array[String] {
  let out : Array[String] = []
  for i, a in args {
    if i == 0 {
      continue
    }
    if ends_with(a, ".js") ||
      ends_with(a, ".mjs") ||
      ends_with(a, ".cjs") ||
      ends_with(a, ".wasm") {
      continue
    }
    out.push(a)
  }
  out
}

///|
fn main {
  let rest = user_args(@env.args())
  // 输入通道优先级：两个命令行参数 > 环境变量（PK_CONTRACT / PK_OUTPUT）> 内置示例。
  // 环境变量这条路是给 CI 用的：文本里有引号、换行、空格时，命令行参数很容易被 shell 拆坏。
  let pair = if rest.length() >= 2 {
    Some((rest[rest.length() - 2], rest[rest.length() - 1]))
  } else {
    match (@env.get_env_var("PK_CONTRACT"), @env.get_env_var("PK_OUTPUT")) {
      (Some(c), Some(o)) => Some((c, o))
      _ => None
    }
  }
  match pair {
    Some((source_text, output_text)) => {
      let source = decode_escapes(source_text)
      let output = decode_escapes(output_text)
      match @contract.compile_contract(source) {
        Err(diags) => {
          println("契约解析失败：")
          println(@diag.render_all(diags))
          // 契约本身编不过 = 这次体检做不了，退出码 2，跟「输出不合规（1）」区分开。
          @env.exit(2)
        }
        Ok(contract) => {
          let ok = print_report("本次检查", contract, output)
          // 退出码：0 = 这份输出合规（最多只有 warning），1 = 有 Error。
          @env.exit(if ok { 0 } else { 1 })
        }
      }
    }
    None => run_demo()
  }
}
