// src/suite —— 批量回归 + 最小收敛（DESIGN §7）。

///|
#derive(Debug, Eq)
pub(all) struct Failure {
  sample_id : String
  diags : Array[@diag.Diag]
  minimal : String?
}

///|
#derive(Debug, Eq)
pub(all) struct SuiteReport {
  total : Int32
  passed : Int32
  passrate : Double
  failures : Array[Failure]
}

///|
fn split_lines(s : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  for c in s.to_array() {
    if c == '\n' {
      out.push(buf.to_string())
      buf.reset()
    } else {
      buf.write_char(c)
    }
  }
  out.push(buf.to_string())
  out
}

///|
fn join_lines(lines : Array[String]) -> String {
  let buf = StringBuilder()
  let mut i = 0
  while i < lines.length() {
    if i > 0 {
      buf.write_char('\n')
    }
    buf.write_string(lines[i])
    i = i + 1
  }
  buf.to_string()
}

///|
fn drop_at(lines : Array[String], idx : Int32) -> Array[String] {
  let out : Array[String] = []
  let mut i = 0
  while i < lines.length() {
    if i != idx {
      out.push(lines[i])
    }
    i = i + 1
  }
  out
}

///|
/// A later array item may fail with the same message at the same index.
/// Leave item deletion to the structural pass, which only removes tails.
fn mark_array_items(node : @check.Node, keep : Array[Bool]) -> Unit {
  match node.value {
    VArr(items) =>
      for item in items {
        keep[item.pos.line - 1] = true
        mark_array_items(item, keep)
      }
    VObj(members) =>
      for field in members {
        mark_array_items(field.value, keep)
      }
    _ => ()
  }
}

///|
/// "还值得留着"的判据：仍然不合规，且**诊断签名与原样本一模一样**。
/// 只要求"还失败"是不够的——那会把样本删到空串或删成语法错误，得到的"最小复现"
/// 报的不是原来的问题。
///
/// 签名 = 全部诊断码和消息排序后连重复一起保留（多重集），不是去重后的集合。
/// 这一点是踩出来的：用去重集合时，把 `"product": "咖啡豆",` 删掉会多出一个
/// `C003 缺少必需字段 "product"`，集合仍是 {C003}，于是收敛继续删，最后剩个
/// `{"pros":[],"cons":[]}` —— 报的确实是 C003，但已经和"少写了 summary"无关了。
/// 算上重复个数，删字段会立刻改变签名，收敛就停在该停的地方。
fn still_interesting(
  contract : @contract.Contract,
  text : String,
  baseline : Array[String],
) -> Bool {
  let r = @check.check(contract, text)
  if r.ok {
    return false
  }
  for d in r.diags {
    if d.code == "C001" || d.code == "C010" {
      return false
    }
  }
  let now = code_signature(r)
  if now.length() != baseline.length() {
    return false
  }
  let mut i = 0
  while i < baseline.length() {
    if baseline[i] != now[i] {
      return false
    }
    i = i + 1
  }
  true
}

///|
/// 诊断签名：全部诊断码和消息排序，**保留重复**，用来比较两次检查"报的是不是同一批问题"。
fn code_signature(report : @check.Report) -> Array[String] {
  let raw : Array[String] = []
  for d in report.diags {
    raw.push(d.severity.label() + "|" + d.code + "|" + d.msg)
  }
  raw.sort()
  raw
}

///|
/// delta debugging 的最简版：逐行删，删完还"值得留着"就留下这个删除结果，
/// 一轮删不干净就再来一轮，直到一轮下来一处也删不动。
pub fn minimize(
  contract : @contract.Contract,
  failing : @contract.Sample,
) -> @contract.Sample {
  let initial = @check.check(contract, failing.text)
  if initial.ok {
    return failing
  }
  // A plain prose reply fails at its first non-whitespace character.
  // Keep that exact prefix and require identical diagnostics, including position.
  // Never shorten malformed structures, tokens, or fenced responses this way.
  if initial.diags is [{ code: "C001", pos: Some(pos), .. }] {
    let text = failing.text
    if !text.contains("{") && !text.contains("[") && !text.contains("```") {
      let chars = text.to_array()
      if pos.offset + 1 < chars.length() &&
        !"tfn-0123456789\"".contains(chars[pos.offset].to_string()) {
        let prefix = String::from_array(chars[:pos.offset + 1])
        if @check.check(contract, prefix).diags == initial.diags {
          return { id: failing.id, text: prefix, }
        }
      }
    }
    return failing
  }
  for d in initial.diags {
    if ["C001", "C010", "C011", "C013", "C014"].contains(d.code) {
      return failing
    }
  }
  let baseline = code_signature(initial)

  let mut cur = split_lines(failing.text)
  let keep = Array::make(cur.length(), false)
  if cur.length() > 1 &&
    failing.text.contains("[") &&
    @check.parse_json_document(failing.text) is Ok(doc) {
    mark_array_items(doc.node, keep)
  }
  let mut changed = true
  while changed && cur.length() > 1 {
    changed = false
    let mut i = 0
    while i < cur.length() {
      if keep[i] {
        i += 1
        continue
      }
      let cand = drop_at(cur, i)
      if still_interesting(contract, join_lines(cand), baseline) {
        cur = cand
        ignore(keep.remove(i))
        changed = true
      } else {
        i = i + 1
      }
    }
  }
  let reduced = reduce_structure(
    join_lines(cur),
    fn(text) { still_interesting(contract, text, baseline) },
    fn(_) { Map([]) },
  )
  { id: failing.id, text: reduced, }
}

///|
/// 对每个样本跑 check，汇总通过率与失败清单；失败样本顺手做一次最小收敛。
pub fn run_suite(
  contract : @contract.Contract,
  samples : Array[@contract.Sample],
) -> SuiteReport {
  let total = samples.length()
  let mut passed = 0
  let failures : Array[Failure] = []
  for s in samples {
    let r = @check.check(contract, s.text)
    if r.ok {
      passed = passed + 1
    } else {
      let m = minimize(contract, s)
      failures.push({ sample_id: s.id, diags: r.diags, minimal: Some(m.text), })
    }
  }
  let passrate = if total == 0 {
    0.0
  } else {
    passed.to_double() / total.to_double()
  }
  { total, passed, passrate, failures, }
}
