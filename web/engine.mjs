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
function additions(prior,current) {
  const counts=new Map();
  const key=d=>JSON.stringify([d.code,d.message]);
  for(const d of prior) if(d.severity==="error") counts.set(key(d),(counts.get(key(d))||0)+1);
  return current.filter(d=>{
    if(d.severity!=="error")return false;
    const k=key(d), n=counts.get(k)||0;
    if(!n)return true;
    counts.set(k,n-1);return false;
  });
}

export function compare(engine, base, next, strict=false) {
  const missing = [...base.keys()].filter(id=>!next.has(id));
  const added = [...next.keys()].filter(id=>!base.has(id));
  if (missing.length || added.length) throw Error("两组文件必须同名。缺少 " + JSON.stringify(missing) + "，新增 " + JSON.stringify(added));
  const before = suite(engine,base);
  const after = suite(engine,new Map([...base.keys()].map(id=>[id,next.get(id)])));
  const regressions = [], improvements = [], unchangedFailures = [], newErrors = [];
  for (let i=0; i<before.total; i++) {
    const a=before.results[i], b=after.results[i];
    if (a.ok && !b.ok) regressions.push(a.id);
    else if (!a.ok && b.ok) improvements.push(a.id);
    else if (!a.ok) {
      unchangedFailures.push(a.id);
      const diagnostics=additions(a.diagnostics,b.diagnostics);
      if(diagnostics.length)newErrors.push({id:a.id,diagnostics});
    }
  }
  return {before,after,regressions,improvements,unchangedFailures,
    strict,newErrors,delta:after.passRate-before.passRate,ok:!regressions.length && !(strict && newErrors.length)};
}

// Deliberately construct a new object. Diagnostic messages can contain raw values.
export function summary(data) {
  const counts=rows=>{
    const codes={};
    for(const row of rows) for(const d of row.diagnostics) codes[d.code]=(codes[d.code]||0)+1;
    return codes;
  };
  function batch(s) {
    return {total:s.total,passed:s.passed,codes:counts(s.results),
      passingAfterRepair:s.results.filter(x=>x.repair.ok).length};
  }
  if(data.before)return {ok:data.ok,strict:data.strict,before:batch(data.before),after:batch(data.after),
    regressions:data.regressions.length,improvements:data.improvements.length,
    persistent:data.unchangedFailures.length,changedFailures:data.newErrors.length};
  if(data.results)return {ok:data.ok,...batch(data)};
  return {ok:data.ok,passed:data.passed,failed:data.failed,codes:counts([data]),passingAfterRepair:data.repair.ok};
}
