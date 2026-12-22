///|
/// With a contract, preserve both full sets of diagnostics independently.
/// Without a contract, the output is a reference-only excerpt, not a replay
/// of the original contract. Structural deletions keep array indices stable.
pub fn minimize_with_reference(
  contract : @contract.Contract?,
  failing : @contract.Sample,
  reference : @check.Reference,
) -> @contract.Sample {
  let initial = reference.check(failing.text)
  if initial.diags.any(fn(d) { d.code != "C016" && d.code != "C017" }) {
    return failing
  }
  let baseline = code_signature(initial)
  let base = match contract {
    Some(c) => @check.check(c, failing.text)
    None => @check.Report::success()
  }
  if (base.ok && initial.ok) ||
    base.diags.any(fn(d) {
      ["C001", "C010", "C011", "C013", "C014"].contains(d.code)
    }) {
    return failing
  }
  let signature = code_signature(base)
  let reduced = reduce_structure(
    failing.text,
    fn(text) {
      if code_signature(reference.check(text)) != baseline {
        return false
      }
      match contract {
        Some(c) => code_signature(@check.check(c, text)) == signature
        None => true
      }
    },
    fn(text) {
      let locked : Map[Int32, Bool] = Map([])
      for diag in reference.check(text).diags {
        if diag.code == "C017" && diag.pos is Some(pos) {
          locked[pos.offset] = true
        }
      }
      locked
    },
  )
  { id: failing.id, text: reduced, }
}
