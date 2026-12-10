// src/suite —— 批量回归 + 最小收敛（DESIGN §7）。第二段实现。

///|
#derive(Debug, Eq)
pub(all) struct Failure {
  sample_id : String
  diags : Array[@diag.Diag]
  minimal : String?
}

///|
#derive(Debug, Eq)
pub(all) struct SuiteReport {
  total : Int32
  passed : Int32
  passrate : Double
  failures : Array[Failure]
}

///|
/// 第二段实现：对每个样本跑 check，汇总通过率与失败样本。
pub fn run_suite(
  contract : @contract.Contract,
  samples : Array[@contract.Sample],
) -> SuiteReport {
  let _ = contract
  let _ = samples
  abort("run_suite 尚未实现：第二段（DESIGN §7）")
}

///|
/// 第二段实现：delta debugging，逐行删除后重跑，收敛到最短复现。
pub fn minimize(
  contract : @contract.Contract,
  failing : @contract.Sample,
) -> @contract.Sample {
  let _ = contract
  let _ = failing
  abort("minimize 尚未实现：第二段（DESIGN §7）")
}
