// src/check/boundary_test.mbt —— 边界样本：真实模型输出里翻过车的那些形状。

///|
fn boundary_contract() -> @contract.Contract {
  let src = "version 1\nfield title string required\nfield tags array optional\n"
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
test "边界：开头带 BOM" {
  let r = @check.check(boundary_contract(), "\u{feff}{\"title\":\"月报\"}")
  assert_true(r.ok)
}

///|
test "边界：CRLF 换行" {
  let r = @check.check(boundary_contract(), "{\r\n  \"title\": \"月报\"\r\n}")
  assert_true(r.ok)
}

///|
test "边界：字符串里有转义引号与反斜杠" {
  let r = @check.check(
    boundary_contract(),
    "{\"title\":\"他说\\\"好\\\"，路径 C:\\\\tmp\"}",
  )
  assert_true(r.ok)
}

///|
test "边界：emoji 与中文混排（代理对）" {
  let r = @check.check(
    boundary_contract(),
    "{\"title\":\"月报 🚀 完成\"}",
  )
  assert_true(r.ok)
}

///|
test "边界：嵌套数组与深层对象" {
  let src = "{\"title\":\"月报\",\"tags\":[1,[2,[3]],{\"a\":{\"b\":[true,null]}}]}"
  let r = @check.check(boundary_contract(), src)
  assert_true(r.ok)
}

///|
test "边界：值里有 ``` 但整体没被围栏包住" {
  let r = @check.check(
    boundary_contract(),
    "{\"title\":\"代码示例 ```js\\nlet a = 1\\n```\"}",
  )
  assert_true(r.ok)
}

///|
test "边界：围栏语言标注写成 markdown / 大写 JSON" {
  let r1 = @check.check(
    boundary_contract(),
    "```markdown\n{\"title\":\"月报\"}\n```",
  )
  assert_true(r1.ok)
  let r2 = @check.check(
    boundary_contract(),
    "```JSON\n{\"title\":\"月报\"}\n```",
  )
  assert_true(r2.ok)
}

///|
test "边界：超长数组（1000 项）不炸栈" {
  let buf = StringBuilder()
  buf.write_string("{\"title\":\"月报\",\"tags\":[")
  let mut i = 0
  while i < 1000 {
    if i > 0 {
      buf.write_string(",")
    }
    buf.write_string(i.to_string())
    i = i + 1
  }
  buf.write_string("]}")
  let r = @check.check(boundary_contract(), buf.to_string())
  assert_true(r.ok)
}

///|
test "边界：空对象对必需字段报 C003，不是崩" {
  let r = @check.check(boundary_contract(), "{}")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C003"))
}

///|
test "边界：未闭合的字符串报 C001 并给位置" {
  let r = @check.check(boundary_contract(), "{\"title\":\"月报}")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C001"))
  let mut has_pos = false
  for d in r.diags {
    if d.code == "C001" {
      match d.pos {
        Some(_) => has_pos = true
        None => ()
      }
    }
  }
  assert_true(has_pos)
}

///|
test "边界：纯数字/纯字符串输出给 C010 而不是崩" {
  let r = @check.check(boundary_contract(), "42")
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C010"))
}

///|
test "边界：一万层嵌套数组报 C001，而不是爆栈" {
  let buf = StringBuilder()
  buf.write_string("{\"title\":\"月报\",\"tags\":")
  let mut i = 0
  while i < 10000 {
    buf.write_char('[')
    i = i + 1
  }
  buf.write_char('1')
  let mut j = 0
  while j < 10000 {
    buf.write_char(']')
    j = j + 1
  }
  buf.write_char('}')
  let r = @check.check(boundary_contract(), buf.to_string())
  assert_false(r.ok)
  assert_true(codes_of(r).contains("C001"))
  let mut said_depth = false
  for d in r.diags {
    if d.msg.contains("嵌套层数") {
      said_depth = true
    }
  }
  assert_true(said_depth)
}

///|
test "边界：一百层嵌套仍然正常解析" {
  let buf = StringBuilder()
  buf.write_string("{\"title\":\"月报\",\"tags\":")
  let mut i = 0
  while i < 100 {
    buf.write_char('[')
    i = i + 1
  }
  buf.write_char('1')
  let mut j = 0
  while j < 100 {
    buf.write_char(']')
    j = j + 1
  }
  buf.write_char('}')
  let r = @check.check(boundary_contract(), buf.to_string())
  assert_true(r.ok)
}
