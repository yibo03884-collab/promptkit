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
    if(typeof row.id!=="string" || !row.id.trim() || /[\x00-\x1f\x7f]/.test(row.id))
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
