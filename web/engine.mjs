// No WASI, environment variables or network access inside the validator.
export function formatInputDiagnostic(d) {
  if(!d)return "请检查输入";
  const pos=d.line>0 && d.column>0?"第 "+d.line+" 行第 "+d.column+" 列 · ":"";
  return d.code+" · "+pos+d.message;
}

export function createEngine(bytes) {
  const module = new WebAssembly.Module(bytes);
  const wasm = new WebAssembly.Instance(module).exports;
  function call(name,text,expected,args=[]) {
    // Validate both inputs before touching the shared scalar buffer. A lone
    // surrogate has no MoonBit Char and would otherwise be silently dropped.
    if(/[\uD800-\uDFFF]/u.test(text) || (expected!==undefined && /[\uD800-\uDFFF]/u.test(expected)))
      throw Error("输入含不完整的 Unicode 字符");
    let split=0;
    if(expected!==undefined){
      for(const ch of expected){wasm.push(ch.codePointAt(0));split++}
    }
    for (const ch of text) wasm.push(ch.codePointAt(0));
    const length = expected===undefined ? wasm[name](...args) : wasm[name](split,...args);
    let json = "";
    for (let i = 0; i < length; i++) json += String.fromCodePoint(wasm.at(i));
    return JSON.parse(json);
  }
  function reference(expected,text,action="reference"){
    const r=call(action,text,expected);
    if(r.invalid)throw Error("参考答案无效 · "+formatInputDiagnostic(r.diagnostics[0]));
    return r;
  }
  function evaluate(text,expected){
    const {extra,...result}=expected===undefined ? call("evaluate",text) :
      reference(expected,text,"evaluate_reference");
    if(expected===undefined || result.error)return result;
    result.formatOk=result.ok;
    result.referenceExcerpt=extra.excerpt;
    result.referenceOk=extra.ok;
    result.ok=result.ok && extra.ok;
    if(extra.ok)result.passed++;else result.failed++;
    // Only suppress parser errors already emitted by the base check. Missing
    // reference fields all point to the root, even when their names differ.
    const location=d=>d.code+":"+d.line+":"+d.column;
    const reported=new Set(result.diagnostics.map(location));
    for(const d of extra.diagnostics){
      if(!reported.has(location(d)))result.diagnostics.push(d);
    }
    const repaired=result.repair;
    const after=repaired.applied.length ? reference(expected,repaired.output) : extra;
    if(!after.ok){
      // Do not offer a formatting fix that leaves a conflicting value.
      result.repair={output:text,applied:[],ok:false,diagnostics:result.diagnostics};
    }
    return result;
  }
  function reconcile(original,observed){
    const result=call("reconcile",JSON.stringify([original,observed]));
    if(result.error)throw Error(result.error);
    // MoonBit omits absent optional fields. Preserve the CLI's explicit nulls.
    for(const row of result.rows){row.expected??=null;row.observed??=null}
    return result;
  }
  function diagnose(expected,text,source=""){
    return call("diagnose",JSON.stringify([expected,text,source]));
  }
  function readSheet(text){
    if(typeof text!=="string" || text.length>131072)throw Error("表格太大，请分批核对。每批最多 131,072 个 UTF-16 代码单元。");
    const data=call("read_sheet",text);
    if(data.error)throw Error(data.error);
    return data.rows;
  }
  function shortest(text,strings=false,limit=4096,expected){
    if(!Number.isSafeInteger(limit)||limit<1||limit>65536)throw Error("搜索预算须为 1 到 65536");
    const args=[strings?1:0,limit];
    if(expected===undefined)args.unshift(-1);
    const result=call("shortest",text,expected,args);
    if(result.error)throw Error(result.error);
    return result;
  }
  return {compile: source => call("compile", source), inspect: text=>call("inspect_output",text), shortest, evaluate, reference, reconcile, diagnose, readSheet};
}

export function suite(engine, samples, references) {
  if (!samples.size) throw Error("样本集为空");
  if(references && (samples.size!==references.size || [...samples.keys()].some(id=>!references.has(id))))
    throw Error("参考答案与样本的编号必须一一对应");
  const results=Array.from(samples,([id,text])=>{
    try {return {id,...engine.evaluate(text,references?.get(id))}}
    catch(e){throw Error("样本 "+JSON.stringify(id)+" · "+e.message)}
  });
  const total = results.length;
  const passed = results.filter(r=>r.ok).length;
  return {total, passed, passRate:passed/total, results};
}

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

export function compare(engine, base, next, strict=false, references) {
  const missing = [...base.keys()].filter(id=>!next.has(id));
  const added = [...next.keys()].filter(id=>!base.has(id));
  if (missing.length || added.length) throw Error("两组样本的文件名或 ID 必须一致。缺少 " + JSON.stringify(missing) + "，新增 " + JSON.stringify(added));
  const before = suite(engine,base,references);
  const after = suite(engine,new Map([...base.keys()].map(id=>[id,next.get(id)])),references);
  return compareSuites(before,after,strict);
}

