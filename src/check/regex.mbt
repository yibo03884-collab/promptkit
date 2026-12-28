///|
/// R6 用的小型正则引擎：Thompson NFA，只支持契约里真正用得到的子集。
///
/// 支持：
///   - 字面量、`.`（任意一个字符）
///   - 锚点 `^` `$`（只认整串首尾，不认多行模式）
///   - 转义类 `\d \D \w \W \s \S`、控制字符 `\n \t \r`、`\uXXXX`、`\\` `\.` 等字面转义
///   - 字符类 `[abc]` `[a-z]` `[^0-9]`（类内支持 `\d \D \w \W \s \S` 与 `\-` `\]`）
///   - 分组 `(...)`、选择 `|`
///   - 量词 `*` `+` `?` `{n}` `{n,}` `{n,m}`
///
/// 明确不支持：反向引用、lookahead / lookbehind、命名分组、内联标志 `(?i)`。
priv enum RxNode {
  NChar(Char)
  NAny
  NClass(Array[(Int32, Int32)], Bool)
  NStart
  NEnd
  NGroup(Array[RxNode])
  NAlt(Array[Array[RxNode]])
  NRep(Array[RxNode], Int32, Int32?)
}

///|
fn digit_ranges() -> Array[(Int32, Int32)] {
  [(48, 57)]
}

///|
fn word_ranges() -> Array[(Int32, Int32)] {
  [(48, 57), (65, 90), (95, 95), (97, 122)]
}

///|
fn space_ranges() -> Array[(Int32, Int32)] {
  [(9, 13), (32, 32)]
}

///|
/// Only used on the ordered, non-overlapping built-in ranges above.
/// Expand a complement before unioning it with other class members.
fn complement_ranges(ranges : Array[(Int32, Int32)]) -> Array[(Int32, Int32)] {
  let result = []
  let mut next = 0
  for (lo, hi) in ranges {
    if next < lo {
      result.push((next, lo - 1))
    }
    next = hi + 1
  }
  if next <= 0x10ffff {
    result.push((next, 0x10ffff))
  }
  result
}

///|
priv enum ClassItem {
  Literal(Char)
  Ranges(Array[(Int32, Int32)])
}

///|
fn Rx::hex4(self : Rx) -> Int32? {
  let mut value = 0
  for _ in 0..<4 {
    guard self.peek() is Some(ch) else { return None }
    let digit = match ch {
      '0'..<='9' => ch.to_int() - 48
      'A'..<='F' => ch.to_int() - 55
      'a'..<='f' => ch.to_int() - 87
      _ => return None
    }
    value = value * 16 + digit
    self.eat()
  }
  Some(value)
}

///|
fn Rx::unicode_literal(self : Rx) -> Result[ClassItem, String] {
  guard self.hex4() is Some(first) else {
    return Err("正则 \\u 后面需要 4 位十六进制")
  }
  let cp = if first >= 0xd800 && first <= 0xdbff {
    guard self.peek() is Some('\\') else {
      return Err("正则缺少低代理项")
    }
    self.eat()
    guard self.peek() is Some('u') else {
      return Err("正则缺少低代理项")
    }
    self.eat()
    guard self.hex4() is Some(low) && low >= 0xdc00 && low <= 0xdfff else {
      return Err("正则的低代理项无效")
    }
    0x10000 + (first - 0xd800) * 1024 + (low - 0xdc00)
  } else {
    first
  }
  guard cp.to_char() is Some(ch) else {
    return Err("正则的 Unicode 转义无效")
  }
  Ok(Literal(ch))
}

///|
/// Read one character or escape in a bracket expression or after an atom's backslash.
fn read_escape(rx : Rx) -> Result[ClassItem, String] {
  guard rx.peek() is Some(esc) else {
    return Err("正则里 `\\` 后面没有字符")
  }
  rx.eat()
  if is_digit_char(esc) {
    return Err("不支持正则反向引用")
  }
  match esc {
    'd' => Ok(Ranges(digit_ranges()))
    'w' => Ok(Ranges(word_ranges()))
    's' => Ok(Ranges(space_ranges()))
    'D' => Ok(Ranges(complement_ranges(digit_ranges())))
    'W' => Ok(Ranges(complement_ranges(word_ranges())))
    'S' => Ok(Ranges(complement_ranges(space_ranges())))
    'n' => Ok(Literal('\n'))
    't' => Ok(Literal('\t'))
    'r' => Ok(Literal('\r'))
    'u' => rx.unicode_literal()
    'a'..<='z' | 'A'..<='Z' => Err("不支持正则转义 \\" + esc.to_string())
    _ => Ok(Literal(esc))
  }
}

