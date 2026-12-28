// src/check/json.mbt —— 手写 JSON 解析器。
//
// 为什么不用现成库：DESIGN §8 要求自己写 parser，而且我们需要**每个值和每个键的字符位置**，
// 现成库通常不给。位置信息是 promptkit 诊断能指到「第几行第几列」的基础。

///|
pub(all) enum Value {
  VNull
  VBool(Bool)
  /// Double 值 + 原文（原文用于保留 1.0 和 1e3 这类写法）
  VNum(Double, String)
  VStr(String)
  VArr(Array[Node])
  VObj(Array[Member])
}

///|
pub(all) struct Node {
  pos : @diag.Pos
  value : Value
}

///|
pub(all) struct Member {
  key : String
  key_pos : @diag.Pos
  value : Node
}

///|
/// 输出被什么包裹着（R1 的判定结果）。
pub(all) enum Wrap {
  /// ```json ... ``` 代码围栏
  Fenced
  /// 前后夹着说明文字，JSON 是其中一段
  Extracted
}

///|
/// 解析成功的输出：值树 + 是否被包裹。
pub(all) struct ParsedDoc {
  node : Node
  wrap : Wrap?
}

///|
/// 解析器状态。错误只记第一条（JSON 一坏就没法继续往下读）。
priv struct Parser {
  cs : Array[Char]
  sm : @diag.SourceMap
  mut i : Int32
  mut failed : Bool
  mut err_code : String
  mut err_msg : String
  mut err_pos : @diag.Pos
  mut depth : Int32
}

///|
/// 嵌套层数上限。递归下降解析器没有上限就会被"一万层数组"直接爆栈——
/// 真实模型偶尔会吐出这种畸形输出，体检工具不能跟着一起崩。
fn max_json_depth() -> Int32 {
  200
}

///|
fn Parser::new(text : String) -> Parser {
  {
    cs: text.to_array(),
    sm: @diag.SourceMap::new(text),
    i: 0,
    failed: false,
    err_code: "C001",
    err_msg: "",
    err_pos: @diag.Pos::first(),
    depth: 0,
  }
}

///|
fn Parser::fail(
  self : Parser,
  code : String,
  msg : String,
  offset : Int32,
) -> Unit {
  if !self.failed {
    self.failed = true
    self.err_code = code
    self.err_msg = msg
    self.err_pos = self.sm.pos_at(offset)
  }
}

///|
fn Parser::at_end(self : Parser) -> Bool {
  self.i >= self.cs.length()
}

///|
fn Parser::peek(self : Parser) -> Char? {
  if self.i < self.cs.length() {
    Some(self.cs[self.i])
  } else {
    None
  }
}

///|
fn Parser::skip_ws(self : Parser) -> Unit {
  while self.i < self.cs.length() {
    let c = self.cs[self.i]
    if c == ' ' || c == '\t' || c == '\n' || c == '\r' {
      self.i = self.i + 1
    } else {
      break
    }
  }
}

///|
fn Parser::expect(self : Parser, c : Char) -> Bool {
  match self.peek() {
    Some(actual) =>
      if actual == c {
        self.i = self.i + 1
        true
      } else {
        self.fail(
          "C001",
          "期望 '" +
          c.to_string() +
          "'，实际是 '" +
          actual.to_string() +
          "'",
          self.i,
        )
        false
      }
    None => {
      self.fail(
        "C001",
        "期望 '" + c.to_string() + "'，但输入已结束",
        self.i,
      )
      false
    }
  }
}

