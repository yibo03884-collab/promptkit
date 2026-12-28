// src/contract/parse_test.mbt —— 解析器正反用例。每条错误码至少一个反例。

///|
fn ok_contract(source : String) -> @contract.Contract {
  match @contract.compile_contract(source) {
    Ok(c) => c
    Err(ds) =>
      abort("契约应解析成功，实际报错：" + @diag.render_all(ds))
  }
}

///|
fn err_codes(source : String) -> Array[String] {
  match @contract.compile_contract(source) {
    Ok(_) => abort("契约应解析失败，实际成功了")
    Err(ds) => {
      let codes : Array[String] = []
      for d in ds {
        codes.push(d.code)
      }
      codes
    }
  }
}

///|
test "正例：DESIGN §4 的示例契约" {
  let src = "# 注释行\n" +
    "version 1\n" +
    "field title    string required\n" +
    "field views    number required min 0\n" +
    "field tags     array  optional\n" +
    "field kind     string required enum news,blog,docs\n" +
    "field summary  string required minlen 50 maxlen 300\n" +
    "banned 竞品A\n" +
    "banned 竞品B\n" +
    "pattern ^[\\u4e00-\\u9fa5].*\n" +
    "snapshot \"示例快照内容\"\n"
  let c = ok_contract(src)
  assert_eq(c.version, "1")
  // 5 个真实字段 + 1 个 "*" 全局约束伪字段
  assert_eq(c.fields.length(), 6)
  assert_eq(c.fields[0].name, "title")
  assert_true(c.fields[0].required)
  assert_eq(c.fields[0].ty, @contract.FieldType::TString)
  assert_eq(c.fields[1].minlen, None)
  assert_eq(c.fields[3].enumvals, Some(["news", "blog", "docs"]))
  assert_eq(c.fields[4].minlen, Some(50))
  assert_eq(c.fields[4].maxlen, Some(300))
  assert_eq(c.fields[5].name, @contract.wildcard_name())
  assert_eq(c.fields[5].banned, Some(["竞品A", "竞品B"]))
  assert_eq(c.fields[5].pattern, Some("^[\\u4e00-\\u9fa5].*"))
  assert_eq(c.snapshot, Some("示例快照内容"))
}

///|
test "正例：没有顶层 banned/pattern 时不产生伪字段" {
  let c = ok_contract("version 1\nfield t string required\n")
  assert_eq(c.fields.length(), 1)
}

///|
test "正例：optional + default" {
  let c = ok_contract("version 1\nfield t string optional default \"无\"\n")
  assert_false(c.fields[0].required)
  assert_eq(c.fields[0].default, Some("无"))
}

///|
test "反例 P001 未知指令" {
  let codes = err_codes("version 1\nfield t string required\nstrange x\n")
  assert_true(codes.contains("P001"))
}

///|
test "反例 P002 缺 version" {
  let codes = err_codes("field t string required\n")
  assert_true(codes.contains("P002"))
}

///|
test "反例 P002b version 重复" {
  let codes = err_codes("version 1\nversion 1\nfield t string required\n")
  assert_true(codes.contains("P002"))
}

///|
test "反例 P003 field 缺类型" {
  let codes = err_codes("version 1\nfield t\n")
  assert_true(codes.contains("P003"))
}

///|
test "反例 P004 未知类型，且位置指到类型那个词" {
  match @contract.compile_contract("version 1\nfield title strng required\n") {
    Ok(_) => abort("应报 P004")
    Err(ds) => {
      let mut found = false
      for d in ds {
        if d.code == "P004" {
          found = true
          match d.pos {
            Some(p) => {
              assert_eq(p.line, 2)
              assert_eq(p.column, 13)
            }
            None => abort("P004 必须带位置")
          }
        }
      }
      assert_true(found)
    }
  }
}

///|
test "反例 P005 缺 required/optional" {
  let codes = err_codes("version 1\nfield t string\n")
  assert_true(codes.contains("P005"))
}

///|
test "反例 P006 未知修饰符" {
  let codes = err_codes("version 1\nfield t string required minn 3\n")
  assert_true(codes.contains("P006"))
}

///|
test "反例 P007 数值非整数" {
  let codes = err_codes("version 1\nfield t string required maxlen abc\n")
  assert_true(codes.contains("P007"))
}

