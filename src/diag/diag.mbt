// src/diag —— 诊断：位置、严重度、错误码、人可读渲染。
//
// 约定（写进 README）：
//   offset  0-based 字符偏移（按 Unicode 码点计，不是字节）
//   line    1-based
//   column  1-based，按字符计
//
// 错误码分配：
//   P0xx  契约文件解析（compile_contract）
//   C0xx  输出检查（check）

///|
/// 源文本里的一个位置。offset 按字符（码点）计。
#derive(Debug, Eq)
pub(all) struct Pos {
  offset : Int32
  line : Int32
  column : Int32
}

///|
pub fn Pos::new(offset : Int32, line : Int32, column : Int32) -> Pos {
  { offset, line, column, }
}

///|
pub fn Pos::first() -> Pos {
  { offset: 0, line: 1, column: 1, }
}

///|
#derive(Debug, Eq)
pub(all) enum Severity {
  Error
  Warning
  Info
}

///|
pub fn Severity::label(self : Severity) -> String {
  match self {
    Error => "error"
    Warning => "warning"
    Info => "info"
  }
}

///|
/// 一条诊断。pos 为 None 表示这条诊断与具体字符位置无关。
#derive(Debug, Eq)
pub(all) struct Diag {
  code : String
  msg : String
  pos : Pos?
  severity : Severity
}

///|
pub fn Diag::error(code : String, msg : String) -> Diag {
  { code, msg, pos: None, severity: Severity::Error, }
}

///|
pub fn Diag::warning(code : String, msg : String) -> Diag {
  { code, msg, pos: None, severity: Severity::Warning, }
}

///|
pub fn Diag::error_at(code : String, msg : String, pos : Pos) -> Diag {
  { code, msg, pos: Some(pos), severity: Severity::Error, }
}

///|
pub fn Diag::warning_at(code : String, msg : String, pos : Pos) -> Diag {
  { code, msg, pos: Some(pos), severity: Severity::Warning, }
}

///|
pub fn Diag::info_at(code : String, msg : String, pos : Pos) -> Diag {
  { code, msg, pos: Some(pos), severity: Severity::Info, }
}

///|
/// 渲染成一行人可读文本：`error[C003] 3:5 缺少必需字段 "title"`。
pub fn Diag::render(self : Diag) -> String {
  let head = self.severity.label() + "[" + self.code + "] "
  match self.pos {
    Some(p) =>
      head + p.line.to_string() + ":" + p.column.to_string() + " " + self.msg
    None => head + self.msg
  }
}

///|
/// 多条诊断逐行渲染。
pub fn render_all(diags : Array[Diag]) -> String {
  let buf = StringBuilder()
  for i, d in diags {
    if i > 0 {
      buf.write_char('\n')
    }
    buf.write_string(d.render())
  }
  buf.to_string()
}

///|
pub fn count_of(diags : Array[Diag], sev : Severity) -> Int32 {
  let mut n = 0
  for d in diags {
    if d.severity == sev {
      n = n + 1
    }
  }
  n
}

///|
pub fn has_error(diags : Array[Diag]) -> Bool {
  count_of(diags, Severity::Error) > 0
}

///|
/// 字符偏移 → 行列。构造一次，O(n) 内存，之后 O(1) 查询。
/// 两个解析器（.pcontract、JSON）共用。
pub(all) struct SourceMap {
  lines : Array[Int32]
  columns : Array[Int32]
}

///|
pub fn SourceMap::new(text : String) -> SourceMap {
  let chars = text.to_array()
  let lines : Array[Int32] = []
  let columns : Array[Int32] = []
  let mut line = 1
  let mut column = 1
  for ch in chars {
    lines.push(line)
    columns.push(column)
    if ch == '\n' {
      line = line + 1
      column = 1
    } else {
      column = column + 1
    }
  }
  // EOF has its own position, including after a final line break.
  lines.push(line)
  columns.push(column)
  { lines, columns, }
}

///|
/// 越界时夹到最后一个位置之后（便于报「文件意外结束」这类诊断）。
pub fn SourceMap::pos_at(self : SourceMap, offset : Int32) -> Pos {
  let n = self.lines.length()
  if n == 0 {
    return Pos::new(0, 1, 1)
  }
  if offset < 0 {
    return Pos::new(0, self.lines[0], self.columns[0])
  }
  if offset >= n {
    return Pos::new(n - 1, self.lines[n - 1], self.columns[n - 1])
  }
  Pos::new(offset, self.lines[offset], self.columns[offset])
}

///|
pub fn SourceMap::len(self : SourceMap) -> Int32 {
  if self.lines.is_empty() {
    0
  } else {
    self.lines.length() - 1
  }
}

///|
/// 把可能很长的原文裁剪到 limit 个字符，末尾标出原始长度。
/// 错误信息里回显用户输入是必要的（不然不知道哪错了），但不能把 1 MB 的
/// 一整行 JSON 原样塞进诊断——那样终端会被刷爆，人也读不出重点。
pub fn clip(text : String, limit : Int32) -> String {
  let n = text.char_length()
  if n <= limit {
    return text
  }
  let cs = text.to_array()
  let buf = StringBuilder()
  let mut i = 0
  while i < limit && i < cs.length() {
    buf.write_char(cs[i])
    i = i + 1
  }
  buf.write_string("…（共 " + n.to_string() + " 字符，已截断）")
  buf.to_string()
}
