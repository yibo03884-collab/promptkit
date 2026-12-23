///|
/// Ordinary names stay literal. A leading slash selects JSON Pointer syntax.
pub fn resolve_member(members : Array[Member], name : String) -> Member? {
  if !name.has_prefix("/") {
    return find_member(members, name)
  }
  if !@contract.valid_field_path(name) {
    return None
  }
  let mut value = Value::VObj(members)
  let mut last : Member? = None
  let mut first = true
  for raw in name.split("/") {
    if first {
      first = false
      continue
    }
    let key = raw
      .to_owned()
      .replace_all(old="~1", new="/")
      .replace_all(old="~0", new="~")
    let item = match value {
      VObj(ms) =>
        match find_member(ms, key) {
          Some(m) => m
          None => return None
        }
      VArr(xs) => {
        if key.length() == 0 || (key.length() > 1 && key.has_prefix("0")) {
          return None
        }
        let mut i = 0
        for ch in key {
          if ch < '0' || ch > '9' || i > 214748363 {
            return None
          }
          i = i * 10 + ch.to_int() - 48
        }
        if i >= xs.length() {
          return None
        }
        let node = xs[i]
        Member::{ key, key_pos: node.pos, value: node, }
      }
      _ => return None
    }
    last = Some(item)
    value = item.value.value
  }
  last
}

///|
fn scan_banned(
  node : Node,
  path : String,
  words : Array[String],
  diags : Array[@diag.Diag],
) -> Bool {
  let mut ok = true
  match node.value {
    VObj(ms) =>
      for m in ms {
        let key = m.key
          .replace_all(old="~", new="~0")
          .replace_all(old="/", new="~1")
        if !scan_banned(m.value, path + "/" + key, words, diags) {
          ok = false
        }
      }
    VArr(xs) =>
      for i, x in xs {
        if !scan_banned(x, path + "/" + i.to_string(), words, diags) {
          ok = false
        }
      }
    VStr(text) =>
      for word in words {
        if text.contains(word) {
          diags.push(
            @diag.Diag::error_at(
              "C008",
              "字段 " + path + " 命中禁用词 " + word + "（R7）",
              node.pos,
            ),
          )
          ok = false
        }
      }
    _ => ()
  }
  ok
}

///|
/// Preserve the raw AST for inspection, reject ambiguous keys in validation.
fn has_duplicates(node : Node, diags : Array[@diag.Diag]) -> Bool {
  let start = diags.length()
  match node.value {
    VObj(ms) => {
      let seen : Map[String, Bool] = Map([])
      for m in ms {
        if seen.contains(m.key) {
          diags.push(
            @diag.Diag::error_at(
              "C013",
              "重复的 JSON 字段 " + m.key,
              m.key_pos,
            ),
          )
        }
        seen[m.key] = true
        ignore(has_duplicates(m.value, diags))
      }
    }
    VArr(xs) =>
      for x in xs {
        ignore(has_duplicates(x, diags))
      }
    _ => ()
  }
  diags.length() > start
}
