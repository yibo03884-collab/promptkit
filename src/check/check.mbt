// src/check/check.mbt —— 规则引擎入口。
//
// 第一段只实现 R1–R5（DESIGN §5）。R6 正则 / R7 禁用词 / R8 快照 留到第二段。
//
// Report.passed / failed 的语义：**通过 / 未通过的规则条数**（第一段共 5 条）。
// Report.ok 的语义：**没有任何 Error 级诊断**。被包裹（R1 记失败但只是 warning）时 ok 仍可为 true。

///|
#derive(Debug, Eq)
pub(all) struct Report {
  ok : Bool
  passed : Int32
  failed : Int32
  diags : Array[@diag.Diag]
}

///|
pub fn Report::success() -> Report {
  { ok: true, passed: 0, failed: 0, diags: [], }
}

///|
/// 在对象的成员列表里找键。重复键取第一个。
pub fn find_member(members : Array[Member], key : String) -> Member? {
  for m in members {
    if m.key == key {
      return Some(m)
    }
  }
  None
}

///|
/// R3 的类型判定：契约类型 vs 实际值。
pub fn type_matches(ty : @contract.FieldType, value : Value) -> Bool {
  match ty {
    TAny => true
    TNull => value is VNull
    TBool => value is VBool(_)
    TNumber => value is VNum(_, _)
    TString => value is VStr(_)
    TArray => value is VArr(_)
    TObject => value is VObj(_)
  }
}

///|
fn check_type_of(
  field : @contract.Field,
  m : Member,
  diags : Array[@diag.Diag],
) -> Bool {
  if type_matches(field.ty, m.value.value) {
    return true
  }
  diags.push(
    @diag.Diag::error_at(
      "C004",
      "字段 \"" +
      field.name +
      "\" 期望 " +
      field.ty.label() +
      "，实际是 " +
      value_kind(m.value.value) +
      "（R3）",
      m.value.pos,
    ),
  )
  false
}

///|
fn check_enum_of(
  field : @contract.Field,
  m : Member,
  diags : Array[@diag.Diag],
) -> Bool {
  match field.enumvals {
    None => true
    Some(allowed) =>
      match m.value.value {
        VStr(s) =>
          if allowed.contains(s) {
            true
          } else {
            let buf = StringBuilder()
            for i, v in allowed {
              if i > 0 {
                buf.write_string("/")
              }
              buf.write_string(v)
            }
            diags.push(
              @diag.Diag::error_at(
                "C005",
                "字段 \"" +
                field.name +
                "\" 的取值 \"" +
                s +
                "\" 不在白名单内（" +
                buf.to_string() +
                "）（R4）",
                m.value.pos,
              ),
            )
            false
          }
        // 类型不对时 R3 已经报过一次，这里不重复报
        _ => true
      }
  }
}

///|
fn check_len_of(
  field : @contract.Field,
  m : Member,
  diags : Array[@diag.Diag],
) -> Bool {
  match m.value.value {
    VStr(s) => {
      let len = s.char_length()
      let mut ok = true
      match field.minlen {
        Some(lo) =>
          if len < lo {
            diags.push(
              @diag.Diag::error_at(
                "C006",
                "字段 \"" +
                field.name +
                "\" 长度 " +
                len.to_string() +
                " 小于 minlen " +
                lo.to_string() +
                "（R5）",
                m.value.pos,
              ),
            )
            ok = false
          }
        None => ()
      }
      match field.maxlen {
        Some(hi) =>
          if len > hi {
            diags.push(
              @diag.Diag::error_at(
                "C006",
                "字段 \"" +
                field.name +
                "\" 长度 " +
                len.to_string() +
                " 超过 maxlen " +
                hi.to_string() +
                "（R5）",
                m.value.pos,
              ),
            )
            ok = false
          }
        None => ()
      }
      ok
    }
    _ => true
  }
}

///|
/// 主入口：一条输出文本 → 体检报告。
pub fn check(contract : @contract.Contract, output : String) -> Report {
  let diags : Array[@diag.Diag] = []
  let parsed = parse_json_document(output)
  let doc = match parsed {
    Err(errs) => {
      for e in errs {
        diags.push(e)
      }
      return { ok: false, passed: 0, failed: 1, diags, }
    }
    Ok(d) => d
  }
  // R1：纯 JSON（没有围栏 / 没有说明文字）且顶层是对象
  let mut r1 = true
  match doc.wrap {
    Some(Wrap::Fenced) => {
      r1 = false
      diags.push(
        @diag.Diag::warning_at(
          "C002",
          "输出被 ``` 代码围栏包裹，围栏内的 JSON 合法（R1）",
          doc.node.pos,
        ),
      )
    }
    Some(Wrap::Extracted) => {
      r1 = false
      diags.push(
        @diag.Diag::warning_at(
          "C002",
          "输出前后有多余说明文字，中间的 JSON 合法（R1）",
          doc.node.pos,
        ),
      )
    }
    None => ()
  }
  let members = match doc.node.value {
    VObj(ms) => ms
    other => {
      diags.push(
        @diag.Diag::error_at(
          "C010",
          "顶层必须是 JSON 对象，实际是 " +
          value_kind(other) +
          "（R1）",
          doc.node.pos,
        ),
      )
      return { ok: false, passed: 0, failed: 1, diags, }
    }
  }
  // R2 必需字段 / R3 类型 / R4 枚举 / R5 长度
  let mut r2 = true
  let mut r3 = true
  let mut r4 = true
  let mut r5 = true
  for field in contract.fields {
    if field.name == @contract.wildcard_name() {
      continue
    }
    match find_member(members, field.name) {
      None =>
        if field.required {
          r2 = false
          diags.push(
            @diag.Diag::error_at(
              "C003",
              "缺少必需字段 \"" + field.name + "\"（R2）",
              doc.node.pos,
            ),
          )
        }
      Some(m) =>
        if !check_type_of(field, m, diags) {
          r3 = false
        } else {
          if !check_enum_of(field, m, diags) {
            r4 = false
          }
          if !check_len_of(field, m, diags) {
            r5 = false
          }
        }
    }
  }
  let mut passed = 0
  let mut failed = 0
  for ok in [r1, r2, r3, r4, r5] {
    if ok {
      passed = passed + 1
    } else {
      failed = failed + 1
    }
  }
  { ok: !@diag.has_error(diags), passed, failed, diags, }
}
