///|
/// Normalize the original JSON token. Converting via Double alone can hide a
/// changed digit in identifiers, small values and long decimal amounts.
fn decimal_key(raw : String, for_condition~ : Bool = false) -> String? {
  let max_exponent = if for_condition { 100000000 } else { 1000000 }
  let digits : Array[Char] = []
  let mut fraction = false
  let mut scale = 0
  let mut exponent = 0
  let mut in_exp = false
  let mut negative_exp = false
  for ch in raw {
    if in_exp {
      if ch == '-' {
        negative_exp = true
      } else if ch != '+' {
        exponent = exponent * 10 + ch.to_int() - 48
        if exponent > max_exponent {
          return None
        }
      }
    } else if ch == 'e' || ch == 'E' {
      // Zero is independent of exponent size, including signed zero.
      if for_condition && digits.is_empty() {
        return Some("0")
      }
      in_exp = true
    } else if ch == '.' {
      fraction = true
    } else if ch != '-' {
      if fraction {
        scale += 1
      }
      if ch != '0' || !digits.is_empty() {
        digits.push(ch)
      }
    }
  }
  if digits.is_empty() {
    return Some("0")
  }
  let mut end = digits.length()
  while digits[end - 1] == '0' {
    end -= 1
    scale -= 1
  }
  let power = (if negative_exp { -exponent } else { exponent }) - scale
  let sign = if raw.has_prefix("-") { "-" } else { "" }
  Some(sign + String::from_array(digits[:end]) + "e" + power.to_string())
}

///|
/// Can a numeric string be unquoted without changing its decimal value
/// after reading and writing it as a Double? Keep the original spelling
/// on success. Reject overflow, underflow and integers beyond the safe range.
pub fn is_repairable_number(raw : String) -> Bool {
  if !is_json_number(raw) {
    return false
  }
  let n = @string.parse_double(raw.exact_view()) catch { _ => return false }
  if !n.is_finite() || n > 9007199254740991.0 || n < -9007199254740991.0 {
    return false
  }
  match decimal_key(raw) {
    None => false
    Some(key) => decimal_key(n.to_string()) == Some(key)
  }
}

///|
fn same_scalar(expected : Value, actual : Value) -> Bool {
  match (expected, actual) {
    (VNull, VNull) => true
    (VBool(a), VBool(b)) => a == b
    (VStr(a), VStr(b)) => a == b
    (VNum(_, a), VNum(_, b)) =>
      match decimal_key(a) {
        Some(key) => decimal_key(b) == Some(key)
        None => false
      }
    _ => false
  }
}

///|
fn reference_fields(text : String) -> Result[Array[Member], Array[@diag.Diag]] {
  // Remove one document signature, never characters inside keys or values.
  let body = if text.has_prefix("\u{feff}") {
    text[1:].to_owned()
  } else {
    text
  }
  let root = match parse_whole(body) {
    Err(ds) => return Err(ds)
    Ok(node) => node
  }
  guard root.value is VObj(fields) && !fields.is_empty() else {
    return Err([
      @diag.Diag::error_at(
        "C015",
        "参考答案必须是非空 JSON 对象",
        root.pos,
      ),
    ])
  }
  let paths : Array[(String, @diag.Pos)] = []
  for field in fields {
    let key = field.key
    let pointer = if key.has_prefix("/") {
      key
    } else {
      "/" + key.replace_all(old="~", new="~0").replace_all(old="/", new="~1")
    }
    if !@contract.valid_field_path(key) {
      return Err([
        @diag.Diag::error_at(
          "C015",
          "参考路径中的 ~ 只能写成 ~0 或 ~1",
          field.key_pos,
        ),
      ])
    }
    paths.push((pointer + "/", field.key_pos))
    match field.value.value {
      VArr(_) | VObj(_) =>
        return Err([
          @diag.Diag::error_at(
            "C015",
            "参考值须为标量，请用 JSON Pointer 指定嵌套字段",
            field.value.pos,
          ),
        ])
      VNum(_, raw) =>
        if decimal_key(raw) is None {
          return Err([
            @diag.Diag::error_at(
              "C015",
              "参考数值的指数超出支持范围",
              field.value.pos,
            ),
          ])
        }
      _ => ()
    }
  }
  // The trailing slash makes every ancestor sort directly before its subtree.
  paths.sort_by(fn(a, b) { a.0.compare(b.0) })
  for i = 1; i < paths.length(); i = i + 1 {
    if paths[i].0.has_prefix(paths[i - 1].0) {
      return Err([
        @diag.Diag::error_at(
          "C015",
          "参考路径重复或互相冲突",
          paths[i].1,
        ),
      ])
    }
  }
  Ok(fields)
}

///|
/// Compare selected scalar fields with a reference object. Err indicates bad
/// reference data. A malformed or mismatching model output returns Ok with
/// a failed report. One reference object counts as one additional rule.
pub fn check_reference(
  expected : String,
  output : String,
) -> Result[Report, Array[@diag.Diag]] {
  match Reference::parse(expected) {
    Ok(reference) => Ok(reference.check(output))
    Err(ds) => Err(ds)
  }
}

///|
/// A validated set of scalar expectations shared by repeated checks.
struct Reference {
  fields : Array[Member]
}

///|
pub fn Reference::parse(text : String) -> Result[Reference, Array[@diag.Diag]] {
  match reference_fields(text) {
    Ok(fields) => Ok({ fields, })
    Err(ds) => Err(ds)
  }
}

///|
pub fn Reference::check(self : Reference, output : String) -> Report {
  let doc = match parse_json_document(output) {
    Ok(d) => d
    Err(ds) => return { ok: false, passed: 0, failed: 1, diags: ds, }
  }
  let diags : Array[@diag.Diag] = []
  if has_duplicates(doc.node, diags) {
    return { ok: false, passed: 0, failed: 1, diags, }
  }
  guard doc.node.value is VObj(members) else {
    return {
      ok: false,
      passed: 0,
      failed: 1,
      diags: [
        @diag.Diag::error_at(
          "C010",
          "输出顶层必须是对象",
          doc.node.pos,
        ),
      ],
    }
  }
  for field in self.fields {
    match resolve_member(members, field.key) {
      None =>
        diags.push(
          @diag.Diag::error_at(
            "C016",
            "缺少参考字段 " + field.key,
            doc.node.pos,
          ),
        )
      Some(item) =>
        if !same_scalar(field.value.value, item.value.value) {
          diags.push(
            @diag.Diag::error_at(
              "C017",
              "字段 " + field.key + " 与参考答案不一致",
              item.value.pos,
            ),
          )
        }
    }
  }
  let ok = diags.is_empty()
  { ok, passed: if ok { 1 } else { 0 }, failed: if ok { 0 } else { 1 }, diags, }
}
