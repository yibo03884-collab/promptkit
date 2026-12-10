// cmd/bench/main.mbt —— 同一个工作负载在两个后端上的计时器。
//
// 为什么单独做一个包：比较 JS 与 WASM 的「速度」必须排除宿主启动开销
//（node 启动 ~40ms、moonrun 启动一个 33MB 的原生 runner 更贵），
// 所以计时放在 MoonBit 程序内部，用 @bench.monotonic_clock_start/end。
// 两个后端跑的是同一份 MoonBit 代码、同一个契约、同一批样本，差别只有代码生成。
//
// 输入（环境变量）：
//   PK_CONTRACT  契约源码
//   PK_SUITE     [{"id","text"}] 样本清单
//   PK_ITER      重复次数，默认 30
//
// 输出（机器可读的一行一个 key=value）：
//   compile_us=…       契约编译一次
//   suite_runs=…       实际重复次数
//   suite_us_per_run=… 每轮 run_suite 的平均微秒
//   checksum=…         通过/失败合计，用来核对两个后端做的是同一份活

///|
fn env_text(key : String) -> String? {
  @env.get_env_var(key)
}

///|
fn int_of(text : String, fallback : Int32) -> Int32 {
  let parsed = Some(@string.parse_int(text.exact_view()).to_int()) catch {
    _ => None
  }
  match parsed {
    Some(n) => n
    None => fallback
  }
}

///|
/// 从 `[{"id","text"}]` 里取样本。只认这两个键，其余忽略。
/// 这里和 cmd/cli 里各写了一份：两个包都是可执行包，互相 import 不了；
/// 要抽公共包就得动目录结构，先不擅自加。
fn samples_of(source : String) -> Result[Array[@contract.Sample], String] {
  let doc = match @check.parse_json_document(source) {
    Ok(d) => d
    Err(_) => return Err("样本清单不是合法 JSON")
  }
  let items = match doc.node.value {
    @check.VArr(xs) => xs
    _ => return Err("样本清单必须是数组")
  }
  let out : Array[@contract.Sample] = []
  for item in items {
    match item.value {
      @check.VObj(members) => {
        let mut id = ""
        let mut text = ""
        let mut has_text = false
        for m in members {
          match m.value.value {
            @check.VStr(v) =>
              if m.key == "id" {
                id = v
              } else if m.key == "text" {
                text = v
                has_text = true
              }
            _ => ()
          }
        }
        if has_text {
          out.push(@contract.Sample::new(id, text))
        }
      }
      _ => ()
    }
  }
  Ok(out)
}

///|
fn main {
  let contract_src = match env_text("PK_CONTRACT") {
    Some(s) => s
    None => {
      println("bench=skip reason=no-PK_CONTRACT")
      return
    }
  }
  let suite_src = match env_text("PK_SUITE") {
    Some(s) => s
    None => {
      println("bench=skip reason=no-PK_SUITE")
      return
    }
  }
  let iterations = int_of(
    match env_text("PK_ITER") {
      Some(s) => s
      None => "30"
    },
    30,
  )
  // 契约编译：先编一次拿到 Contract（后面 run_suite 要用），再单独空转计时。
  // 单次编译只有几百微秒到几毫秒，噪声大，所以循环 PK_CITER 次取平均。
  let citer = int_of(
    match env_text("PK_CITER") {
      Some(s) => s
      None => "200"
    },
    200,
  )
  let t0 = @bench.monotonic_clock_start()
  let contract = match @contract.compile_contract(contract_src) {
    Ok(c) => c
    Err(diags) => {
      println("bench=skip reason=contract-" + diags.length().to_string())
      return
    }
  }
  let mut field_sum = 0
  let mut ci = 0
  while ci < citer {
    match @contract.compile_contract(contract_src) {
      Ok(c) => field_sum = field_sum + c.fields.length()
      Err(_) => ()
    }
    ci = ci + 1
  }
  // @bench.monotonic_clock_end 在这个工具链上返回的是**微秒**
  //（实测标定：PK_ITER=300 时 raw 合计 555,538，整进程墙钟 641ms，减去 node 启动即吻合；
  //  若按秒解释，编译一份 8 字段契约要 42 分钟，显然不对）。所以原始值直接用。
  let compile_total_us = @bench.monotonic_clock_end(t0)
  let compile_us = if citer > 0 {
    compile_total_us / (citer + 1).to_double()
  } else {
    compile_total_us
  }
  // 样本清单解析：一次性开销，不计入
  let samples = match samples_of(suite_src) {
    Ok(s) => s
    Err(msg) => {
      println("bench=skip reason=suite-parse " + msg)
      return
    }
  }
  // 预热一轮，避免第一轮分配器/缓存冷启动污染均值
  let warm = @suite.run_suite(contract, samples)
  let mut checksum = warm.passed + field_sum
  let t1 = @bench.monotonic_clock_start()
  let mut i = 0
  while i < iterations {
    let r = @suite.run_suite(contract, samples)
    checksum = checksum + r.passed + r.failures.length()
    i = i + 1
  }
  let elapsed_us = @bench.monotonic_clock_end(t1)
  let per_run = if iterations > 0 {
    elapsed_us / iterations.to_double()
  } else {
    0.0
  }
  println("bench=ok")
  println("samples=" + samples.length().to_string())
  println("iterations=" + iterations.to_string())
  println("compile_iterations=" + (citer + 1).to_string())
  println("compile_us=" + compile_us.to_int().to_string())
  println("suite_us_per_run=" + per_run.to_int().to_string())
  println("suite_ms_per_run=" + (per_run / 1000.0).to_string())
  println("checksum=" + checksum.to_string())
}
