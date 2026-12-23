// src/snapshot/snapshot_test.mbt —— R8 快照对比的正反用例。

///|
test "完全一致：只有 Equal，没有 FirstDiff" {
  let d = @snapshot.diff_snapshot("{\"a\":1}", "{\"a\":1}")
  assert_eq(d.length(), 1)
  assert_true(d[0].kind == @snapshot.DiffKind::Equal)
}

///|
test "行尾归一：CRLF 与 LF 视为相同，末尾换行不影响" {
  assert_true(@snapshot.snapshot_equal("a\nb\n", "a\r\nb\r\n\r\n"))
  assert_true(@snapshot.snapshot_equal("a", "a\n"))
}

///|
test "单行文本不同：FirstDiff 带上新旧行" {
  let d = @snapshot.diff_snapshot("{\"a\":1}", "{\"a\":2}")
  let mut hit = false
  for e in d {
    if e.kind == @snapshot.DiffKind::FirstDiff {
      hit = true
      assert_eq(e.old, "{\"a\":1}")
      assert_eq(e.new, "{\"a\":2}")
      assert_eq(e.pos.line, 1)
      assert_eq(e.pos.column, 1)
    }
  }
  assert_true(hit)
}

///|
test "多行：报第一处不同，位置是行号" {
  let old = "第一行\n第二行\n第三行"
  let nw = "第一行\n改过的第二行\n第三行"
  let d = @snapshot.diff_snapshot(old, nw)
  assert_eq(d.length(), 2)
  assert_eq(d[0].kind, @snapshot.DiffKind::Equal)
  assert_eq(d[1].kind, @snapshot.DiffKind::FirstDiff)
  assert_eq(d[1].pos.line, 2)
  assert_eq(d[1].old, "第二行")
  assert_eq(d[1].new, "改过的第二行")
}

///|
test "新文本更短：缺失的行按空串比对" {
  let d = @snapshot.diff_snapshot("a\nb\nc", "a\nb")
  assert_eq(d.length(), 3)
  assert_eq(d[0].kind, @snapshot.DiffKind::Equal)
  assert_eq(d[1].kind, @snapshot.DiffKind::Equal)
  assert_eq(d[2].kind, @snapshot.DiffKind::FirstDiff)
  assert_eq(d[2].new, "")
}

///|
test "空快照 vs 空输出：相等" {
  assert_true(@snapshot.snapshot_equal("", ""))
  assert_true(@snapshot.snapshot_equal("", "\n\n"))
}

///|
test "snapshot first mismatch handles mixed endings, gaps and text boundaries" {
  for
    (a, b, offset, line, column, x, y) in [
      ("🙂a\n\nb", "🙂a\r\n\r\nc", 6, 3, 1, Some('b'), Some('c')),
      ("a\nb", "a\r\n", 1, 1, 2, Some('\n'), None),
      ("a", "a\r\nb", 1, 1, 2, None, Some('\n')),
      ("a\r", "a", 1, 1, 2, Some('\r'), None),
      ("", "猫", 0, 1, 1, None, Some('猫')),
      ("a b", "a\tb", 1, 1, 2, Some(' '), Some('\t')),
    ] {
    guard @snapshot.first_mismatch(a, b) is Some((p, old, new)) else {
      abort("missing difference")
    }
    assert_eq(p.offset, offset)
    assert_eq(p.line, line)
    assert_eq(p.column, column)
    assert_eq(old, x)
    assert_eq(new, y)
  }
}

///|
test "snapshot skips many trailing line endings but keeps interior blank lines" {
  let buf = StringBuilder()
  buf.write_string("猫\r\n🙂")
  for i = 0; i < 20000; i = i + 1 {
    buf.write_string("\r\n\n")
  }
  let text = buf.to_string()
  assert_true(@snapshot.first_mismatch("猫\n🙂", text) is None)
  assert_true(@snapshot.snapshot_equal("猫\n🙂", text))
  assert_eq(@snapshot.diff_snapshot("猫\n🙂", text).length(), 2)
  assert_false(@snapshot.snapshot_equal("猫\n\n🙂", text))
}
