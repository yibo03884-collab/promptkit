// src/repair/repair_test.mbt —— 五类自动修复的正反用例。

///|
fn contract_r() -> @contract.Contract {
  let src = "version 1\n" +
    "field title string required\n" +
    "field views number optional\n" +
    "field kind string optional default news\n"
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
fn has_applied(r : @repair.RepairResult, needle : String) -> Bool {
  for a in r.applied {
    if a.contains(needle) {
      return true
    }
  }
  false
}

///|
fn codes_of(diags : Array[@diag.Diag]) -> Array[String] {
  let out : Array[String] = []
  for d in diags {
    out.push(d.code)
  }
  out
}

///|
test "已经合规的输出：一处都不改" {
  let src = "{\"title\":\"月报\",\"views\":3,\"kind\":\"news\"}"
  let r = @repair.repair(contract_r(), src)
  assert_eq(r.output, src)
  assert_eq(r.applied.length(), 0)
  assert_eq(r.leftover.length(), 0)
}

///|
test "剥壳：去掉 ```json 围栏" {
  let src = "好的，结果如下：\n```json\n{\"title\":\"月报\",\"views\":3,\"kind\":\"news\"}\n```\n"
  let r = @repair.repair(contract_r(), src)
  assert_true(has_applied(r, "剥掉"))
  assert_true(r.output.contains("```") == false)
  assert_eq(r.leftover.length(), 0)
  assert_true(@check.check(contract_r(), r.output).ok)
}

///|
test "提取：说明文字夹在 JSON 前后" {
  let src = "这是我的回答：{\"title\":\"月报\",\"views\":3,\"kind\":\"news\"} 以上。"
  let r = @repair.repair(contract_r(), src)
  assert_true(has_applied(r, "剥掉"))
  assert_true(@check.check(contract_r(), r.output).ok)
}

///|
test "数字字符串转数字" {
  let src = "{\"title\":\"月报\",\"views\":\"12\",\"kind\":\"news\"}"
  let r = @repair.repair(contract_r(), src)
  assert_true(has_applied(r, "数字字符串"))
  assert_eq(r.output, "{\"title\":\"月报\",\"views\":12,\"kind\":\"news\"}")
  assert_true(@check.check(contract_r(), r.output).ok)
}

///|
test "不是数字的字符串不会被硬转" {
  let src = "{\"title\":\"月报\",\"views\":\"12px\",\"kind\":\"news\"}"
  let r = @repair.repair(contract_r(), src)
  assert_false(has_applied(r, "数字字符串"))
  assert_true(codes_of(r.leftover).contains("C004"))
}

///|
test "补默认值：字段缺失且契约有 default" {
  let src = "{\"title\":\"月报\"}"
  let r = @repair.repair(contract_r(), src)
  assert_true(has_applied(r, "默认值"))
  assert_true(r.output.contains("\"kind\": \"news\""))
  assert_true(@check.check(contract_r(), r.output).ok)
}

///|
test "补默认值：空对象也要插对逗号" {
  let src = "{}"
  let r = @repair.repair(contract_r(), src)
  assert_true(has_applied(r, "默认值"))
  assert_true(@check.check(contract_r(), r.output).ok == false) // title 仍缺，且没有默认值
  assert_true(codes_of(r.leftover).contains("C003"))
}

///|
test "统一引号：单引号 / 中文引号" {
  let r1 = @repair.repair(
    contract_r(),
    "{'title':'月报','views':3,'kind':'news'}",
  )
  assert_true(has_applied(r1, "引号"))
  assert_true(@check.check(contract_r(), r1.output).ok)
  let r2 = @repair.repair(
    contract_r(),
    "{\u{201c}title\u{201d}:\u{201c}月报\u{201d},\u{201c}views\u{201d}:3,\u{201c}kind\u{201d}:\u{201c}news\u{201d}}",
  )
  assert_true(has_applied(r2, "引号"))
  assert_true(@check.check(contract_r(), r2.output).ok)
}

///|
test "三处一起坏：围栏 + 数字字符串 + 缺默认值，一次修完" {
  let src = "结果：\n```json\n{\"title\":\"月报\",\"views\":\"7\"}\n```"
  let r = @repair.repair(contract_r(), src)
  assert_true(has_applied(r, "剥掉"))
  assert_true(has_applied(r, "数字字符串"))
  assert_true(has_applied(r, "默认值"))
  assert_eq(r.leftover.length(), 0)
  assert_true(@check.check(contract_r(), r.output).ok)
}

///|
test "修不动的留在 leftover：缺 required 又没默认值" {
  let src = "{\"views\":3}"
  let r = @repair.repair(contract_r(), src)
  assert_true(codes_of(r.leftover).contains("C003"))
  assert_true(@repair.repair(contract_r(), r.output).output == r.output)
}

///|
test "彻底不是 JSON：不硬修，原样返回并报 C001" {
  let src = "今天天气不错"
  let r = @repair.repair(contract_r(), src)
  assert_eq(r.output, src)
  assert_eq(r.applied.length(), 0)
  assert_true(codes_of(r.leftover).contains("C001"))
}

///|
test "do not turn leading zeros into invalid numbers" {
  let s = "{\"title\":\"ok\",\"views\":\"01\",\"kind\":\"news\"}"
  assert_eq(@repair.repair(contract_r(), s).output, s)
}

///|
test "mixed quotes preserve apostrophes inside values" {
  let s = "{'title':\"it's fine\",'kind':'news'}"
  assert_eq(
    @repair.repair(contract_r(), s).output,
    "{\"title\":\"it's fine\",\"kind\":\"news\"}",
  )
}

///|
test "ambiguous inputs do not overwrite data" {
  for
    s in [
      "{\"views\":\"1\",\"views\":2}", "{\"title\":\"one\"} {\"title\":\"two\"}",
    ] {
    assert_eq(@repair.repair(contract_r(), s).output, s)
  }
}

///|
test "nested numeric repairs are idempotent" {
  let c = match
    @contract.compile_contract("version 1\nfield /x/0 number required") {
    Ok(c) => c
    Err(_) => abort("contract")
  }
  let fix = @repair.repair(c, "{\"x\":[\"12\"]}")
  assert_eq(fix.output, "{\"x\":[12]}")
  assert_eq(@repair.repair(c, fix.output).applied.length(), 0)
}

///|
fn trusted_contract(rule : String) -> @contract.Contract {
  match @contract.compile_contract("version 1\nfield " + rule) {
    Ok(c) => c
    Err(_) => abort("bad test fixture")
  }
}

///|
test "never convert a passing object into a failing one" {
  for
    rule in [
      "x string optional enum live,test default invalid", "x number optional min 0 default -1",
      "x string optional default abc\nbanned abc", "x string optional default abc\nsnapshot \"{}\"",
    ] {
    let c = trusted_contract(rule)
    assert_true(@check.check(c, "{}").ok)
    let r = @repair.repair(c, "{}")
    assert_eq(r.output, "{}")
    assert_eq(r.applied.length(), 0)
  }
}

///|
test "numeric fixes refuse new errors, overflow, unsafe integers and underflow" {
  let c = trusted_contract("x number required min 0")
  for raw in ["-1", "1e500", "9007199254740993", "1e-999"] {
    let s = "{\"x\":\"" + raw + "\"}"
    assert_eq(@repair.repair(c, s).output, s)
  }
  for raw in ["0", "2.50", "1e3", "9007199254740991"] {
    let s = "{\"x\":\"" + raw + "\"}"
    assert_eq(@repair.repair(c, s).output, "{\"x\":" + raw + "}")
  }
}

///|
test "normalization and extraction reach a fixed point together" {
  let fence = "```"
  let c = trusted_contract("x number required")
  let r = @repair.repair(c, fence + "json\n{'x':'1'}\n" + fence)
  assert_eq(r.output, "{\"x\":1}")
  assert_eq(@repair.repair(c, r.output).applied.length(), 0)
}

///|
test "ambiguous containers are neither accepted nor extracted" {
  let c = trusted_contract("x number required")
  let a = "{\"x\":1}"
  let b = "{\"x\":2}"
  let fence = "```json\n" + b + "\n```"
  for
    s in [
      a + " or " + b,
      a + "\n" + fence,
      fence + " then " + a,
      fence + "\n" + fence,
    ] {
    assert_eq(@check.check(c, s).diags[0].code, "C014")
    assert_eq(@repair.repair(c, s).output, s)
  }
  assert_true(@check.check(c, "Result: {\"x\":1,\"note\":\"[]{}\"} done").ok)
}

///|
test "reject decimal rounding during numeric repair without exposing raw data" {
  let c = trusted_contract("total number required")
  for
    raw in [
      "89.900000000000001", "0.10000000000000001", "-1.0000000000000001", "9007199254740991.1",
      "10000000000000001e-16", "1e-400", "1e999",
    ] {
    let source = "{\"total\":\"" + raw + "\"}"
    let r = @repair.repair(c, source)
    assert_false(@check.is_repairable_number(raw))
    assert_eq(r.output, source)
    assert_eq(r.applied.length(), 0)
    assert_eq(r.leftover[0].code, "C004")
    assert_true(r.leftover[0].msg.contains("精度"))
    assert_false(r.leftover[0].msg.contains(raw))
  }
}

///|
test "allow decimal-equivalent spelling and keep all original digits" {
  let c = trusted_contract("x number required")
  for
    raw in [
      "89.90", "0.1", "-0.00", "0.0000001", "1.2300e+2", "-5E-8", "1.00e-30", "9007199254740991",
      "0.10000000000000000",
    ] {
    assert_true(@check.is_repairable_number(raw))
    let r = @repair.repair(c, "{\"x\":\"" + raw + "\"}")
    assert_eq(r.output, "{\"x\":" + raw + "}")
    assert_eq(r.leftover.length(), 0)
  }
}

///|
test "numeric defaults and nested fields share the precision guard" {
  let lossy = trusted_contract("x number required default 1.0000000000000001")
  let safe = trusted_contract("x number required default 1.0000")
  assert_eq(@repair.repair(lossy, "{}").output, "{}")
  assert_eq(@repair.repair(safe, "{}").output, "{\"x\": 1.0000}")
  let c = trusted_contract("/order/0/total number required")
  let s = "{\"order\":[{\"total\":\"89.900000000000001\"}]}"
  assert_eq(@repair.repair(c, s).output, s)
  assert_true(
    @check.check(c, "{\"order\":[{\"total\":89.900000000000001}]}").ok,
  )
}

///|
test "ordinary type mismatches do not imply loss of precision" {
  let c = trusted_contract("x number required")
  for raw in ["", "0.", "01", "+1", "abc", "1e", "NaN", " 5"] {
    assert_false(@check.is_repairable_number(raw))
    let text = "{\"x\":\"" + raw + "\"}"
    let r = @repair.repair(c, text)
    assert_eq(r.output, text)
    assert_false(r.leftover[0].msg.contains("精度"))
  }
}

///|
test "ambiguous fragments must survive repair unchanged even with a numeric string" {
  let contract = trusted_contract("amount number required")
  let a = "{\"amount\":\"89\"}"
  for
    raw in [
      a + "}",
      a + ",\"amount\":99",
      a + "\nnull",
      "] " + a,
      "```json\n" + a + "\n```\n\"amount\":99",
    ] {
    let r = @repair.repair(contract, raw)
    assert_eq(r.output, raw)
    assert_eq(r.applied.length(), 0)
    assert_eq(r.leftover[0].code, "C014")
  }
}

///|
test "repair keeps scalar sequences and detached conflicting keys intact" {
  let c = trusted_contract("x number required")
  let a = "{\"x\":\"3\"}"
  for
    fragment in [
      "4 5", "null,false", "\"a\"\"b\"", "truefalse", "null0", "4\"yes\"", "4, \"x\":9",
      "更正为 \"x\":9", "'x':9",
    ] {
    for raw in [a + " " + fragment, fragment + "\n" + a] {
      let r = @repair.repair(c, raw)
      assert_eq(r.output, raw)
      assert_eq(r.applied.length(), 0)
      assert_eq(r.leftover[0].code, "C014")
    }
  }
  let fixed = @repair.repair(c, "3, 4 items checked\n" + a + " done")
  assert_eq(fixed.output, "{\"x\":3}")
  assert_eq(fixed.leftover.length(), 0)
}

///|
test "conversions cannot activate a new unfulfilled condition" {
  let c = trusted_contract(
    "a number required\nfield b string optional\nwhen all a=2 require b",
  )
  let raw = "{\"a\":\"2\"}"
  assert_eq(@repair.repair(c, raw).output, raw)
}

///|
test "a detached unquoted field cannot be dropped to bypass a conditional prohibition" {
  let c = trusted_contract(
    "x number required\nfield y number optional\nwhen all x=1 forbid y",
  )
  for suffix in [",y:2", ", y : 2", "，y：2", "\ny:2", " y:2", "y:2"] {
    let raw = "{\"x\":\"1\"}" + suffix
    let r = @repair.repair(c, raw)
    assert_eq(r.output, raw)
    assert_eq(r.leftover[0].code, "C014")
  }
}
