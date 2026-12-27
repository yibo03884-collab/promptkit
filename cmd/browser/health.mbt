///|
/// Preserve the spelling of decimal values, including numbers beyond JS precision.
fn health_value(value : @check.Value) -> (String, String) {
  match value {
    VNum(_, raw) => ("number", raw)
    VStr(s) => ("string", s)
    VBool(b) => ("boolean", b.to_string())
    VNull => ("null", "null")
    VArr(_) => ("array", "[…]")
    VObj(_) => ("object", "{…}")
  }
}

///|
/// Keep the full path for display. Only the final component names a field.
/// An ordinary key containing a slash must not be mistaken for a pointer.
fn health_key(field : String) -> String {
  guard field.has_prefix("/") else { return field }
  let mut key = ""
  for part in field.split("/") {
    key = part.to_owned()
  }
  key
}

///|
/// Only add observations to mismatches already found by Reference::check.
/// Use source offsets, so repeated values and escaped field names are unambiguous.
fn health_fields(
  expected : String,
  text : String,
  source : String,
) -> Array[Json] {
  guard @check.Reference::parse(expected) is Ok(reference) else { return [] }
  let positions : Map[Int32, Bool] = Map([])
  for issue in reference.check(text).diags {
    if issue.code == "C017" && issue.pos is Some(pos) {
      positions[pos.offset] = true
    }
  }
  if positions.is_empty() {
    return []
  }
  let body = if expected.has_prefix("\u{feff}") {
    expected[1:].to_owned()
  } else {
    expected
  }
  guard @check.parse_json_document(body) is Ok(truth) &&
    truth.node.value is @check.VObj(fields) else {
    return []
  }
  guard @check.parse_json_document(text) is Ok(doc) &&
    doc.node.value is @check.VObj(members) else {
    return []
  }
  let rows : Array[Json] = []
  for field in fields {
    guard @check.resolve_member(members, field.key) is Some(found) &&
      positions.contains(found.value.pos.offset) else {
      continue
    }
    let (want_kind, want) = health_value(field.value.value)
    let (got_kind, got) = health_value(found.value.value)
    let leaf = health_key(field.key)
    let identifier = match leaf.to_lower() {
      "id" | "编号" | "订单号" | "工单号" | "商品编号" => true
      _ => false
    }
    let hint = if want_kind != got_kind {
      observation(
        "type", "参考值与输出的数据类型不同。", "明确要求字段的类型，检查是否误加了引号。",
      )
    } else if want_kind == "number" || (want_kind == "string" && identifier) {
      explain_evidence(leaf, want, got, source)
    } else {
      no_evidence()
    }
    rows.push({
      "field": @json.to_json(field.key),
      "expected": @json.to_json(want),
      "observed": @json.to_json(got),
      "expectedType": @json.to_json(want_kind),
      "observedType": @json.to_json(got_kind),
      "hint": hint,
    })
  }
  rows
}

///|
#export_name("diagnose")
pub fn diagnose() -> Int32 {
  let data : Array[String] = @json.from_json(@json.parse(take())) catch {
    _ => return emit([])
  }
  guard data is [expected, text, source] else { return emit([]) }
  emit(@json.to_json(health_fields(expected, text, source)))
}
