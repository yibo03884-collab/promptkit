// src/check/check_test.mbt —— 规则 R1–R7 的正反用例。

///|
fn contract_news() -> @contract.Contract {
  let src = "version 1\n" +
    "field title string required\n" +
    "field views number required min 0\n" +
    "field tags array optional\n" +
    "field kind string required enum news,blog,docs\n" +
    "field summary string required minlen 50 maxlen 300\n"
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
fn summary_of(len : Int32) -> String {
  let buf = StringBuilder()
  let mut i = 0
  while i < len {
    buf.write_char('字')
    i = i + 1
  }
  buf.to_string()
}

///|
fn good_output() -> String {
  "{\"title\":\"月报\",\"views\":12,\"tags\":[\"内部\"],\"kind\":\"news\",\"summary\":\"" +
  summary_of(60) +
  "\"}"
}

///|
fn codes_of(report : @check.Report) -> Array[String] {
  let out : Array[String] = []
  for d in report.diags {
    out.push(d.code)
  }
  out
}

///|
test "R1 正例：纯 JSON 对象，8 条规则全过" {
  let r = @check.check(contract_news(), good_output())
  assert_true(r.ok)
  assert_eq(r.passed, 8)
  assert_eq(r.failed, 0)
  assert_eq(r.diags.length(), 0)
}

///|
test "R1 反例：JSON 没闭合" {
  let r = @check.check(contract_news(), "{\"title\":\"月报\"")
  assert_false(r.ok)
  assert_eq(r.failed, 1)
  assert_eq(r.passed, 0)
  assert_true(codes_of(r).contains("C001"))
}

///|
test "R1 反例：空输出" {
  let r = @check.check(contract_news(), "   ")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C001"))
}

///|
test "R1 说明文字在 JSON 之后：同样只记 C002 警告" {
  let r = @check.check(contract_news(), good_output() + " 下面是解释")
  assert_true(r.ok)
  assert_true(codes_of(r).contains("C002"))
}

///|
test "R1 识别 ```json 围栏：不算错误，但 R1 记失败" {
  let out = "好的：\n```json\n" + good_output() + "\n```\n"
  let r = @check.check(contract_news(), out)
  assert_true(r.ok)
  assert_eq(r.failed, 1)
  assert_eq(r.passed, 7)
  assert_true(codes_of(r).contains("C002"))
}

///|
test "R1 识别说明文字里夹的 JSON" {
  let out = "这是我的回答：" + good_output() + " 以上。"
  let r = @check.check(contract_news(), out)
  assert_true(r.ok)
  assert_true(codes_of(r).contains("C002"))
}

///|
test "R1 反例：顶层不是对象" {
  let r = @check.check(contract_news(), "[1,2,3]")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C010"))
}

///|
test "R2 反例：缺必需字段" {
  let r = @check.check(
    contract_news(),
    "{\"views\":1,\"kind\":\"news\",\"summary\":\"" + summary_of(60) + "\"}",
  )
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C003"))
  assert_eq(r.failed, 1)
}

///|
test "R2 正例：optional 字段缺失不报错" {
  let out = "{\"title\":\"t\",\"views\":1,\"kind\":\"news\",\"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_true(r.ok)
  assert_eq(r.failed, 0)
}

///|
test "R3 反例：number 位置给了字符串" {
  let out = "{\"title\":\"t\",\"views\":\"12\",\"kind\":\"news\",\"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C004"))
}

///|
test "R3 反例：array 位置给了对象" {
  let out = "{\"title\":\"t\",\"views\":1,\"tags\":{},\"kind\":\"news\",\"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C004"))
}

///|
test "R3 定位到出错值的行列" {
  let out = "{\"title\":\"t\",\n \"views\":\"12\",\n \"kind\":\"news\",\n \"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  let mut line = 0
  let mut column = 0
  for d in r.diags {
    if d.code == "C004" {
      match d.pos {
        Some(p) => {
          line = p.line
          column = p.column
        }
        None => ()
      }
    }
  }
  assert_eq(line, 2)
  // 第 2 行 = ` "views":"12",`：值的引号在第 10 列
  assert_eq(column, 10)
}

///|
test "R4 反例：取值不在白名单" {
  let out = "{\"title\":\"t\",\"views\":1,\"kind\":\"video\",\"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C005"))
}

///|
test "R4 正例：白名单内的取值" {
  let out = "{\"title\":\"t\",\"views\":1,\"kind\":\"docs\",\"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_true(r.ok)
}

///|
test "R5 反例：太短" {
  let out = "{\"title\":\"t\",\"views\":1,\"kind\":\"news\",\"summary\":\"太短\"}"
  let r = @check.check(contract_news(), out)
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C006"))
}

