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
  match @check.compile_checked(take()) {
    Err(ds) => emit({ "ok": false, "diagnostics": issues(ds) })
    Ok(c) => {
      active.push(c)
      emit({ "ok": true })
    }
  }
}

///|
#export_name("evaluate")
pub fn evaluate() -> Int32 {
  evaluate_text(take(), None)
}

///|
fn evaluate_text(text : String, expected : @check.Reference?) -> Int32 {
  if active.is_empty() {
    return emit({ "ok": false, "error": "missing contract" })
  }
  let c = active[0]
  let report = @check.check(c, text)
  let fix = @repair.repair(c, text)
  let small = text.length() <= 16384 && text.split("\n").count() <= 100
  let sample = @contract.Sample::new("", text)
  let mut minimal = Json::null()
  let mut extra = Json::null()
  match expected {
    None =>
      if small && !report.ok {
        minimal = @json.to_json(@suite.minimize(c, sample).text)
      }
    Some(reference_value) => {
      let check = reference_value.check(text)
      let mut excerpt = Json::null()
      if small && (!report.ok || !check.ok) {
        let replay = @suite.minimize_with_reference(
            Some(c),
            sample,
            reference_value,
          ).text
        if replay != text {
          minimal = @json.to_json(replay)
        }
        if check.diags.any(d => d.code == "C017") {
          let focus = @suite.minimize_with_reference(
              None,
              sample,
              reference_value,
            ).text
          if focus != text {
            excerpt = @json.to_json(focus)
          }
        }
      }
      extra = {
        "ok": @json.to_json(check.ok),
        "diagnostics": issues(check.diags),
        "excerpt": excerpt,
      }
    }
  }
  emit({
    "ok": @json.to_json(report.ok),
    "passed": @json.to_json(report.passed),
    "failed": @json.to_json(report.failed),
    "diagnostics": issues(report.diags),
    "minimal": minimal,
    "extra": extra,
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
  with_reference(split, false)
}

///|
#export_name("evaluate_reference")
pub fn evaluate_reference(split : Int32) -> Int32 {
  with_reference(split, true)
}

///|
fn with_reference(split : Int32, evaluate_all : Bool) -> Int32 {
  if split < 0 || split > input.length() {
    input.clear()
    return emit({ "invalid": true, "diagnostics": [] })
  }
  let expected = String::from_array(input[:split])
  let output = String::from_array(input[split:])
  input.clear()
  match @check.Reference::parse(expected) {
    Err(ds) => emit({ "invalid": true, "diagnostics": issues(ds) })
    Ok(reference_value) =>
      if evaluate_all {
        evaluate_text(output, Some(reference_value))
      } else {
        let r = reference_value.check(output)
        emit({ "ok": @json.to_json(r.ok), "diagnostics": issues(r.diags) })
      }
  }
}

///|
/// Order amounts cross the host boundary as strings in both directions.
#export_name("reconcile")
pub fn reconcile() -> Int32 {
  let input_text = take()
  let sheets : Array[Array[(String, String)]] = @json.from_json(
    @json.parse(input_text),
  ) catch {
    _ => return emit({ "error": "无法解析订单数据" })
  }
  if sheets.length() != 2 {
    return emit({ "error": "请提供两张表" })
  }
  match @suite.reconcile_orders(sheets[0], sheets[1]) {
    Ok(report) => emit(@json.to_json(report))
    Err(reason) => emit({ "error": @json.to_json(reason) })
  }
}

///|
#export_name("shortest")
pub fn shortest(split : Int32, strings : Int32, limit : Int32) -> Int32 {
  if split < -1 || split > input.length() {
    input.clear()
    return emit({ "error": "参考答案长度无效" })
  }
  let reference = if split >= 0 {
    let expected = String::from_array(input[:split])
    match @check.Reference::parse(expected) {
      Err(_) => {
        input.clear()
        return emit({ "error": "参考答案无效" })
      }
      Ok(value) => Some(value)
    }
  } else {
    None
  }
  let raw = if split < 0 {
    take()
  } else {
    let body = String::from_array(input[split:])
    input.clear()
    body
  }
  if active.is_empty() {
    return emit({ "error": "请先编译契约" })
  }
  match
    @suite.shortest_replay(
      active[0],
      @contract.Sample::new("", raw),
      reference~,
      strings=strings == 1,
      limit~,
    ) {
    Err(msg) => emit({ "error": @json.to_json(msg) })
    Ok(r) =>
      emit({
        "text": @json.to_json(r.text),
        "complete": @json.to_json(r.complete),
        "checked": @json.to_json(r.checked),
      })
  }
}

///|
/// Lightweight diagnostics for editor clients, without repair or reduction.
#export_name("inspect_output")
pub fn inspect_output() -> Int32 {
  let text = take()
  if active.is_empty() {
    return emit({ "error": "missing contract" })
  }
  let report = @check.check(active[0], text)
  emit({ "ok": @json.to_json(report.ok), "diagnostics": issues(report.diags) })
}
