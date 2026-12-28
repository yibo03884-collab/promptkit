///|
fn payment(rules : String) -> @contract.Contract {
  let src = "version 1\nfield state string required\nfield approved bool optional\nfield reason string optional minlen 1\nfield /card/code string optional\nfield cost number optional\n" +
    rules
  guard @check.compile_checked(src) is Ok(c) else {
    abort("invalid payment policy")
  }
  c
}

///|
test "all requires several fields while any forbids them and points to the offending key" {
  let c = payment(
    "when all state=refund approved=true require reason /card/code\nwhen any state=sale state=void forbid reason",
  )
  assert_true(@check.check(c, "{\"state\":\"refund\"}").ok)
  assert_true(@check.check(c, "{\"state\":\"refund\",\"approved\":false}").ok)
  let r = @check.check(c, "{\"state\":\"refund\",\"approved\":true}")
  assert_false(r.ok)
  assert_eq(r.diags.map(d => d.code), ["C018", "C018"])
  assert_eq(r.failed, 1)
  assert_true(
    @check.check(
      c, "{\"state\":\"refund\",\"approved\":true,\"reason\":\"late\",\"card\":{\"code\":\"R\"}}",
    ).ok,
  )
  for state in ["sale", "void"] {
    let f = @check.check(c, "{\"state\":\"" + state + "\",\n \"reason\":\"X\"}")
    assert_eq(f.diags[0].code, "C019")
    guard f.diags[0].pos is Some(pos) else { abort("position") }
    assert_eq(pos.line, 2)
    assert_eq(pos.column, 2)
  }
}

///|
test "typed guards accept forward references and preserve decimal identity" {
  let c = payment(
    "when any cost=9007199254740993 /card/code=退货 require reason",
  )
  assert_true(@check.check(c, "{\"state\":\"x\",\"cost\":9007199254740992}").ok)
  for more in ["\"cost\":9007199254740993.0", "\"card\":{\"code\":\"退货\"}"] {
    assert_eq(
      @check.check(c, "{\"state\":\"x\"," + more + "}").diags[0].code,
      "C018",
    )
  }
  let rule = "version 1\nwhen any flag=null require reason\nfield flag null optional\nfield reason string optional"
  guard @check.compile_checked(rule) is Ok(d) else {
    abort("forward references")
  }
  assert_true(@check.check(d, "{}").ok)
  assert_false(@check.check(d, "{\"flag\":null}").ok)
  assert_eq(@check.check(d, "{\"flag\":\"null\"}").diags.length(), 1)
}

///|
test "unknown paths, ill-typed or incomplete conditions never compile" {
  let prefix = "version 1\nfield x bool required\nfield y number optional\n"
  for
    rule in [
      "all x=1 require y", "all y=01 require x", "all y=1e999 require x", "all miss=yes require y",
      "any x=true require miss", "all x=true forbid x", "all x=true require", "all x=true demand y",
      "some x=true require y", "all y=1 y=2 require x", "any x=true require y y",
    ] {
    guard @check.compile_checked(prefix + "when " + rule) is Err(ds) else {
      abort(rule)
    }
    assert_eq(ds[0].code, "P020")
  }
}

///|
test "large exponents cannot bypass zero or an equivalent boundary condition" {
  let c = payment("when any cost=0 cost=1e-1000000 require reason")
  for x in ["0e-1000001", "-0e1000001", "0.0e-999999999", "10e-1000001"] {
    let r = @check.check(c, "{\"state\":\"x\",\"cost\":" + x + "}")
    assert_false(r.ok)
    assert_eq(r.diags[0].code, "C018")
  }
  assert_true(@check.check(c, "{\"state\":\"x\",\"cost\":1e-1000001}").ok)
}

///|
test "matching actual zero does not loosen limits for repairs and reference declarations" {
  assert_false(@check.is_repairable_number("0e1000001"))
  assert_true(
    @check.check_reference("{\"x\":0e1000001}", "{\"x\":0}") is Err(_),
  )
}

///|
test "wrappers may not discard a declared but absent pointer field" {
  let c = payment("when all state=refund forbid /card/code")
  for
    raw in ["card:2\n{\"state\":\"refund\"}", "{\"state\":\"refund\"}\ncard:2"] {
    assert_eq(@check.check(c, raw).diags[0].code, "C014")
  }
  assert_true(@check.check(c, "说明：\n{\"state\":\"refund\"}").ok)
}
