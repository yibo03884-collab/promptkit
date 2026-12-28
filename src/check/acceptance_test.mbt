///|
fn validate(rule : String, text : String) -> @check.Report {
  match @contract.compile_contract("version 1\n" + rule) {
    Ok(c) => @check.check(c, text)
    Err(ds) => abort(@diag.render_all(ds))
  }
}

///|
test "numeric range includes both endpoints" {
  let rule = "field x number required min -1.5 max 2"
  for v in ["-1.5", "0", "2e0"] {
    assert_true(validate(rule, "{\"x\":" + v + "}").ok)
  }
  for v in ["-1.6", "2.01"] {
    assert_eq(validate(rule, "{\"x\":" + v + "}").diags[0].code, "C012")
  }
}

///|
test "bounds fail at compile time" {
  for
    rule in [
      "x number required min 1 max 0", "x string required max 1", "x number optional min x",
      "x string required minlen 2147483648", "x number required min 1 min 2", "/x~2 number required",
      "* number optional",
    ] {
    assert_true(
      @contract.compile_contract("version 1\nfield " + rule) is Err(_),
    )
  }
}

///|
test "nested pointer and escaped keys" {
  let rule = "field /rows/0/a~1b/~0x number required min 0"
  assert_true(validate(rule, "{\"rows\":[{\"a/b\":{\"~x\":1}}]}").ok)
  assert_false(validate(rule, "{\"rows\":[]}").ok)
  assert_false(validate(rule, "{\"rows\":[{\"a/b\":{\"~x\":-1}}]}").ok)
}

///|
test "literal dots, optional paths and bad array index" {
  assert_true(
    validate(
      "field a.b string required\nfield /a/b number optional", "{\"a.b\":\"ok\"}",
    ).ok,
  )
  for i in ["00", "-1", "x", "99999999999999"] {
    assert_false(
      validate("field /a/" + i + " number required", "{\"a\":[0]}").ok,
    )
  }
}

///|
test "duplicate keys rejected recursively" {
  for s in ["{\"x\":1,\"x\":\"bad\"}", "{\"x\":[{\"a\":0,\"\\u0061\":1}]}"] {
    assert_eq(validate("field x any required", s).diags[0].code, "C013")
  }
}

///|
test "global banned words scan undeclared fields and arrays" {
  let rule = "field x number optional\nbanned 草稿"
  assert_eq(
    validate(rule, "{\"other\":[{\"note\":\"草稿\"}]}").diags[0].code,
    "C008",
  )
  assert_true(validate(rule, "{\"草稿\":\"正式\"}").ok)
}

///|
test "reject raw controls, leading zeros and invalid JSON numbers" {
  for v in ["+1", "01", "-.7", "1.", "1e", "\"a\tb\""] {
    assert_false(validate("field x any required", "{\"x\":" + v + "}").ok)
  }
}

///|
test "multiple objects and unapplied malformed rules cannot pass" {
  assert_eq(validate("field x any optional", "{} {}").diags[0].code, "C014")
  assert_eq(
    validate("field x string optional pattern (", "{}").diags[0].code,
    "C011",
  )
}

///|
test "ambiguous closing delimiters and detached keys are not prose" {
  let a = "{\"x\":1}"
  for
    (raw, line, col) in [
      (a + "}", 1, 8),
      (a + "]", 1, 8),
      ("🙂 ] " + a, 1, 3),
      (a + ", \"x\":2", 1, 10),
      (a + "\r\n  \"a\\\"b\" : ", 2, 3),
      ("\"x\": 2,\n" + a, 1, 1),
      ("```json\n" + a + "\n```\n]", 4, 1),
    ] {
    let r = validate("field x number required", raw)
    assert_false(r.ok)
    assert_eq(r.diags[0].code, "C014")
    guard r.diags[0].pos is Some(pos) else { abort("missing location") }
    assert_eq(pos.line, line)
    assert_eq(pos.column, col)
  }
}

///|
test "ambiguous standalone JSON scalars before or after an object fail" {
  let a = "{\"x\":1}"
  for
    scalar in ["true", "false", "null", "0", "-1.2e+2", "\"two\"", "\"a\\\"b\""] {
    for
      raw in [
        a + " " + scalar,
        scalar + ", " + a,
        a + ", " + scalar,
        scalar + "\r\n" + a,
        "说明\n" + a + "\n" + scalar + "\n结束",
      ] {
      let r = validate("field x number required", raw)
      assert_false(r.ok)
      assert_eq(r.diags[0].code, "C014")
    }
  }
}

///|
test "ambiguous checks ignore bracket characters inside values and normal notes" {
  let a = "{\"x\":1,\"details\":[{\"text\":\"}] null \\\"x\\\":2\"}]}"
  for
    note in [
      "12 items checked", "null means missing", "true story", "说明：", "1. Answer",
      "2026-12-23", "\"x\" is required", "1,000 orders",
    ] {
    let r = validate("field x number required", note + "\n" + a + " " + note)
    assert_true(r.ok)
    assert_eq(r.diags[0].code, "C002")
  }
}