///|
test "反例 P008 minlen 大于 maxlen" {
  let codes = err_codes(
    "version 1\nfield t string required minlen 10 maxlen 3\n",
  )
  assert_true(codes.contains("P008"))
}

///|
test "反例 P009 字段重名" {
  let codes = err_codes(
    "version 1\nfield t string required\nfield t number optional\n",
  )
  assert_true(codes.contains("P009"))
}

///|
test "反例 P010 空契约" {
  let codes = err_codes("# 只有注释\n")
  assert_true(codes.contains("P010"))
  assert_true(codes.contains("P002"))
}

///|
test "反例 P011 版本不对" {
  let codes = err_codes("version 2\nfield t string required\n")
  assert_true(codes.contains("P011"))
}

///|
test "反例 P012 enum 空" {
  let codes = err_codes("version 1\nfield t string required enum\n")
  assert_true(codes.contains("P012"))
}

///|
test "反例 P013 pattern 空" {
  let codes = err_codes("version 1\nfield t string required pattern\n")
  assert_true(codes.contains("P013"))
}

///|
test "反例 P014 banned 空" {
  let codes = err_codes("version 1\nfield t string required\nbanned\n")
  assert_true(codes.contains("P014"))
}

///|
test "反例 P017 semantic 缺名字" {
  let codes = err_codes("version 1\nfield t string required\nsemantic\n")
  assert_true(codes.contains("P017"))
}

///|
test "正例 semantic 只登记，状态恒 Skipped" {
  let c = ok_contract(
    "version 1\nfield t string required\nsemantic topic 新闻\n",
  )
  assert_eq(c.semantic.length(), 1)
  assert_eq(c.semantic[0].name, "topic")
  assert_eq(c.semantic[0].args, ["新闻"])
  assert_eq(c.semantic[0].status, @contract.SemanticStatus::Skipped)
}

///|
test "错误一次性全部返回，不是遇到第一个就停" {
  let codes = err_codes(
    "version 1\nfield a string\nfield b strng required\nstrange x\n",
  )
  assert_true(codes.contains("P005"))
  assert_true(codes.contains("P004"))
  assert_true(codes.contains("P001"))
}

///|
test "P001 不会把一整行超长内容原样回显" {
  let huge = "{" + "\"k\":\"" + repeat_str("ä", 5000) + "\"}"
  match @contract.compile_contract(huge) {
    Ok(_) => abort("应报 P001")
    Err(ds) => {
      assert_eq(ds[0].code, "P001")
      assert_true(ds[0].msg.char_length() < 120)
      assert_true(ds[0].msg.contains("已截断"))
    }
  }
}

///|
test "P004 的未知类型也裁剪" {
  let src = "version 1\nfield a " + repeat_str("x", 300) + " required\n"
  match @contract.compile_contract(src) {
    Ok(_) => abort("应报 P004")
    Err(ds) => {
      assert_eq(ds[0].code, "P004")
      assert_true(ds[0].msg.char_length() < 120)
    }
  }
}

///|
fn repeat_str(s : String, n : Int32) -> String {
  let buf = StringBuilder()
  let mut i = 0
  while i < n {
    buf.write_string(s)
    i = i + 1
  }
  buf.to_string()
}

///|
test "reject conflicting modifiers and equivalent pointer aliases" {
  for
    clause in [
      "x number required optional", "x string optional enum a enum b", "x string required minlen 4 minlen 1",
      "x string optional default a default b", "x number required\nfield /x number optional",
      "a/b string optional\nfield /a~1b string optional",
    ] {
    assert_true(
      @contract.compile_contract("version 1\nfield " + clause) is Err(_),
    )
  }
  assert_true(
    @contract.compile_contract("version 1 extra\nfield x number optional")
    is Err(_),
  )
}

///|
test "field paths validate escapes before decoding adjacent tokens" {
  for path in ["/~~01", "/a/~~0~01", "/~0~~01", "/~/1", "/x~", "/~2"] {
    guard @contract.compile_contract(
        "version 1\nfield " + path + " number optional",
      )
      is Err(ds) else {
      abort("accepted invalid path " + path)
    }
    assert_eq(ds[0].code, "P006")
    guard ds[0].pos is Some(p) else { abort("missing field position") }
    assert_eq(p.line, 2)
    assert_eq(p.column, 7)
  }
  for name in ["~~01", "/~0~01", "/~01", "/~1~0", "/a//b", "/猫~0~1"] {
    assert_true(
      @contract.compile_contract(
        "version 1\nfield " + name + " number required",
      )
      is Ok(_),
    )
  }
}

