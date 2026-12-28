export function decodeInput(bytes,keepBom=false){
  try{return new TextDecoder("utf-8",{fatal:true,ignoreBOM:keepBom}).decode(bytes)}
  catch{throw Error("文件不是有效的 UTF-8，请检查编码后重新导入")}
}

// JSON.parse validates syntax but keeps only the last occurrence of each
// key. In a valid object each top-level colon outside strings marks one key.
// Comparing counts also catches escaped aliases without decoding them twice.
function outerFieldCount(line){
  let quoted=false,depth=0,count=0;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(quoted){
      if(c==="\\")i++;
      else if(c==='"')quoted=false;
    }else if(c==='"')quoted=true;
    else if(c==="{" || c==="[")depth++;
    else if(c==="}" || c==="]")depth--;
    else if(c===":" && depth===1)count++;
  }
  return count;
}

// A record wraps the original text, including empty or malformed model replies.
export function parseJsonl(source) {
  const samples=new Map();
  const lines=source.replace(/^\uFEFF/,"").split(/\r?\n/);
  if(lines.at(-1)==="")lines.pop();
  for(const [i,line] of lines.entries()){
    const where="JSONL 第 "+(i+1)+" 行";
    let row;
    try { row=JSON.parse(line) }
    catch { throw Error(where+" 不是有效的 JSON 对象") }
    if(!row || typeof row!=="object" || Array.isArray(row))throw Error(where+" 需要 JSON 对象");
    if(outerFieldCount(line)!==Object.keys(row).length)throw Error(where+" 有重复的顶层字段");
    if(typeof row.id!=="string" || !row.id.trim() || /[\x00-\x1f\x7f-\x9f]/.test(row.id))
      throw Error(where+" 需要非空且不含控制字符的字符串 id");
    if(typeof row.text!=="string")throw Error(where+" 需要字符串 text");
    if(/[\uD800-\uDFFF]/u.test(row.id) || /[\uD800-\uDFFF]/u.test(row.text))
      throw Error(where+" 的 id 或 text 含不完整的 Unicode 字符");
    if(samples.has(row.id))throw Error(where+" 的 id 重复");
    samples.set(row.id,row.text);
  }
  if(!samples.size)throw Error("JSONL 样本集为空");
  return samples;
}

export function samplesJsonl(samples) {
  return Array.from(samples,([id,text])=>JSON.stringify({id,text})+"\n").join("");
}

export function failureJsonl(samples,rows) {
  const ids=new Set(rows.map(row=>row.id));
  return samplesJsonl(new Map([...samples].filter(([id])=>ids.has(id))));
}

export function selectedSamples(files) {
  for(const [name,source] of files){
    if(!/\.jsonl$/i.test(name))continue;
    if(files.size!==1)throw Error("每个版本请单独选择一个 JSONL 文件，或选择一组普通文本文件");
    return parseJsonl(source);
  }
  return files;
}

// Store only inputs and explicit decisions. Results are recomputed on import.
export function reviewProgress(session,before,references,copy,cursor){
  const {rule,original,raw,trial,edits,autoIds}=session;
  const manual=new Map([...edits].map(([id,edit])=>[id,edit.text]));
  const automatic=new Map([...autoIds].map(id=>[id,trial.revised.get(id)]));
  return JSON.stringify({
    format:"promptkit-review-v1",rule,strict:original.result.strict,
    before:samplesJsonl(before),after:samplesJsonl(raw),
    references:references?samplesJsonl(references):null,
    manual:samplesJsonl(manual),automatic:samplesJsonl(automatic),
    copy,reason:cursor?.code??"",current:cursor?.id??null
  });
}

export function parseReviewProgress(source){
  const invalid=()=>Error("请选择通过「保存进度」下载的完整 JSON 文件");
  let saved;
  try{saved=JSON.parse(source)}catch{throw invalid()}
  const keys=["format","rule","strict","before","after","references","manual","automatic","copy","reason","current"];
  if(!saved || saved.format!=="promptkit-review-v1" ||
     Object.keys(saved).length!==keys.length || outerFieldCount(source)!==keys.length ||
     !keys.every(key=>Object.hasOwn(saved,key)) ||
     typeof saved.strict!=="boolean" || typeof saved.copy!=="boolean" ||
     typeof saved.rule!=="string" || saved.rule.includes("\r") ||
     !["before","after","manual","automatic","reason"].every(key=>typeof saved[key]==="string") ||
     (saved.references!==null && typeof saved.references!=="string") ||
     (saved.current!==null && typeof saved.current!=="string") ||
     (saved.reason!=="" && (!saved.current || !/^C[0-9]{3}$/.test(saved.reason))))throw invalid();
  return {
    rule:saved.rule,strict:saved.strict,copy:saved.copy,
    before:parseJsonl(saved.before),after:parseJsonl(saved.after),
    references:saved.references===null?undefined:parseJsonl(saved.references),
    manual:saved.manual?parseJsonl(saved.manual):new Map(),
    automatic:saved.automatic?parseJsonl(saved.automatic):new Map(),
    current:saved.current,reason:saved.reason
  };
}

// Only keep verified changes. A view of the original results may still have
// an edited copy behind it. Use the inputs from the completed run, not the form.
export function rememberReview(history,session,before,references){
  if(!session || (!session.edits.size && !session.autoIds.size))return history;
  const source=reviewProgress(session,before,references,true,null);
  const entry={source,total:before.size,manual:session.edits.size,automatic:session.autoIds.size};
  return [entry,...history.filter(item=>item.source!==source)].slice(0,3);
}

// Equal pass rates can hide a regression. Pair on stable sample IDs, never
// on the extracted order number that we are testing.
export function orderCodeExample(){
  const rows=(a,b)=>new Map([["订单-01",JSON.stringify({订单号:a})],["订单-02",JSON.stringify({订单号:b})]]);
  return {
    rule:"version 1\nfield 订单号 string required pattern ^[^\\D]{3}$",
    before:rows("123","45X"),after:rows("12X","456")
  };
}

// A simulated file from before 0.2.23. Only the middle edit (45X) is now
// rejected. Use the normal progress parser and worker, without cached results.
export function legacyOrderProgress(){
  const rows=values=>samplesJsonl(new Map(values.map((value,i)=>
    ["订单-0"+(i+1),JSON.stringify({订单号:value})])));
  return JSON.stringify({
    format:"promptkit-review-v1",rule:orderCodeExample().rule,strict:false,
    before:rows(["123","456","789"]),after:rows(["12","45","78"]),
    references:null,manual:rows(["123","45X","789"]),automatic:"",
    copy:true,reason:"",current:null
  });
}
