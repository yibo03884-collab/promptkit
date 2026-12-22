// src/repair —— 自动修复（DESIGN §6）。
//
// 五类修复，全部是"文本手术 + 每一步重新解析验证"，不做模糊猜测：
//   1. 剥壳：模型把 JSON 包在 ``` 里 / 前后加了说明文字 → 只留 JSON 片段
//   2. 统一引号：单引号 ' 或中文引号 “ ” 当分隔符时换成 "
//   3. 数字字符串转数字：契约要 number，模型给了 "12" → 12
//   4. 补默认值：契约里有 default 的字段缺失 → 插进去
//   5. 说明文字夹在中间（与 1 同一条路径，靠 parse_json_document 的片段识别）
//
// 每修一处都重新解析一遍再找下一处，避免位置偏移算错。修不动的留在 leftover 里。

///|
#derive(Debug, Eq)
pub(all) struct RepairResult {
  output : String
  applied : Array[String]
  leftover : Array[@diag.Diag]
}

///|
/// 按字符区间切片（String 的 length() 是字节数，不能用它算区间）。
fn slice_chars(s : String, from : Int32, to : Int32) -> String {
  let cs = s.to_array()
  let n = cs.length()
  let a = if from < 0 { 0 } else { from }
  let b = if to > n { n } else { to }
  if a >= b {
    return ""
  }
  String::from_array(cs[a:b])
}

///|
/// 从 start（指向一个值的第一个字符）扫到该值结束，返回结束位置（不含）。
/// 只认字符串/对象/数组的配对，够用来找"JSON 片段到哪结束"。
fn scan_value_end(cs : Array[Char], start : Int32) -> Int32 {
  let n = cs.length()
  if start >= n {
    return n
  }
  let c = cs[start]
  if c == '"' {
    return scan_string_end(cs, start)
  }
  if c == '{' || c == '[' {
    let open = c
    let close = if c == '{' { '}' } else { ']' }
    let mut depth = 0
    let mut i = start
    while i < n {
      let ch = cs[i]
      if ch == '"' {
        i = scan_string_end(cs, i)
        continue
      }
      if ch == open {
        depth = depth + 1
      } else if ch == close {
        depth = depth - 1
        if depth == 0 {
          return i + 1
        }
      }
      i = i + 1
    }
    return n
  }
  // 标量：扫到分隔符为止
  let mut i = start
  while i < n {
    let ch = cs[i]
    if ch == ',' ||
      ch == '}' ||
      ch == ']' ||
      ch == '\n' ||
      ch == '\r' ||
      ch == ' ' {
      return i
    }
    if ch == '\t' {
      return i
    }
    i = i + 1
  }
  n
}

///|
fn scan_string_end(cs : Array[Char], start : Int32) -> Int32 {
  let n = cs.length()
  let mut i = start + 1
  while i < n {
    let ch = cs[i]
    if ch == '\\' {
      i = i + 2
      continue
    }
    if ch == '"' {
      return i + 1
    }
    i = i + 1
  }
  n
}

///|
/// 把单引号与中文引号统一成 JSON 双引号。
/// 只作为"解析失败后的抢救"使用，改完还会重新解析，改坏了不会采用。
fn normalize_quotes(s : String) -> String {
  let buf = StringBuilder()
  let mut closing : Char? = None
  let mut escaped = false
  for c in s.to_array() {
    if escaped {
      buf.write_char(c)
      escaped = false
      continue
    }
    match closing {
      Some(q) =>
        if c == q {
          closing = None
          buf.write_char('"')
        } else {
          if c == '\\' {
            escaped = true
          }
          if c == '"' {
            buf.write_char('\\')
          }
          buf.write_char(c)
        }
      None =>
        if c == '"' || c == '\'' || c == '\u{201c}' {
          closing = Some(if c == '\u{201c}' { '\u{201d}' } else { c })
          buf.write_char('"')
        } else {
          buf.write_char(c)
        }
    }
  }
  buf.to_string()
}

///|
/// 默认值按字段类型渲染成 JSON 字面量。
fn render_default(f : @contract.Field, raw : String) -> String {
  match f.ty {
    TNumber => raw
    TBool => raw
    TNull => "null"
    TArray | TObject | TAny => raw
    TString => @json.to_json(raw).stringify()
  }
}

///|
fn replace_range(
  s : String,
  from : Int32,
  to : Int32,
  replacement : String,
) -> String {
  slice_chars(s, 0, from) +
  replacement +
  slice_chars(s, to, s.to_array().length())
}

///|
/// Refuse a proposed edit if it introduces any error not already present.
/// Compare diagnostics as multisets so two equal errors count twice.
fn safe_edit(
  contract : @contract.Contract,
  source : String,
  candidate : String,
) -> Bool {
  let after = @check.check(contract, candidate)
  if after.ok {
    return true
  }
  let available : Map[String, Int32] = Map([])
  for d in @check.check(contract, source).diags {
    if d.severity is Error {
      let key = d.code + "|" + d.msg
      available[key] = available.get(key).unwrap_or(0) + 1
    }
  }
  for d in after.diags {
    if d.severity is Error {
      let key = d.code + "|" + d.msg
      let count = available.get(key).unwrap_or(0)
      if count == 0 {
        return false
      }
      available[key] = count - 1
    }
  }
  true
}

