///|
/// R6 用的小型正则引擎：回溯匹配，只支持契约里真正用得到的子集。
///
/// 支持：
///   - 字面量、`.`（任意一个字符）
///   - 锚点 `^` `$`（只认整串首尾，不认多行模式）
///   - 转义类 `\d \D \w \W \s \S`、控制字符 `\n \t \r`、`\\` `\.` 等字面转义
///   - 字符类 `[abc]` `[a-z]` `[^0-9]`（类内支持 `\d \w \s` 与 `\-` `\]`）
///   - 分组 `(...)`、选择 `|`
///   - 量词 `*` `+` `?` `{n}` `{n,}` `{n,m}`（贪婪，失败会回溯）
///
/// 明确不支持：反向引用、lookahead / lookbehind、命名分组、内联标志 `(?i)`。
/// 契约里 99% 的 pattern 是 `^[\u4e00-\u9fa5].*` 这类，够用；不支持的部分会当语法错误报出来。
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
fn escape_set(c : Char) -> Array[(Int32, Int32)]? {
  match c {
    'd' => Some(digit_ranges())
    'w' => Some(word_ranges())
    's' => Some(space_ranges())
    _ => None
  }
}

///|
fn escape_control(c : Char) -> Char? {
  match c {
    'n' => Some('\n')
    't' => Some('\t')
    'r' => Some('\r')
    _ => None
  }
}

///|
fn class_hit(ranges : Array[(Int32, Int32)], negated : Bool, c : Char) -> Bool {
  let v = c.to_int()
  let mut hit = false
  for r in ranges {
    let (lo, hi) = r
    if v >= lo && v <= hi {
      hit = true
    }
  }
  if negated {
    !hit
  } else {
    hit
  }
}

///|
priv struct Rx {
  cs : Array[Char]
  mut i : Int32
}

