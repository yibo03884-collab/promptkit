///|
/// Evidence is descriptive, not a model of the LLM's internal reasoning.
fn observation(kind : String, evidence : String, advice : String) -> Json {
  {
    "kind": @json.to_json(kind),
    "evidence": @json.to_json(evidence),
    "advice": @json.to_json(advice),
  }
}

///|
fn no_evidence() -> Json {
  observation(
    "unknown", "现有材料不足以区分错误类型。", "请复核原始材料、参考值和字段对应关系。",
  )
}

///|
/// Scale by 10,000 without passing through Double. At most twelve whole
/// digits keep sums, doubling and two decimal shifts in Int64 range.
/// Unsupported spellings (including signs and exponents) are never rounded.
fn exact_units(raw : String) -> Int64? {
  if raw.is_empty() || raw.length() > 17 {
    return None
  }
  let mut n : Int64 = 0
  let mut whole = 0
  let mut places = -1
  for ch in raw {
    if ch == '.' && places == -1 && whole > 0 {
      places = 0
      continue
    }
    if !ch.is_ascii_digit() {
      return None
    }
    if places == -1 {
      whole += 1
      if whole > 12 || (whole > 1 && raw.has_prefix("0")) {
        return None
      }
    } else {
      places += 1
      if places > 4 {
        return None
      }
    }
    n = n * 10 + (ch.to_int() - 48).to_int64()
  }
  if places == 0 {
    return None
  }
  for i = places.max(0); i < 4; i = i + 1 {
    n = n * 10
  }
  Some(n)
}

///|
/// Compare padded cents, so the exchange 0.01 ↔ 0.10 is visible, but no
/// leading zero is added to the integer part. The amounts must differ.
fn swapped_digits(left : Int64, right : Int64) -> Bool {
  if left % 100 != 0 || right % 100 != 0 {
    return false
  }
  let a = (left / 100).to_string().pad_start(3, '0')
  let b = (right / 100).to_string().pad_start(3, '0')
  if a.length() != b.length() {
    return false
  }
  for i = 0; i + 1 < a.length(); i = i + 1 {
    if a[i] != b[i] {
      return a[i] == b[i + 1] && a[i + 1] == b[i] && a[i + 2:] == b[i + 2:]
    }
  }
  false
}

///|
fn identifier_char(ch : Char) -> Bool {
  ch.is_ascii_alphabetic() || ch.is_ascii_digit() || ch == '_' || ch == '-'
}

///|
fn distinct_id(source : String, id : String) -> (StringView, StringView)? {
  if id.is_empty() || id.length() > 64 || !id.all(identifier_char) {
    return None
  }
  guard source.split_once(id[:]) is Some((before, after)) else { return None }
  if after.contains(id[:]) ||
    (before.rev_iter().next() is Some(c) && identifier_char(c)) {
    return None
  }
  if after.get_char(0) is Some(c) && identifier_char(c) {
    return None
  }
  Some((before.trim_end().to_lower(), after.trim_start().to_lower()))
}

///|
/// Require a complete status, e.g. “没买” is different from “没买错”.
fn inactive_id(source : String, expected : String, observed : String) -> Json {
  guard distinct_id(source, observed) is Some((before, after)) &&
    distinct_id(source, expected) is Some(_) else {
    return no_evidence()
  }
  for
    pair in [
      ("旧单", "已取消"),
      ("上一张工单", "作废"),
      ("之前看的", "没买"),
      ("old order", "cancelled"),
      ("old order", "canceled"),
    ] {
    let (label, status) = pair
    guard before.strip_suffix(label[:]) is Some(left) &&
      after.strip_prefix(status[:]) is Some(right) else {
      continue
    }
    if label[0] < 128 && left.rev_iter().next() is Some(c) && identifier_char(c) {
      continue
    }
    if right.trim_start().get_char(0) is Some(c) &&
      !"。，；、.,;!！｜|".contains_char(c) {
      continue
    }
    return observation(
      "inactive_id",
      "输出编号对应的原文标注为“\{status}”。",
      "核对当前有效记录，排除已失效的编号。",
    )
  }
  no_evidence()
}

///|
priv enum EvidenceField {
  Rating
  Quantity
  Paid
}

