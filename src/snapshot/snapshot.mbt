// src/snapshot —— 逐字快照对比（DESIGN R8）。
//
// 语义定死在这两条，避免"到底算不算一样"的扯皮：
//   1. 唯一的归一化是行尾：`\r\n` 当 `\n`，末尾连续的换行不计。
//   2. 报告"第一处不同"，不是完整 diff —— DiffKind 只有 FirstDiff / Equal 两种，
//      设计上就是让人一眼看到哪里开始崩的，不是给人看全量差异。

///|
#derive(Debug, Eq)
pub(all) enum DiffKind {
  FirstDiff
  Equal
}

///|
#derive(Debug, Eq)
pub(all) struct DiffEntry {
  kind : DiffKind
  pos : @diag.Pos
  old : String
  new : String
}

///|
/// Skip trailing LF and CRLF in one pass. A lone CR is significant.
fn content_end(cs : Array[Char]) -> Int32 {
  let mut end = cs.length()
  while end > 0 && cs[end - 1] == '\n' {
    end -= 1
    if end > 0 && cs[end - 1] == '\r' {
      end -= 1
    }
  }
  end
}

///|
fn at_crlf(cs : Array[Char], i : Int32, end : Int32) -> Bool {
  i + 1 < end && cs[i] == '\r' && cs[i + 1] == '\n'
}

///|
fn normalize_snapshot_text(s : String) -> String {
  let cs = s.to_array()
  let end = content_end(cs)
  let buf = StringBuilder()
  for i = 0; i < end; i = i + 1 {
    if !at_crlf(cs, i, end) {
      buf.write_char(cs[i])
    }
  }
  buf.to_string()
}

///|
/// First differing code points (None means end of text) and position in
/// the original output. Columns are one-based. CRLF occupies two offsets.
pub fn first_mismatch(old : String, new : String) -> (@diag.Pos, Char?, Char?)? {
  let a = old.to_array()
  let b = new.to_array()
  let left = content_end(a)
  let right = content_end(b)
  let mut i = 0
  let mut j = 0
  let mut line = 1
  let mut column = 1
  while i < left || j < right {
    let x = if at_crlf(a, i, left) { i + 1 } else { i }
    let y = if at_crlf(b, j, right) { j + 1 } else { j }
    if x == left || y == right || a[x] != b[y] {
      let expected = if x < left { Some(a[x]) } else { None }
      let actual = if y < right { Some(b[y]) } else { None }
      return Some((@diag.Pos::new(j, line, column), expected, actual))
    }
    if b[y] == '\n' {
      line += 1
      column = 1
    } else {
      column += 1
    }
    i = x + 1
    j = y + 1
  }
  None
}

///|
fn split_lines(s : String) -> Array[String] {
  let out : Array[String] = []
  let buf = StringBuilder()
  for c in s.to_array() {
    if c == '\n' {
      out.push(buf.to_string())
      buf.reset()
    } else {
      buf.write_char(c)
    }
  }
  out.push(buf.to_string())
  out
}

///|
/// 比较两段文本，返回：所有相同的行（Equal）+ 第一处不同（FirstDiff）。
/// 完全一致时只有 Equal 条目；任何一处不同时，FirstDiff 之后不再产出条目。
pub fn diff_snapshot(old : String, new : String) -> Array[DiffEntry] {
  let a = split_lines(normalize_snapshot_text(old))
  let b = split_lines(normalize_snapshot_text(new))
  let out : Array[DiffEntry] = []
  let mut i = 0
  let total = if a.length() > b.length() { a.length() } else { b.length() }
  while i < total {
    let has_a = i < a.length()
    let has_b = i < b.length()
    let la = if has_a { a[i] } else { "" }
    let lb = if has_b { b[i] } else { "" }
    let pos = @diag.Pos::new(0, i + 1, 1)
    if has_a && has_b && la == lb {
      out.push({ kind: DiffKind::Equal, pos, old: la, new: lb, })
      i = i + 1
      continue
    }
    out.push({ kind: DiffKind::FirstDiff, pos, old: la, new: lb, })
    break
  }
  out
}

///|
/// 有没有差异（给 check 用，省得每处都手写循环）。
pub fn snapshot_equal(old : String, new : String) -> Bool {
  first_mismatch(old, new) is None
}