///|
/// Converting long numeric identifiers to IEEE-754 can discard information.
fn safe_number(s : String) -> Bool {
  if !@check.is_json_number(s) {
    return false
  }
  let doc = match @check.parse_json_document(s) {
    Ok(d) => d
    Err(_) => return false
  }
  if doc.node.value is VNum(n, _) {
    if n > 9007199254740991.0 || n < -9007199254740991.0 {
      return false
    }
    let mut nonzero = false
    for ch in s {
      if ch == 'E' || ch == 'e' {
        break
      }
      if ch >= '1' && ch <= '9' {
        nonzero = true
      }
    }
    return n != 0.0 || !nonzero
  }
  false
}

///|
/// 自动修复入口。修完的输出自己再跑一遍 check 就知道还剩什么问题。
pub fn repair(contract : @contract.Contract, output : String) -> RepairResult {
  let applied : Array[String] = []
  let before = @check.check(contract, output)
  for d in before.diags {
    if d.code == "C013" || d.code == "C014" || d.code == "C011" {
      return { output, applied, leftover: before.diags, }
    }
  }
  let mut text = output

  // 1. 统一引号（只在原样解析不通时尝试）
  match @check.parse_json_document(text) {
    Ok(_) => ()
    Err(_) => {
      let fixed = normalize_quotes(text)
      match @check.parse_json_document(fixed) {
        Ok(_) => {
          let normalized = @check.check(contract, fixed)
          for d in normalized.diags {
            if d.code == "C013" || d.code == "C014" {
              return { output, applied, leftover: before.diags, }
            }
          }
          text = fixed
          applied.push("把单引号/中文引号统一成 JSON 双引号")
        }
        Err(_) => ()
      }
    }
  }

  // 2. 剥壳 / 提取片段
  match @check.parse_json_document(text) {
    Ok(doc) =>
      match doc.wrap {
        Some(_) => {
          let start = doc.node.pos.offset
          let cs = text.to_array()
          let end = scan_value_end(cs, start)
          let inner = slice_chars(text, start, end)
          let suffix = slice_chars(text, end, cs.length())
          if suffix.contains("{") || suffix.contains("[") {
            return { output, applied, leftover: before.diags, }
          }
          if inner != text &&
            inner.length() > 0 &&
            safe_edit(contract, text, inner) {
            text = inner
            applied.push(
              "剥掉代码围栏/前后说明文字，只留 JSON 片段",
            )
          }
        }
        None => ()
      }
    Err(_) => ()
  }

  // 3+4. 数字字符串转数字、补默认值：每次改一处，改完重新解析
  let mut rounds = 0
  while rounds < 200 {
    rounds = rounds + 1
    let doc = match @check.parse_json_document(text) {
      Ok(d) => d
      Err(_) => break
    }
    let members = match doc.node.value {
      VObj(ms) => ms
      _ => break
    }
    // 3. 数字字符串
    let mut did = false
    for field in contract.fields {
      if field.name == @contract.wildcard_name() {
        continue
      }
      if !(field.ty is TNumber) {
        continue
      }
      match @check.resolve_member(members, field.name) {
        Some(m) =>
          match m.value.value {
            VStr(s) =>
              if safe_number(s) {
                let cs = text.to_array()
                let start = m.value.pos.offset
                let end = scan_string_end(cs, start)
                let candidate = replace_range(text, start, end, s)
                if !safe_edit(contract, text, candidate) {
                  continue
                }
                text = candidate
                applied.push(
                  "字段 \"" + field.name + "\" 的数字字符串转成数字",
                )
                did = true
              }
            _ => ()
          }
        None => ()
      }
      if did {
        break
      }
    }
    if did {
      continue
    }
    // 4. 补默认值
    for field in contract.fields {
      if field.name == @contract.wildcard_name() {
        continue
      }
      let dflt = match field.default {
        Some(d) => d
        None => continue
      }
      if @check.resolve_member(members, field.name) is Some(_) {
        continue
      }
      let cs = text.to_array()
      let end = scan_value_end(cs, doc.node.pos.offset)
      if end < 1 {
        continue
      }
      let close_pos = end - 1
      let sep = if members.length() > 0 { ", " } else { "" }
      if field.ty is TNumber && !safe_number(dflt) {
        continue
      }
      let literal = render_default(field, dflt)
      match @check.parse_json_document(literal) {
        Ok(v) =>
          if v.wrap is Some(_) || !@check.type_matches(field.ty, v.node.value) {
            continue
          }
        Err(_) => continue
      }
      let insert = sep + @json.to_json(field.name).stringify() + ": " + literal
      let candidate = replace_range(text, close_pos, close_pos, insert)
      if !safe_edit(contract, text, candidate) {
        continue
      }
      text = candidate
      applied.push("补上字段 \"" + field.name + "\" 的默认值 " + dflt)
      did = true
      break
    }
    if !did {
      break
    }
  }

  let leftover = @check.check(contract, text).diags
  { output: text, applied, leftover, }
}
