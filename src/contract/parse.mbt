// src/contract/parse.mbt —— .pcontract 解析器（手写，不依赖外部库）。
//
// 语法（DESIGN §4 的超集，每条指令在 Field 里都有落点）：
//   # 注释
//   version 1
//   field <name> <type> [required|optional] [minlen N] [maxlen N] [enum a,b,c] [pattern <正则>] [default <值>]
//   field <name> number ... [min N] [max N]   # 闭区间
//   banned <文本>        # 顶层：对所有 string 字段生效（落到 "*" 伪字段）
//   pattern <正则>       # 顶层：对所有 string 字段生效，与字段 pattern 共同生效
//   snapshot "<逐字快照>"
//   semantic <名字> [参数...]   # 第一版只登记，恒 Skipped

///|
fn is_blank(c : Char) -> Bool {
  c == ' ' || c == '\t' || c == '\r'
}

///|
/// 从 start 到行尾（不含换行符）按空白切词，返回 (词, 绝对字符偏移)。
fn tokenize_line(cs : Array[Char], start : Int32) -> Array[(String, Int32)] {
  let out : Array[(String, Int32)] = []
  let n = cs.length()
  let mut i = start
  while i < n && cs[i] != '\n' {
    while i < n && cs[i] != '\n' && is_blank(cs[i]) {
      i = i + 1
    }
    if i >= n || cs[i] == '\n' {
      break
    }
    let begin = i
    while i < n && cs[i] != '\n' && !is_blank(cs[i]) {
      i = i + 1
    }
    out.push((String::from_array(cs[begin:i]), begin))
  }
  out
}

///|
fn end_of_line(cs : Array[Char], start : Int32) -> Int32 {
  let n = cs.length()
  let mut i = start
  while i < n && cs[i] != '\n' {
    i = i + 1
  }
  i
}

///|
/// 从 start 取到行尾，去掉首尾空白（用于 pattern / snapshot 这类「后面全是值」的指令）。
fn rest_of_line(cs : Array[Char], start : Int32) -> String {
  String::from_array(cs[start:end_of_line(cs, start)]).trim().to_owned()
}

///|
/// 去掉可选的外层引号并还原契约中的常见转义。
fn unquote(text : String) -> String {
  let quoted = text.length() >= 2 &&
    text[0:1] == "\"" &&
    text[text.length() - 1:text.length()] == "\""
  let body = if quoted { text[1:text.length() - 1] } else { text }
  let buf = StringBuilder()
  let cs = body.to_array()
  let mut i = 0
  while i < cs.length() {
    let c = cs[i]
    if c == '\\' && i + 1 < cs.length() {
      let e = cs[i + 1]
      match e {
        'n' => buf.write_char('\n')
        't' => buf.write_char('\t')
        'r' => buf.write_char('\r')
        '"' => buf.write_char('"')
        '\\' => buf.write_char('\\')
        _ => {
          buf.write_char('\\')
          buf.write_char(e)
        }
      }
      i = i + 2
    } else {
      buf.write_char(c)
      i = i + 1
    }
  }
  buf.to_string()
}

///|
fn valid_quotes(item : String) -> Bool {
  let quoted = item.has_prefix("\"")
  if quoted != item.has_suffix("\"") || item == "\"" {
    return false
  }
  if quoted {
    let chars = item.to_array()
    let mut i = 1
    while i < chars.length() - 1 {
      if chars[i] == '"' {
        return false
      }
      i += if chars[i] == '\\' { 2 } else { 1 }
    }
    if i != chars.length() - 1 {
      return false
    }
  }
  true
}

///|
/// Commas delimit entries. Optional quotes wrap each entry separately.
/// Reject partial quotes instead of silently matching a literal quote.
fn rule_list(text : String, decode_unquoted~ : Bool = false) -> Array[String]? {
  let values = []
  for part in text.split(",") {
    let item = part.to_owned().trim().to_owned()
    let quoted = item.has_prefix("\"")
    if !valid_quotes(item) {
      return None
    }
    // Keep backslashes in existing unquoted field lists literal.
    let value = if quoted || decode_unquoted { unquote(item) } else { item }
    if value.length() > 0 {
      values.push(value)
    } else if quoted {
      return None
    }
  }
  if values.is_empty() {
    None
  } else {
    Some(values)
  }
}