///|
fn read_class_item(rx : Rx) -> Result[ClassItem, String] {
  let ch = rx.cs[rx.i]
  rx.eat()
  if ch == '\\' {
    read_escape(rx)
  } else {
    Ok(Literal(ch))
  }
}

///|
fn class_hit(ranges : Array[(Int32, Int32)], negated : Bool, c : Char) -> Bool {
  let v = c.to_int()
  for (lo, hi) in ranges {
    if v >= lo && v <= hi {
      return !negated
    }
  }
  negated
}

///|
priv struct Rx {
  cs : Array[Char]
  mut i : Int32
  mut depth : Int32
}

///|
fn Rx::new(p : String) -> Rx {
  { cs: p.to_array(), i: 0, depth: 0, }
}

///|
fn Rx::at_end(self : Rx) -> Bool {
  self.i >= self.cs.length()
}

///|
fn Rx::peek(self : Rx) -> Char? {
  if self.at_end() {
    None
  } else {
    Some(self.cs[self.i])
  }
}

///|
fn Rx::eat(self : Rx) -> Unit {
  self.i = self.i + 1
}

///|
fn is_digit_char(c : Char) -> Bool {
  let v = c.to_int()
  v >= 48 && v <= 57
}

///|
fn parse_digits(rx : Rx, what : String) -> Result[Int32, String] {
  if rx.at_end() || !is_digit_char(rx.cs[rx.i]) {
    return Err("正则里 " + what + " 需要数字")
  }
  let mut n = 0
  while !rx.at_end() && is_digit_char(rx.cs[rx.i]) {
    n = n * 10 + (rx.cs[rx.i].to_int() - 48)
    if n > 4096 {
      return Err("正则次数超过 4096")
    }
    rx.eat()
  }
  Ok(n)
}