///|
fn Parser::parse_value(self : Parser) -> Node? {
  self.skip_ws()
  let start = self.i
  let pos = self.sm.pos_at(start)
  match self.peek() {
    None => {
      self.fail("C001", "期望一个 JSON 值，但输入已结束", start)
      None
    }
    Some(c) =>
      match c {
        '{' =>
          if self.depth >= max_json_depth() {
            self.fail(
              "C001",
              "JSON 嵌套层数超过 " +
              max_json_depth().to_string() +
              " 层，疑似异常输出",
              start,
            )
            None
          } else {
            self.depth = self.depth + 1
            let members = self.parse_object()
            self.depth = self.depth - 1
            match members {
              Some(ms) => Some({ pos, value: VObj(ms), })
              None => None
            }
          }
        '[' =>
          if self.depth >= max_json_depth() {
            self.fail(
              "C001",
              "JSON 嵌套层数超过 " +
              max_json_depth().to_string() +
              " 层，疑似异常输出",
              start,
            )
            None
          } else {
            self.depth = self.depth + 1
            let items = self.parse_array()
            self.depth = self.depth - 1
            match items {
              Some(items) => Some({ pos, value: VArr(items), })
              None => None
            }
          }
        '"' =>
          match self.parse_string() {
            Some(s) => Some({ pos, value: VStr(s), })
            None => None
          }
        't' =>
          if self.consume_literal("true") {
            Some({ pos, value: VBool(true), })
          } else {
            None
          }
        'f' =>
          if self.consume_literal("false") {
            Some({ pos, value: VBool(false), })
          } else {
            None
          }
        'n' =>
          if self.consume_literal("null") {
            Some({ pos, value: VNull, })
          } else {
            None
          }
        _ =>
          match self.parse_number() {
            Some(raw) => Some({ pos, value: VNum(parse_raw_double(raw), raw), })
            None => None
          }
      }
  }
}

///|
fn parse_raw_double(raw : String) -> Double {
  @string.parse_double(raw.exact_view()) catch {
    _ => 0.0
  }
}

///|
fn Parser::consume_literal(self : Parser, lit : String) -> Bool {
  let cs = lit.to_array()
  let n = self.cs.length()
  if self.i + cs.length() > n {
    self.fail("C001", "期望 \"" + lit + "\"，但输入已结束", self.i)
    return false
  }
  let mut k = 0
  while k < cs.length() {
    if self.cs[self.i + k] != cs[k] {
      self.fail("C001", "期望 \"" + lit + "\"", self.i)
      return false
    }
    k = k + 1
  }
  self.i = self.i + cs.length()
  true
}

///|
fn Parser::parse_object(self : Parser) -> Array[Member]? {
  let open = self.i
  if !self.expect('{') {
    return None
  }
  let members : Array[Member] = []
  self.skip_ws()
  match self.peek() {
    Some('}') => {
      self.i = self.i + 1
      return Some(members)
    }
    _ => ()
  }
  let mut looping = true
  while looping {
    self.skip_ws()
    let key_pos = self.sm.pos_at(self.i)
    let key = match self.parse_string() {
      Some(k) => k
      None => {
        if !self.failed {
          self.fail("C001", "对象的键必须是字符串", self.i)
        }
        return None
      }
    }
    self.skip_ws()
    if !self.expect(':') {
      return None
    }
    let value = match self.parse_value() {
      Some(v) => v
      None => return None
    }
    members.push({ key, key_pos, value, })
    self.skip_ws()
    match self.peek() {
      Some(',') => self.i = self.i + 1
      Some('}') => {
        self.i = self.i + 1
        looping = false
      }
      Some(_) => {
        self.fail("C001", "对象成员之间需要 ',' 或 '}'", self.i)
        return None
      }
      None => {
        self.fail("C001", "对象没有闭合（缺少 '}'）", open)
        return None
      }
    }
  }
  Some(members)
}

///|
fn Parser::parse_array(self : Parser) -> Array[Node]? {
  let open = self.i
  if !self.expect('[') {
    return None
  }
  let items : Array[Node] = []
  self.skip_ws()
  match self.peek() {
    Some(']') => {
      self.i = self.i + 1
      return Some(items)
    }
    _ => ()
  }
  let mut looping = true
  while looping {
    let item = match self.parse_value() {
      Some(v) => v
      None => return None
    }
    items.push(item)
    self.skip_ws()
    match self.peek() {
      Some(',') => self.i = self.i + 1
      Some(']') => {
        self.i = self.i + 1
        looping = false
      }
      Some(_) => {
        self.fail("C001", "数组元素之间需要 ',' 或 ']'", self.i)
        return None
      }
      None => {
        self.fail("C001", "数组没有闭合（缺少 ']'）", open)
        return None
      }
    }
  }
  Some(items)
}

