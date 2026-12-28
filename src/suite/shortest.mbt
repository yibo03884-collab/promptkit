///|
/// Verified search within a deletion model, measured in Unicode scalars.
/// complete is true only after every reachable projection has been checked.
#derive(Debug, Eq)
pub(all) struct ReplaySearch {
  text : String
  complete : Bool
  checked : Int32
}

///|
fn compact_object(text : String) -> String {
  let out = StringBuilder()
  let mut quoted = false
  let mut escaped = false
  for ch in text {
    if !quoted && ch.is_whitespace() {
      continue
    }
    out.write_char(ch)
    if escaped {
      escaped = false
    } else if ch == '\\' {
      escaped = true
    } else if ch == '"' {
      quoted = !quoted
    }
  }
  out.to_string()
}

///|
/// Exhaustively explore object member deletion and array suffix deletion.
/// Optionally also delete characters in string values. Traverse even states
/// with different diagnostics: two edits may jointly restore a condition.
pub fn shortest_replay(
  contract : @contract.Contract,
  sample : @contract.Sample,
  strings~ : Bool = false,
  limit~ : Int32 = 4096,
  reference~ : @check.Reference? = None,
) -> Result[ReplaySearch, String] {
  let raw = sample.text
  if raw.length() > 16384 || limit < 1 || limit > 65536 {
    return Err(
      "输入上限 16384 个 UTF-16 单元，搜索预算须为 1 到 65536",
    )
  }
  let initial = @check.check(contract, raw)
  fn ref_report(text : String) -> @check.Report {
    match reference {
      Some(expected) => expected.check(text)
      None => @check.Report::success()
    }
  }
  let original_ref = ref_report(raw)
  if initial.ok && original_ref.ok {
    return Err("样本已通过，没有失败需要缩减")
  }
  if contract.snapshot is Some(_) ||
    initial.diags.any(d => {
      ["C001", "C002", "C010", "C011", "C013", "C014"].contains(d.code)
    }) {
    return Err(
      "最短搜索只支持无快照、无包装、无重复键的单个 JSON 对象",
    )
  }
  let signature = code_signature(initial)
  let ref_signature = code_signature(original_ref)
  fn matches(text : String) -> Bool {
    code_signature(@check.check(contract, text)) == signature &&
    code_signature(ref_report(text)) == ref_signature
  }
  let source = compact_object(raw)
  if !matches(source) {
    return Err("压缩空白后诊断变化")
  }
  let mut best = source
  let mut length = source.char_length()
  let queue = [source]
  let seen : Map[String, Bool] = Map([])
  seen[source] = true
  let mut chars = source.length()
  let mut checked = 1
  let mut work = 0
  let mut index = 0
  while index < queue.length() {
    let current = queue[index]
    index += 1
    guard @check.parse_json_document(current) is Ok(doc) else {
      return Err("无法重放缩减候选")
    }
    let ranges = []
    let cs = current.to_array()
    let locked : Map[Int32, Bool] = Map([])
    for d in ref_report(current).diags {
      if d.code == "C017" && d.pos is Some(pos) {
        locked[pos.offset] = true
      }
    }
    ignore(collect_ranges(doc.node, cs, ranges, locked, strings~))
    ranges.sort_by(fn(a, b) { (b.1 - b.0).compare(a.1 - a.0) })
    for (first, last) in ranges {
      // Duplicate projections of repetitive strings also cost a full copy.
      work += cs.length()
      if work > 16777216 {
        return Ok({ text: best, complete: false, checked, })
      }
      let trial = String::from_array(cs[:first]) + String::from_array(cs[last:])
      if seen.contains(trial) {
        continue
      }
      if checked >= limit || chars + trial.length() > 2097152 {
        return Ok({ text: best, complete: false, checked, })
      }
      seen[trial] = true
      queue.push(trial)
      chars += trial.length()
      checked += 1
      let size = cs.length() - (last - first)
      if size < length && matches(trial) {
        length = size
        best = trial
      }
    }
  }
  Ok({ text: best, complete: true, checked, })
}