///|
/// Only explicitly labelled numbers can contribute source evidence.
/// The internal target key denotes the final value for the requested field.
fn labels(domain : EvidenceField) -> Array[(String, Array[String])] {
  match domain {
    Rating =>
      [
        (
          "物流评分",
          [
            "物流", "物流打了", "物流打", "物流评分", "logistics", "logistics rating",
            "logistics score", "shipping score", "shipping", "shipping rating", "物流评分为",
            "物流给", "物流分",
          ],
        ),
        (
          "快递评分",
          [
            "快递", "快递给", "快递打", "快递打了", "delivery score",
            "delivery", "delivery rating", "快递评分",
          ],
        ),
        (
          "配送评分",
          [
            "配送速度", "配送服务仍为", "配送评分", "配送速度那一项另给",
          ],
        ),
        (
          "服务评分",
          [
            "服务", "服务评分", "服务分保持", "service score", "service",
            "service rating", "服务分", "服务给", "服务评分为",
          ],
        ),
        ("客服评分", ["客服另评"]),
        (
          "旧评分",
          [
            "之前的", "旧评分", "old rating", "先给商品", "initial rating",
            "初评", "初评是", "我先打了", "原来是", "旧记录的", "更新前商品为",
            "一开始填的", "old score", "previous rating",
          ],
        ),
        (
          "target",
          [
            "终评是", "复评已改成", "改打", "商品分改成", "最终改成",
            "商品评分现在是", "商品分至", "商品评分为", "商品质量",
            "商品打了", "商品本身打", "商品给", "final rating", "product score",
            "商品评分", "商品", "我给", "最终打", "实际给", "product rating",
            "product", "final score",
          ],
        ),
        (
          "from",
          [
            "评分由", "评价由", "评分从", "打分从", "rating from", "rating changed from",
            "score changed from", "score from",
          ],
        ),
      ]
    Quantity =>
      [
        (
          "购买量",
          [
            "买了", "已购", "原购买", "购买", "bought", "purchased", "购买量",
            "购买数量", "purchased quantity",
          ],
        ),
        (
          "换货量",
          ["换货", "exchanged", "exchange", "换货量", "换货数量"],
        ),
        ("保留量", ["剩下"]),
        ("原申请量", ["原申请退", "initial request"]),
        (
          "target",
          [
            "确认退", "退货共", "退货", "最终退", "改成退", "returned",
            "return", "退货量", "退货数量", "return quantity",
          ],
        ),
      ]
    Paid =>
      [
        ("原价", ["原价", "list price", "original price"]),
        ("优惠金额", ["优惠", "discount"]),
        ("余额", ["可用余额", "balance"]),
        ("原记录金额", ["原记实付"]),
        (
          "target",
          [
            "实付", "实付为", "最终支付", "实际付了", "支付成功",
            "paid",
          ],
        ),
      ]
  }
}

///|
fn role_of(
  before : StringView,
  names : Array[(String, Array[String])],
) -> String {
  let label = before.trim_end(chars=" ：:=￥¥$\t")
  for pair in names {
    let (role, words) = pair
    for word in words {
      guard label.strip_suffix(word[:]) is Some(left) else { continue }
      if word[0] < 128 &&
        left.rev_iter().next() is Some(c) &&
        identifier_char(c) {
        continue
      }
      let prev = left.trim_end()
      if role == "from" {
        for
          other in [
            "物流", "快递", "客服", "配送", "服务", "service", "delivery",
            "shipping", "logistics",
          ] {
          if prev.has_suffix(other[:]) {
            return ""
          }
        }
      }
      if prev.has_suffix("非") ||
        prev.has_suffix("不是") ||
        prev.has_suffix("not") {
        return ""
      }
      return role
    }
  }
  ""
}

///|
/// A numeric token must end at a boundary, not inside a longer decimal,
/// a percentage, a grouped amount, a compound identifier or an exponent.
fn value_end(chars : Array[Char], end : Int32, domain : EvidenceField) -> Bool {
  if end == chars.length() {
    return true
  }
  let c = chars[end]
  if c == '.' || c == ',' {
    return end + 1 == chars.length() || !chars[end + 1].is_ascii_digit()
  }
  let mut i = end
  while i < chars.length() && chars[i].is_whitespace() {
    i += 1
  }
  if i == chars.length() ||
    "，。；;｜|、）)！!（(".contains_char(chars[i]) {
    return true
  }
  match chars[i] {
    '分' => domain is Rating
    '件' => domain is Quantity
    '元' => domain is Paid
    _ => i > end && chars[i].is_ascii_alphabetic()
  }
}

