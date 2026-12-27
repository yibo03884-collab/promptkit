///|
/// Outer IDs identify *reviews*. They are distinct from product IDs.
/// Reject malformed envelopes rather than letting a JSON parser keep a last duplicate.
fn envelopes(
  input : String,
  side : String,
) -> Result[Map[String, String], String] {
  let rows : Map[String, String] = Map([])
  let body = match input.strip_suffix("\n") {
    Some(prefix) => prefix.to_owned()
    None => input
  }
  for line in body.split("\n") {
    let n = rows.length() + 1
    let bad = "\{side} 第 \{n} 行的 JSONL 外层记录无效"
    guard @check.parse_json_document(line.to_owned()) is Ok(doc) &&
      doc.wrap is None &&
      doc.node.value is VObj(fields) else {
      return Err(bad)
    }
    let seen : Map[String, Bool] = Map([])
    for field in fields {
      if seen.contains(field.key) {
        return Err(bad)
      }
      seen[field.key] = true
    }
    guard @check.find_member(fields, "id") is Some(row) &&
      row.value.value is VStr(id) &&
      !id.trim().is_empty() &&
      @check.find_member(fields, "text") is Some(item) &&
      item.value.value is VStr(text) else {
      return Err(bad)
    }
    for c in id {
      if c.is_control() {
        return Err(bad)
      }
    }
    if rows.contains(id) {
      return Err("\{side} 评论编号重复 \{id}")
    }
    rows[id] = text
  }
  if rows.is_empty() {
    return Err("\{side} 为空")
  }
  Ok(rows)
}

///|
priv struct Rating {
  product : String
  score : Double
}

///|
/// The caller checks the contract before extracting. Keep the original token
/// available to reject values which would round to a valid half star.
fn rating(text : String, source : Bool) -> Rating? {
  guard @check.parse_json_document(text) is Ok(doc) &&
    doc.node.value is VObj(fields) &&
    (!source || (doc.wrap is None && fields.length() == 2)) &&
    @check.find_member(fields, "id") is Some(product_item) &&
    product_item.value.value is VStr(product) &&
    @check.find_member(fields, "score") is Some(score_item) &&
    score_item.value.value is VNum(score, raw) &&
    @check.is_repairable_number(raw) &&
    (score * 2.0).round() == score * 2.0 else {
    return None
  }
  Some({ product, score, })
}

///|
priv struct Group {
  mut count : Int32
  mut sum : Double
  mut low : Int32
}

///|
fn invalid(reason : String) -> Json {
  {
    "status": "invalid",
    "error": @json.to_json(reason),
    "report": Json::null(),
  }
}

///|
fn import_batch(replies : String, originals : String) -> Json {
  let output = match envelopes(replies, "回复") {
    Ok(records) => records
    Err(msg) => return invalid(msg)
  }
  let source = match envelopes(originals, "原单") {
    Ok(records) => records
    Err(msg) => return invalid(msg)
  }
  for id, _ in output {
    if !source.contains(id) {
      return invalid("原单缺少评论编号 \{id}")
    }
  }
  let rule = "version 1\nfield id string required pattern ^P[0-9]{4}$\nfield score number required min 1 max 5"
  guard @contract.compile_contract(rule) is Ok(contract) else {
    return invalid("评分规则无法编译")
  }
  let held : Array[Json] = []
  let follow_up : Array[Json] = []
  let mut total = 0.0
  let mut well_formed = 0
  let products : Map[String, Group] = Map([])
  for id, expected in source {
    guard output.get(id) is Some(text) else {
      return invalid("回复缺少评论编号 \{id}")
    }
    guard @check.check(contract, expected).ok &&
      rating(expected, true) is Some(original) &&
      @check.Reference::parse(expected) is Ok(reference) else {
      return invalid(
        "原单 \{id} 需要有效的商品编号和半星制评分",
      )
    }
    let shape = @check.check(contract, text)
    if !shape.ok {
      let codes = shape.diags
        .filter(d => d.severity.label() == "error")
        .map(d => d.code)
      held.push({
        "id": @json.to_json(id),
        "reason": "contract",
        "codes": @json.to_json(codes),
      })
      continue
    }
    well_formed += 1
    guard rating(text, false) is Some(observed) else {
      held.push({ "id": @json.to_json(id), "reason": "half_star" })
      continue
    }
    if !reference.check(text).ok {
      let wrong : Array[String] = []
      if original.product != observed.product {
        wrong.push("id")
      }
      if original.score != observed.score {
        wrong.push("score")
      }
      held.push({
        "id": @json.to_json(id),
        "reason": "mismatch",
        "fields": @json.to_json(wrong),
      })
      continue
    }
    let group = match products.get(observed.product) {
      Some(group) => group
      None => {
        let group : Group = { count: 0, sum: 0.0, low: 0, }
        products[observed.product] = group
        group
      }
    }
    group.count += 1
    group.sum += observed.score
    total += observed.score
    if observed.score <= 2.0 {
      group.low += 1
      follow_up.push({
        "id": @json.to_json(id),
        "product": @json.to_json(observed.product),
        "score": @json.to_json(observed.score),
      })
    }
  }
  // Never let a downstream system mistake an incomplete batch for its final report.
  let ready = held.is_empty()
  let report : Json = if ready {
    let breakdown : Array[Json] = []
    for product, group in products {
      breakdown.push({
        "product": @json.to_json(product),
        "reviews": @json.to_json(group.count),
        "average": @json.to_json(group.sum / group.count.to_double()),
        "lowScores": @json.to_json(group.low),
      })
    }
    {
      "products": @json.to_json(products.length()),
      "byProduct": Json::array(breakdown),
      "average": @json.to_json(total / source.length().to_double()),
      "followUp": Json::array(follow_up),
    }
  } else {
    Json::null()
  }
  {
    "status": @json.to_json(if ready { "ready" } else { "hold" }),
    "reviews": @json.to_json(source.length()),
    "formatPassed": @json.to_json(well_formed),
    "verified": @json.to_json(source.length() - held.length()),
    "verifiedLowScores": @json.to_json(follow_up.length()),
    "quarantine": Json::array(held),
    "report": report,
  }
}

///|
#export_name("analyze")
pub fn analyze(replies : String, originals : String) -> String {
  import_batch(replies, originals).stringify()
}