///|
test "R5 反例：太长" {
  let out = "{\"title\":\"t\",\"views\":1,\"kind\":\"news\",\"summary\":\"" +
    summary_of(301) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C006"))
}

///|
test "R5 长度按字符数算，不是字节数" {
  // 60 个汉字 = 180 字节；按 minlen 50 / maxlen 300 是合规的
  let out = "{\"title\":\"t\",\"views\":1,\"kind\":\"news\",\"summary\":\"" +
    summary_of(60) +
    "\"}"
  let r = @check.check(contract_news(), out)
  assert_true(r.ok)
}

///|
test "多个规则同时失败时全部报出来" {
  let out = "{\"views\":\"12\",\"kind\":\"video\"}"
  let r = @check.check(contract_news(), out)
  assert_false(r.ok)
  let codes = codes_of(r)
  assert_true(codes.contains("C003")) // title / summary 缺失
  assert_true(codes.contains("C004")) // views 类型
  assert_true(codes.contains("C005")) // kind 枚举
  assert_true(r.failed >= 3)
}

///|
test "find_member 取第一个同名键" {
  let parsed = @check.parse_json_document("{\"a\":1,\"a\":2}")
  match parsed {
    Ok(doc) =>
      match doc.node.value {
        VObj(ms) => {
          assert_eq(ms.length(), 2)
          match @check.find_member(ms, "a") {
            Some(m) =>
              match m.value.value {
                VNum(_, raw) => assert_eq(raw, "1")
                _ => abort("应是数字")
              }
            None => abort("应找到键 a")
          }
        }
        _ => abort("应是对象")
      }
    Err(_) => abort("应解析成功")
  }
}

///|
fn contract_strict() -> @contract.Contract {
  let src = "version 1\n" +
    "field title string required pattern ^[一-龥]\n" +
    "field kind string required enum news,blog,docs\n" +
    "field summary string optional banned 内部资料,草稿\n" +
    "field views number optional\n" +
    "banned 竞品A\n"
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
fn strict_output(title : String, summary : String) -> String {
  "{\"title\":\"" +
  title +
  "\",\"kind\":\"news\",\"summary\":\"" +
  summary +
  "\"}"
}

///|
test "R6 正例：匹配正则" {
  let r = @check.check(
    contract_strict(),
    strict_output("月报", "内部数据"),
  )
  assert_true(r.ok)
  assert_eq(r.failed, 0)
}

///|
test "R6 反例：正则不匹配" {
  let r = @check.check(
    contract_strict(),
    strict_output("2024月报", "内部数据"),
  )
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C007"))
  assert_eq(r.failed, 1)
}

///|
test "R6 反例：契约里的正则本身写坏了 → C011，算契约的问题" {
  let src = "version 1\nfield title string required pattern ^(abc\n"
  let c = match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) =>
      abort(
        "契约语法本身是合法的，应能编译：" +
        @diag.render_all(ds),
      )
  }
  let r = @check.check(c, "{\"title\":\"abc\"}")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C011"))
}

///|
test "R6 正例：非字符串字段不受 pattern 影响" {
  guard @contract.compile_contract(
      "version 1\nfield views any required pattern ^[a-z]+$",
    )
    is Ok(c) else {
    abort("合法契约解析失败")
  }
  assert_true(@check.check(c, "{\"views\":12}").ok)
  assert_true(@check.check(c, "{\"views\":\"abc\"}").ok)
  assert_true(codes_of(@check.check(c, "{\"views\":\"12\"}")).contains("C007"))
}

///|
test "R7 反例：字段级禁用词" {
  let r = @check.check(
    contract_strict(),
    strict_output("月报", "这是内部资料"),
  )
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C008"))
}

///|
test "R7 反例：顶层禁用词对所有字符串字段生效" {
  let r = @check.check(
    contract_strict(),
    strict_output("月报提到竞品A", "内部数据"),
  )
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C008"))
}

///|
test "R7 反例：多个禁用词一次全报" {
  let r = @check.check(
    contract_strict(),
    strict_output("月报", "内部资料 与 草稿 都在"),
  )
  let mut hits = 0
  for d in r.diags {
    if d.code == "C008" {
      hits = hits + 1
    }
  }
  assert_eq(hits, 2)
}

///|
test "R7 正例：不含禁用词" {
  let r = @check.check(
    contract_strict(),
    strict_output("月报", "公开数据"),
  )
  assert_true(r.ok)
}

