///|
/// Delimiters and physical line breaks matter only outside quoted cells.
/// The first unquoted comma/tab fixes the dialect for the whole sheet.
priv struct SheetReader {
  chars : Array[Char]
  mut pos : Int32
  mut line : Int32
  mut separator : Char?
}

///|
priv enum SheetCell {
  Plain
  Quoted
  Closed
}

///|
/// Consume one logical record. An empty array denotes a blank physical
/// line. Four explicitly empty cells are a record with a missing ID.
fn SheetReader::record(self : SheetReader) -> Result[Array[String], String] {
  let cells : Array[String] = []
  let cell = StringBuilder()
  let mut units = 0
  let mut state = Plain
  while self.pos < self.chars.length() {
    let c = self.chars[self.pos]
    self.pos += 1
    let crlf = c == '\r' &&
      self.pos < self.chars.length() &&
      self.chars[self.pos] == '\n'
    if crlf {
      self.pos += 1
    }
    let newline = c == '\r' || c == '\n'
    if newline {
      self.line += 1
    }
    if state is Quoted {
      if c == '"' {
        if self.pos < self.chars.length() && self.chars[self.pos] == '"' {
          self.pos += 1
        } else {
          state = Closed
          continue
        }
      }
    } else {
      if self.separator is None && (c == ',' || c == '\t') {
        self.separator = Some(c)
      }
      if newline {
        break
      }
      if self.separator == Some(c) {
        cells.push(
          cell.to_string().trim_by(ch => ch.is_whitespace()).to_owned(),
        )
        if cells.length() >= 4 {
          return Err("超过 4 列，请检查分隔符和双引号。")
        }
        cell.reset()
        units = 0
        state = Plain
        continue
      }
      if state is Closed {
        return Err("闭合双引号后只能接分隔符或换行。")
      }
      if c == '"' {
        if !cell.is_empty() {
          return Err("双引号只能出现在单元格开头。")
        }
        state = Quoted
        continue
      }
    }
    // Bound the decoded cell before trimming. Do not normalize line
    // breaks or truncate a supplementary Unicode character.
    units += c.utf16_len()
    cell.write_char(c)
    if crlf {
      units += 1
      cell.write_char('\n')
    }
    if units > 4096 {
      return Err("单格内容超过 4096 个 UTF-16 单元。")
    }
  }
  if state is Quoted {
    return Err("双引号没有闭合。")
  }
  let final_cell = cell.to_string().trim_by(ch => ch.is_whitespace())
  if !cells.is_empty() || !(state is Plain) || !final_cell.is_empty() {
    cells.push(final_cell.to_owned())
  }
  Ok(cells)
}

///|
fn sheet_error(line : Int32, reason : String) -> Json {
  { "error": @json.to_json("第 \{line} 行\{reason}") }
}

///|
fn parse_sheet(text : String) -> Json {
  if text.length() > 131072 {
    return {
      "error": "表格超过 131072 个 UTF-16 单元，请分批粘贴。",
    }
  }
  let reader : SheetReader = {
    chars: text.to_array(),
    pos: if text.has_prefix("\u{feff}") {
      1
    } else {
      0
    },
    line: 1,
    separator: None,
  }
  let rows : Array[Json] = []
  let ids : Map[String, Int32] = Map([])
  let mut header_line = 0
  while reader.pos < reader.chars.length() {
    let start = reader.line
    let cells = match reader.record() {
      Ok(cells) => cells
      Err(reason) => return sheet_error(start, reason)
    }
    if cells.is_empty() {
      continue
    }
    if header_line == 0 {
      match cells {
        ["编号", "正确值", "旧版", "新版"]
        | ["id", "expected", "before", "after"] => {
          header_line = start
          continue
        }
        _ =>
          return sheet_error(
            start, "表头应为“编号,正确值,旧版,新版”或“id,expected,before,after”。",
          )
      }
    }
    guard cells is [id, expected, before, after] else {
      return sheet_error(
        start, "需要 4 列，请检查分隔符，空值也要保留这一列。",
      )
    }
    if rows.length() >= 500 {
      return sheet_error(
        start, "超出 500 条数据的限制，请分批粘贴。",
      )
    }
    if id.is_empty() {
      return sheet_error(start, "编号不能为空。")
    }
    if ids.get(id) is Some(first) {
      return sheet_error(
        start,
        "编号重复，首次出现在第 \{first} 行。",
      )
    }
    if expected.is_empty() {
      return sheet_error(start, "正确值不能为空。")
    }
    ids[id] = start
    rows.push({
      "line": @json.to_json(start),
      "id": @json.to_json(id),
      "expected": @json.to_json(expected),
      "before": @json.to_json(before),
      "after": @json.to_json(after),
    })
  }
  if header_line == 0 {
    return { "error": "请粘贴带表头的四列表格。" }
  }
  if rows.is_empty() {
    return sheet_error(header_line, "表头后至少需要一行数据。")
  }
  { "rows": Json::array(rows) }
}

///|
#export_name("read_sheet")
pub fn read_sheet() -> Int32 {
  emit(parse_sheet(take()))
}
