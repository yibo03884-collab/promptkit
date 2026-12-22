///|
fn reconcile_ok(
  a : Array[(String, String)],
  b : Array[(String, String)],
) -> @suite.OrderReport {
  match @suite.reconcile_orders(a, b) {
    Ok(r) => r
    Err(msg) => abort(msg)
  }
}

///|
test "opposite changes do not cancel out the failures" {
  let r = reconcile_ok([("01", "36.80"), ("1", "20.5")], [
    ("1", "36.8"),
    ("01", "20.50"),
  ])
  assert_false(r.ok)
  assert_eq(r.counts.changed, 2)
  assert_eq(r.rows[0].id, "01")
  assert_eq(r.rows[0].delta, "-16.30")
  assert_eq(r.rows[1].delta, "16.30")
  assert_eq(r.totals.net, "0.00")
  assert_eq(r.totals.original, "57.30")
  assert_eq(r.totals.observed, "57.30")
  assert_eq(r.totals.over, "16.30")
  assert_eq(r.totals.under, "16.30")
}

///|
test "equivalent spellings retain the raw amounts" {
  let r = reconcile_ok([("猫", "0"), ("a", "0.10")], [
    ("a", "0.1"),
    ("猫", "0.00"),
  ])
  assert_true(r.ok)
  assert_eq(r.counts.matched, 2)
  assert_eq(r.rows[1].expected, Some("0.10"))
  assert_eq(r.rows[1].observed, Some("0.1"))
  assert_eq(r.totals.original, "0.10")
  assert_eq(r.totals.net, "0.00")
}

///|
test "missing and extra zeros remain different orders" {
  let r = reconcile_ok([("甲", "0.00")], [("乙", "0")])
  assert_false(r.ok)
  assert_eq(r.counts.missing, 1)
  assert_eq(r.counts.extra, 1)
  assert_eq(r.rows[0].observed, None)
  assert_eq(r.rows[1].expected, None)
  assert_eq(r.totals.over, "0.00")
  assert_eq(r.totals.under, "0.00")
}

///|
test "extra, missing and changed rows contribute separately" {
  let r = reconcile_ok([("A", "7.01"), ("B", "1.01")], [
    ("X", "0.50"),
    ("B", "1.20"),
  ])
  assert_eq(r.rows[2].id, "X")
  assert_eq(r.rows[0].delta, "-7.01")
  assert_eq(r.totals.under, "7.01")
  assert_eq(r.totals.over, "0.69")
  assert_eq(r.totals.net, "-6.32")
}

///|
test "one cent survives aggregation of 500 maximum amounts" {
  let a = Array::makei(500, i => (i.to_string(), "999999999999.99"))
  let b = a.copy()
  b[499] = ("499", "999999999999.98")
  let r = reconcile_ok(a, b)
  assert_eq(r.totals.original, "499999999999995.00")
  assert_eq(r.totals.observed, "499999999999994.99")
  assert_eq(r.totals.net, "-0.01")
  assert_eq(r.counts.changed, 1)
  a.push(("500", "0"))
  assert_true(@suite.reconcile_orders(a, b) is Err(_))
}

///|
test "invalid IDs, empty sheets and ambiguous decimals fail before reporting" {
  let good = [("a", "1")]
  for bad in [[], [(" ", "0")], [("a", "1"), ("a", "2")]] {
    assert_true(@suite.reconcile_orders(good, bad) is Err(_))
    assert_true(@suite.reconcile_orders(bad, good) is Err(_))
  }
  for
    bad in [
      "", "0.", ".5", "+1", "01", " 1", "￥3", "1.234", "1e4", "-0", "3..1", "1000000000000",
      "999999999999.999", "３",
    ] {
    assert_true(@suite.reconcile_orders(good, [("a", bad)]) is Err(_))
  }
}