///|
/// 只接受非负十进制整数，别的一律 None。
fn parse_nonneg_int(text : String) -> Int32? {
  if text.length() == 0 {
    return None
  }
  let mut value = 0
  for c in text {
    if c < '0' || c > '9' {
      return None
    }
    if value > 214748364 || (value == 214748364 && c > '7') {
      return None
    }
    value = value * 10 + (c.to_int() - '0'.to_int())
  }
  Some(value)
}

///|
/// 解析过程中的可变状态。单独成 struct 是为了让各 parse_xxx 只改自己那一块。
priv struct State {
  mut version : String?
  fields : Array[Field]
  field_names : Array[String]
  mut snapshot : String?
  semantic : Array[SemanticStub]
  errors : Array[@diag.Diag]
  global_banned : Array[String]
  mut global_pattern : String?
  mut global_pos : @diag.Pos?
  mut seen_version : Bool
}

///|
fn State::new() -> State {
  {
    version: None,
    fields: [],
    field_names: [],
    snapshot: None,
    semantic: [],
    errors: [],
    global_banned: [],
    global_pattern: None,
    global_pos: None,
    seen_version: false,
  }
}

///|
fn State::err(
  self : State,
  code : String,
  msg : String,
  pos : @diag.Pos,
) -> Unit {
  self.errors.push(@diag.Diag::error_at(code, msg, pos))
}

///|
fn parse_version(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
) -> Unit {
  let kw_off = toks[0].1
  if toks.length() < 2 {
    st.err("P003", "version 后面缺少版本号", sm.pos_at(kw_off))
    return
  }
  if toks.length() > 2 {
    st.err("P006", "version 只接受一个参数", sm.pos_at(toks[2].1))
  }
  if st.seen_version {
    st.err("P002", "version 重复声明", sm.pos_at(kw_off))
    return
  }
  st.seen_version = true
  st.version = Some(toks[1].0)
}

///|
/// Plain names are literal. In a pointer each '~' consumes exactly one
/// following '0' or '1'. Deleting valid pairs first can join unrelated
/// characters and turn an invalid escape such as '~~01' into '~1'.
pub fn valid_field_path(name : String) -> Bool {
  if !name.has_prefix("/") {
    return true
  }
  let mut escaped = false
  for ch in name {
    if escaped {
      if ch != '0' && ch != '1' {
        return false
      }
      escaped = false
    } else {
      escaped = ch == '~'
    }
  }
  !escaped
}

