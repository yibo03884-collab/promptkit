///|
fn classified(
  field : String,
  expected : String,
  observed : String,
  source : String,
) -> String {
  guard explain_evidence(field, expected, observed, source)
    is {
      "kind": String(kind),
      "advice": String(advice),
      "evidence": String(evidence),
      ..
    } &&
    !advice.is_empty() &&
    !evidence.is_empty() else {
    abort("bad explanation")
  }
  kind
}

///|
test "recorded rating regressions have explicit, distinct evidence" {
  for
    source in [
      "这个枕套（商品编号 P2114）我给 3 分，快递给 3.5 分。",
      "商品：P3428｜枕套｜服务：3.5｜商品评分：3", "商品评分 3 分，服务 3.5 分，商品编号 P4815。",
      "编号 P1218 的枕套，物流 3.50 分，商品 3 分。", "Product rating: 3, service rating: 3.5.",
    ] {
    assert_eq(classified("score", "3", "3.5", source), "other_field")
  }
  let change = "对商品 P2041 的打分从 4 调到 5 分。"
  assert_eq(classified("score", "5", "4.5", change), "midpoint")
  assert_eq(classified("score", "5.0", "4", change), "prior_value")
  assert_eq(
    classified("rating", "0.3", "0.2", "Rating changed from 0.1 to 0.3"),
    "midpoint",
  )
  assert_eq(
    classified(
      "score", "5", "4", "之前的 4 分写错了，实际给 5 分。",
    ),
    "prior_value",
  )
}

///|
test "varying phrasings identify an alternate field or remain unexplained" {
  let speed = "编号 P9020 的商品我给 3 分。配送速度那一项另给 5 分。"
  let quality = "评价明细：商品编号 P9677，商品质量 1.5 分，客服服务 4 分。"
  let logistics = "给商品打了 3.5 分后又给物流打了 4 分，购买的商品编码是 P9481。"
  assert_eq(classified("score", "3", "3.5", speed), "unknown")
  assert_eq(classified("score", "1.5", "4.0", quality), "other_field")
  assert_eq(classified("score", "3.5", "4", logistics), "other_field")
}

///|
test "distinguish unrelated quantities, old requests and a sum" {
  let exchange = "工单：T1238｜台灯｜换货 3 件｜退货 4 件"
  assert_eq(classified("qty", "4", "7", exchange), "quantity_sum")
  assert_eq(classified("qty", "4", "3", exchange), "other_field")
  assert_eq(classified("qty", "4", "8", exchange), "unknown")
  assert_eq(
    classified(
      "qty", "2", "8", "T1311 水杯原申请退 8 件，改成退 2 件。",
    ),
    "prior_value",
  )
  assert_eq(
    classified(
      "qty", "1", "8", "订单 A2009 对应工单 T1676，已购 8 件，最终退货 1 件。",
    ),
    "other_field",
  )
  assert_eq(
    classified("quantity", "1", "8", "Bought 8, returned 1."),
    "other_field",
  )
}

///|
test "amount comparisons use exact decimals" {
  let source = "流水号 R219；订单号 A2406；实付 173.19 元；已优惠 3 元。"
  assert_eq(classified("paid", "173.19", "170.19", source), "discount_gap")
  assert_eq(classified("paid", "173.19", "170", source), "unknown")
  assert_eq(classified("paid", "1.20", "1.02", ""), "digit_swap")
  assert_eq(classified("paid", "11.23", "11.32", ""), "digit_swap")
  assert_eq(classified("paid", "11.23", "13.21", ""), "unknown")
  assert_eq(classified("amount", "12.34", "1234", ""), "decimal_shift")
  assert_eq(classified("amount", "12.34", "1.234", ""), "decimal_shift")
  assert_eq(
    classified("paid", "12.34", "120", "原价 120，实付￥12.34"),
    "other_field",
  )
  assert_eq(
    classified("paid", "12.34", "120", "原记实付 120，实付为 12.34。"),
    "prior_value",
  )
}

