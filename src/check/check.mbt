// src/check/check.mbt —— 规则引擎入口。
//
// R1–R8 规则引擎。
//
// Report.passed / failed 的语义：**通过 / 未通过的规则条数**（当前共 8 条）。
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
    if m.value.value is VNum(v, _) {
      let low = field.minimum is Some(lo) && v < lo
      let high = field.maximum is Some(hi) && v > hi
      if low || high {
        diags.push(
          @diag.Diag::error_at(
            "C012",
            "字段 " + field.name + " 超出数值范围（R3）",
            m.value.pos,
          ),
        )
        return false
      }
    }
    return true
  }
  let hint = if field.ty is TNumber &&
    m.value.value is VStr(raw) &&
    is_json_number(raw) &&
    !is_repairable_number(raw) {
    "。转成数字可能丢失精度或超出范围，请人工核对"
  } else {
    ""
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
      "（R3）" +
      hint,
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
/// R6：正则必须能匹配上（找到一处即可，整串匹配请在契约里写 `^...$`）。
/// 契约里的正则写坏了算 Error（C011），因为那是契约的问题，不是输出的问题。
fn check_pattern_of(
  field : @contract.Field,
  m : Member,
  diags : Array[@diag.Diag],
) -> Bool {
  let p = match field.pattern {
    None => return true
    Some(p) => p
  }
  let s = match m.value.value {
    VStr(s) => s
    _ => return true
  }
  match regex_search(p, s) {
    Err(reason) => {
      diags.push(
        @diag.Diag::error_at(
          "C011",
          "契约里字段 \"" +
          field.name +
          "\" 的正则无法解析：" +
          reason +
          "（R6）",
          m.key_pos,
        ),
      )
      false
    }
    Ok(true) => true
    Ok(false) => {
      diags.push(
        @diag.Diag::error_at(
          "C007",
          "字段 \"" +
          field.name +
          "\" 的值不匹配正则 /" +
          p +
          "/（R6）",
          m.value.pos,
        ),
      )
      false
    }
  }
}

///|
/// R7：禁用词。字段级 `banned` 与顶层 `banned`（落在 `*` 伪字段上）都生效。
/// 命中一个就报一条，一次性把全部命中列出来，省得改一个跑一次。
fn check_banned_of(
  field : @contract.Field,
  m : Member,
  global : Array[String],
  diags : Array[@diag.Diag],
) -> Bool {
  let s = match m.value.value {
    VStr(s) => s
    _ => return true
  }
  let words : Array[String] = []
  for w in global {
    words.push(w)
  }
  match field.banned {
    Some(bs) =>
      for b in bs {
        words.push(b)
      }
    None => ()
  }
  if words.length() == 0 {
    return true
  }
  let mut ok = true
  for w in words {
    if s.contains(w) {
      ok = false
      diags.push(
        @diag.Diag::error_at(
          "C008",
          "字段 \"" + field.name + "\" 命中禁用词 \"" + w + "\"（R7）",
          m.value.pos,
        ),
      )
    }
  }
  ok
}

///|
/// 诊断信息里只放一行预览，太长会把人劝退。
fn preview_of(s : String) -> String {
  let limit = 30
  if s.char_length() <= limit {
    return s
  }
  let cs = s.to_array()
  let buf = StringBuilder()
  let mut i = 0
  while i < limit && i < cs.length() {
    buf.write_char(cs[i])
    i = i + 1
  }
  buf.write_string("…")
  buf.to_string()
}

///|
/// 主入口：一条输出文本 → 体检报告。
pub fn check(contract : @contract.Contract, output : String) -> Report {
  let diags : Array[@diag.Diag] = []
  for field in contract.fields {
    if field.pattern is Some(p) && regex_search(p, "") is Err(reason) {
      diags.push(
        @diag.Diag::error(
          "C011",
          "字段 " + field.name + " 正则无效，" + reason,
        ),
      )
    }
  }
  if diags.length() > 0 {
    return { ok: false, passed: 0, failed: 1, diags, }
  }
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
  if has_duplicates(doc.node, diags) {
    r1 = false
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
  // R2 必需字段 / R3 类型 / R4 枚举 / R5 长度 / R6 正则 / R7 禁用词
  let mut r2 = true
  let mut r3 = true
  let mut r4 = true
  let mut r5 = true
  let mut r6 = true
  let mut r7 = true
  // 顶层 banned / pattern 落在 `*` 伪字段上，对所有字符串字段生效
  let global_banned : Array[String] = []
  let mut global_pattern : String? = None
  for field in contract.fields {
    if field.name == @contract.wildcard_name() {
      match field.banned {
        Some(bs) =>
          for b in bs {
            global_banned.push(b)
          }
        None => ()
      }
      match field.pattern {
        Some(p) => global_pattern = Some(p)
        None => ()
      }
    }
  }
  for field in contract.fields {
    if field.name == @contract.wildcard_name() {
      continue
    }
    match resolve_member(members, field.name) {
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
          if !check_pattern_of(field, m, diags) {
            r6 = false
          }
          match global_pattern {
            Some(gp) =>
              match m.value.value {
                VStr(s) =>
                  match regex_search(gp, s) {
                    Ok(true) => ()
                    Ok(false) => {
                      r6 = false
                      diags.push(
                        @diag.Diag::error_at(
                          "C007",
                          "字段 \"" +
                          field.name +
                          "\" 的值不匹配契约顶层的正则 /" +
                          gp +
                          "/（R6）",
                          m.value.pos,
                        ),
                      )
                    }
                    Err(reason) => {
                      r6 = false
                      diags.push(
                        @diag.Diag::error_at(
                          "C011",
                          "契约顶层的正则无法解析：" +
                          reason +
                          "（R6）",
                          m.key_pos,
                        ),
                      )
                    }
                  }
                _ => ()
              }
            None => ()
          }
          if !check_banned_of(field, m, [], diags) {
            r7 = false
          }
        }
    }
  }
  if global_banned.length() > 0 &&
    !scan_banned(doc.node, "", global_banned, diags) {
    r7 = false
  }
  // R8：逐字快照。只归一化行尾（CRLF→LF、末尾换行不计），其余必须一字不差。
  let mut r8 = true
  match contract.snapshot {
    Some(snap) =>
      if !@snapshot.snapshot_equal(snap, output) {
        r8 = false
        let mut line = 1
        let mut old = ""
        let mut nw = ""
        for e in @snapshot.diff_snapshot(snap, output) {
          if e.kind == @snapshot.DiffKind::FirstDiff {
            line = e.pos.line
            old = e.old
            nw = e.new
          }
        }
        diags.push(
          @diag.Diag::error_at(
            "C009",
            "输出与契约快照不一致：第 " +
            line.to_string() +
            " 行起不同；快照是 \"" +
            preview_of(old) +
            "\"，实际是 \"" +
            preview_of(nw) +
            "\"（R8）",
            @diag.Pos::new(0, line, 1),
          ),
        )
      }
    None => ()
  }
  let mut passed = 0
  let mut failed = 0
  for ok in [r1, r2, r3, r4, r5, r6, r7, r8] {
    if ok {
      passed = passed + 1
    } else {
      failed = failed + 1
    }
  }
  { ok: !@diag.has_error(diags), passed, failed, diags, }
}
