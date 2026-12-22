// No WASI, environment variables or network access inside the validator.
export function createEngine(bytes) {
  const module = new WebAssembly.Module(bytes);
  const wasm = new WebAssembly.Instance(module).exports;
  function call(name, text) {
    for (const ch of text) wasm.push(ch.codePointAt(0));
    const length = wasm[name]();
    let json = "";
    for (let i = 0; i < length; i++) json += String.fromCodePoint(wasm.at(i));
    return JSON.parse(json);
  }
  return {compile: source => call("compile", source), evaluate: text => call("evaluate", text)};
}

export function suite(engine, samples) {
  if (!samples.size) throw Error("样本集为空");
  const results = Array.from(samples, ([id,text]) => ({id,...engine.evaluate(text)}));
  const total = results.length;
  const passed = results.filter(r=>r.ok).length;
  return {total, passed, passRate:passed/total, results};
}

// Pair by exact filename. Disappearing failures cannot silently improve the score.
export function compare(engine, base, next) {
  const missing = [...base.keys()].filter(id=>!next.has(id));
  const added = [...next.keys()].filter(id=>!base.has(id));
  if (missing.length || added.length) throw Error("两组文件必须同名。缺少 " + JSON.stringify(missing) + "，新增 " + JSON.stringify(added));
  const before = suite(engine,base);
  const after = suite(engine,new Map([...base.keys()].map(id=>[id,next.get(id)])));
  const regressions = [], improvements = [], unchangedFailures = [];
  for (let i=0; i<before.total; i++) {
    const a=before.results[i], b=after.results[i];
    if (a.ok && !b.ok) regressions.push(a.id);
    else if (!a.ok && b.ok) improvements.push(a.id);
    else if (!a.ok) unchangedFailures.push(a.id);
  }
  return {before,after,regressions,improvements,unchangedFailures,
    delta: after.passRate-before.passRate,ok:regressions.length===0};
}
