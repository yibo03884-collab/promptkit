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
/// A multiline argument already contains the contract as written. Only
/// single-line command arguments use an extra layer of shell escapes.
fn decode_escapes(text : String) -> String {
  if text.contains("\n") {
    return text
  }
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
/// 打印自动修复做了什么、还剩什么。合规的输出不打印，免得噪声。
///
/// 修完的文本用 `（BEGIN）` / `（END）` 包起来单独成块：里面可能有换行，
/// 塞在一行里既难读也没法被工具稳定解析（web demo 靠这两个标记取文本）。
fn print_repair(contract : @contract.Contract, output : String) -> Unit {
  let r = @repair.repair(contract, output)
  if r.applied.length() == 0 && r.leftover.length() == 0 {
    return
  }
  println("── 自动修复")
  if r.applied.length() == 0 {
    println("  没有能自动修的地方")
  } else {
    for a in r.applied {
      println("  ✓ " + a)
    }
  }
  let after = @check.check(contract, r.output)
  if after.ok {
    println("  修完合规（BEGIN）")
  } else {
    println(
      "  修完还剩 " +
      after.diags.length().to_string() +
      " 个问题，修成这样（BEGIN）",
    )
  }
  println(r.output)
  println("  （END）")
  println("")
}

///|
fn text_value(value : @check.Value) -> String? {
  match value {
    @check.VStr(s) => Some(s)
    _ => None
  }
}

///|
fn member_named(members : Array[@check.Member], key : String) -> @check.Member? {
  let mut found : @check.Member? = None
  for m in members {
    if found is None && m.key == key {
      found = Some(m)
    }
  }
  found
}

///|
/// 把 `PK_SUITE` 的 JSON（`[{"id": "...", "text": "..."}]`）解析成样本数组。
fn samples_from_json(
  source : String,
) -> Result[Array[@contract.Sample], String] {
  match @check.parse_json_document(source) {
    Err(diags) =>
      Err("样本清单不是合法 JSON：" + @diag.render_all(diags))
    Ok(doc) =>
      match doc.node.value {
        @check.VArr(items) => {
          if doc.wrap is Some(_) || items.is_empty() {
            return Err("样本清单必须是非空的纯 JSON 数组")
          }
          let ids : Map[String, Bool] = Map([])
          let out : Array[@contract.Sample] = []
          for item in items {
            match item.value {
              @check.VObj(members) => {
                let keys : Map[String, Bool] = Map([])
                for m in members {
                  if keys.contains(m.key) {
                    return Err("样本清单里有重复字段")
                  }
                  keys[m.key] = true
                }
                let id = match member_named(members, "id") {
                  Some(m) => text_value(m.value.value)
                  None => None
                }
                let text = match member_named(members, "text") {
                  Some(m) => text_value(m.value.value)
                  None => None
                }
                match (id, text) {
                  (Some(i), Some(t)) => {
                    if i
                      .trim_by(ch => ch.is_whitespace() || ch == '\u{feff}')
                      .is_empty() ||
                      ids.contains(i) {
                      return Err("每条样本的编号必须非空且唯一")
                    }
                    for ch in i {
                      if ch.to_int() < 32 ||
                        (ch.to_int() >= 127 && ch.to_int() <= 159) {
                        return Err("样本编号中不能包含控制字符")
                      }
                    }
                    ids[i] = true
                    out.push(@contract.Sample::new(i, t))
                  }
                  _ => return Err("样本清单里有一条缺 id 或 text")
                }
              }
              _ => return Err("样本清单里有一条不是对象")
            }
          }
          Ok(out)
        }
        _ => Err("样本清单必须是 JSON 数组")
      }
  }
}

///|
/// 把 0.0–1.0 的通过率打成 "83.3%"，不依赖浮点格式化。
fn percent_text(ratio : Double) -> String {
  let per_mille = (ratio * 1000.0).round().to_int()
  let whole = per_mille / 10
  let frac = per_mille % 10
  whole.to_string() + "." + frac.to_string() + "%"
}

///|
/// 批量回归：逐个样本体检、打出通过率、把失败样本连同最短复现一起列出来。
fn print_suite(
  contract : @contract.Contract,
  samples : Array[@contract.Sample],
) -> Bool {
  let suite = @suite.run_suite(contract, samples)
  println("── 批量回归：" + suite.total.to_string() + " 个样本")
  for s in samples {
    let report = @check.check(contract, s.text)
    let mark = if report.ok { "  ✓ " } else { "  ✗ " }
    println(
      mark +
      s.id +
      "  " +
      report.passed.to_string() +
      "/" +
      (report.passed + report.failed).to_string(),
    )
  }
  println("")
  println(
    "通过率：" +
    suite.passed.to_string() +
    "/" +
    suite.total.to_string() +
    " = " +
    percent_text(suite.passrate),
  )
  if suite.failures.length() > 0 {
    println("")
    println("失败样本：")
    for f in suite.failures {
      println(
        "  ✗ " +
        f.sample_id +
        "（" +
        f.diags.length().to_string() +
        " 个问题）",
      )
      for d in f.diags {
        println("    " + d.render())
      }
      match f.minimal {
        Some(m) => println("    最小复现：" + m)
        None => ()
      }
    }
  }
  println("")
  suite.passed == suite.total
}

///|
fn run_demo() -> Unit {
  let source = demo_contract_source()
  match @check.compile_checked(source) {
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
      print_repair(contract, demo_fenced())
      print_repair(contract, demo_bad_type())
      // 批量回归：三个样本里两个合规，一个坏
      let samples : Array[@contract.Sample] = [
        @contract.Sample::new("good.json", demo_good()),
        @contract.Sample::new("missing.json", demo_missing()),
        @contract.Sample::new("good2.json", demo_good()),
      ]
      let suite = @suite.run_suite(contract, samples)
      println(
        "── 批量回归：" +
        suite.passed.to_string() +
        "/" +
        suite.total.to_string() +
        " 通过",
      )
      for f in suite.failures {
        println(
          "  ✗ " +
          f.sample_id +
          "（" +
          f.diags.length().to_string() +
          " 个问题）",
        )
        match f.minimal {
          Some(m) => println("    最小复现：" + m)
          None => ()
        }
      }
      println("")
      ignore(contract)
    }
  }
}

