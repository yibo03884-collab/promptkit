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
/// 行尾归一化：CRLF → LF，去掉末尾多余的换行。
fn normalize_snapshot_text(s : String) -> String {
  let buf = StringBuilder()
  let cs = s.to_array()
  let mut i = 0
  while i < cs.length() {
    let c = cs[i]
    if c == '\r' && i + 1 < cs.length() && cs[i + 1] == '\n' {
      // 丢掉 \r，下一轮处理 \n
      i = i + 1
      continue
    }
    buf.write_char(c)
    i = i + 1
  }
  let mut out = buf.to_string()
  while out.length() > 0 && out[out.length() - 1] == '\n' {
    out = out[:out.length() - 1].to_owned()
  }
  out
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
  normalize_snapshot_text(old) == normalize_snapshot_text(new)
}
