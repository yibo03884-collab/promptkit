///|
/// One instance per client. The host passes Unicode scalar values, never pointers.
let input : Array[Char] = []

///|
let result : Array[Char] = []

///|
let active : Array[@contract.Contract] = []

///|
#export_name("push")
pub fn push(code : Int32) -> Unit {
  if code.to_char() is Some(ch) {
    input.push(ch)
  }
}

///|
#export_name("at")
pub fn at(index : Int32) -> Int32 {
  result[index].to_int()
}

///|
fn take() -> String {
  let text = String::from_array(input)
  input.clear()
  text
}

///|
fn emit(value : Json) -> Int32 {
  result.clear()
  for ch in value.stringify() {
    result.push(ch)
  }
  result.length()
}

///|
fn issues(ds : Array[@diag.Diag]) -> Json {
  let rows : Array[Json] = []
  for d in ds {
    let line = match d.pos {
      Some(p) => p.line
      None => 0
    }
    let column = match d.pos {
      Some(p) => p.column
      None => 0
    }
    rows.push({
      "code": @json.to_json(d.code),
      "message": @json.to_json(d.msg),
      "severity": @json.to_json(d.severity.label()),
      "line": @json.to_json(line),
      "column": @json.to_json(column),
    })
  }
  Json::array(rows)
}

///|
#export_name("compile")
pub fn compile() -> Int32 {
  active.clear()
  match @contract.compile_contract(take()) {
    Err(ds) => emit({ "ok": false, "diagnostics": issues(ds) })
    Ok(c) => {
      let malformed = @check.check(c, "{}").diags.filter(d => d.code == "C011")
      if !malformed.is_empty() {
        return emit({ "ok": false, "diagnostics": issues(malformed) })
      }
      active.push(c)
      emit({ "ok": true })
    }
  }
}

///|
#export_name("evaluate")
pub fn evaluate() -> Int32 {
  let text = take()
  if active.is_empty() {
    return emit({ "ok": false, "error": "missing contract" })
  }
  let c = active[0]
  let report = @check.check(c, text)
  let fix = @repair.repair(c, text)
  let minimal : Json = if report.ok ||
    text.length() > 16384 ||
    text.split("\n").count() > 100 {
    Json::null()
  } else {
    @json.to_json(@suite.minimize(c, @contract.Sample::new("", text)).text)
  }
  emit({
    "ok": @json.to_json(report.ok),
    "passed": @json.to_json(report.passed),
    "failed": @json.to_json(report.failed),
    "diagnostics": issues(report.diags),
    "minimal": minimal,
    "repair": {
      "output": @json.to_json(fix.output),
      "applied": @json.to_json(fix.applied),
      "ok": @json.to_json(!@diag.has_error(fix.leftover)),
      "diagnostics": issues(fix.leftover),
    },
  })
}

///|
/// Both strings are sent as Unicode scalar values. The split is measured in
/// scalars, not UTF-16 code units. No reference persists between evaluations.
#export_name("reference")
pub fn reference(split : Int32) -> Int32 {
  if split < 0 || split > input.length() {
    input.clear()
    return emit({ "invalid": true, "diagnostics": [] })
  }
  let expected = String::from_array(input[:split])
  let output = String::from_array(input[split:])
  input.clear()
  match @check.check_reference(expected, output) {
    Err(ds) => emit({ "invalid": true, "diagnostics": issues(ds) })
    Ok(r) => emit({ "ok": @json.to_json(r.ok), "diagnostics": issues(r.diags) })
  }
}
