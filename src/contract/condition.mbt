///|
/// A separate pass permits forward declarations, but rejects typos.
fn parse_condition(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
) -> Condition? {
  fn fail(i : Int32, msg : String) -> Condition? {
    st.err("P020", msg, sm.pos_at(toks[i].1))
    None
  }
  let n = toks.length()
  if n < 5 || (toks[1].0 != "all" && toks[1].0 != "any") {
    return fail(
      0, "用法 when all 或 any 后跟 字段=值，再写 require 或 forbid 和目标字段",
    )
  }
  let types : Map[String, FieldType] = Map([])
  for field in st.fields {
    types[field.name] = field.ty
  }
  let predicates : Array[(String, String, FieldType)] = []
  let mut i = 2
  while i < n && toks[i].0 != "require" && toks[i].0 != "forbid" {
    let token = toks[i].0
    guard token.find("=") is Some(eq) && eq > 0 && eq + 1 < token.length() else {
      return fail(i, "条件应写成 字段=值，等号两侧不留空格")
    }
    let name = token[:eq].to_owned()
    let raw = token[eq + 1:].to_owned()
    guard types.get(name) is Some(ty) else {
      return fail(i, "条件字段未声明，请核对 field 名称")
    }
    let value = match ty {
      TString => {
        let quoted = raw.has_prefix("\"")
        if !valid_quotes(raw) ||
          (!quoted && (raw.contains("\"") || raw.contains("="))) {
          return fail(
            i, "条件字符串应为单个词或带双引号的单个词",
          )
        }
        if quoted {
          unquote(raw)
        } else {
          raw
        }
      }
      TBool => {
        if raw != "true" && raw != "false" {
          return fail(i, "布尔条件只接受 true 或 false")
        }
        raw
      }
      TNumber => {
        let v = @string.parse_double(raw.exact_view()) catch { _ => 0.0 / 0.0 }
        if !is_json_number(raw) || !v.is_finite() || raw.length() > 128 {
          return fail(
            i, "数值条件需要有限 JSON 数字，至多 128 个字符",
          )
        }
        // Bound extreme underflow exponents to the same domain as reference matching.
        let mut exp = 0
        let mut started = false
        for ch in raw {
          if ch == 'e' || ch == 'E' {
            started = true
          } else if started && ch != '+' && ch != '-' {
            exp = exp * 10 + ch.to_int() - 48
            if exp > 1000000 {
              return fail(i, "条件指数过大")
            }
          }
        }
        raw
      }
      TNull => {
        if raw != "null" {
          return fail(i, "null 类型的条件只能比较 null")
        }
        raw
      }
      _ =>
        return fail(
          i, "条件需要声明为 string、number、bool 或 null 的字段",
        )
    }
    if predicates.any(p => p.0 == name && (toks[1].0 == "all" || p.1 == value)) {
      return fail(i, "重复或冲突的条件")
    }
    predicates.push((name, value, ty))
    i += 1
  }
  if predicates.is_empty() || i + 1 >= n {
    return fail(0, "缺少条件、动作或目标字段")
  }
  let require = toks[i].0 == "require"
  let targets = []
  for j = i + 1; j < n; j = j + 1 {
    let target = toks[j].0
    if !types.contains(target) {
      return fail(j, "目标字段未声明，请核对 field 名称")
    }
    if targets.contains(target) {
      return fail(j, "目标字段重复")
    }
    if !require && st.fields.any(f => f.name == target && f.required) {
      return fail(j, "不能禁止无条件必填的字段")
    }
    targets.push(target)
  }
  Some({ all: toks[1].0 == "all", predicates, require, targets, })
}

///|
pub fn is_json_number(s : String) -> Bool {
  let cs = s.to_array()
  let n = cs.length()
  if n == 0 {
    return false
  }
  let mut i = 0
  if cs[0] == '-' {
    i = 1
    if n == 1 {
      return false
    }
  }
  let begin = i
  let mut digits = 0
  while i < n && cs[i].to_int() >= 48 && cs[i].to_int() <= 57 {
    digits = digits + 1
    i = i + 1
  }
  if digits == 0 || (digits > 1 && cs[begin] == '0') {
    return false
  }
  if i < n && cs[i] == '.' {
    i = i + 1
    let mut frac = 0
    while i < n && cs[i].to_int() >= 48 && cs[i].to_int() <= 57 {
      frac = frac + 1
      i = i + 1
    }
    if frac == 0 {
      return false
    }
  }
  if i < n && (cs[i] == 'e' || cs[i] == 'E') {
    i = i + 1
    if i < n && (cs[i] == '+' || cs[i] == '-') {
      i = i + 1
    }
    let mut exp = 0
    while i < n && cs[i].to_int() >= 48 && cs[i].to_int() <= 57 {
      exp = exp + 1
      i = i + 1
    }
    if exp == 0 {
      return false
    }
  }
  i == n
}