///|
fn Parser::parse_string(self : Parser) -> String? {
  let open = self.i
  if !self.expect('"') {
    return None
  }
  let buf = StringBuilder()
  while true {
    if self.at_end() {
      self.fail("C001", "字符串没有闭合（缺少 '\"'）", open)
      return None
    }
    let c = self.cs[self.i]
    if c == '"' {
      self.i = self.i + 1
      return Some(buf.to_string())
    }
    if c == '\n' {
      self.fail(
        "C001",
        "字符串里不能直接出现换行（需要写成 \\n）",
        self.i,
      )
      return None
    }
    if c == '\\' {
      let esc_off = self.i
      self.i = self.i + 1
      if self.at_end() {
        self.fail("C001", "转义符后输入已结束", esc_off)
        return None
      }
      match self.cs[self.i] {
        '"' => {
          buf.write_char('"')
          self.i = self.i + 1
        }
        '\\' => {
          buf.write_char('\\')
          self.i = self.i + 1
        }
        '/' => {
          buf.write_char('/')
          self.i = self.i + 1
        }
        'b' => {
          buf.write_char('\u0008')
          self.i = self.i + 1
        }
        'f' => {
          buf.write_char('\u000C')
          self.i = self.i + 1
        }
        'n' => {
          buf.write_char('\n')
          self.i = self.i + 1
        }
        'r' => {
          buf.write_char('\r')
          self.i = self.i + 1
        }
        't' => {
          buf.write_char('\t')
          self.i = self.i + 1
        }
        'u' => {
          let code = self.parse_hex4()
          match code {
            Some(cp) =>
              // 代理对：\uD83D\uDE00 这类
              if cp >= 0xD800 && cp <= 0xDBFF {
                let save = self.i
                if self.i + 1 < self.cs.length() &&
                  self.cs[self.i] == '\\' &&
                  self.cs[self.i + 1] == 'u' {
                  self.i = self.i + 2
                  match self.parse_hex4_raw() {
                    Some(low) =>
                      if low >= 0xDC00 && low <= 0xDFFF {
                        let combined = 0x10000 +
                          ((cp - 0xD800) << 10) +
                          (low - 0xDC00)
                        buf.write_char(Int32::unsafe_to_char(combined))
                      } else {
                        buf.write_char('\uFFFD')
                        buf.write_char(Int32::unsafe_to_char(low))
                      }
                    None => buf.write_char('\uFFFD')
                  }
                } else {
                  self.i = save
                  buf.write_char('\uFFFD')
                }
              } else if cp >= 0xDC00 && cp <= 0xDFFF {
                buf.write_char('\uFFFD')
              } else {
                buf.write_char(Int32::unsafe_to_char(cp))
              }
            None => return None
          }
        }
        other => {
          self.fail("C001", "未知转义 \\" + other.to_string(), esc_off)
          return None
        }
      }
    } else {
      if c.to_int() < 32 {
        self.fail("C001", "字符串中的控制字符必须转义", self.i)
        return None
      }
      buf.write_char(c)
      self.i = self.i + 1
    }
  }
  None
}

///|
fn Parser::parse_hex4(self : Parser) -> Int32? {
  // 当前位置是 'u'
  let kw = self.i
  self.i = self.i + 1
  match self.parse_hex4_raw() {
    Some(v) => Some(v)
    None => {
      if !self.failed {
        self.fail("C001", "\\u 后面需要 4 位十六进制", kw)
      }
      None
    }
  }
}

///|
fn Parser::parse_hex4_raw(self : Parser) -> Int32? {
  let n = self.cs.length()
  if self.i + 4 > n {
    self.fail(
      "C001",
      "\\u 后面需要 4 位十六进制，输入提前结束",
      self.i,
    )
    return None
  }
  let mut v = 0
  let mut k = 0
  while k < 4 {
    let c = self.cs[self.i + k]
    let d = if c >= '0' && c <= '9' {
      c.to_int() - '0'.to_int()
    } else if c >= 'a' && c <= 'f' {
      c.to_int() - 'a'.to_int() + 10
    } else if c >= 'A' && c <= 'F' {
      c.to_int() - 'A'.to_int() + 10
    } else {
      -1
    }
    if d < 0 {
      self.fail("C001", "\\u 后面需要 4 位十六进制", self.i)
      return None
    }
    v = v * 16 + d
    k = k + 1
  }
  self.i = self.i + 4
  Some(v)
}