function compareSuites(before,after,strict) {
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

// Keep the original comparison intact. Recheck each changed output through
// the full validator, including its own reference, before using the copy.
export function previewRepairs(engine,original,next,references) {
  const revised=new Map(next), fixed=new Set();
  const results=original.after.results.map(row=>{
    const {id,repair}=row;
    if(row.ok || !repair.ok || !repair.applied.length || repair.output===next.get(id))return row;
    const checked=engine.evaluate(repair.output,references?.get(id));
    if(!checked.ok)return row;
    revised.set(id,repair.output);
    fixed.add(id);
    return {id,...checked};
  });
  if(!fixed.size)return null;
  return buildPreview(original,results,fixed,revised);
}

// Edits are the successful worker checks from this comparison session.
// Start from the chosen view every time, so undo does not retain stale rows.
export function reviewedCopy(original,next,auto,edits,autoIds=auto?.fixed){
  if(!edits.size && !autoIds?.size)return null;
  const revised=new Map(next), fixed=new Set();
  const results=original.after.results.map((row,i)=>{
    const id=row.id;
    if(edits.has(id)){
      const {text,checked}=edits.get(id);
      if(row.ok || !checked.ok || !next.has(id) || typeof text!=="string" ||
          next.get(id)===text)throw Error("修改未通过复查");
      revised.set(id,text);
      fixed.add(id);
      return {...checked,id};
    }
    if(autoIds?.has(id) && auto?.fixed.has(id)){
      revised.set(id,auto.revised.get(id));
      fixed.add(id);
      return auto.result.after.results[i];
    }
    return row;
  });
  if([...edits.keys()].some(id=>!fixed.has(id)))throw Error("找不到待修改的样本");
  return fixed.size?buildPreview(original,results,fixed,revised):null;
}

function buildPreview(original,results,fixed,revised){
  const total=results.length, passed=results.filter(row=>row.ok).length;
  const after={total,passed,passRate:passed/total,results};
  const result=compareSuites(original.before,after,original.strict);
  return {result,brief:summary(result),fixed,revised};
}

// Strict callers never silently discard an edit or change the active sample.
export function recheckProgress(engine,original,trial,data){
  const {edits,autoIds,index,skipped,lostPosition}=planProgressRestore(engine,original,trial,data);
  if(skipped.length)throw Error("已保存的修改未通过复查，请检查进度文件");
  if(lostPosition)throw Error("无法定位保存的待核对样本");
  return {edits,autoIds,index};
}

// Never import pass flags, diagnostics or cached edits. The UI must confirm
// any losses before replacing its current session with this plan.
export function planProgressRestore(engine,original,trial,data){
  const {manual,automatic,after,references,copy,current,reason}=data;
  const failed=new Set(original.after.results.filter(row=>!row.ok).map(row=>row.id));
  const edits=new Map(),autoIds=new Set(),skipped=[];
  if((current!==null && !after.has(current)) ||
      [...manual.keys()].some(id=>!after.has(id) || automatic.has(id)) ||
      [...automatic.keys()].some(id=>!after.has(id))){
    throw Error("进度文件中的样本编号不存在或修改记录冲突");
  }
  for(const [id,text] of automatic){
    if(trial?.fixed.has(id) && trial.revised.get(id)===text)autoIds.add(id);
    else skipped.push({id,kind:"automatic"});
  }
  for(const [id,text] of manual){
    const checked=failed.has(id)?engine.evaluate(text,references?.get(id)):null;
    if(checked?.ok)edits.set(id,{text,checked});
    else skipped.push({id,kind:"manual"});
  }
  const preview=reviewedCopy(original,after,trial,edits,autoIds);
  if(!preview && skipped.length)throw Error("已保存的修改均未通过复查，请检查进度文件");
  if(copy && !preview)throw Error("进度文件缺少副本修改");
  let index=0;
  if(current!==null){
    const groups=failureGroups(copy?preview.result:original);
    const rows=reason?groups.byCode.get(reason):groups.all;
    index=rows?.findIndex(row=>row.id===current)??-1;
  }
  return {edits,autoIds,index,skipped,lostPosition:index<0};
}

// Each failure appears once per error code, even when several fields fail
// the same rule. Keep the comparison's stable order within each priority.
export function failureGroups(comparison) {
  const lost=new Set(comparison.regressions);
  const changed=new Set(comparison.newErrors.map(row=>row.id));
  const priority=[[],[],[]];
  for(const row of comparison.after.results){
    if(row.ok)continue;
    priority[lost.has(row.id)?0:changed.has(row.id)?1:2].push(row);
  }
  const all=priority.flat(), byCode=new Map();
  for(const row of all){
    const codes=new Set(row.diagnostics.filter(d=>d.severity==="error").map(d=>d.code));
    for(const code of codes){
      if(!byCode.has(code))byCode.set(code,[]);
      byCode.get(code).push(row);
    }
  }
  return {all,byCode};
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
