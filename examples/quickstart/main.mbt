///|
/// Replay sample 09 from examples/review-run without a model or a file reader.
fn main {
  let reply =
    #|{"product":"便携音箱","rating":3,"recommend":true,"category":"家居","summary":"便携音箱外出带着不重，连手机听歌很快，低音一般，音量调大时有些杂音。适合听故事，打3.5分，推荐。"}
  let expected =
    #|{"rating":3.5}
  let rule = "version 1\nfield rating number required"
  guard @contract.compile_contract(rule) is Ok(contract) else {
    abort("Invalid rating rule")
  }
  let format = @check.check(contract, reply)
  println("rating is a number = \{format.ok}")

  guard @check.Reference::parse(expected) is Ok(reference) else {
    abort("Invalid reference")
  }
  println("reference = \{expected}")
  let report = reference.check(reply)
  println("rating matches reference = \{report.ok}")
  for issue in report.diags {
    println("\{issue.code} \{issue.msg}")
  }
  if !report.ok {
    let sample = @contract.Sample::new("09", reply)
    let reduced = @suite.minimize_with_reference(
      Some(contract),
      sample,
      reference,
    )
    println("sample \{sample.id} reduced = \{reduced.text}")
  }
}
