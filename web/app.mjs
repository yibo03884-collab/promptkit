const $=id=>document.getElementById(id);
const embedded=globalThis.promptkitBundle;
const bytes=embedded ? Uint8Array.from(atob(embedded.wasm),c=>c.charCodeAt(0)) :
  await fetch("../dist/promptkit.wasm").then(r=>{if(!r.ok)throw Error("Wasm 未加载");return r.arrayBuffer()});
const workerURL=embedded?URL.createObjectURL(new Blob([embedded.worker],{type:"text/javascript"})):new URL("./worker.mjs",import.meta.url);
const rule="version 1\nfield /order/id string required\nfield /order/total number required min 0\nfield status string required enum paid,pending\nbanned 机密";
const order=(i,total)=>JSON.stringify({order:{id:"A0"+i,total},status:"paid"},null,2);
const samples=values=>new Map(values.map((v,i)=>["order-0"+(i+1)+".json",order(i+1,v)]));
const examples={good:order(1,89),repair:"\x60\x60\x60json\n"+order(4,"5")+"\n\x60\x60\x60",messy:'{\n  "order": {\n    "total": -8\n  },\n  "status": "ready",\n  "note": "机密"\n}'};
let batch=true, result=null, lastAfter=null, revision=0, worker=null, timer;
function clear() {
  revision++; clearTimeout(timer);worker?.terminate();worker=null;
  result=null;$("fix").disabled=$("download").disabled=true;
  $("status").textContent="";$("report").replaceChildren();$("stats").replaceChildren();
  $("rows").replaceChildren();$("tablebox").hidden=true;$("run").disabled=false;
}
function mode(value){
  batch=value; clear();
  $("one").hidden=batch;$("comparison").hidden=!batch;
  $("batch").classList.toggle("active",batch);$("single").classList.toggle("active",!batch);
  $("heading").textContent=batch?"输出质量对比":"单条输出检查";
  $("subtitle").textContent=batch?"逐个比较同名样本，找出新版引入的错误。":"编辑契约和输出，检查错误位置并预览修复建议。";
  $("run").textContent=batch?"运行对比":"开始检查";
}
function add(parent,tag,txt,cls=""){
  const n=document.createElement(tag);n.textContent=txt;n.className=cls;parent.append(n);return n;
}
function show(r,name){
  $("report").replaceChildren();
  const box=add($("report"),"section","","panel card pad");
  const row=add(box,"div","","row");
  add(row,"h2",name+" · "+(r.ok?"检查通过":"检查未通过"),r.ok?"ok":"bad");
  add(row,"small",r.passed+"/"+(r.passed+r.failed)+" 项通过");
  for(const d of r.diagnostics) add(box,"div",d.code+"　"+d.line+" 行 "+d.column+" 列　"+d.message,"error "+(d.severity==="warning"?"warn":"bad"));
  if(r.repair.applied.length){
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
  $("summary").textContent=data.ok?"未出现新增失败":"发现新增失败";$("summary").className=data.ok?"ok":"bad";
  for(const [i,r] of b.results.entries()){
    const old=a.results[i];const row=add($("rows"),"tr","");
    add(row,"td",r.id);
    for(const entry of [old,r]) add(row,"td",entry.ok?"✓ 通过":"× 失败",entry.ok?"ok":"bad");
    add(row,"td",old.ok===r.ok?(r.ok?"保持通过":"持续失败"):r.ok?"已解决":"新增失败",old.ok===r.ok?"muted":r.ok?"ok":"bad");
    if(old.ok&&!r.ok) row.className="focus";
    add(add(row,"td",""),"button","查看新版 →").onclick=()=>show(r,r.id);
  }
  const first=b.results.find(x=>regressions.includes(x.id))||b.results.find(x=>!x.ok);
  if(first)show(first,first.id);
}
async function files(id) {
  const list=[...$(id).files];
  const map=new Map(await Promise.all(list.map(async f=>[f.name,await f.text()])));
  if(list.length!==map.size)throw Error("同一版本不能出现重复文件名");
  return map;
}
async function run(){
  clear();const token=revision;
  $("status").textContent="正在检查…";$("run").disabled=true;
  const data={bytes,batch,rule:$(batch?"batchrule":"contract").value,text:$("output").value};
  try{
    if(batch) {
      const [a,b]=await Promise.all([files("before"),files("after")]);
      if(token!==revision)return;
      const demo=!a.size&&!b.size;
      data.before=demo?samples([89,"36",-20,5]):a;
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
    result=response.result;
    $("status").textContent="";$("download").disabled=false;
    if(batch)paint(result);
    else{show(result,"当前输出");$("fix").disabled=!result.repair.applied.length}
  }catch(e){if(token===revision)$("status").textContent=e.message}
  finally{if(token===revision){clearTimeout(timer);worker?.terminate();$("run").disabled=false}}
}
function reset(){
  $("before").value=$("after").value="";
  $("contract").value=$("batchrule").value=rule;
  $("output").value=examples.repair;$("settings").open=false;
  run();
}
for(const id of ["contract","output","batchrule","before","after"])$(id).oninput=clear;
$("single").onclick=()=>{mode(false);run()};$("batch").onclick=()=>{mode(true);run()};
$("run").onclick=run;$("reset").onclick=reset;
for(const id of ["good","repair","sample"])$(id).onclick=()=>{$("output").value=examples[id]||examples.messy;run()};
$("fix").onclick=()=>{if(result){$("output").value=result.repair.output;run()}};
$("download").onclick=()=>{
  if(!result)return;
  const a=document.createElement("a");a.download=batch?"comparison.json":"check.json";
  a.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:"application/json"}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$("licensePane").ontoggle=async()=>{
  if(!$("licensePane").open)return;
  $("licenses").textContent=embedded?.license|| (await Promise.all(["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(p=>fetch("../"+p).then(r=>r.text())))).join("\n\n");
};
const params=new URLSearchParams(location.search);
const sample=params.get("case");
if(Object.hasOwn(examples,sample)){
  mode(false);$("contract").value=$("batchrule").value=rule;$("output").value=examples[sample];
  await run();if(params.get("fix")==="1")$("fix").click();
}else reset();