///|
pub fn is_json_number(s : String) -> Bool {
  @contract.is_json_number(s)
}

///|
fn is_num_char(c : Char) -> Bool {
  (c >= '0' && c <= '9') ||
  c == '-' ||
  c == '+' ||
  c == '.' ||
  c == 'e' ||
  c == 'E'
}

///|
fn Parser::parse_number(self : Parser) -> String? {
  let start = self.i
  let n = self.cs.length()
  while self.i < n && is_num_char(self.cs[self.i]) {
    self.i = self.i + 1
  }
  if self.i == start {
    self.fail("C001", "这里需要一个 JSON 值", start)
    return None
  }
  let raw = String::from_array(self.cs[start:self.i])
  if !is_json_number(raw) {
    self.fail("C001", "无效 JSON 数字", start)
    return None
  }
  let ok = @string.parse_double(raw.exact_view()).is_finite() catch {
    _ => false
  }
  if !ok {
    self.fail("C001", "数字写法不合法 \"" + raw + "\"", start)
    return None
  }
  Some(raw)
}

///|
/// 从 0 到结尾完整解析一份文本。多余的非空白字符会被判为错误。
fn parse_whole(text : String) -> Result[Node, Array[@diag.Diag]] {
  let p = Parser::new(text)
  p.skip_ws()
  if p.at_end() {
    return Err([
      @diag.Diag::error_at(
        "C001",
        "输出为空，里面没有 JSON",
        p.sm.pos_at(p.i),
      ),
    ])
  }
  let node = match p.parse_value() {
    Some(v) => v
    None => return Err([@diag.Diag::error_at(p.err_code, p.err_msg, p.err_pos)])
  }
  p.skip_ws()
  if !p.at_end() {
    return Err([
      @diag.Diag::error_at(
        "C001",
        "JSON 结束后还有多余内容（R1）",
        p.sm.pos_at(p.i),
      ),
    ])
  }
  Ok(node)
}

///|
/// These separators apply only to the wrapper around an extracted value.
/// Do not normalize JSON strings or the input used for exact snapshots.
fn fragment_space(ch : Char) -> Bool {
  // Default_Ignorable_Code_Point, including bidi marks, selectors and tags.
  // The JS integration test checks all such code points against Unicode.
  match ch.to_int() {
    0x00ad
    | 0x034f
    | 0x061c
    | 0x115f..<=0x1160
    | 0x17b4..<=0x17b5
    | 0x180b..<=0x180f
    | 0x200b..<=0x200f
    | 0x202a..<=0x202e
    | 0x2060..<=0x206f
    | 0x3164
    | 0xfe00..<=0xfe0f
    | 0xfeff
    | 0xffa0
    | 0xfff0..<=0xfff8
    | 0x1bca0..<=0x1bca3
    | 0x1d173..<=0x1d17a
    | 0xe0000..<=0xe0fff => true
    _ => ch.is_whitespace()
  }
}

///|
fn fragment_separator(ch : Char) -> Bool {
  match ch {
    ',' | '，' | ';' | '；' | '`' | '、' => true
    '\n' | '\r' => false
    _ => fragment_space(ch)
  }
}

///|
fn scalar_start(ch : Char) -> Bool {
  ch == '"' ||
  ch == 't' ||
  ch == 'f' ||
  ch == 'n' ||
  ch == '-' ||
  (ch >= '0' && ch <= '9')
}

///|
/// The first scalar has already been parsed. Only reject a whole line of
/// scalar tokens, so that "3, 4 items checked" still counts as prose.
fn scalar_tail(p : Parser, stop : Int32) -> Bool {
  while p.i < stop {
    while p.i < stop && fragment_separator(p.cs[p.i]) {
      p.i += 1
    }
    if p.i == stop || p.cs[p.i] == '\n' || p.cs[p.i] == '\r' {
      return true
    }
    // Complete strings and literals may be concatenated without a separator.
    if !scalar_start(p.cs[p.i]) || p.parse_value() is None || p.i > stop {
      return false
    }
  }
  true
}