///|
test "scalar sequences are ambiguous on either side of an extracted object" {
  let a = "{\"x\":3}"
  for
    extras in [
      "4 5", "3,4", "\"a\"\"b\"", "truefalse", "null0", "4\"yes\"", "true,false",
      "\"a\\\"b\" null", "1e-3,\ttrue, -2,",
    ] {
    for
      raw in [
        extras + " " + a,
        a + " " + extras,
        a + "," + extras,
        a + "\n" + extras,
        "说明\n" + extras + "\r\n" + a,
      ] {
      let r = validate("field x number required", raw)
      assert_false(r.ok)
      assert_eq(r.diags[0].code, "C014")
      guard @check.check_reference(a, raw) is Ok(checked) else {
        abort("reference")
      }
      assert_false(checked.ok)
      assert_eq(checked.diags[0].code, "C014")
    }
  }
}

///|
test "detached quoted keys survive prose and earlier scalar tokens" {
  let a = "{\"x\":3}"
  for
    (raw, line, column) in [
      (a + " 4, \"x\":9", 1, 12),
      (a + "\n　\"x\":9", 2, 2),
      (a + "，\"x\":9", 1, 9),
      (a + "\n更正：\"x\":9", 2, 4),
      ("🙂 更正为 \"x\":9 " + a, 1, 7),
      (a + "\n备注 \"a\\\"b\" : 9", 2, 4),
      (a + " 'x':9", 1, 9),
      ("“x”:9 " + a, 1, 1),
    ] {
    let r = validate("field x number required", raw)
    assert_false(r.ok)
    assert_eq(r.diags[0].code, "C014")
    guard r.diags[0].pos is Some(pos) else { abort("location") }
    assert_eq(pos.line, line)
    assert_eq(pos.column, column)
  }
}

///|
test "prose containing numbers and quoted names remains a warning" {
  let a = "{\"x\":3}"
  for
    note in [
      "3, 4 items checked", "true false examples", "use \"x\" for totals", "2026-12-23",
      "truefalse examples", "don't change 'x'",
    ] {
    let r = validate("field x number required", note + "\n" + a + " " + note)
    assert_true(r.ok)
    assert_eq(r.diags[0].code, "C002")
  }
}

///|
test "invisible separators and code delimiters cannot conceal a second result" {
  let a = "{\"x\":3}"
  for
    sep in [
      "\u{feff}", "\u{200b}", "\u{200e}", "\u{2066}", "\u{e0100}", "\u{200c}", "\u{200d}",
      "\u{2060}", "；", ";", "```",
    ] {
    for value in ["2", "null", "false", "\"text\""] {
      for
        raw in [
          a + sep + value + sep,
          sep + value + sep + a,
          a + "\n```json\n" + sep + value + "\n```",
          a + " 1" + sep + value,
        ] {
        let r = validate("field x number required", raw)
        assert_false(r.ok)
        assert_eq(r.diags[0].code, "C014")
      }
    }
  }
  for extra in [", x:2", "，x： 4", "\n备注 x: 4", " \"x\"\u{200b}:2"] {
    assert_eq(
      validate("field x number required", a + extra).diags[0].code,
      "C014",
    )
  }
  for
    note in [
      "用时：2 秒", "备注：处理完毕", "3; 4 items checked", "x:",
    ] {
    assert_true(validate("field x number required", a + note).ok)
  }
}

///|
test "quoted list entries work for banned words and enum, including mixed lists" {
  let field = "field n string required"
  for
    rule in [
      field + " banned \"secret\",禁用",
      field + "\nbanned \"secret\",禁用",
    ] {
    assert_true(validate(rule, "{\"n\":\"ok\"}").ok)
    for word in ["secret", "禁用"] {
      let r = validate(rule, "{\"n\":\"含" + word + "内容\"}")
      assert_false(r.ok)
      assert_eq(r.diags[0].code, "C008")
    }
  }
  assert_false(
    validate(field + " banned C:\\news", "{\"n\":\"C:\\\\news\"}").ok,
  )
  assert_false(validate(field + " banned \"a\\\"b\"", "{\"n\":\"a\\\"b\"}").ok)
  let choice = field + " enum \"ok\",许可,\"🛍\""
  for word in ["ok", "许可", "🛍"] {
    assert_true(validate(choice, "{\"n\":\"" + word + "\"}").ok)
  }
  assert_false(validate(choice, "{\"n\":\"no\"}").ok)
  for
    rule in [
      field + " banned \"secret",
      field + " enum \"ok,fail\"",
      field + "\nbanned secret\"",
    ] {
    assert_true(@contract.compile_contract("version 1\n" + rule) is Err(_))
  }
}

///|
test "a line consisting exclusively of concatenated JSON literals is ambiguous even on both sides" {
  let raw = "truefalse\n{\"x\":3} truefalse"
  let r = validate("field x number required", raw)
  assert_false(r.ok)
  assert_eq(r.diags[0].code, "C014")
}