///|
fn parse_field(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
  cs : Array[Char],
  validate : (String) -> String?,
) -> Unit {
  let kw_off = toks[0].1
  if toks.length() < 2 {
    st.err("P003", "field 缺少字段名", sm.pos_at(kw_off))
    return
  }
  let name = toks[1].0
  let name_off = toks[1].1
  if toks.length() < 3 {
    st.err("P003", "字段 \"" + name + "\" 缺少类型", sm.pos_at(name_off))
    return
  }
  let ty = match FieldType::parse(toks[2].0) {
    Some(t) => t
    None => {
      st.err(
        "P004",
        "未知字段类型 \"" +
        @diag.clip(toks[2].0, 24) +
        "\"；可选 string/number/bool/array/object/null/any",
        sm.pos_at(toks[2].1),
      )
      return
    }
  }
  let canonical = if name.has_prefix("/") {
    name
  } else {
    "/" + name.replace_all(old="~", new="~0").replace_all(old="/", new="~1")
  }
  if st.field_names.contains(canonical) {
    st.err("P009", "字段 \"" + name + "\" 重复声明", sm.pos_at(name_off))
  }
  st.field_names.push(canonical)
  let mut required = false
  let mut has_marker = false
  if name == "*" {
    st.err("P006", "字段名 * 保留给全局规则", sm.pos_at(name_off))
  }
  if !valid_field_path(name) {
    st.err("P006", "路径中的 ~ 只能写成 ~0 或 ~1", sm.pos_at(name_off))
  }
  let mut minimum : Double? = None
  let mut maximum : Double? = None
  let mut minlen : Int32? = None
  let mut maxlen : Int32? = None
  let mut enumvals : Array[String]? = None
  let mut pattern : String? = None
  let mut default_val : String? = None
  let mut banned : Array[String]? = None
  let modifiers : Map[String, Bool] = Map([])
  let mut idx = 3
  while idx < toks.length() {
    let (tok, tok_off) = toks[idx]
    if !(ty is TString || ty is TAny) &&
      (
        tok == "enum" ||
        tok == "minlen" ||
        tok == "maxlen" ||
        tok == "pattern" ||
        tok == "banned"
      ) {
      st.err(
        "P006",
        tok + " 只适用于 string 或 any 的字符串值",
        sm.pos_at(tok_off),
      )
    }
    let modifier = if tok == "optional" || tok == "required" {
      "presence"
    } else {
      tok
    }
    if modifiers.contains(modifier) {
      st.err("P006", "重复或冲突的修饰符 " + tok, sm.pos_at(tok_off))
    }
    modifiers[modifier] = true
    match tok {
      "required" => {
        required = true
        has_marker = true
        idx = idx + 1
      }
      "optional" => {
        required = false
        has_marker = true
        idx = idx + 1
      }
      "min" | "max" => {
        idx += 1
        if idx >= toks.length() {
          st.err("P007", tok + " 缺少边界值", sm.pos_at(tok_off))
          break
        }
        let v = @string.parse_double(toks[idx].0.exact_view()) catch {
          _ => 0.0 / 0.0
        }
        if !(ty is TNumber) || !v.is_finite() {
          st.err(
            "P007",
            "min/max 需要 number 类型及有限数值",
            sm.pos_at(tok_off),
          )
        } else if tok == "min" {
          minimum = Some(v)
        } else {
          maximum = Some(v)
        }
        idx += 1
      }
      "minlen" | "maxlen" => {
        idx = idx + 1
        if idx >= toks.length() {
          st.err("P007", tok + " 后面缺少数值", sm.pos_at(tok_off))
          break
        }
        match parse_nonneg_int(toks[idx].0) {
          Some(v) =>
            if tok == "minlen" {
              minlen = Some(v)
            } else {
              maxlen = Some(v)
            }
          None =>
            st.err(
              "P007",
              tok +
              " 后面需要非负整数，实际是 \"" +
              toks[idx].0 +
              "\"",
              sm.pos_at(toks[idx].1),
            )
        }
        idx = idx + 1
      }
      "enum" => {
        idx = idx + 1
        if idx >= toks.length() {
          st.err(
            "P012",
            "enum 后面缺少取值列表（逗号分隔）",
            sm.pos_at(tok_off),
          )
          break
        }
        match rule_list(toks[idx].0) {
          Some(items) => enumvals = Some(items)
          None =>
            st.err(
              "P012",
              "enum 需要非空列表，双引号只能包住单个取值",
              sm.pos_at(toks[idx].1),
            )
        }
        idx = idx + 1
      }
      "pattern" => {
        let raw = rest_of_line(cs, tok_off + tok.length())
        if raw.length() == 0 {
          st.err("P013", "pattern 后面缺少正则", sm.pos_at(tok_off))
          break
        }
        let expr = unquote(raw)
        if validate(expr) is Some(reason) {
          st.err(
            "C011",
            "字段 " + name + " 正则无效，" + reason,
            sm.pos_at(toks[idx + 1].1),
          )
        }
        pattern = Some(expr)
        idx = toks.length()
      }
      "banned" => {
        idx = idx + 1
        if idx >= toks.length() {
          st.err(
            "P019",
            "banned 后面缺少禁用词（逗号分隔）",
            sm.pos_at(tok_off),
          )
          break
        }
        match rule_list(toks[idx].0) {
          Some(items) => banned = Some(items)
          None =>
            st.err(
              "P019",
              "banned 需要非空列表，双引号只能包住单个取值",
              sm.pos_at(toks[idx].1),
            )
        }
        idx = idx + 1
      }
      "default" => {
        idx = idx + 1
        if idx >= toks.length() {
          st.err("P018", "default 后面缺少取值", sm.pos_at(tok_off))
          break
        }
        if !valid_quotes(toks[idx].0) {
          st.err(
            "P018",
            "default 双引号必须成对并包住单个取值",
            sm.pos_at(toks[idx].1),
          )
        }
        let value = unquote(toks[idx].0)
        if ty is TNull && value != "null" {
          st.err(
            "P018",
            "null 字段的默认值只能是 null",
            sm.pos_at(toks[idx].1),
          )
        }
        default_val = Some(value)
        idx = idx + 1
      }
      _ => {
        st.err(
          "P006",
          "字段 \"" +
          @diag.clip(name, 24) +
          "\" 上有未知修饰符 \"" +
          @diag.clip(tok, 24) +
          "\"",
          sm.pos_at(tok_off),
        )
        idx = idx + 1
      }
    }
  }
  if !has_marker {
    st.err(
      "P005",
      "字段 \"" + name + "\" 需要显式写 required 或 optional",
      sm.pos_at(name_off),
    )
  }
  match (minlen, maxlen) {
    (Some(lo), Some(hi)) =>
      if lo > hi {
        st.err(
          "P008",
          "字段 \"" + name + "\" 的 minlen 大于 maxlen",
          sm.pos_at(name_off),
        )
      }
    _ => ()
  }
  if minimum is Some(lo) && maximum is Some(hi) && lo > hi {
    st.err("P008", "min 大于 max", sm.pos_at(name_off))
  }
  if name.has_prefix("/") && default_val is Some(_) {
    st.err("P018", "嵌套路径暂不支持 default", sm.pos_at(name_off))
  }
  st.fields.push({
    name,
    ty,
    required,
    default: default_val,
    enumvals,
    minimum,
    maximum,
    minlen,
    maxlen,
    pattern,
    banned,
  })
}

