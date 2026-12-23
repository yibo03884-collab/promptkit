// A two-column adapter for pasted spreadsheet cells or simple Markdown tables.
// Retain the original decimal spelling, including trailing zeroes.
function orderCells(line, markdown) {
  if (!markdown) {
    if (line.includes("\t")) return line.split("\t").map(x=>x.trim());
    return line.trim().split(/ +/);
  }
  return line.trim().replace(/^\|/,"").replace(/\|$/,"").split("|").map(x=>x.trim());
}

export function checkOrders(engine, source) {
  if (source.length>100000) throw Error("这次粘贴的内容太长，请分批检查。");
  if (!source.trim()) throw Error("请先粘贴订单号和金额两列。");
  const lines=source.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").replace(/\n$/,"").split("\n");
  const markdown=!lines[0].includes("\t") && lines[0].includes("|");
  const first=orderCells(lines[0],markdown);
  const header=first.length===2 && first[0]==="订单号" && ["金额","金额（元）","金额(元)"].includes(first[1]);
  let start=header?1:0;
  if(header && markdown && lines[1]){
    const cells=orderCells(lines[1],true);
    if(cells.length===2 && cells.every(x=>/^:?-{3,}:?$/.test(x)))start++;
  }
  if(lines.length===start)throw Error("只有表头，请在下一行粘贴订单。");
  if(lines.length-start>500)throw Error("每次最多检查 500 笔，请分批粘贴。");
  const rows=lines.slice(start).map((line,i)=>{
    const cells=orderCells(line,markdown);
    if(cells.length>2)throw Error("第 "+(start+i+1)+" 行超过两列，请只复制订单号和金额。");
    return {id:cells[0],amount:cells[1]??"",line:i+start+1};
  });
  const counts=new Map();
  for(const {id} of rows)counts.set(id,1+(counts.get(id)||0));
  const rule="version 1\nfield id string required minlen 1\nfield total number required min 0";
  if(!engine.compile(rule).ok)throw Error("订单规则加载失败。");
  const decimal=/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
  for(const row of rows) {
    const {id,amount}=row;
    // No spreadsheet formula prefixes, embedded tabs, bidi controls or hidden whitespace.
    if(!id)row.issue="缺少订单号";
    else if(!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,63}$/u.test(id))row.issue="请核对订单号格式";
    else if(counts.get(id)>1)row.issue="订单号重复，请核对";
    else if(!amount)row.issue="缺少金额";
    else if(amount.length>64)row.issue="金额内容过长，请核对";
    else if(amount.startsWith("-"))row.issue="金额为负，请核对是否退款";
    else {
      const quoted=amount.startsWith('"')&&amount.endsWith('"');
      const candidate=quoted ? amount.slice(1,-1) : amount.replace(/^￥ */,"").replace(/ *元$/,"");
      if(!decimal.test(candidate)){
        row.issue="请核对金额，最多两位小数";
        continue;
      }
      const plain=amount===candidate;
      const value=plain?candidate:JSON.stringify(candidate);
      const r=engine.evaluate('{"id":'+JSON.stringify(id)+',"total":'+value+'}');
      if(plain && r.ok)continue;
      // Accept only the exact unwrapped decimal, with a successful MoonBit recheck.
      if(!plain && r.repair.ok && r.repair.applied.length &&
         r.repair.output==='{"id":'+JSON.stringify(id)+',"total":'+candidate+'}'){
        row.suggestion=candidate;
      }else row.issue="请核对金额";
    }
  }
  return rows;
}

export function ordersText(rows) {
  if(!rows.length || rows.some(r=>r.issue || r.suggestion))
    throw Error("请先处理所有问题，再复制。");
  return ["订单号\t金额",...rows.map(r=>r.id+"\t"+r.amount)].join("\n");
}

export function reconcileOrders(engine, original, output) {
  function loadSide(text,side,label) {
    let rows;
    try { rows=checkOrders(engine,text) }
    catch(e){throw Object.assign(Error(label+" · "+e.message),{side})}
    const invalid=rows.find(row=>row.issue);
    if(invalid)throw Object.assign(Error(label+"第 "+invalid.line+" 行 · "+invalid.issue),{side,line:invalid.line});
    return rows.map(row=>[row.id,row.suggestion??row.amount]);
  }
  return engine.reconcile(loadSide(original,"source","原单"),loadSide(output,"output","AI 表格"));
}

export function orderDifferences(report) {
  const labels={changed:"金额不符",missing:"漏单",extra:"多单"};
  return ["订单号\t原单金额\tAI 金额\t问题",...report.rows.filter(r=>r.kind!=="matched")
    .map(r=>[r.id,r.expected??"",r.observed??"",labels[r.kind]].join("\t"))].join("\n");
}

// Each operation changes at most one amount per line. Keep the original
// spelling and the line separators so undo never has to rebuild the table.
function updateAmounts(engine,text,replacements){
  const rows=checkOrders(engine,text);
  const parts=text.split(/(\r\n?|\n)/);
  const changes=[];
  for(const row of rows){
    if(!replacements.has(row.id))continue;
    const value=replacements.get(row.id);
    if(row.issue || typeof value!=="string" || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value))
      throw Error("请核对订单号和原单金额。");
    const index=2*(row.line-1),before=parts[index],pos=before.lastIndexOf(row.amount);
    if(pos<0)throw Error("未找到对应金额。");
    const after=before.slice(0,pos)+value+before.slice(pos+row.amount.length);
    parts[index]=after;
    changes.push({index,before,after});
  }
  if(changes.length!==replacements.size)throw Error("请核对订单号和原单金额。");
  const output=parts.join("");
  if(output.length>100000)throw Error("更正后表格过长，请分批核对。");
  return {output,changes};
}

export function replaceOrderAmount(engine,text,id,value){
  return updateAmounts(engine,text,new Map([[id,value]])).output;
}

// Use the original sheet as the sole source of replacement amounts. Reject
// the whole selection if any ID is duplicated, missing, extra or already equal.
export function correctOrders(engine,original,output,ids){
  const report=reconcileOrders(engine,original,output);
  const wanted=new Set(ids);
  if(!wanted.size || wanted.size!==ids.length)throw Error("请选择不重复的订单。");
  const replacements=new Map();
  for(const row of report.rows){
    if(row.kind==="changed" && wanted.has(row.id))replacements.set(row.id,row.expected);
  }
  if(replacements.size!==wanted.size)throw Error("订单已变化，请重新核对。");
  const edit=updateAmounts(engine,output,replacements);
  const checked=reconcileOrders(engine,original,edit.output);
  if(checked.counts.matched!==report.counts.matched+wanted.size ||
     checked.rows.some(row=>wanted.has(row.id) && row.kind!=="matched"))
    throw Error("更正未通过复查，请重新核对。");
  return {...edit,report:checked};
}

export function undoOrderChanges(text,changes){
  const parts=text.split(/(\r\n?|\n)/);
  for(const {index,before,after} of changes){
    if(parts[index]!==after)throw Error("表格已编辑，无法撤销。");
    parts[index]=before;
  }
  return parts.join("");
}