///|
test "only whole unambiguous identifiers with explicit inactive status" {
  let source = "旧单 A0999 已取消。新订单 A1457 实付 65.68 元。"
  assert_eq(classified("id", "A1457", "A0999", source), "inactive_id")
  assert_eq(classified("id", "A145", "A0999", source), "unknown")
  assert_eq(classified("id", "A1457", "A099", source), "unknown")
  assert_eq(classified("id", "A1457", "A0999", source + " A0999"), "unknown")
  assert_eq(
    classified(
      "id", "P1457", "P0002", "之前看的 P0002 没买错，已购买 P1457。",
    ),
    "unknown",
  )
  assert_eq(
    classified(
      "id", "A1457", "A0999", "Old order A0999 canceled. New order A1457.",
    ),
    "inactive_id",
  )
  assert_eq(
    classified(
      "id", "T1199", "T0001", "上一张工单 T0001 作废。当前工单 T1199 审核通过。",
    ),
    "inactive_id",
  )
  assert_eq(
    classified(
      "id", "P1457", "P0002", "之前看的 P0002 没买，买的是 P1457。",
    ),
    "inactive_id",
  )
}

///|
test "no numeric substring, identifier, sign or unit confusion" {
  for
    source in [
      "商品 P35，3.5 分", "服务 13.5 分", "服务 3.51 分", "服务 -3.5 分",
      "服务 3.5e1", "服务 3.5%", "服务 3.5 %", "服务 3.5-4.5", "服务 3.5.7",
      "服务 3.5件", "服务 3.5 元", "disservice 3.5", "非服务 3.5", "not service 3.5",
      "物流 03.5 分", "今年 3.5 分", "",
    ] {
    assert_eq(classified("score", "3", "3.5", source), "unknown")
  }
  assert_eq(
    classified("paid", "15", "3", "实付 15，原价 3,000 元"),
    "unknown",
  )
  assert_eq(classified("qty", "3", "5", "物流 5 分"), "unknown")
}

///|
test "conflicting or partial evidence is not resolved by guessing" {
  for
    source in [
      "商品评分 2，服务 4.5", "服务 4.5，物流 4.5", "服务 4.5，服务 3",
      "评分从 4 调到 3 分", "评分从 4 调到 5 分，物流 4.5", "评分从 4 开始",
      "评分从 4 到达 5 分", "评分从 4，物流 3 调到 5 分", "物流评分从 4 调到 5 分",
      "Service rating changed from 4 to 5.", "服务 4.5，商品 5，商品 3",
    ] {
    assert_eq(classified("score", "5", "4.5", source), "unknown")
  }
  assert_eq(classified("qty", "2", "6", "换货 4 件。"), "unknown")
  assert_eq(classified("paid", "10", "7", "优惠 3 元"), "unknown")
  assert_eq(
    classified(
      "score", "1", "1.5", "商品质量 1 分，客服服务 2 分。",
    ),
    "unknown",
  )
}

///|
test "reject invalid, oversized and inexact inputs" {
  for
    raw in ["", "02", "+2", "-2", ".2", "2.", "2e0", "2.00001", "1234567890123"] {
    assert_eq(classified("score", raw, "4", "服务 4 分。"), "unknown")
  }
  assert_eq(classified("score", "4", "4.0", "服务 4 分。"), "unknown")
  assert_eq(classified("paid", "999999999999.9999", "0", ""), "unknown")
  assert_eq(classified("other", "10", "1", ""), "unknown")
  assert_eq(
    classified("score", "2", "4", "服务 4 分。" + "x".repeat(4096)),
    "unknown",
  )
}

///|
test "changing a product score permits explicit old/new labels, not a third score" {
  for
    source in [
      "把商品评分从3调到4。", "商品的评分由 3 分 改为 4 分。",
      "先给商品 3 分，给快递 2.5 分，后来把商品分改成 4 分。",
      "初评 3 分，复评已改成 4 分。",
    ] {
    assert_eq(classified("score", "4", "3.5", source), "midpoint")
    assert_eq(classified("score", "4", "3", source), "prior_value")
  }
  assert_eq(
    classified(
      "score", "2", "2.5", "商品最终改成 2 分，原来是 5 分。客服另评 1.5 分。",
    ),
    "unknown",
  )
  assert_eq(
    classified("qty", "2", "3.5", "换货 1.5 件，退货 2 件。"),
    "unknown",
  )
  assert_eq(
    classified("paid", "10", "1", "实付 10 元，优惠 1 元。"),
    "unknown",
  )
}
