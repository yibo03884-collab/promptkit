///|
test "exhaustive replay keeps array indices and raw scalar tokens" {
  guard @check.compile_checked(
      "version 1\nfield /rows/1/n number required min 0",
    )
    is Ok(c) else {
    abort("contract")
  }
  let s = @contract.Sample::new(
    "case", " { \"rows\": [true,{ \"n\" : -2.0e0, \"other\":4}, 2], \"extra\":42 } ",
  )
  guard @suite.shortest_replay(c, s) is Ok(r) else { abort("search") }
  assert_true(r.complete)
  assert_eq(r.text, "{\"rows\":[true,{\"n\":-2.0e0}]}")
  guard @suite.shortest_replay(c, s, limit=1) is Ok(part) else {
    abort("limit")
  }
  assert_false(part.complete)
  assert_eq(part.checked, 1)
  assert_eq(@check.check(c, part.text).diags[0].code, "C012")
}

///|
test "character deletion is opt-in and respects Unicode escapes" {
  guard @check.compile_checked("version 1\nfield n number required") is Ok(c) else {
    abort("contract")
  }
  let s = @contract.Sample::new(
    "sample", "{\"n\":\"\\uD83D\\uDE42中\\\"\",\"extra\":3}",
  )
  guard @suite.shortest_replay(c, s) is Ok(normal) else { abort("structural") }
  assert_eq(normal.text, "{\"n\":\"\\uD83D\\uDE42中\\\"\"}")
  guard @suite.shortest_replay(c, s, strings=true) is Ok(r) else {
    abort("strings")
  }
  assert_true(r.complete)
  assert_eq(r.text, "{\"n\":\"\"}")
  // 2 choices for extra times (absent n or 8 string subsequences)
  assert_eq(r.checked, 18)
  for raw in ["{\"n\":1}", "{\"n\":\"1\"} 2", "broken", "{\"n\":1,\"n\":2}"] {
    assert_true(
      @suite.shortest_replay(c, @contract.Sample::new("x", raw)) is Err(_),
    )
  }
}

///|
test "search crosses rejected intermediate states for coupled fields" {
  let src = "version 1\nfield a bool optional\nfield b bool optional\nfield x number required\nwhen all a=true require b\nwhen all b=true require a"
  guard @check.compile_checked(src) is Ok(c) else { abort("condition") }
  guard @suite.shortest_replay(
      c,
      @contract.Sample::new("pair", "{\"a\":true,\"b\":true,\"x\":false}"),
    )
    is Ok(r) else {
    abort("search")
  }
  assert_true(r.complete)
  assert_eq(r.text, "{\"x\":false}")
}

///|
test "reference-only errors retain wrong values and their raw spelling" {
  guard @check.compile_checked("version 1\nfield cost any optional") is Ok(c) else {
    abort("contract")
  }
  guard @check.Reference::parse("{\"cost\":4}") is Ok(price) else {
    abort("price")
  }
  for value in ["3.00e0", "\"wrong\"", "{\"x\":123}", "[1,2]"] {
    let sample = @contract.Sample::new(
      "x",
      "{\"cost\":" + value + ",\"note\":\"abc\"}",
    )
    guard @suite.shortest_replay(c, sample, strings=true, reference=Some(price))
      is Ok(r) else {
      abort("search")
    }
    assert_true(r.complete)
    assert_eq(r.text, "{\"cost\":" + value + "}")
  }
}
