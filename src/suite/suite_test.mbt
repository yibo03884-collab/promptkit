// src/suite/suite_test.mbt —— 批量回归与最小收敛的正反用例。

///|
fn contract_s() -> @contract.Contract {
  let src = "version 1\n" +
    "field title string required\n" +
    "field summary string required minlen 10\n"
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
fn good_text() -> String {
  "{\"title\":\"月报\",\"summary\":\"这是一份足够长的摘要内容\"}"
}

///|
test "空样本集：total 0，通过率 0，不炸" {
  let r = @suite.run_suite(contract_s(), [])
  assert_eq(r.total, 0)
  assert_eq(r.passed, 0)
  assert_eq(r.passrate, 0.0)
  assert_eq(r.failures.length(), 0)
}

///|
test "全部通过：通过率 1.0，没有失败条目" {
  let samples : Array[@contract.Sample] = [
    @contract.Sample::new("a", good_text()),
    @contract.Sample::new("b", good_text()),
  ]
  let r = @suite.run_suite(contract_s(), samples)
  assert_eq(r.total, 2)
  assert_eq(r.passed, 2)
  assert_eq(r.passrate, 1.0)
  assert_eq(r.failures.length(), 0)
}

///|
test "混合样本：算得出 0.6 的通过率，失败样本带诊断" {
  let samples : Array[@contract.Sample] = [
    @contract.Sample::new("good1", good_text()),
    @contract.Sample::new("good2", good_text()),
    @contract.Sample::new("good3", good_text()),
    @contract.Sample::new(
      "bad1", "{\"title\":\"月报\",\"summary\":\"太短\"}",
    ),
    @contract.Sample::new(
      "bad2", "{\"summary\":\"这是一份足够长的摘要内容\"}",
    ),
  ]
  let r = @suite.run_suite(contract_s(), samples)
  assert_eq(r.total, 5)
  assert_eq(r.passed, 3)
  assert_true(r.passrate > 0.59 && r.passrate < 0.61)
  assert_eq(r.failures.length(), 2)
  assert_eq(r.failures[0].sample_id, "bad1")
  assert_eq(r.failures[1].sample_id, "bad2")
  assert_true(r.failures[0].diags.length() > 0)
}

///|
test "失败样本会带上最小复现" {
  let samples : Array[@contract.Sample] = [
    @contract.Sample::new(
      "bad", "{\"title\":\"月报\",\"summary\":\"太短\"}",
    ),
  ]
  let r = @suite.run_suite(contract_s(), samples)
  assert_eq(r.failures.length(), 1)
  match r.failures[0].minimal {
    Some(m) => {
      assert_true(m.length() > 0)
      // 最小复现自己也得是"还不合规但语法没塌"的
      assert_false(@check.check(contract_s(), m).ok)
      assert_true(m.contains("title") || m.contains("summary"))
    }
    None => abort("失败样本应带上最小复现")
  }
}

///|
test "minimize：多行样本能删掉无用字段" {
  let messy = "{\n" +
    "  \"title\": \"月报\",\n" +
    "  \"unused_a\": 1,\n" +
    "  \"unused_b\": [1,2,3],\n" +
    "  \"summary\": \"太短\"\n" +
    "}"
  let s = @contract.Sample::new("m", messy)
  let m = @suite.minimize(contract_s(), s)
  assert_true(m.text.length() < messy.length())
  assert_true(m.text.contains("summary"))
  assert_false(@check.check(contract_s(), m.text).ok)
}

///|
test "minimize：本来就通过的样本原样返回" {
  let s = @contract.Sample::new("ok", good_text())
  let m = @suite.minimize(contract_s(), s)
  assert_eq(m.text, good_text())
}

///|
test "minimize：JSON 语法就坏掉的样本不会被压成空串" {
  let s = @contract.Sample::new("broken", "{\n \"title\": \n")
  let m = @suite.minimize(contract_s(), s)
  assert_eq(m.text, "{\n \"title\": \n")
}

///|
test "minimize：结果仍然可最小化到稳定（再压一次不变）" {
  let messy = "{\n\"title\": \"月报\",\n\"x\": 1,\n\"summary\": \"太短\"\n}"
  let s = @contract.Sample::new("m", messy)
  let once = @suite.minimize(contract_s(), s)
  let twice = @suite.minimize(contract_s(), once)
  assert_eq(twice.text, once.text)
}

///|
/// 反例守卫：漏字段这种错，删掉别的字段会**多报**一条 C003。
/// 判据只比"错误码集合"时这不算变化，收敛会一路删到 `{"x":1}` 这种与问题无关的残骸；
/// 加上重复个数后必须停在原始样本的骨架上。
test "minimize：漏字段时不会把别的字段一起删光" {
  let raw = "{\n" +
    "  \"title\": \"月报\",\n" +
    "  \"views\": 12,\n" +
    "  \"summary\": \"太短\"\n" +
    "}"
  let s = @contract.Sample::new("m", raw)
  let m = @suite.minimize(contract_s(), s)
  // 报的还是"摘要太短"这条，而不是"缺少 title"
  let codes = @check.check(contract_s(), m.text).diags
  assert_eq(codes.length(), 1)
  assert_eq(codes[0].code, "C006")
  assert_true(m.text.contains("summary"))
  assert_true(m.text.contains("title"))
}

///|
test "compact JSON shrinks without rewriting escaped values" {
  let raw = "{\"title\":\"😀\\\"ok\",\"summary\":\"短\",\"extra\":[1,{\"key\":\"value\"}]}"
  let r = @suite.minimize(contract_s(), @contract.Sample::new("id", raw))
  assert_eq(r.text, "{\"title\":\"😀\\\"ok\",\"summary\":\"短\"}")
  assert_eq(r.id, "id")
}

///|
test "nested pointer failure keeps its index and numeric spelling" {
  let c = match
    @contract.compile_contract(
      "version 1\nfield /rows/1/cost number required min 0",
    ) {
    Ok(c) => c
    Err(_) => abort("contract")
  }
  let text = "{\"rows\":[true,{\"other\":false,\"cost\":-1.50e2},null],\"unused\":\"abc\"}"
  let r = @suite.minimize(c, @contract.Sample::new("id", text))
  assert_eq(r.text, "{\"rows\":[true,{\"cost\":-1.50e2}]}")
  assert_eq(@check.check(c, r.text).diags[0].code, "C012")
}

///|
test "shrinking a wrapped failure preserves the wrapper warning" {
  let text = "Result: {\"title\":\"abc\",\"summary\":\"短\",\"extra\":123} done"
  let r = @suite.minimize(contract_s(), @contract.Sample::new("id", text))
  assert_eq(r.text, "Result: {\"title\":\"abc\",\"summary\":\"短\"} done")
  assert_eq(@check.check(contract_s(), r.text).diags.length(), 2)
}

///|
test "line reduction cannot replace a failed array element with a later failure" {
  guard @contract.compile_contract(
      "version 1\nfield /x/0 number required min 0",
    )
    is Ok(c) else {
    abort("contract")
  }
  let raw = "{\"x\":[\n -1,\n -999\n]}"
  let r = @suite.minimize(c, @contract.Sample::new("row", raw))
  assert_eq(r.text, "{\"x\":[\n -1\n]}")
  assert_eq(@check.check(c, r.text).diags[0].code, "C012")
}

///|
test "multiline nested arrays retain original indices, escapes and failing values" {
  guard @contract.compile_contract(
      "version 1\nfield /x/1/0/id string required pattern ^A$",
    )
    is Ok(c) else {
    abort("contract")
  }
  let raw = "{\r\n\"unused\":0,\r\n\"x\":[\r\nfalse,\r\n[\r\n{\"id\":\"\\u0042\", \"noise\":1},\r\n{\"id\":\"C\"}\r\n],\r\n[{\"id\":\"D\"}]\r\n]}"
  let r = @suite.minimize(c, @contract.Sample::new("row", raw))
  assert_eq(
    r.text,
    "{\r\n\"x\":[\r\nfalse,\r\n[\r\n{\"id\":\"\\u0042\"}\r\n]\r\n]}",
  )
  assert_eq(@check.check(c, r.text).diags[0].code, "C007")
}

///|
test "plain prose can shrink to its first invalid character without moving the diagnostic" {
  let c = contract_s()
  for
    (text, expected) in [
      ("这款吹风机风力很大。", "这"),
      ("\n  🙂没有结果", "\n  🙂"),
      ("", ""),
      ("{\n", "{\n"),
      ("说明 {未完", "说明 {未完"),
      ("[1,,2]", "[1,,2]"),
    ] {
    let original = @contract.Sample::new("prose", text)
    let reduced = @suite.minimize(c, original)
    assert_eq(reduced.id, original.id)
    assert_eq(reduced.text, expected)
    assert_eq(@check.check(c, reduced.text).diags, @check.check(c, text).diags)
  }
}
