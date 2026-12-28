///|
test "Pos 和行列映射" {
  let sm = @diag.SourceMap::new("ab\ncd")
  let p0 = sm.pos_at(0)
  assert_eq(p0.line, 1)
  assert_eq(p0.column, 1)
  let p3 = sm.pos_at(3)
  assert_eq(p3.line, 2)
  assert_eq(p3.column, 1)
  // 越界夹到最后一个字符之后
  let p5 = sm.pos_at(5)
  assert_eq(p5.line, 2)
  assert_eq(p5.column, 3)
}

///|
test "中文按字符计列号" {
  let sm = @diag.SourceMap::new("字段 类型")
  // 第 3 个字符是空格，列号按字符算 = 3
  assert_eq(sm.pos_at(2).column, 3)
}

///|
test "渲染格式：带位置" {
  let d = @diag.Diag::error_at(
    "C003",
    "缺少必需字段 \"title\"",
    @diag.Pos::new(0, 3, 5),
  )
  assert_eq(d.render(), "error[C003] 3:5 缺少必需字段 \"title\"")
}

///|
test "渲染格式：不带位置" {
  let d = @diag.Diag::warning("C002", "被围栏包裹")
  assert_eq(d.render(), "warning[C002] 被围栏包裹")
}

///|
test "错误计数" {
  let ds = [
    @diag.Diag::error("C001", "a"),
    @diag.Diag::warning("C002", "b"),
    @diag.Diag::error("C003", "c"),
  ]
  assert_eq(@diag.count_of(ds, @diag.Severity::Error), 2)
  assert_eq(@diag.count_of(ds, @diag.Severity::Warning), 1)
  assert_true(@diag.has_error(ds))
  assert_false(@diag.has_error([@diag.Diag::warning("C002", "b")]))
}

///|
test "render_all 逐行拼接" {
  let ds = [@diag.Diag::error("C001", "a"), @diag.Diag::warning("C002", "b")]
  assert_eq(@diag.render_all(ds), "error[C001] a\nwarning[C002] b")
}

///|
test "source map keeps an exact EOF for LF, CRLF and Unicode" {
  for text in ["", "中文", "🙂\n", "\n\n", "{\r\n"] {
    let sm = @diag.SourceMap::new(text)
    assert_eq(sm.len(), text.char_length())
    let end = sm.pos_at(sm.len())
    assert_eq(end.offset, sm.len())
    assert_eq(
      end.line,
      if text == "\n\n" {
        3
      } else if text.has_suffix("\n") {
        2
      } else {
        1
      },
    )
    assert_eq(end.column, if text == "中文" { 3 } else { 1 })
    assert_eq(sm.pos_at(999).offset, end.offset)
    assert_eq(sm.pos_at(-1).column, 1)
  }
}
