///|
fn reference_result(expected : String, text : String) -> @check.Report {
  match @check.check_reference(expected, text) {
    Ok(r) => r
    Err(ds) => abort(@diag.render_all(ds))
  }
}

///|
test "reference compares only the selected fields and respects scalar types" {
  let reference = "{\"rating\":3.5,\"ok\":true,\"name\":\"猫\",\"note\":null}"
  let good = "{\"name\":\"猫\",\"ok\":true,\"note\":null,\"extra\":0,\"rating\":3.50}"
  let r = reference_result(reference, good)
  assert_true(r.ok)
  assert_eq(r.passed, 1)
  let changed = reference_result(
    reference, "{\"name\":\"猫\",\"ok\":1,\"rating\":\"3.5\"}",
  )
  assert_false(changed.ok)
  assert_eq(changed.failed, 1)
  assert_eq(changed.diags.map(d => d.code), ["C017", "C017", "C016"])
}

///|
test "a structurally valid rating can disagree with the reference" {
  let text = "{\n  \"rating\":3\n}"
  assert_true(validate("field rating number required", text).ok)
  let r = reference_result("{\"rating\":3.5}", text)
  assert_eq(r.diags[0].code, "C017")
  guard r.diags[0].pos is Some(p) else { abort("expected position") }
  assert_eq(p.line, 2)
  assert_eq(p.column, 12)
  assert_false(r.diags[0].msg.contains("3.5"))
}

///|
test "equivalent decimal spellings match without rounding long or tiny numbers" {
  for
    (a, b) in [
      ("1.2", "12e-1"),
      ("10.00", "1E+1"),
      ("-0.0", "0"),
      ("0.0000120", "1.2e-5"),
      ("-1200", "-12e2"),
    ] {
    assert_true(reference_result("{\"n\":" + a + "}", "{\"n\":" + b + "}").ok)
  }
  for
    (a, b) in [
      ("9007199254740993", "9007199254740992"),
      ("0.1", "0.10000000000000001"),
      ("1e-333", "0"),
      ("-1", "1"),
    ] {
    assert_false(reference_result("{\"n\":" + a + "}", "{\"n\":" + b + "}").ok)
  }
}

///|
test "reference pointers traverse arrays, escaped keys and fenced replies" {
  let reference = "{\"/items/0/a~1b/~0x\":true,\"a/b\":4}"
  let text = "```json\n{\"items\":[{\"a/b\":{\"~x\":true}}],\"a/b\":4}\n```"
  assert_true(reference_result(reference, text).ok)
  assert_false(
    reference_result("{\"/items/01\":true}", "{\"items\":[true,true]}").ok,
  )
}

///|
test "invalid references are configuration errors including aliases and contradictions" {
  for
    bad in [
      "", "{}", "[]", "null", "prefix {\"a\":1}", "{\"k\":1,\"k\":1}", "{\"x\":true,\"/x\":true}",
      "{\"/a\":1,\"/a/b\":2}", "{\"/x~2\":1}", "{\"a\":[]}", "{\"x\":{}}",
    ] {
    assert_true(@check.check_reference(bad, "{}") is Err(_))
  }
  assert_true(reference_result("{\"a\":2,\"ab\":3}", "{\"a\":2,\"ab\":3}").ok)
}

///|
test "malformed, ambiguous or duplicate output fails without invalidating reference" {
  for
    bad in [
      "null", "[1]", "{}", "{", "{\"a\":1,\"a\":1}", "{\"a\":1} {\"a\":1}",
    ] {
    assert_false(reference_result("{\"a\":1}", bad).ok)
  }
}

///|
test "each missing reference has a diagnostic, including at the same position" {
  let r = reference_result("{\"a\":1,\"b\":5,\"/rows/0/id\":true}", "{}")
  assert_false(r.ok)
  assert_eq(r.failed, 1)
  assert_eq(r.diags.length(), 3)
  for d in r.diags {
    assert_eq(d.code, "C016")
    assert_true(d.pos == r.diags[0].pos)
  }
}