///|
/// Check each colon independently of the prose or other values preceding it.
/// Stop at the closest unescaped delimiter, including quote styles repair
/// would normalize. Never scan into the extracted object's own strings.
fn detached_key(
  cs : Array[Char],
  start : Int32,
  colon : Int32,
  stop : Int32,
  keys : Map[String, Bool],
) -> Int32? {
  let mut end = colon - 1
  while end >= start && fragment_space(cs[end]) {
    end -= 1
  }
  if end < start {
    return None
  }
  let close = cs[end]
  let open = match close {
    '"' | '\'' => close
    '”' => '“'
    _ => {
      // Unquoted labels need a known key or a clear field delimiter. Ordinary
      // headings such as "结果：" before the object are still prose.
      let mut value = colon + 1
      while value < stop && fragment_space(cs[value]) {
        value += 1
      }
      if value == stop {
        return None
      }
      let mut head = end
      while head > start &&
            !fragment_separator(cs[head - 1]) &&
            !fragment_space(cs[head - 1]) &&
            cs[head - 1] != ':' &&
            cs[head - 1] != '：' {
        head -= 1
      }
      let mut before = head
      while before > start && fragment_space(cs[before - 1]) {
        before -= 1
      }
      let comma_field = before > start &&
        (cs[before - 1] == ',' || cs[before - 1] == '，') &&
        scalar_start(cs[value])
      return if comma_field ||
        keys.contains(String::from_array(cs[head:end + 1])) {
        Some(head)
      } else {
        None
      }
    }
  }
  let mut i = end
  while i >= start && cs[i] != '\n' && cs[i] != '\r' {
    if cs[i] == open || cs[i] == close {
      let mut j = i
      while j > start && cs[j - 1] == '\\' {
        j -= 1
      }
      let escaped = (i - j) % 2 == 1
      if i == end && escaped {
        return None
      }
      if i != end && !escaped {
        return if cs[i] == open { Some(i) } else { None }
      }
      i = j
    }
    i -= 1
  }
  None
}

///|
/// Inspect one side of an extracted value. Reuse the parser's character
/// array and source map. Its cursor is scratch space after extraction.
fn extra_fragment(
  p : Parser,
  start : Int32,
  stop : Int32,
  keys : Map[String, Bool],
) -> @diag.Diag? {
  let mut boundary = true
  for i = start; i < stop; i = i + 1 {
    let ch = p.cs[i]
    if ch == '\n' || ch == '\r' {
      boundary = true
      continue
    }
    if fragment_separator(ch) {
      continue
    }
    if (ch == ':' || ch == '：') &&
      detached_key(p.cs, start, i, stop, keys) is Some(key) {
      return Some(
        @diag.Diag::error_at(
          "C014",
          "JSON 之外还有独立字段，请核对完整结果",
          p.sm.pos_at(key),
        ),
      )
    }
    if ch == '}' || ch == ']' {
      return Some(
        @diag.Diag::error_at(
          "C014",
          "JSON 之外有多余的闭括号，请核对完整结果",
          p.sm.pos_at(i),
        ),
      )
    }
    // Brackets anywhere in the wrapper are suspect. Probe scalars only
    // at its edge or a line start so ordinary prose can contain numbers.
    let container = ch == '{' || ch == '['
    let probe = boundary && scalar_start(ch)
    boundary = false
    if !container && !probe {
      continue
    }
    p.i = i
    p.failed = false
    p.depth = 0
    let complete = p.parse_value() is Some(_) && p.i <= stop
    if container && !complete {
      return Some(
        @diag.Diag::error_at(
          "C014",
          "JSON 之外还有未能确认的结构片段",
          p.sm.pos_at(i),
        ),
      )
    }
    if !complete || (!container && !scalar_tail(p, stop)) {
      continue
    }
    return Some(
      @diag.Diag::error_at(
        "C014",
        "同一输出包含多个 JSON 值",
        p.sm.pos_at(i),
      ),
    )
  }
  None
}

