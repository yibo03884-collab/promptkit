import {createEngine} from "./engine.mjs";
import {checkOrders,ordersText} from "./orders.mjs";
import {selectedSamples} from "./samples.mjs";
const $=id=>document.getElementById(id);
const embedded=globalThis.promptkitBundle;
const bytes=embedded ? Uint8Array.from(atob(embedded.wasm),c=>c.charCodeAt(0)) :
  await fetch("../dist/promptkit.wasm").then(r=>{if(!r.ok)throw Error("Wasm 未加载");return r.arrayBuffer()});
const workerURL=embedded?URL.createObjectURL(new Blob([embedded.worker],{type:"text/javascript"})):new URL("./worker.mjs",import.meta.url);
const rule="version 1\nfield /order/id string required\nfield /order/total number required min 0\nfield status string required enum paid,pending\nbanned 机密";
const order=(i,total)=>JSON.stringify({order:{id:"A0"+i,total},status:"paid"},null,2);
const samples=values=>new Map(values.map((v,i)=>["order-0"+(i+1)+".json",order(i+1,v)]));
const examples={good:order(1,89),repair:"\x60\x60\x60json\n"+order(4,"5")+"\n\x60\x60\x60",messy:'{\n  "order": {\n    "total": -8\n  },\n  "status": "ready",\n  "note": "机密"\n}'};
let batch=true, result=null, lastBefore=null,lastAfter=null,brief=null,undo=null, revision=0, worker=null, timer;
function resetUndo(){undo=null;$("undo").disabled=true}
function clear() {
  revision++; clearTimeout(timer);worker?.terminate();worker=null;
  result=null;brief=null;$("fix").disabled=$("download").disabled=true;
  $("status").textContent="";$("report").replaceChildren();$("stats").replaceChildren();
  $("rows").replaceChildren();$("tablebox").hidden=true;$("run").disabled=false;
}
function mode(value){
  $("quick").hidden=true;$("advanced").hidden=false;
  $("orders").classList.toggle("active",false);
  batch=value; clear(); resetUndo();
  $("one").hidden=batch;$("comparison").hidden=!batch;
  $("batch").classList.toggle("active",batch);$("single").classList.toggle("active",!batch);
  $("heading").textContent=batch?"输出质量对比":"单条输出检查";
  $("subtitle").textContent=batch?"按文件名或 ID 配对，找出新版引入的错误。":"编辑契约和输出，检查错误位置并预览修复建议。";
  $("run").textContent=batch?"运行对比":"开始检查";
}
function add(parent,tag,txt,cls=""){
  const n=document.createElement(tag);n.textContent=txt;n.className=cls;parent.append(n);return n;
}
// Highlight the first changed line without normalizing input or rendering markup.
function diff(parent,a,b,left,right,repair=false){
  if(a===b)return;
  const old=a.split(/\r?\n/), now=b.split(/\r?\n/);
  let i=0;
  while(i<old.length&&i<now.length&&old[i]===now[i])i++;
  if(i===old.length&&i===now.length)return;
  const x=Array.from(old[i]??""),y=Array.from(now[i]??"");
  let from=0,end=0;
  while(from<Math.min(x.length,y.length)&&x[from]===y[from])from++;
  while(end<Math.min(x.length,y.length)-from && x[x.length-1-end]===y[y.length-1-end])end++;
  const pair=add(parent,"div","","grid diff");
  for(const [chars,title,cls] of [[x,left,"prior"],[y,right,repair?"next":""]]){
    const pane=add(pair,"div","",cls);
    add(pane,"small",title+" · 首处差异在第 "+(i+1)+" 行");
    const prefix=chars.slice(Math.max(0,from-60),from).join("");
    const line=add(pane,"pre",(from>60?"…":"")+prefix);
    const fragment=chars.slice(from,chars.length-end);
    add(line,"mark",fragment.length?fragment.slice(0,500).join("")+(fragment.length>500?"…":""):"∅");
    line.append(chars.slice(chars.length-end,chars.length-end+60).join("")+(end>60?"…":""));
  }
}
function filterRows(){
  const term=$("query").value.trim().toLowerCase(), kind=$("filter").value;
  let count=0;
  for(const row of $("rows").children){
    const visible=row.firstElementChild.textContent.toLowerCase().includes(term) && (kind==="all"||row.dataset.kinds.split(" ").includes(kind));
    row.hidden=!visible;if(visible)count++;
  }
  $("empty").hidden=count>0;
  if($("report").firstChild&&!Array.from($("rows").children).some(row=>!row.hidden&&row.querySelector("button").getAttribute("aria-pressed")==="true"))$("report").replaceChildren();
}
$("query").oninput=filterRows;$("filter").onchange=filterRows;
function show(r,name){
  $("report").replaceChildren();
  const box=add($("report"),"section","","panel card pad");
  const row=add(box,"div","","row");
  add(row,"h2",name+" · "+(r.ok?"检查通过":"检查未通过"),r.ok?"ok":"bad");
  add(row,"small",r.passed+"/"+(r.passed+r.failed)+" 项通过");
  for(const d of r.diagnostics) add(box,"div",d.code+"　"+d.line+" 行 "+d.column+" 列　"+d.message,"error "+(d.severity==="warning"?"warn":"bad"));
  if(batch){
    for(const row of $("rows").children)row.querySelector("button").setAttribute("aria-pressed",String(row.firstElementChild.textContent===name));
    diff(box,lastBefore.get(name),lastAfter.get(name),"原版","新版");
  }
  if(r.repair.applied.length){
    if(!batch)diff(box,$("output").value,r.repair.output,"当前文本","修复预览",true);
    add(box,"p","建议修复 · "+r.repair.applied.join("，")+"。复查"+(r.repair.ok?"通过。":"仍有问题。"),"card");
    const details=add(box,"details","","card");add(details,"summary","预览修复结果");add(details,"pre",r.repair.output);
  }
  if(r.minimal!==null && r.minimal!==(batch?lastAfter.get(name):$("output").value)){
    const d=add(box,"details","","card");add(d,"summary","查看缩减后的失败样本");add(d,"pre",r.minimal);
  }
  if(batch) add(box,"button","在单条检查中打开","card").onclick=()=>{
    $("output").value=lastAfter.get(name);$("contract").value=$("batchrule").value;
    mode(false);run();window.scrollTo(0,0);
  };
}
function paint(data){
  const {before:a,after:b,improvements,regressions}=data;
  const pct=n=>(100*n).toFixed(1).replace(/\.0$/,"")+"%";
  for(const [title,value,color,rate] of [
    ["原版本通过率",pct(a.passRate),"",a.passRate],
    ["新版本通过率",pct(b.passRate),"",b.passRate],
    ["已解决",improvements.length+" 条","ok",improvements.length/a.total],
    ["新增失败",regressions.length+" 条",regressions.length?"bad":"ok",regressions.length/a.total]]){
    const el=add($("stats"),"div","","metric panel");add(el,"small",title);add(el,"b",value,color);
    const bar=add(add(el,"div","","bar"),"i","");bar.style.width=pct(rate);
    if(color)bar.style.background=color==="ok"?"#13966c":"#da514d";
  }
  $("tablebox").hidden=false;
  $("caption").textContent=($("after").files.length?"本地文件":"示例订单")+" · "+a.total+" 组";
  const changed=new Set(data.newErrors.map(x=>x.id));
  $("summary").textContent=(data.ok?"对比通过":"对比未通过")+(changed.size?" · "+changed.size+" 条旧样本出现新问题":"");$("summary").className=data.ok?"ok":"bad";
  for(const [i,r] of b.results.entries()){
    const old=a.results[i];const row=add($("rows"),"tr","");
    const altered=changed.has(r.id);
    row.dataset.kinds=[old.ok&&!r.ok?"new":"",altered?"changed":"",!old.ok&&r.ok?"fixed":"",!r.ok?"failed":"",r.diagnostics.some(d=>d.severity==="warning")?"warning":""].join(" ");
    add(row,"td",r.id).title=r.id;
    for(const entry of [old,r]) add(row,"td",entry.ok?(entry.diagnostics.length?"有警告":"✓ 通过"):"× 失败",entry.ok?(entry.diagnostics.length?"warn":"ok"):"bad");
    add(row,"td",altered?"新问题":old.ok===r.ok?(r.ok?"保持通过":"持续失败"):r.ok?"已解决":"新增失败",altered?"warn":old.ok===r.ok?"muted":r.ok?"ok":"bad");
    if((old.ok&&!r.ok)||(altered&&data.strict)) row.className="focus";
    add(add(row,"td",""),"button","查看 →").onclick=()=>{
      show(r,r.id);$("report").scrollIntoView({block:"nearest"});
    };
  }
  $("query").value="";$("filter").value="all";$("empty").hidden=true;
  const first=b.results.find(x=>x.id===regressions[0])||b.results.find(x=>changed.has(x.id))||b.results.find(x=>!x.ok);
  if(first)show(first,first.id);
}
async function files(id) {
  const list=[...$(id).files];
  const map=new Map(await Promise.all(list.map(async f=>[f.name,await f.text()])));
  if(list.length!==map.size)throw Error("同一版本不能出现重复文件名");
  return selectedSamples(map);
}
async function run(){
  clear();const token=revision;
  $("status").textContent="正在检查…";$("run").disabled=true;
  const data={bytes,batch,strict:$("strict").checked,rule:$(batch?"batchrule":"contract").value,text:$("output").value};
  try{
    if(batch) {
      const load=(id,label)=>files(id).catch(e=>{throw Error(label+" · "+e.message)});
      const [a,b]=await Promise.all([load("before","原版本"),load("after","新版本")]);
      if(token!==revision)return;
      const demo=!a.size&&!b.size;
      data.before=lastBefore=demo?samples([89,"36",-20,5]):a;
      data.after=lastAfter=demo?samples([89,36,20,"5"]):b;
    }
    const response=await new Promise((resolve,reject)=>{
      worker=new Worker(workerURL,{type:embedded?"classic":"module"});
      worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message||"检查器加载失败，请用离线版或本地服务器打开。"));
      timer=setTimeout(()=>reject(Error("检查超时，请缩小输入或简化规则。")),10000);
      worker.postMessage(data);
    });
    if(token!==revision)return;
    if(response.error)throw Error(response.error);
    result=response.result;brief=response.brief;
    $("status").textContent="";$("download").disabled=false;
    if(batch)paint(result);
    else{show(result,"当前输出");$("fix").disabled=!result.repair.applied.length}
  }catch(e){if(token===revision)$("status").textContent=e.message}
  finally{if(token===revision){clearTimeout(timer);worker?.terminate();$("run").disabled=false}}
}
function reset(){
  resetUndo();$("strict").checked=false;$("privacy").value="brief";
  $("before").value=$("after").value="";
  $("contract").value=$("batchrule").value=rule;
  $("output").value=examples.repair;$("settings").open=false;
  run();
}
for(const id of ["contract","output","batchrule","before","after","strict"])$(id).oninput=()=>{resetUndo();clear()};
$("single").onclick=()=>{mode(false);run()};$("batch").onclick=()=>{mode(true);run()};
$("run").onclick=run;$("reset").onclick=reset;
for(const id of ["good","repair","sample"])$(id).onclick=()=>{resetUndo();$("output").value=examples[id]||examples.messy;run()};
$("fix").onclick=()=>{if(result){undo=$("output").value;$("undo").disabled=false;$("output").value=result.repair.output;run()}};
$("undo").onclick=()=>{if(undo!==null){$("output").value=undo;resetUndo();run()}};
$("download").onclick=()=>{
  if(!result)return;
  const a=document.createElement("a");a.download=batch?"comparison.json":"check.json";
  a.href=URL.createObjectURL(new Blob([JSON.stringify($("privacy").value==="brief"?brief:result,null,2)],{type:"application/json"}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$("licensePane").ontoggle=async()=>{
  if(!$("licensePane").open)return;
  $("licenses").textContent=embedded?.license|| (await Promise.all(["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(p=>fetch("../"+p).then(r=>r.text())))).join("\n\n");
};
function openOrders(){
  clear();resetUndo();
  $("quick").hidden=false;$("advanced").hidden=true;
  for(const id of ["orders","batch","single"])$(id).classList.toggle("active",id==="orders");
}
$("orders").onclick=openOrders;
const initialOrders='订单号\t金额\nA01\t89.90\nA02\t36\nA03\t20.50\nA04\t"5"';
let orderEngine,orderState,priorOrders;
function reviewOrders(source,demo=false,prior=null){
  orderEngine??=createEngine(bytes);
  const rows=checkOrders(orderEngine,source);
  const issues=rows.filter(row=>row.issue).length;
  const fixes=rows.filter(row=>row.suggestion).length;
  const done=issues+fixes===0;
  priorOrders=prior;
  orderState={source,rows,demo};
  $("editOrders").hidden=true;$("orderReview").hidden=false;$("pasteOrders").hidden=false;
  $("manualCopy").value="";$("manualCopy").hidden=true;
  $("orderSource").value="";$("orderNotice").textContent="";
  $("orderCount").textContent=(demo?"示例订单":"我的订单")+" · "+rows.length+" 笔";
  $("orderLead").classList.toggle("done",done);
  $("orderHeadline").textContent=done?(prior?"修好了，":"")+rows.length+" 笔订单格式全部通过":
    [fixes?fixes+" 笔可以修复":"",issues?issues+" 笔需要核对":""].filter(Boolean).join("，");
  $("orderHint").textContent=done?"复制结果后，可以直接粘贴到表格里。":
    demo?'A04 的金额是文字 "5"，去掉引号就能当数字用。':
    issues?"点红色行的「去修改」核对原文。金额有疑问时会原样保留。":"请确认下方建议。修复只改格式，原文件不变。";
  $("orderFilter").hidden=done||rows.length===issues+fixes;
  $("issuesOnly").checked=false;
  const body=$("orderRows");body.replaceChildren();
  body.parentElement?.parentElement?.scrollTo(0,0);
  for(const row of rows){
    const tr=add(body,"tr","",row.issue?"fail":row.suggestion?"suggest":"");
    add(tr,"td",row.id||"（空）");add(tr,"td",row.amount||"（空）");
    const status=add(tr,"td",row.issue?"第 "+row.line+" 行 · "+row.issue:row.suggestion?"建议改为 "+row.suggestion:"✓ 通过",
      row.issue?"bad":row.suggestion?"warn":"ok");
    if(row.issue)add(status,"button","去修改").onclick=()=>{
      editOrders(source);
      const field=$("orderSource"), lines=field.value.split("\n");
      const offset=lines.slice(0,row.line-1).reduce((sum,s)=>sum+s.length+1,0);
      field.setSelectionRange(offset,offset+lines[row.line-1].length);
      field.scrollTop=Math.max(0,(row.line-2)*parseFloat(getComputedStyle(field).lineHeight));
    };
  }
  $("fixOrders").hidden=!fixes;$("copyOrders").hidden=!done;
  $("changeOrders").classList.toggle("primary",!done&&!fixes);
  $("undoOrders").hidden=!prior;
}
$("issuesOnly").onchange=()=>{
  for(const tr of $("orderRows").children)tr.hidden=$("issuesOnly").checked && !tr.className;
};
function editOrders(value){
  $("orderReview").hidden=true;$("pasteOrders").hidden=true;$("editOrders").hidden=false;
  $("ordersError").textContent="";$("orderSource").value=value;$("orderSource").focus();
}
$("pasteOrders").onclick=()=>editOrders("");
$("changeOrders").onclick=()=>editOrders(orderState.source);
$("cancelOrders").onclick=()=>{
  $("orderSource").value="";$("editOrders").hidden=true;$("orderReview").hidden=false;$("pasteOrders").hidden=false;
};
$("checkOrders").onclick=()=>{
  try{reviewOrders($("orderSource").value)}
  catch(e){$("ordersError").textContent=e.message}
};
$("orderSource").oninput=()=>{$("ordersError").textContent=""};
$("fixOrders").onclick=()=>{
  const {source,rows,demo}=orderState;
  const lines=source.replace(/\r\n?/g,"\n").split("\n");
  for(const row of rows)if(row.suggestion){
    const index=row.line-1;
    // The amount is always in the last column. Keep all other cells exactly as pasted.
    const offset=lines[index].lastIndexOf(row.amount);
    if(offset<0)throw Error("未找到原金额");
    lines[index]=lines[index].slice(0,offset)+row.suggestion+lines[index].slice(offset+row.amount.length);
  }
  reviewOrders(lines.join("\n"),demo,orderState);
};
$("undoOrders").onclick=()=>reviewOrders(priorOrders.source,priorOrders.demo);
$("resetOrders").onclick=()=>reviewOrders(initialOrders,true);
$("copyOrders").onclick=async()=>{
  const state=orderState, text=ordersText(state.rows);
  const tip="如需保留开头的 0 或长编号，请先把表格的订单号列设为文本。";
  try{
    await navigator.clipboard.writeText(text);
    if(state===orderState)$("orderNotice").textContent="已复制。"+tip;
  }catch{
    if(state!==orderState || $("orderReview").hidden || $("quick").hidden)return;
    const field=$("manualCopy");field.value=text;field.hidden=false;field.focus();field.select();
    $("orderNotice").textContent="请按 Ctrl+C 或长按选中的内容复制。"+tip;
  }
};
reviewOrders(initialOrders,true);
const params=new URLSearchParams(location.search);
const sample=params.get("case");
if(Object.hasOwn(examples,sample)){
  mode(false);$("contract").value=$("batchrule").value=rule;$("output").value=examples[sample];
  await run();if(params.get("fix")==="1")$("fix").click();
}else{
  $("contract").value=$("batchrule").value=rule;
  $("output").value=examples.repair;
  if(params.get("mode")==="compare"){mode(true);reset()}
  else openOrders();
}
