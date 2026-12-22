///|
/// Digit-only yuan amount with at most twelve integer digits and two decimals.
/// Each side is limited to 500 rows, so all sums fit in signed 64-bit cents.
fn cents(raw : String) -> Int64? {
  if raw.length() == 0 || raw.length() > 15 {
    return None
  }
  let mut n : Int64 = 0
  let mut whole = 0
  let mut fraction = -1
  for c in raw {
    if c == '.' && fraction == -1 && whole > 0 {
      fraction = 0
      continue
    }
    if c < '0' || c > '9' {
      return None
    }
    if fraction < 0 {
      whole += 1
      if whole > 12 || (whole > 1 && raw.has_prefix("0")) {
        return None
      }
    } else {
      fraction += 1
      if fraction > 2 {
        return None
      }
    }
    n = n * 10 + (c.to_int() - 48).to_int64()
  }
  match fraction {
    -1 => Some(n * 100)
    1 => Some(n * 10)
    2 => Some(n)
    _ => None
  }
}

///|
fn yuan(n : Int64) -> String {
  let mag = n.abs()
  let part = mag % 100
  let sign = if n < 0 { "-" } else { "" }
  sign +
  (mag / 100).to_string() +
  (if part < 10 { ".0" } else { "." }) +
  part.to_string()
}

///|
#derive(ToJson, Debug, Eq)
pub(all) struct OrderRow {
  id : String
  expected : String?
  observed : String?
  kind : String
  delta : String
}

///|
#derive(ToJson, Debug, Eq)
pub(all) struct OrderCounts {
  matched : Int32
  changed : Int32
  missing : Int32
  extra : Int32
}

///|
/// All amounts are decimal strings. Net is observed minus original.
/// Over includes extra orders. Under includes missing orders.
#derive(ToJson, Debug, Eq)
pub(all) struct OrderTotals {
  original : String
  observed : String
  over : String
  under : String
  net : String
}

///|
#derive(ToJson, Debug, Eq)
pub(all) struct OrderReport {
  ok : Bool
  counts : OrderCounts
  totals : OrderTotals
  rows : Array[OrderRow]
}

///|
/// Compare two lists of (unique ID, plain decimal amount) pairs. Original
/// rows retain their order. Extra IDs follow in their observed order.
pub fn reconcile_orders(
  original : Array[(String, String)],
  observed : Array[(String, String)],
) -> Result[OrderReport, String] {
  let ids : Array[String] = []
  let left : Map[String, (String, Int64)] = Map([])
  let right : Map[String, (String, Int64)] = Map([])
  for (data, side) in [(original, left), (observed, right)] {
    if data.is_empty() || data.length() > 500 {
      return Err("每张表需要 1 到 500 笔订单")
    }
    for (id, raw) in data {
      if id.trim().is_empty() || side.contains(id) {
        return Err("订单号为空或重复")
      }
      guard cents(raw) is Some(amount) else {
        return Err("订单金额格式无效")
      }
      if !left.contains(id) {
        ids.push(id)
      }
      side[id] = (raw, amount)
    }
  }
  let rows : Array[OrderRow] = []
  let mut matched = 0
  let mut changed = 0
  let mut missing = 0
  let mut extra = 0
  let mut source_sum : Int64 = 0
  let mut actual_sum : Int64 = 0
  let mut over : Int64 = 0
  let mut under : Int64 = 0
  for id in ids {
    let a = left.get(id)
    let b = right.get(id)
    let original_amount : Int64 = match a {
      Some((_, n)) => n
      None => 0
    }
    let observed_amount : Int64 = match b {
      Some((_, n)) => n
      None => 0
    }
    let diff = observed_amount - original_amount
    source_sum += original_amount
    actual_sum += observed_amount
    if diff > 0 {
      over += diff
    } else {
      under -= diff
    }
    let kind = if a is None {
      extra += 1
      "extra"
    } else if b is None {
      missing += 1
      "missing"
    } else if diff == 0 {
      matched += 1
      "matched"
    } else {
      changed += 1
      "changed"
    }
    rows.push({
      id,
      expected: a.map(x => x.0),
      observed: b.map(x => x.0),
      kind,
      delta: yuan(diff),
    })
  }
  Ok({
    ok: matched == rows.length(),
    counts: { matched, changed, missing, extra, },
    totals: {
      original: yuan(source_sum),
      observed: yuan(actual_sum),
      over: yuan(over),
      under: yuan(under),
      net: yuan(actual_sum - source_sum),
    },
    rows,
  })
}