///|
/// 从 start 处开始解析一个值，允许后面还有别的东西（围栏 / 说明文字）。
fn parse_prefix(
  text : String,
  start : Int32,
  fields : Array[@contract.Field],
) -> Result[Node, Array[@diag.Diag]] {
  let p = Parser::new(text)
  p.i = start
  p.skip_ws()
  if p.at_end() {
    return Err([
      @diag.Diag::error_at(
        "C001",
        "输出为空，里面没有 JSON",
        p.sm.pos_at(p.i),
      ),
    ])
  }
  match p.parse_value() {
    Some(v) => {
      let end = p.i
      let keys : Map[String, Bool] = Map([])
      if v.value is VObj(members) {
        for m in members {
          keys[m.key] = true
        }
      }
      // Even an absent optional field can carry a conflicting assignment
      // outside the object. Keep its declared top-level key for this check.
      for f in fields {
        if f.name.has_prefix("/") {
          for raw in f.name[1:].split("/") {
            let key = raw
              .to_owned()
              .replace_all(old="~1", new="/")
              .replace_all(old="~0", new="~")
            keys[key] = true
            break
          }
        } else {
          keys[f.name] = true
        }
      }
      if extra_fragment(p, 0, start, keys) is Some(d) {
        return Err([d])
      }
      if extra_fragment(p, end, p.cs.length(), keys) is Some(d) {
        return Err([d])
      }
      Ok(v)
    }
    None => Err([@diag.Diag::error_at(p.err_code, p.err_msg, p.err_pos)])
  }
}

///|
/// 找 ``` 围栏里正文的起始偏移。没找到返回 None。
fn find_fence_start(cs : Array[Char]) -> Int32? {
  let n = cs.length()
  let mut i = 0
  while i + 2 < n {
    if cs[i] == '`' && cs[i + 1] == '`' && cs[i + 2] == '`' {
      // 跳过 ``` 和可选的 json 标记，直到换行
      let mut j = i + 3
      while j < n && cs[j] != '\n' {
        j = j + 1
      }
      if j >= n {
        return None
      }
      return Some(j + 1)
    }
    i = i + 1
  }
  None
}

///|
/// 找第一个 '{' 或 '[' 的位置（用于「说明文字里夹着 JSON」）。
fn find_first_bracket(cs : Array[Char]) -> Int32? {
  let mut i = 0
  while i < cs.length() {
    let c = cs[i]
    if c == '{' || c == '[' {
      return Some(i)
    }
    i = i + 1
  }
  None
}

///|
/// R1 的入口：能解析就解析，能识别包裹就识别包裹，都不行就把最完整的错误报上去。
pub fn parse_json_document(
  text : String,
) -> Result[ParsedDoc, Array[@diag.Diag]] {
  parse_for_fields(text, [])
}

///|
fn parse_for_fields(
  text : String,
  fields : Array[@contract.Field],
) -> Result[ParsedDoc, Array[@diag.Diag]] {
  let first_err = match parse_whole(text) {
    Ok(node) => return Ok({ node, wrap: None, })
    Err(e) => e
  }
  let cs = text.to_array()
  match find_fence_start(cs) {
    Some(start) =>
      match parse_prefix(text, start, fields) {
        Ok(node) => return Ok({ node, wrap: Some(Wrap::Fenced), })
        Err(ds) => if ds[0].code == "C014" { return Err(ds) }
      }
    None => ()
  }
  match find_first_bracket(cs) {
    Some(start) =>
      match parse_prefix(text, start, fields) {
        Ok(node) => return Ok({ node, wrap: Some(Wrap::Extracted), })
        Err(ds) => if ds[0].code == "C014" { return Err(ds) }
      }
    None => ()
  }
  Err(first_err)
}

///|
/// 值的中文类型名，报错时用。
pub fn value_kind(value : Value) -> String {
  match value {
    VNull => "null"
    VBool(_) => "bool"
    VNum(_, _) => "number"
    VStr(_) => "string"
    VArr(_) => "array"
    VObj(_) => "object"
  }
}
