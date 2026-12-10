// src/snapshot —— 逐字快照对比 + 首个差异位置（DESIGN R8）。第二段实现。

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
/// 第二段实现：找到第一个不同的字符位置，返回一行上下文。
pub fn diff_snapshot(old : String, new : String) -> Array[DiffEntry] {
  let _ = old
  let _ = new
  abort("diff_snapshot 尚未实现：第二段（DESIGN R8）")
}