///|
test "snapshot cannot silently override a previous baseline" {
  for value in ["{}", "{\"x\":1}"] {
    let rule = "version 1\nfield x number optional\nsnapshot {}\n  snapshot " +
      value
    guard @contract.compile_contract(rule) is Err(ds) else {
      abort("second snapshot accepted")
    }
    assert_eq(ds[0].code, "P016")
    guard ds[0].pos is Some(p) else { abort("missing declaration location") }
    assert_eq(p.line, 4)
    assert_eq(p.column, 3)
  }
}

///|
test "snapshot retains JSON string escapes in a pasted object" {
  for
    text in [
      "{\"x\":\"first\\nsecond\"}", "{\"x\":\"C:\\\\temp\\\\file\"}", "{\"x\":\"🙂\\\"猫\\\"\"}",
      "{\"x\":\"A\\\\nB\"}", "{\"x\":[{\"a\\\"b\":\"\\\\\\\"\\t\\r\"}],\"y\":1.20}",
    ] {
    guard @contract.compile_contract(
        "version 1\nfield x any required\nsnapshot " + text,
      )
      is Ok(c) else {
      abort("fixture")
    }
    assert_eq(c.snapshot, Some(text))
  }
}

///|
test "snapshot preserves inner escapes while allowing structural newlines" {
  let src = "version 1\nfield x string required\nsnapshot {\\n  \"x\":\"a\\nb\"\\n}"
  guard @contract.compile_contract(src) is Ok(c) else { abort("fixture") }
  assert_eq(c.snapshot, Some("{\n  \"x\":\"a\\nb\"\n}"))
}

///|
test "snapshot still decodes explicitly quoted and legacy escaped objects" {
  let rule = "version 1\nfield x string required\nsnapshot "
  let body = "{\\\"x\\\":\\\"a\\\\nb\\\"}"
  for value in [body, "\"" + body + "\""] {
    guard @contract.compile_contract(rule + value) is Ok(c) else {
      abort("fixture")
    }
    assert_eq(c.snapshot, Some("{\"x\":\"a\\nb\"}"))
  }
}

///|
test "allow one UTF-8 BOM before a contract, never within its directives" {
  let bom = "\u{feff}"
  let rule = "version 1\r\nfield x string required\r\nsnapshot {\"x\":\"a" +
    bom +
    "b\"}"
  guard @contract.compile_contract(bom + rule) is Ok(c) else {
    abort("BOM-prefixed rule rejected")
  }
  assert_eq(c.snapshot, Some("{\"x\":\"a" + bom + "b\"}"))
  assert_true(@contract.compile_contract(bom + bom + rule) is Err(_))
  assert_true(
    @contract.compile_contract("version 1\n" + bom + "field x string required")
    is Err(_),
  )
  guard @contract.compile_contract(bom + "bad\n" + rule) is Err(ds) else {
    abort("invalid directive accepted")
  }
  guard ds[0].pos is Some(pos) else { abort("no position") }
  assert_eq(pos.column, 1)
}

///|
test "do not silently discard field constraints on an incompatible type" {
  for ty in ["number", "bool", "object", "array", "null"] {
    for attr in ["enum 1,2", "minlen 1", "maxlen 2", "banned x", "pattern ^x$"] {
      assert_true(
        err_codes("version 1\nfield x " + ty + " required " + attr).contains(
          "P006",
        ),
      )
    }
  }
  ignore(
    ok_contract(
      "version 1\nfield x string required enum a,b minlen 1 maxlen 2 banned c pattern ^[a-b]$",
    ),
  )
  ignore(ok_contract("version 1\nfield y any optional banned z"))
}

///|
test "null defaults cannot claim to insert another value" {
  assert_true(
    err_codes("version 1\nfield n null required default 7").contains("P018"),
  )
  ignore(ok_contract("version 1\nfield n null required default null"))
}

///|
test "unclosed default values cannot become invented repairs" {
  let prefix = "version 1\nfield x string required default "
  for value in ["\"oops", "oops\"", "\"a\"b\"", "\"", "\"oops\\\""] {
    assert_true(err_codes(prefix + value).contains("P018"))
  }
  ignore(ok_contract(prefix + "\"\""))
  ignore(ok_contract(prefix + "\"a\\\"b\""))
}