///|
fn read_clues(
  source : String,
  domain : EvidenceField,
) -> Map[String, (Int64, String)]? {
  let values : Map[String, (Int64, String)] = Map([])
  let names = labels(domain)
  let chars = source.to_lower().to_array()
  let mut i = 0
  let mut last = 0
  let mut awaiting_new_score = false
  while i < chars.length() {
    if !chars[i].is_ascii_digit() {
      i += 1
      continue
    }
    let start = i
    while i < chars.length() && chars[i].is_ascii_digit() {
      i += 1
    }
    if i + 1 < chars.length() &&
      chars[i] == '.' &&
      chars[i + 1].is_ascii_digit() {
      i += 1
      while i < chars.length() && chars[i].is_ascii_digit() {
        i += 1
      }
    }
    let before = String::from_array(chars[last:start])
    last = i
    // Pair a change only with the very next number, and only when the
    // complete intervening phrase links the old and new scores.
    let role = if awaiting_new_score {
      let gap = before.trim()
      let joint = match gap.strip_prefix("分") {
        Some(tail) => tail.trim()
        None => gap
      }
      match joint {
        "调到" | "改到" | "改为" | "调整为" | "到" | "至" | "to" =>
          "target"
        _ => return None
      }
    } else {
      role_of(before[:], names)
    }
    awaiting_new_score = role == "from"
    if role == "" {
      continue
    }
    if !awaiting_new_score && !value_end(chars, i, domain) {
      return None
    }
    let raw = String::from_array(chars[start:i])
    guard exact_units(raw) is Some(n) else { return None }
    let key = if awaiting_new_score { "旧评分" } else { role }
    if values.get(key) is Some((earlier, _)) && earlier != n {
      return None
    }
    values[key] = (n, raw)
  }
  if awaiting_new_score {
    None
  } else {
    Some(values)
  }
}

///|
fn explain_evidence(
  field : String,
  expected : String,
  observed : String,
  source : String,
) -> Json {
  if field.length() > 64 || source.length() > 4096 || observed == expected {
    return no_evidence()
  }
  let domain : EvidenceField = match field.to_lower() {
    "score" | "rating" | "商品评分" | "评分" => Rating
    "qty" | "quantity" | "退货数量" | "退货件数" => Quantity
    "paid" | "price" | "amount" | "金额" | "实付" | "实付金额" => Paid
    "id" | "编号" | "订单号" | "工单号" | "商品编号" =>
      return inactive_id(source, expected, observed)
    _ => return no_evidence()
  }
  guard exact_units(expected) is Some(a) &&
    exact_units(observed) is Some(b) &&
    a != b &&
    read_clues(source, domain) is Some(values) else {
    return no_evidence()
  }
  if domain is Quantity && (a % 10000 != 0 || b % 10000 != 0) {
    return no_evidence()
  }
  if values.get("target") is Some((n, _)) && n != a {
    return no_evidence()
  }
  let clues : Array[Json] = []
  for role, (n, raw) in values {
    if role == "target" {
      continue
    }
    if role == "旧评分" && values.contains("target") && a + n == 2 * b {
      clues.push(
        observation(
          "midpoint",
          "输出 \{observed} 恰好是原评分 \{raw} 和新评分 \{expected} 的均值。",
          "提取调整后的最终评分，不对前后两次评分取平均。",
        ),
      )
    }
    if n == b {
      let kind = match role {
        "旧评分" | "原申请量" | "原记录金额" => "prior_value"
        _ => "other_field"
      }
      let advice = match domain {
        Rating => "只取商品最终评分，把物流和服务评分分开。"
        Quantity => "只统计最终确认的退货件数。"
        Paid => "直接读取最终实付金额，并保留原始小数。"
      }
      clues.push(
        observation(
          kind,
          "输出与材料中的\{role} \{raw} 相同。",
          advice,
        ),
      )
    }
    if role == "优惠金额" && values.contains("target") && a - b == n {
      clues.push(
        observation(
          "discount_gap",
          "输出比实付少 \{raw} 元，差额与优惠金额相同。",
          "直接读取实付，避免再次扣除优惠。",
        ),
      )
    }
    if role == "换货量" && values.contains("target") && a + n == b {
      clues.push(
        observation(
          "quantity_sum",
          "输出恰好等于退货 \{expected} 件加换货 \{raw} 件。",
          "将退货和换货分列，只提取退货件数。",
        ),
      )
    }
  }
  if domain is Paid {
    let small = a.min(b)
    let large = a.max(b)
    if small > 0 && (small * 10 == large || small * 100 == large) {
      let factor = large / small
      clues.push(
        observation(
          "decimal_shift",
          "两个金额中较大的是较小的 \{factor} 倍。",
          "核对小数点位置和金额单位。",
        ),
      )
    } else if swapped_digits(a, b) {
      clues.push(
        observation(
          "digit_swap", "两笔金额只有相邻两位数字的顺序相反。",
          "按原单逐位核对金额。",
        ),
      )
    }
  }
  if clues.length() == 1 {
    clues[0]
  } else {
    no_evidence()
  }
}
