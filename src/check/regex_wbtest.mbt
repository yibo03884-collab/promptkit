// src/check/regex_wbtest.mbt —— 白盒测试：直接测正则引擎本身。
// 引擎是私有的（不进 .mbti），所以只能白盒测。

///|
fn ok(pattern : String, text : String) -> Bool {
  match regex_search(pattern, text) {
    Ok(v) => v
    Err(e) => abort("正则 /" + pattern + "/ 应能解析，却报错：" + e)
  }
}

///|
fn bad(pattern : String) -> String {
  match regex_search(pattern, "随便一段文本") {
    Ok(_) =>
      abort("正则 /" + pattern + "/ 应报语法错误，却解析成功了")
    Err(e) => e
  }
}

///|
test "字面量：搜索语义，不要求整串" {
  assert_true(ok("abc", "xxabcxx"))
  assert_false(ok("abc", "ab"))
}

///|
test "锚点 ^ 与 $" {
  assert_true(ok("^abc$", "abc"))
  assert_false(ok("^abc$", "xabc"))
  assert_false(ok("^abc$", "abcx"))
  assert_true(ok("^abc", "abcdef"))
  assert_true(ok("def$", "abcdef"))
}

///|
test "点号匹配任意一个字符" {
  assert_true(ok("a.c", "abc"))
  assert_true(ok("a.c", "a中c"))
  assert_false(ok("a.c", "ac"))
}

///|
test "字符类：正类、区间、取反" {
  assert_true(ok("[0-9]+", "abc123"))
  assert_false(ok("^[0-9]+$", "abc123"))
  assert_true(ok("^[^0-9]+$", "abc"))
  assert_false(ok("^[^0-9]+$", "ab1c"))
  assert_true(ok("^[a-c]+$", "abcabc"))
}

///|
test "字符类里可以用 \\d \\w \\s" {
  assert_true(ok("^[\\d]+$", "123"))
  assert_false(ok("^[\\d]+$", "12a"))
  assert_true(ok("^[\\w]+$", "a_1"))
  assert_true(ok("^[\\s]+$", " \t\n"))
}

///|
test "量词 * + ? {n} {n,m}" {
  assert_true(ok("^ab*$", "a"))
  assert_true(ok("^ab*$", "abbb"))
  assert_false(ok("^ab+$", "a"))
  assert_true(ok("^ab?$", "a"))
  assert_true(ok("^ab?$", "ab"))
  assert_false(ok("^ab?$", "abb"))
  assert_true(ok("^a{3}$", "aaa"))
  assert_false(ok("^a{3}$", "aa"))
  assert_true(ok("^a{2,4}$", "aaaa"))
  assert_false(ok("^a{2,4}$", "aaaaa"))
  assert_true(ok("^a{2,}$", "aaaaa"))
}

///|
test "分组与选择" {
  assert_true(ok("^(cat|dog)s$", "dogs"))
  assert_true(ok("^(cat|dog)s$", "cats"))
  assert_false(ok("^(cat|dog)s$", "cows"))
  assert_true(ok("^(ab)+$", "ababab"))
}

///|
test "转义类 \\d \\D \\w \\W \\s \\S" {
  assert_true(ok("^\\d{3}-\\d{4}$", "555-1234"))
  assert_false(ok("^\\d{3}-\\d{4}$", "5555-1234"))
  assert_true(ok("^\\D+$", "abc"))
  assert_true(ok("^\\w+$", "a_1"))
  assert_true(ok("^\\W+$", "-+="))
  assert_true(ok("^\\S+$", "abc"))
  assert_false(ok("^\\S+$", "ab c"))
}

///|
test "控制字符转义 \\n \\t" {
  assert_true(ok("a\\tb", "a\tb"))
  assert_true(ok("a\\nb", "a\nb"))
}

///|
test "贪婪量词会回溯" {
  assert_true(ok("^a*a*a*b$", "b"))
  assert_true(ok("^a*a*a*b$", "aaaaab"))
  assert_true(ok("^(a+)+b$", "aaaab"))
  assert_false(ok("^(a+)+b$", "aaaa"))
}

///|
test "中文字符类区间" {
  // 一 = U+4E00，龥 = U+9FA5，正好是常用汉字区间
  assert_true(ok("^[一-龥]+$", "月报标题"))
  assert_false(ok("^[一-龥]+$", "月报abc"))
  assert_true(ok("^[一-龥].*$", "中文开头 后面随便"))
}

