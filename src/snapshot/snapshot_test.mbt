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