///|
fn Rx::new(p : String) -> Rx {
  { cs: p.to_array(), i: 0, }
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
    let ch = rx.cs[rx.i]
    if ch == ']' {
      rx.eat()
      closed = true
      break
    }
    rx.eat()
    if ch == '\\' {
      if rx.at_end() {
        return Err("正则字符类里 `\\` 后面没有字符")
      }
      let esc = rx.cs[rx.i]
      rx.eat()
      match escape_set(esc) {
        Some(rs) =>
          for r in rs {
            items.push(r)
          }
        None =>
          match escape_control(esc) {
            Some(cc) => items.push((cc.to_int(), cc.to_int()))
            None => items.push((esc.to_int(), esc.to_int()))
          }
      }
      continue
    }
    // 区间 a-z
    let mut is_range = false
    if rx.peek() is Some(d) {
      if d == '-' && rx.i + 1 < rx.cs.length() && rx.cs[rx.i + 1] != ']' {
        rx.eat()
        let hi = rx.cs[rx.i]
        rx.eat()
        if hi.to_int() < ch.to_int() {
          return Err(
            "正则字符类区间 [" +
            ch.to_string() +
            "-" +
            hi.to_string() +
            "] 起点大于终点",
          )
        }
        items.push((ch.to_int(), hi.to_int()))
        is_range = true
      }
    }
    if !is_range {
      items.push((ch.to_int(), ch.to_int()))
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
    let inner = match parse_alt(rx) {
      Ok(v) => v
      Err(e) => return Err(e)
    }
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
    if rx.at_end() {
      return Err("正则里 `\\` 后面没有字符")
    }
    let esc = rx.cs[rx.i]
    rx.eat()
    match escape_set(esc) {
      Some(rs) => return Ok(Some(NClass(rs, false)))
      None => ()
    }
    match esc {
      'D' => return Ok(Some(NClass(digit_ranges(), true)))
      'W' => return Ok(Some(NClass(word_ranges(), true)))
      'S' => return Ok(Some(NClass(space_ranges(), true)))
      _ => ()
    }
    match escape_control(esc) {
      Some(cc) => return Ok(Some(NChar(cc)))
      None => return Ok(Some(NChar(esc)))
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
fn node_rest(nodes : Array[RxNode], from : Int32) -> Array[RxNode] {
  let out : Array[RxNode] = []
  let mut i = from
  while i < nodes.length() {
    out.push(nodes[i])
    i = i + 1
  }
  out
}

///|
fn node_join(a : Array[RxNode], b : Array[RxNode]) -> Array[RxNode] {
  let out : Array[RxNode] = []
  for x in a {
    out.push(x)
  }
  for x in b {
    out.push(x)
  }
  out
}

///|
fn run_nodes(
  nodes : Array[RxNode],
  ci : Int32,
  cs : Array[Char],
  pos : Int32,
) -> Int32? {
  if ci >= nodes.length() {
    return Some(pos)
  }
  match nodes[ci] {
    NChar(c) =>
      if pos < cs.length() && cs[pos] == c {
        run_nodes(nodes, ci + 1, cs, pos + 1)
      } else {
        None
      }
    NAny =>
      if pos < cs.length() {
        run_nodes(nodes, ci + 1, cs, pos + 1)
      } else {
        None
      }
    NClass(ranges, negated) =>
      if pos < cs.length() && class_hit(ranges, negated, cs[pos]) {
        run_nodes(nodes, ci + 1, cs, pos + 1)
      } else {
        None
      }
    NStart => if pos == 0 { run_nodes(nodes, ci + 1, cs, pos) } else { None }
    NEnd =>
      if pos == cs.length() {
        run_nodes(nodes, ci + 1, cs, pos)
      } else {
        None
      }
    NGroup(inner) => {
      let combined = node_join(inner, node_rest(nodes, ci + 1))
      run_nodes(combined, 0, cs, pos)
    }
    NAlt(branches) => {
      let rest = node_rest(nodes, ci + 1)
      let mut found : Int32? = None
      for b in branches {
        if found is None {
          let combined = node_join(b, rest)
          match run_nodes(combined, 0, cs, pos) {
            Some(e) => found = Some(e)
            None => ()
          }
        }
      }
      found
    }
    NRep(body, min, max) => run_rep(nodes, ci, body, min, max, 0, cs, pos)
  }
}

///|
fn run_rep(
  nodes : Array[RxNode],
  ci : Int32,
  body : Array[RxNode],
  min : Int32,
  max : Int32?,
  count : Int32,
  cs : Array[Char],
  pos : Int32,
) -> Int32? {
  let rest = node_rest(nodes, ci + 1)
  if count < min {
    match run_nodes(body, 0, cs, pos) {
      Some(q) =>
        if q == pos {
          None
        } else {
          run_rep(nodes, ci, body, min, max, count + 1, cs, q)
        }
      None => None
    }
  } else {
    let can_more = match max {
      Some(m) => count < m
      None => true
    }
    if can_more {
      match run_nodes(body, 0, cs, pos) {
        Some(q) =>
          if q > pos {
            match run_rep(nodes, ci, body, min, max, count + 1, cs, q) {
              Some(e) => Some(e)
              None => run_nodes(rest, 0, cs, pos)
            }
          } else {
            run_nodes(rest, 0, cs, pos)
          }
        None => run_nodes(rest, 0, cs, pos)
      }
    } else {
      run_nodes(rest, 0, cs, pos)
    }
  }
}

///|
/// 契约里的正则校验入口：pattern 不合法时返回 Err（人话原因）。
/// 语义是「在文本里找得到一处匹配」，不是整串匹配；要整串匹配就在 pattern 里写 `^...$`。
fn regex_search(pattern : String, text : String) -> Result[Bool, String] {
  let nodes = match compile_pattern(pattern) {
    Ok(v) => v
    Err(e) => return Err(e)
  }
  let cs = text.to_array()
  let mut i = 0
  while i <= cs.length() {
    match run_nodes(nodes, 0, cs, i) {
      Some(_) => return Ok(true)
      None => ()
    }
    i = i + 1
  }
  Ok(false)
}
