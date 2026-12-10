// src/repair —— 自动修复（DESIGN §6）。
//
// 第一段只把类型和签名固定下来，实现留到第二段。
// 故意用 abort 而不是「返回空结果假装成功」：调用它会立刻炸，不会骗到测试。

///|
#derive(Debug, Eq)
pub(all) struct RepairResult {
  output : String
  applied : Array[String]
  leftover : Array[@diag.Diag]
}

///|
/// 第二段实现：剥壳 / 提取 JSON 片段 / 数字字符串转数字 / 统一引号 / 补默认值。
pub fn repair(contract : @contract.Contract, output : String) -> RepairResult {
  let _ = contract
  let _ = output
  abort("repair 尚未实现：第二段（DESIGN §6）")
}
