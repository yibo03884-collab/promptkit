// src/check/check_test.mbt —— 规则 R1–R5 的正反用例。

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
test "R1 正例：纯 JSON 对象，5 条规则全过" {
  let r = @check.check(contract_news(), good_output())
  assert_true(r.ok)
  assert_eq(r.passed, 5)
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
  assert_eq(r.passed, 4)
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
