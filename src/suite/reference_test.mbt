///|
fn shrink_ref(text : String, expected : String, full : Bool) -> String {
  let reference_value = match @check.Reference::parse(expected) {
    Ok(r) => r
    Err(ds) => abort(@diag.render_all(ds))
  }
  let c = match
    @contract.compile_contract(
      "version 1\nfield product string required\nfield rating number required",
    ) {
    Ok(c) => c
    Err(ds) => abort(@diag.render_all(ds))
  }
  let out = @suite.minimize_with_reference(
    if full {
      Some(c)
    } else {
      None
    },
    @contract.Sample::new("09", text),
    reference_value,
  )
  if out.id != "09" {
    abort("id changed")
  }
  out.text
}

///|
test "reference excerpt and replay differ on required fields" {
  let raw = "{\"product\":\"耳机\",\"rating\":3,\"notes\":\"extra\"}"
  let reference_value = "{\"rating\":3.5}"
  assert_eq(
    shrink_ref(raw, reference_value, true),
    "{\"product\":\"耳机\",\"rating\":3}",
  )
  assert_eq(shrink_ref(raw, reference_value, false), "{\"rating\":3}")
  assert_eq(shrink_ref(raw, "{\"rating\":3}", true), raw)
}

///|
test "reference pointer preserves array index, raw lexeme and key escapes" {
  let raw = "{\"🙂\":1,\"items\":[{\"x\":1},{\"a/b\":3.00e0,\"y\":2},false]}"
  assert_eq(
    shrink_ref(raw, "{\"/items/1/a~1b\":4}", false),
    "{\"items\":[{},{\"a/b\":3.00e0}]}",
  )
}

///|
test "reference mismatch keeps actual container intact" {
  let raw = "{\"x\":1,\"rating\":{\"wrong\":[2,3]}}"
  assert_eq(
    shrink_ref(raw, "{\"rating\":3}", false),
    "{\"rating\":{\"wrong\":[2,3]}}",
  )
}

///|
test "reference match stays valid while unrelated contract failure shrinks" {
  let raw = "{\"rating\":3,\"notes\":false}"
  assert_eq(shrink_ref(raw, "{\"rating\":3}", true), "{\"rating\":3}")
}

///|
test "reference skips ambiguous and malformed replies" {
  for raw in ["{\"rating\":1,\"rating\":2}", "{", "[2]"] {
    assert_eq(shrink_ref(raw, "{\"rating\":3}", false), raw)
  }
}

///|
test "mixed missing, matching and wrong fields retain their roles" {
  let raw = "{\"ok\":true,\"wrong\":\"\\u0061\",\"noise\":42}"
  let expected = "{\"ok\":true,\"wrong\":\"b\",\"missing\":null}"
  assert_eq(
    shrink_ref(raw, expected, false),
    "{\"ok\":true,\"wrong\":\"\\u0061\"}",
  )
}
