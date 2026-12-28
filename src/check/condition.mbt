///|
fn check_conditions(
  rules : Array[@contract.Condition],
  members : Array[Member],
  root : @diag.Pos,
  diags : Array[@diag.Diag],
) -> Bool {
  let mut ok = true
  for i, rule in rules {
    let mut matches = rule.all
    for predicate in rule.predicates {
      let hit = match resolve_member(members, predicate.0) {
        None => false
        Some(m) =>
          type_matches(predicate.2, m.value.value) &&
          (match m.value.value {
            VStr(s) => s == predicate.1
            VBool(b) => b.to_string() == predicate.1
            VNull => predicate.1 == "null"
            VNum(_, raw) =>
              // Allow equivalent spellings on the exponent boundary (10e-1000001).
              // The bound keeps each multiply-by-ten in Int32 range.
              match decimal_key(raw, for_condition=true) {
                Some(v) => decimal_key(predicate.1) == Some(v)
                None => false
              }
            _ => false
          })
      }
      if hit != rule.all {
        matches = hit
        break
      }
    }
    if !matches {
      continue
    }
    for name in rule.targets {
      let field = resolve_member(members, name)
      if rule.require == (field is Some(_)) {
        continue
      }
      ok = false
      let pos = match field {
        None => root
        Some(m) => m.key_pos
      }
      let action = if rule.require {
        "缺少必需字段"
      } else {
        "禁止出现字段"
      }
      diags.push(
        @diag.Diag::error_at(
          if rule.require {
            "C018"
          } else {
            "C019"
          },
          "条件 " +
          (i + 1).to_string() +
          " 已触发，" +
          action +
          " \"" +
          name +
          "\"（R2）",
          pos,
        ),
      )
    }
  }
  ok
}
