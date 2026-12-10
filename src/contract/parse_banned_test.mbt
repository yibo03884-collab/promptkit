// src/contract/parse_banned_test.mbt —— 顶层 banned 指令的正反用例。
//
// 历史：顶层 `banned` 最初把整行当成一个禁用词，于是 `banned 绝对,第一,100%`
// 变成了一个长得像"绝对,第一,100%"的词，什么都匹配不上；R7 对这份契约等于失效。
// 这个文件就是盯住这一点：逗号要能切，单写一个词也要能用。

///|
fn ok_contract_banned(src : String) -> @contract.Contract {
  match @contract.compile_contract(src) {
    Ok(c) => c
    Err(ds) => abort("契约应解析成功：" + @diag.render_all(ds))
  }
}

///|
fn global_banned_of(c : @contract.Contract) -> Array[String] {
  for f in c.fields {
    if f.name == @contract.wildcard_name() {
      match f.banned {
        Some(ws) => return ws
        None => ()
      }
    }
  }
  []
}

///|
test "顶层 banned 用逗号分隔多个词" {
  let c = ok_contract_banned(
    "version 1\nfield t string required\nbanned 绝对,第一,100%\n",
  )
  let ws = global_banned_of(c)
  assert_eq(ws.length(), 3)
  assert_eq(ws[0], "绝对")
  assert_eq(ws[1], "第一")
  assert_eq(ws[2], "100%")
}

///|
test "顶层 banned 只写一个词也行（不带逗号）" {
  let c = ok_contract_banned(
    "version 1\nfield t string required\nbanned 竞品A\n",
  )
  let ws = global_banned_of(c)
  assert_eq(ws.length(), 1)
  assert_eq(ws[0], "竞品A")
}

///|
test "多行 banned 累加，不是覆盖" {
  let c = ok_contract_banned(
    "version 1\nfield t string required\nbanned 竞品A,竞品B\nbanned 内部资料\n",
  )
  let ws = global_banned_of(c)
  assert_eq(ws.length(), 3)
  assert_eq(ws[2], "内部资料")
}

///|
test "逗号两边有空格会自动 trim，空段被丢掉" {
  let c = ok_contract_banned(
    "version 1\nfield t string required\nbanned  绝对 , 第一 ,,\n",
  )
  let ws = global_banned_of(c)
  assert_eq(ws.length(), 2)
  assert_eq(ws[0], "绝对")
  assert_eq(ws[1], "第一")
}

///|
test "反例：banned 后面什么都没有，报 P014" {
  let src = "version 1\nfield t string required\nbanned\n"
  match @contract.compile_contract(src) {
    Ok(_) => abort("空 banned 应该报错")
    Err(ds) => {
      assert_eq(ds.length(), 1)
      assert_eq(ds[0].code, "P014")
      assert_eq(ds[0].pos.unwrap().line, 3)
    }
  }
}

///|
test "反例：只有逗号和空白，也算空列表，报 P014" {
  let src = "version 1\nfield t string required\nbanned , ,\n"
  match @contract.compile_contract(src) {
    Ok(_) => abort("空 banned 应该报错")
    Err(ds) => {
      assert_eq(ds.length(), 1)
      assert_eq(ds[0].code, "P014")
    }
  }
}
