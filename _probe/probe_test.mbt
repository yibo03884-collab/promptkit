///|
test "probe sanity" {
  assert_eq(@_probe.p_buf(), "xyz")
  assert_eq(@_probe.p_parse_int("42"), Some(42))
  assert_eq(@_probe.p_parse_int("4x"), None)
  assert_eq(@_probe.p_slice("hello", 1, 3), "el")
  assert_eq(@_probe.p_trim("  hi  "), "hi")
  assert_eq(@_probe.p_while("a\nb\nc"), 2)
  assert_eq(@_probe.p_chars("ab").length(), 2)
}