///|
fn contract_snap() -> @contract.Contract {
  let src = "version 1\nfield a number required\nsnapshot {\"a\":1}\n"
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
test "R8 正例：输出与快照一字不差" {
  let r = @check.check(contract_snap(), "{\"a\":1}")
  assert_true(r.ok)
  assert_eq(r.failed, 0)
  assert_eq(r.passed, 8)
}

///|
test "R8 正例：只多出末尾换行不算差异" {
  let r = @check.check(contract_snap(), "{\"a\":1}\n\n")
  assert_true(r.ok)
}

///|
test "R8 反例：差一个数字也要报" {
  let r = @check.check(contract_snap(), "{\"a\":2}")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C009"))
  let mut line = 0
  for d in r.diags {
    if d.code == "C009" {
      match d.pos {
        Some(p) => line = p.line
        None => ()
      }
    }
  }
  assert_eq(line, 1)
}

///|
test "R8 反例：多行文本第 2 行不同" {
  // 快照里用 \n 写多行（契约是行式语法，一条 snapshot 只能占一行）
  let src = "version 1\nfield a number required\nsnapshot \"{\\n \\\"a\\\":1\\n}\"\n"
  let c = match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
  let r = @check.check(c, "{\n \"a\":2\n}")
  assert_true(codes_of(r).contains("C009"))
  let mut line = 0
  for d in r.diags {
    if d.code == "C009" {
      match d.pos {
        Some(p) => line = p.line
        None => ()
      }
    }
  }
  assert_eq(line, 2)
}

///|
test "snapshot pinpoints the different digit after a long Unicode prefix" {
  let prefix = "{\"订单\":\"🙂20261222-01234567890123456789\",\"金额\":89.9"
  let rule = "version 1\nfield 金额 number required\nsnapshot " +
    prefix +
    "0}"
  guard @contract.compile_contract(rule) is Ok(c) else {
    abort("invalid fixture")
  }
  let r = @check.check(c, prefix + "9}")
  let d = r.diags[0]
  assert_eq(d.code, "C009")
  guard d.pos is Some(p) else { abort("no location") }
  assert_eq(p.column, prefix.char_length() + 1)
  assert_eq(p.offset, prefix.char_length())
  assert_true(d.msg.contains("「0」"))
  assert_true(d.msg.contains("「9」"))
  assert_false(d.msg.contains("20261222"))
}

///|
test "snapshot column is local to the line but offset uses original CRLF" {
  let rule = "version 1\nfield a number required\nsnapshot {\\n \"a\":1\\n}"
  guard @contract.compile_contract(rule) is Ok(c) else {
    abort("invalid fixture")
  }
  let r = @check.check(c, "{\r\n \"a\":2\r\n}\r\n")
  guard r.diags[0].pos is Some(p) else { abort("no location") }
  assert_eq(p.line, 2)
  assert_eq(p.column, 6)
  assert_eq(p.offset, 8)
}

///|
test "snapshot distinguishes a literal backslash n from an encoded line break" {
  let literal = "{\"x\":\"a\\\\nb\"}"
  let newline = "{\"x\":\"a\\nb\"}"
  for (expected, other) in [(literal, newline), (newline, literal)] {
    let src = "version 1\nfield x string required\nsnapshot " + expected
    guard @contract.compile_contract(src) is Ok(c) else { abort("fixture") }
    let changed = @check.check(c, other)
    assert_false(changed.ok)
    assert_eq(changed.diags[0].code, "C009")
    assert_true(@check.check(c, expected).ok)
  }
}

///|
test "snapshot identifies an invisible BOM inside the model reply" {
  let rule = "version 1\nfield x string required\nsnapshot {\"x\":\"ab\"}"
  guard @contract.compile_contract(rule) is Ok(c) else { abort("fixture") }
  let report = @check.check(c, "{\"x\":\"a\u{feff}b\"}")
  assert_false(report.ok)
  assert_eq(report.diags[0].code, "C009")
  assert_true(report.diags[0].msg.contains("U+FEFF"))
}

///|
test "checked compiler positions each bad pattern in contract text" {
  let rule = "\u{feff}version 1\r\n  field 评🙂 string optional pattern   [\r\n\tpattern  \\b"
  guard @check.compile_checked(rule) is Err(ds) else {
    abort("bad patterns accepted")
  }
  assert_eq(ds.length(), 2)
  for i, d in ds {
    assert_eq(d.code, "C011")
    guard d.pos is Some(pos) else { abort("missing source position") }
    assert_eq(pos.line, i + 2)
    assert_eq(
      pos.column,
      if i == 0 {
        "  field 评🙂 string optional pattern   ".char_length() + 1
      } else {
        11
      },
    )
  }
}
