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
    if(typeof row?.id!=="string" || !row.id.trim() || /[\x00-\x1f\x7f]/.test(row.id))
      throw Error(where+" 需要非空且不含控制字符的字符串 id");
    if(typeof row.text!=="string")throw Error(where+" 需要字符串 text");
    if(samples.has(row.id))throw Error(where+" 的 id 重复");
    samples.set(row.id,row.text);
  }
  if(!samples.size)throw Error("JSONL 样本集为空");
  return samples;
}

export function selectedSamples(files) {
  for(const [name,source] of files){
    if(!/\.jsonl$/i.test(name))continue;
    if(files.size!==1)throw Error("每个版本请单独选择一个 JSONL 文件，或选择一组普通文本文件");
    return parseJsonl(source);
  }
  return files;
}
