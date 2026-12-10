///|
pub fn p_buf() -> String {
  let b = StringBuilder()
  b.write_char('x')
  b.write_string("yz")
  b.to_string()
}

///|
pub fn p_parse_int(s : String) -> Int32? {
  Some(@string.parse_int(s.exact_view()).to_int()) catch {
    _ => None
  }
}

///|
pub fn p_parse_double(s : String) -> Double? {
  Some(@string.parse_double(s.exact_view())) catch {
    _ => None
  }
}

///|
pub fn p_slice(s : String, a : Int32, b : Int32) -> String {
  s[a:b].to_owned()
}

///|
pub fn p_trim(s : String) -> String {
  s.trim().to_owned()
}

///|
pub fn p_trim_chars(s : String) -> String {
  s.trim(chars=" \t\r\n").to_owned()
}

///|
#derive(Debug, Eq)
pub(all) enum FT {
  TString
  TNumber
}

///|
#derive(Debug, Eq)
pub struct Fld {
  name : String
  ty : FT
  required : Bool
  maxlen : Int32?
}

///|
pub fn p_equal(a : Fld, b : Fld) -> Bool {
  a == b
}

///|
pub fn p_mk() -> Fld {
  { name: "title", ty: FT::TString, required: true, maxlen: None, }
}

///|
pub fn p_chars(s : String) -> Array[Char] {
  s.to_array()
}

///|
pub fn p_while(s : String) -> Int32 {
  let cs = s.to_array()
  let mut i = 0
  let mut n = 0
  while i < cs.length() {
    match cs[i] {
      '\n' => n = n + 1
      _ => ()
    }
    i = i + 1
  }
  n
}

///|
pub fn p_split_collect(s : String) -> Array[String] {
  let out : Array[String] = []
  for part in s.split("\n") {
    out.push(part.to_owned())
  }
  out
}