///|
/// 解析一个字符类，进入时 rx 停在 `[` 上。
fn parse_class(rx : Rx) -> Result[RxNode, String] {
  rx.eat()
  let mut negated = false
  if rx.peek() is Some(c) {
    if c == '^' {
      negated = true
      rx.eat()
    }
  }
  let items : Array[(Int32, Int32)] = []
  let mut closed = false
  while !rx.at_end() {
    if rx.cs[rx.i] == ']' {
      rx.eat()
      closed = true
      break
    }
    let item = match read_class_item(rx) {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    // A trailing hyphen is literal. Range endpoints must each be one code point.
    if rx.i + 1 < rx.cs.length() && rx.cs[rx.i] == '-' && rx.cs[rx.i + 1] != ']' {
      rx.eat()
      let end = match read_class_item(rx) {
        Ok(v) => v
        Err(e) => return Err(e)
      }
      guard item is Literal(lo) && end is Literal(hi) else {
        return Err(
          "正则字符类区间两端必须是单个字符，字面连字符请写 \\-",
        )
      }
      if hi.to_int() < lo.to_int() {
        return Err(
          "正则字符类区间 [" +
          lo.to_string() +
          "-" +
          hi.to_string() +
          "] 起点大于终点",
        )
      }
      items.push((lo.to_int(), hi.to_int()))
    } else {
      match item {
        Literal(c) => items.push((c.to_int(), c.to_int()))
        Ranges(rs) =>
          for r in rs {
            items.push(r)
          }
      }
    }
  }
  if !closed {
    return Err("正则里 `[` 没有配对的 `]`")
  }
  if items.length() == 0 {
    return Err("正则里 `[]` 是空字符类")
  }
  Ok(NClass(items, negated))
}

///|
/// 解析一个原子；返回 None 表示后面已经没有可解析的东西（到了末尾或 `)` / `|`）。
fn parse_atom(rx : Rx) -> Result[RxNode?, String] {
  if rx.at_end() {
    return Ok(None)
  }
  let c = rx.cs[rx.i]
  if c == ')' || c == '|' {
    return Ok(None)
  }
  if c == '(' {
    rx.eat()
    if rx.depth >= 48 {
      return Err("正则分组超过 48 层")
    }
    rx.depth += 1
    let inner = match parse_alt(rx) {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    rx.depth -= 1
    match rx.peek() {
      Some(x) =>
        if x == ')' {
          rx.eat()
        } else {
          return Err("正则里 `(` 没有配对的 `)`")
        }
      None => return Err("正则里 `(` 没有配对的 `)`")
    }
    return Ok(Some(NGroup(inner)))
  }
  if c == '[' {
    let node = match parse_class(rx) {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    return Ok(Some(node))
  }
  rx.eat()
  if c == '.' {
    return Ok(Some(NAny))
  }
  if c == '^' {
    return Ok(Some(NStart))
  }
  if c == '$' {
    return Ok(Some(NEnd))
  }
  if c == '\\' {
    return match read_escape(rx) {
      Ok(Literal(ch)) => Ok(Some(NChar(ch)))
      Ok(Ranges(rs)) => Ok(Some(NClass(rs, false)))
      Err(e) => Err(e)
    }
  }
  Ok(Some(NChar(c)))
}

///|
/// 原子后面跟量词时套一层 NRep。
fn parse_quant(rx : Rx, atom : RxNode) -> Result[RxNode, String] {
  let body : Array[RxNode] = [atom]
  match rx.peek() {
    Some(q) =>
      if q == '*' {
        rx.eat()
        return Ok(NRep(body, 0, None))
      } else if q == '+' {
        rx.eat()
        return Ok(NRep(body, 1, None))
      } else if q == '?' {
        rx.eat()
        return Ok(NRep(body, 0, Some(1)))
      } else if q == '{' {
        rx.eat()
        let lo = match parse_digits(rx, "`{n}`") {
          Ok(v) => v
          Err(e) => return Err(e)
        }
        let mut hi : Int32? = Some(lo)
        if rx.peek() is Some(c) {
          if c == ',' {
            rx.eat()
            if rx.peek() is Some(c2) {
              if c2 == '}' {
                hi = None
              } else {
                let h = match parse_digits(rx, "`{n,m}`") {
                  Ok(v) => v
                  Err(e) => return Err(e)
                }
                hi = Some(h)
              }
            } else {
              hi = None
            }
          }
        }
        match rx.peek() {
          Some(c3) =>
            if c3 == '}' {
              rx.eat()
            } else {
              return Err("正则量词 `{...}` 缺少 `}`")
            }
          None => return Err("正则量词 `{...}` 缺少 `}`")
        }
        match hi {
          Some(h) =>
            if h < lo {
              return Err("正则量词 {n,m} 里 m 小于 n")
            }
          None => ()
        }
        return Ok(NRep(body, lo, hi))
      } else {
        ()
      }
    None => ()
  }
  Ok(atom)
}

///|
fn parse_concat(rx : Rx) -> Result[Array[RxNode], String] {
  let out : Array[RxNode] = []
  while true {
    if rx.at_end() {
      break
    }
    let c = rx.cs[rx.i]
    if c == ')' || c == '|' {
      break
    }
    if c == '*' || c == '+' || c == '?' {
      return Err(
        "正则里量词 `" + c.to_string() + "` 前面没有可重复的内容",
      )
    }
    if c == '{' {
      return Err("正则里量词 `{` 前面没有可重复的内容")
    }
    let atom = match parse_atom(rx) {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    match atom {
      Some(a) => {
        let wrapped = match parse_quant(rx, a) {
          Ok(v) => v
          Err(e) => return Err(e)
        }
        out.push(wrapped)
      }
      None => break
    }
  }
  Ok(out)
}

///|
fn parse_alt(rx : Rx) -> Result[Array[RxNode], String] {
  let branches : Array[Array[RxNode]] = []
  let first = match parse_concat(rx) {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  branches.push(first)
  while rx.peek() is Some(c) && c == '|' {
    rx.eat()
    let next = match parse_concat(rx) {
      Ok(v) => v
      Err(e) => return Err(e)
    }
    branches.push(next)
  }
  if branches.length() == 1 {
    Ok(branches[0])
  } else {
    Ok([NAlt(branches)])
  }
}

///|
fn compile_pattern(p : String) -> Result[Array[RxNode], String] {
  if p.length() > 8192 {
    return Err("正则长度超出限制")
  }
  let rx = Rx::new(p)
  let nodes = match parse_alt(rx) {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  if !rx.at_end() {
    return Err("正则里 `)` 没有配对的 `(`")
  }
  if nodes.length() == 0 {
    return Err("正则是空的")
  }
  Ok(nodes)
}

///|
/// Thompson construction. State 0 accepts. Compile backwards into a shared
/// continuation, so alternatives never copy the remaining expression.
priv enum Step {
  Accept
  Split(Int32, Int32)
  Match(RxNode, Int32)
}

///|
priv struct Program {
  steps : Array[Step]
  mut budget : Int32
}

///|
fn Program::append(self : Program, step : Step) -> Int32 {
  self.steps.push(step)
  self.steps.length() - 1
}

///|
fn Program::lower(self : Program, nodes : Array[RxNode], tail : Int32) -> Int32 {
  let mut next = tail
  let mut i = nodes.length()
  while i > 0 {
    self.budget -= 1
    if self.budget <= 0 {
      return 0
    }
    i -= 1
    match nodes[i] {
      NGroup(inner) => next = self.lower(inner, next)
      NAlt(branches) => {
        let end = next
        for j, branch in branches {
          if self.budget <= 0 {
            return 0
          }
          let start = self.lower(branch, end)
          next = if j == 0 { start } else { self.append(Split(start, next)) }
        }
      }
      NRep(body, lo, hi) => {
        match hi {
          None => {
            let loop_id = self.append(Accept)
            let start = self.lower(body, loop_id)
            self.steps[loop_id] = Split(start, next)
            next = loop_id
          }
          Some(maximum) => {
            let mut count = maximum
            while count > lo && self.budget > 0 {
              let start = self.lower(body, next)
              next = self.append(Split(start, next))
              count -= 1
            }
          }
        }
        let mut n = 0
        while n < lo && self.budget > 0 {
          next = self.lower(body, next)
          n += 1
        }
      }
      atom => next = self.append(Match(atom, next))
    }
  }
  next
}

///|
/// Visit each state once per character, including zero-width loops. Starting
/// another match at every offset implements unanchored search in one pass.
fn regex_search(pattern : String, text : String) -> Result[Bool, String] {
  let nodes = match compile_pattern(pattern) {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let program : Program = { steps: [Accept], budget: 8192, }
  let start = program.lower(nodes, 0)
  if program.budget <= 0 {
    return Err("正则展开超过 8191 个节点")
  }
  let cs = text.to_array()
  let seen = Array::make(program.steps.length(), -1)
  let mut active : Array[Int32] = []
  let mut pending : Array[Int32] = []
  let mut pos = 0
  while pos <= cs.length() {
    active.push(start)
    let mut i = 0
    while i < active.length() {
      let id = active[i]
      i += 1
      if seen[id] == pos {
        continue
      }
      seen[id] = pos
      match program.steps[id] {
        Accept => return Ok(true)
        Split(a, b) => {
          active.push(a)
          active.push(b)
        }
        Match(NStart, next) => if pos == 0 { active.push(next) }
        Match(NEnd, next) => if pos == cs.length() { active.push(next) }
        Match(atom, next) =>
          if pos < cs.length() {
            let hit = match atom {
              NChar(c) => cs[pos] == c
              NAny => true
              NClass(rs, neg) => class_hit(rs, neg, cs[pos])
              _ => false
            }
            if hit {
              pending.push(next)
            }
          }
      }
    }
    active.clear()
    let tmp = active
    active = pending
    pending = tmp
    pos += 1
  }
  Ok(false)
}