///|
test "空匹配不吞死循环" {
  assert_true(ok("^a*$", ""))
  assert_true(ok("^(a*)*$", ""))
  assert_true(ok("^x*$", ""))
}

///|
test "语法错误都报人话" {
  assert_true(bad("(").contains("没有配对"))
  assert_true(bad("a)").contains("没有配对"))
  assert_true(bad("[abc").contains("没有配对"))
  assert_true(bad("[]").contains("空字符类"))
  assert_true(bad("*a").contains("前面没有可重复的内容"))
  assert_true(bad("a{3,1}").contains("小于"))
  assert_true(bad("a{2").contains("缺少"))
  assert_true(bad("[z-a]").contains("起点大于终点"))
  assert_true(bad("abc\\").contains("后面没有字符"))
}

///|
test "overlapping branches keep all reachable states" {
  assert_true(ok("^(a|ab)+c$", "ababc"))
  assert_true(ok("^(ab|a){1,3}b$", "aab"))
  assert_true(ok("^(x?){3}y$", "xy"))
  assert_false(ok("^(a|ab)+c$", "ababb"))
}

///|
test "long repetition uses no recursion over text" {
  let s = StringBuilder()
  for i = 0; i < 20000; i = i + 1 {
    s.write_char('a')
  }
  assert_true(ok("^(a+)+$", s.to_string()))
  assert_false(ok("^(a+)+b$", s.to_string()))
}

///|
test "bounded regex compilation" {
  assert_true(bad("x{2147483648}").contains("4096"))
  assert_true(bad("(a{300}){300}").contains("展开"))
  assert_true(bad("(x)\\1").contains("反向引用"))
}

///|
test "class escapes reject non-digits under double negation" {
  assert_true(ok("^[^\\D]+$", "0123"))
  for value in ["12X", "12-", "１２", "一", "🙂", " ", "\n"] {
    assert_false(ok("^[^\\D]+$", value))
  }
}

///|
test "class escapes combine complements before outer negation" {
  for value in ["\u{0}", "5", "x", "_", " ", "\r", "汉", "🙂", "\u{10ffff}"] {
    assert_true(ok("^[\\s\\S]$", value))
    assert_false(ok("^[^\\w\\W]$", value))
    assert_eq(ok("^[\\D]$", value), ok("^\\D$", value))
    assert_eq(ok("^[\\W]$", value), ok("^\\W$", value))
    assert_eq(ok("^[\\S]$", value), ok("^\\S$", value))
  }
  assert_true(ok("^[\\D0]+$", "0汉!"))
  assert_false(ok("^[\\D0]+$", "1"))
  assert_true(ok("^[^\\W_]+$", "A0z"))
  assert_false(ok("^[^\\W_]+$", "_"))
  assert_false(ok("^[^\\W_]+$", "汉"))
}

///|
test "class escapes allow single-character range endpoints" {
  assert_true(ok("^[\\t-\\r]$", "\n"))
  assert_false(ok("^[\\t-\\r]$", "-"))
  assert_true(ok("^[A-\\]]$", "]"))
  assert_true(ok("^[\\--0]$", "/"))
  assert_true(ok("^[-\\d]+$", "-9"))
  assert_true(ok("^[\\d-]+$", "9-"))
  assert_true(ok("^[\\d\\-Z]+$", "9-Z"))
}

///|
test "class escapes cannot use sets as range endpoints" {
  for pattern in ["[A-\\d]", "[\\W-z]", "[\\s-\\S]", "[a-\\1]"] {
    assert_true(bad(pattern).length() > 0)
  }
}

///|
test "unicode escapes in the contract example match the same Chinese range as literals" {
  for s in ["一", "龥", "中", "A", "ü", "0", "u", "🙂"] {
    assert_eq(ok("^[\\u4e00-\\u9fa5]$", s), ok("^[一-龥]$", s))
  }
  assert_true(ok("^\\u4E2D\\u6587$", "中文"))
  assert_true(ok("^\\uD83D\\uDE42$", "🙂"))
  assert_true(ok("^[\\uD83D\\uDE42-\\uD83D\\uDE44]$", "🙃"))
  assert_true(ok("^\\u002E$", "."))
  assert_false(ok("^\\u002E$", "Z"))
}

///|
test "incomplete unicode and unsupported regex escapes are not literal letters" {
  for
    p in [
      "\\u", "\\u1", "\\u4g00", "[\\u123]", "\\uD800", "\\uDC01", "\\uD800\\u0041",
      "\\x41", "\\bcat\\b",
    ] {
    assert_true(bad(p).length() > 0)
  }
}
