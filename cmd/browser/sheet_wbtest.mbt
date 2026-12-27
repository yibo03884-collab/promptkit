///|
fn sheet_problem(text : String) -> String {
  guard parse_sheet(text) is { "error": String(msg), .. } else {
    abort("invalid sheet was accepted")
  }
  msg
}

///|
test "four-column CSV preserves decimal spellings, zeros and missing replies" {
  assert_eq(
    parse_sheet(
      "\u{feff}编号,正确值,旧版,新版\r\n 001 , 9007199254740993.120 , , 0.10 \r\n002,0005,,",
    ),
    {
      "rows": [
        {
          "line": 2,
          "id": "001",
          "expected": "9007199254740993.120",
          "before": "",
          "after": "0.10",
        },
        {
          "line": 3,
          "id": "002",
          "expected": "0005",
          "before": "",
          "after": "",
        },
      ],
    },
  )
}

///|
test "quoted CSV keeps embedded delimiters, escaped quotes and physical newlines" {
  let data = "\n  \r\n\"id\",expected,before,after\rA,\"say \"\"hello\"\", please\",\"a\r\nb\rc\nd\",ok\r\n\nB,\"　😀　\",1,\"\"\"\""
  assert_eq(parse_sheet(data), {
    "rows": [
      {
        "line": 4,
        "id": "A",
        "expected": "say \"hello\", please",
        "before": "a\r\nb\rc\nd",
        "after": "ok",
      },
      { "line": 9, "id": "B", "expected": "😀", "before": "1", "after": "\"" },
    ],
  })
}

///|
test "TSV preserves commas and tabs inside quoted cells" {
  assert_eq(
    parse_sheet(
      "\u{feff}\r\nid\texpected\tbefore\tafter\nA\t1,234\t\"a\tb\"\t\"a,b\"\n\n",
    ),
    {
      "rows": [
        {
          "line": 3,
          "id": "A",
          "expected": "1,234",
          "before": "a\tb",
          "after": "a,b",
        },
      ],
    },
  )
  assert_true(
    parse_sheet("编号\t正确值\t旧版\t新版\rX\t1\t\t")
    is { "rows": [_], .. },
  )
}

///|
test "only exact headers and complete four-column rows are valid" {
  for empty in ["", "\u{feff}", "\r\n \n　"] {
    assert_true(sheet_problem(empty).contains("表头"))
  }
  for
    header in [
      "ID,expected,before,after", "id,expected,after,before", "编号,正确值,before,after",
      "id;expected;before;after", "编号\t正确值,旧版\t新版", "编号,正确值,旧版",
      "编号,正确值,旧版,新版,备注",
    ] {
    assert_true(
      sheet_problem("\n" + header + "\na,b,c,d").has_prefix("第 2 行"),
    )
  }
  let header = "id,expected,before,after\n"
  assert_true(sheet_problem(header + "\n ").contains("至少"))
  for data in ["x", "a,b,c", "a,b,c,d,", "a\tb\tc\td", "a,x,1,2,3", "\"\""] {
    assert_true(sheet_problem(header + data).has_prefix("第 2 行"))
  }
}

///|
test "misplaced quotes and partial records fail at the starting line" {
  let header = "编号,正确值,旧版,新版\r\nx,1,1,1\n\n"
  for
    malformed in [
      "a,b\"c,d,e", "a,b,\"quoted\"x,d", "a,b,\"ab\" ,d", "a,b, \"quoted\",d", "a,b,c,\"open",
      "a,b,c,\"x\"\"", "\"a\r\nb\",c,d,\"open\nx", "a,b,\"c\rd\"",
    ] {
    assert_true(sheet_problem(header + malformed).has_prefix("第 4 行"))
  }
}

///|
test "empty and duplicate identifiers, blank expected values and private text" {
  let header = "编号,正确值,旧版,新版\n"
  for data in [",,,", " ,2,,", "\"　\",2,,"] {
    assert_true(sheet_problem(header + data).contains("编号"))
  }
  for data in ["x,,,", "a,　,,", "x,\" \n　\",,"] {
    assert_true(sheet_problem(header + data).contains("正确值"))
  }
  let error = sheet_problem(
    header + "secret,1,\"x\r\ny\",2\r\n\n\" secret \",3,4,5",
  )
  assert_true(error.has_prefix("第 5 行"))
  assert_true(error.contains("第 2 行"))
  assert_false(error.contains("secret"))
}

///|
test "the 500 record limit ignores the header, blank lines and quoted breaks" {
  let data = StringBuilder()
  data.write_string("编号,正确值,旧版,新版\n")
  for i = 0; i < 500; i = i + 1 {
    data.write_string("\n\{i},1,\"x\ny\",2\n")
  }
  guard parse_sheet(data.to_string()) is { "rows": Array(rows), .. } else {
    abort("500 data records should be valid")
  }
  assert_eq(rows.length(), 500)
  data.write_string("500,1,,")
  assert_true(sheet_problem(data.to_string()).has_prefix("第 1502 行"))
}

///|
test "cell bound counts decoded UTF-16 units before trimming" {
  let header = "编号,正确值,旧版,新版\nx,1,,"
  let exact = "😀".repeat(2048)
  assert_true(parse_sheet(header + exact) is { "rows": [_], .. })
  assert_true(
    parse_sheet(header + "\"" + "\"\"".repeat(4096) + "\"")
    is { "rows": [_], .. },
  )
  for excess in [exact + " ", "a".repeat(4097), "\"" + exact + "\n\""] {
    let error = sheet_problem(header + excess)
    assert_true(error.has_prefix("第 2 行"))
    assert_true(error.contains("4096"))
  }
}

///|
test "sheet size includes BOM and line endings and counts non-BMP units" {
  let data = StringBuilder()
  data.write_string("\u{feff}id,expected,before,after\r\n")
  for i = 0; i < 32; i = i + 1 {
    data.write_string("\{i},1,,")
    if i < 31 {
      data.write_string("😀".repeat(2048) + "\r\n")
    }
  }
  let base = data.to_string()
  let exact = base + "a".repeat(131072 - base.length())
  assert_true(
    parse_sheet(exact) is { "rows": Array(rows), .. } && rows.length() == 32,
  )
  assert_true(sheet_problem(exact + "b").contains("131072"))
}