///|
// Skip only the host arguments. A user reply can end with ".js".
#cfg(target="js")
fn user_args(args : Array[String]) -> ArrayView[String] {
  match args {
    [_, _, .. tail] => tail
    _ => []
  }
}

///|
#cfg(not(target="js"))
fn user_args(args : Array[String]) -> ArrayView[String] {
  match args {
    [_, .. tail] => tail
    _ => []
  }
}

///|
fn main {
  let rest = user_args(@env.args())
  let rule = @env.get_env_var("PK_CONTRACT")
  let reply = @env.get_env_var("PK_OUTPUT")
  let suite = @env.get_env_var("PK_SUITE")
  let (source, output, batch) = match (rest, rule, reply, suite) {
    ([c, o], _, _, _) => (decode_escapes(c), o, false)
    ([], Some(c), Some(o), None) => (c, o, false)
    ([], Some(c), None, Some(items)) => (c, items, true)
    ([], None, None, None) => return run_demo()
    _ => {
      println(
        "请传入契约和输出，或设置 PK_CONTRACT 并在 PK_OUTPUT、PK_SUITE 中选择一项。",
      )
      @env.exit(2)
    }
  }
  let contract = match @check.compile_checked(source) {
    Err(ds) => {
      println("契约解析失败：")
      println(@diag.render_all(ds))
      @env.exit(2)
    }
    Ok(c) => c
  }
  let ok = if batch {
    match samples_from_json(output) {
      Err(msg) => {
        println(msg)
        @env.exit(2)
      }
      Ok(samples) => print_suite(contract, samples)
    }
  } else {
    let passed = print_report("本次检查", contract, output)
    print_repair(contract, output)
    passed
  }
  @env.exit(if ok { 0 } else { 1 })
}