///|
fn parse_global_banned(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
  cs : Array[Char],
) -> Unit {
  let kw_off = toks[0].1
  let text = rest_of_line(cs, kw_off + toks[0].0.length())
  // 和字段级 `banned` 一致：一行可以写多个禁用词，逗号分隔。
  guard rule_list(text, decode_unquoted=true) is Some(words) else {
    st.err(
      "P014",
      "banned 需要非空列表，双引号只能包住单个取值",
      sm.pos_at(kw_off),
    )
    return
  }
  for w in words {
    st.global_banned.push(w)
  }
  match st.global_pos {
    None => st.global_pos = Some(sm.pos_at(kw_off))
    Some(_) => ()
  }
}

///|
fn parse_global_pattern(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
  cs : Array[Char],
  validate : (String) -> String?,
) -> Unit {
  let kw_off = toks[0].1
  let text = rest_of_line(cs, kw_off + toks[0].0.length())
  if text.length() == 0 {
    st.err("P013", "pattern 后面缺少正则", sm.pos_at(kw_off))
    return
  }
  match st.global_pattern {
    Some(_) =>
      st.err("P015", "顶层 pattern 只能声明一次", sm.pos_at(kw_off))
    None => {
      let expr = unquote(text)
      if validate(expr) is Some(reason) {
        st.err("C011", "顶层正则无效，" + reason, sm.pos_at(toks[1].1))
      }
      st.global_pattern = Some(expr)
      match st.global_pos {
        None => st.global_pos = Some(sm.pos_at(kw_off))
        Some(_) => ()
      }
    }
  }
}

///|
/// Pasted JSON owns escapes inside its strings. Decode contract line breaks
/// only between tokens. Do not parse and reserialize the object, since a
/// snapshot must preserve whitespace, key order and numeric spelling.
fn snapshot_text(text : String) -> String {
  if !text.has_prefix("{") {
    return unquote(text)
  }
  if !text.contains("\\") {
    return text
  }
  let buf = StringBuilder()
  let mut in_string = false
  let mut escaped = false
  for c in text {
    if escaped {
      escaped = false
      if in_string {
        buf.write_char('\\')
        buf.write_char(c)
      } else {
        match c {
          'n' => buf.write_char('\n')
          'r' => buf.write_char('\r')
          't' => buf.write_char('\t')
          // Legacy contracts can escape the delimiters of every key.
          _ => return unquote(text)
        }
      }
    } else if c == '\\' {
      escaped = true
    } else {
      if c == '"' {
        in_string = !in_string
      }
      buf.write_char(c)
    }
  }
  if escaped {
    buf.write_char('\\')
  }
  buf.to_string()
}

///|
fn parse_snapshot(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
  cs : Array[Char],
) -> Unit {
  let kw_off = toks[0].1
  let text = rest_of_line(cs, kw_off + toks[0].0.length())
  if text.length() == 0 {
    st.err("P016", "snapshot 后面缺少内容", sm.pos_at(kw_off))
    return
  }
  if st.snapshot is Some(_) {
    st.err(
      "P016",
      "snapshot 只能声明一次，请保留一份对照文本",
      sm.pos_at(kw_off),
    )
    return
  }
  st.snapshot = Some(snapshot_text(text))
}

