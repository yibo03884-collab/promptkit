///|
test "field evidence follows a JSON pointer and skips equivalent decimals" {
  let rows = health_fields(
    "\u{feff}{\"/明细/0/score\":5,\"/明细/0/amount\":1.20}", "{\"明细\":[{\"score\":4.5,\"amount\":1.2}]}",
    "对商品 P2041 的打分从 4 调到 5 分。",
  )
  assert_true(
    rows
    is [
      {
        "field": String("/明细/0/score"),
        "observed": String("4.5"),
        "expected": String("5"),
        "hint": { "kind": String("midpoint"), .. },
        ..
      },
    ],
  )
}

///|
test "record ids accept Chinese names but an arbitrary key is not a pointer" {
  let rows = health_fields(
    "{\"订单号\":\"A1457\",\"other/amount\":1}", "{\"订单号\":\"A0999\",\"other/amount\":10}",
    "旧单 A0999 已取消。新订单 A1457 实付 65.68 元。",
  )
  assert_true(
    rows
    is [
      { "hint": { "kind": String("inactive_id"), .. }, .. },
      { "hint": { "kind": String("unknown"), .. }, .. },
    ],
  )
}

///|
test "bad or ambiguous documents and missing keys do not invent a value" {
  let expected = "{\"score\":1}"
  for text in ["{}", "{\"score\":2,\"score\":3}", "not JSON", "null"] {
    assert_true(health_fields(expected, text, "").is_empty())
  }
  assert_true(health_fields("[]", expected, "").is_empty())
}