///|
fn parse_semantic(
  st : State,
  toks : Array[(String, Int32)],
  sm : @diag.SourceMap,
) -> Unit {
  let kw_off = toks[0].1
  if toks.length() < 2 {
    st.err("P017", "semantic 后面缺少名字", sm.pos_at(kw_off))
    return
  }
  let args : Array[String] = []
  let mut idx = 2
  while idx < toks.length() {
    args.push(toks[idx].0)
    idx = idx + 1
  }
  st.semantic.push(SemanticStub::new(toks[1].0, args))
}

///|
/// `.pcontract` 源文本 → Contract。
/// 所有解析错误一次性全部返回（不是遇到第一个就停）。
pub fn compile_contract(source : String) -> Result[Contract, Array[@diag.Diag]] {
  compile_with_patterns(source, _ => None)
}

///|
/// Keep the source position of each expression available during validation.
/// The callback returns a diagnostic message for an invalid pattern.
pub fn compile_with_patterns(
  source : String,
  validate : (String) -> String?,
) -> Result[Contract, Array[@diag.Diag]] {
  // File signatures are not part of the visible contract or its columns.
  let body = if source.has_prefix("\u{feff}") {
    source[1:].to_owned()
  } else {
    source
  }
  let cs = body.to_array()
  let sm = @diag.SourceMap::new(body)
  let st = State::new()
  let clauses = []
  let n = cs.length()
  let mut i = 0
  while i < n {
    while i < n && (is_blank(cs[i]) || cs[i] == '\n') {
      i = i + 1
    }
    if i >= n {
      break
    }
    if cs[i] == '#' {
      i = end_of_line(cs, i)
      continue
    }
    let toks = tokenize_line(cs, i)
    let line_end = end_of_line(cs, i)
    if toks.length() > 0 {
      let (kw, kw_off) = toks[0]
      match kw {
        "version" => parse_version(st, toks, sm)
        "field" => parse_field(st, toks, sm, cs, validate)
        "banned" => parse_global_banned(st, toks, sm, cs)
        "pattern" => parse_global_pattern(st, toks, sm, cs, validate)
        "snapshot" => parse_snapshot(st, toks, sm, cs)
        "semantic" => parse_semantic(st, toks, sm)
        "when" => clauses.push(toks)
        _ =>
          st.err(
            "P001",
            "未知指令 \"" +
            @diag.clip(kw, 24) +
            "\"；支持 version/field/banned/pattern/snapshot/semantic/when",
            sm.pos_at(kw_off),
          )
      }
    }
    i = line_end
  }
  match st.version {
    None =>
      st.err(
        "P002",
        "缺少 version 指令（形如 `version 1`）",
        @diag.Pos::first(),
      )
    Some(v) =>
      if v != "1" {
        st.err(
          "P011",
          "不支持的契约版本 \"" +
          @diag.clip(v, 24) +
          "\"，第一版只支持 1",
          @diag.Pos::first(),
        )
      }
  }
  if st.fields.length() == 0 {
    st.err("P010", "契约里没有任何 field", @diag.Pos::first())
  }
  let conditions = []
  for tokens in clauses {
    if parse_condition(st, tokens, sm) is Some(rule) {
      conditions.push(rule)
    }
  }
  if st.errors.length() > 0 {
    return Err(st.errors)
  }
  let fields = st.fields.copy()
  let has_global = st.global_banned.length() > 0 || st.global_pattern is Some(_)
  if has_global {
    fields.push({
      name: wildcard_name(),
      ty: FieldType::TAny,
      required: false,
      default: None,
      enumvals: None,
      minimum: None,
      maximum: None,
      minlen: None,
      maxlen: None,
      pattern: st.global_pattern,
      banned: if st.global_banned.length() > 0 {
        Some(st.global_banned)
      } else {
        None
      },
    })
  }
  Ok({
    version: match st.version {
      Some(v) => v
      None => "1"
    },
    fields,
    snapshot: st.snapshot,
    semantic: st.semantic,
    conditions,
  })
}
