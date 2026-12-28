import {healthHTML,healthSummary,checkSources,holdoutExample} from "./health.mjs";
import {orderReportHTML} from "./order-report.mjs";
import {createEngine,failureGroups,reviewedCopy} from "./engine.mjs";
import {checkOrders,ordersText,reconcileOrders,correctOrders,undoOrderChanges,orderDifferences} from "./orders.mjs";
import {legacyOrderProgress,orderCodeExample,decodeInput,selectedSamples,samplesJsonl,failureJsonl,reviewProgress,parseReviewProgress,rememberReview} from "./samples.mjs";
const $=id=>document.getElementById(id);
const embedded=globalThis.promptkitBundle;
$("openReview").onclick=()=>{
  const page=$("reviewPage");
  if(!page.hasAttribute("srcdoc") && !page.hasAttribute("src")){
    if(embedded)page.srcdoc=embedded.review.replace("__PROMPTKIT_WASM__",embedded.wasm);
    else page.src="../docs/review-run.html";
  }
  $("reviewDialog").showModal();
};
$("closeReview").onclick=()=>$("reviewDialog").close();
const bytes=embedded ? Uint8Array.from(atob(embedded.wasm),c=>c.charCodeAt(0)) :
  await fetch("../dist/promptkit.wasm").then(r=>{if(!r.ok)throw Error("Wasm 未加载");return r.arrayBuffer()});
const workerURL=embedded?URL.createObjectURL(new Blob([embedded.worker],{type:"text/javascript"})):new URL("./worker.mjs",import.meta.url);
const rule="version 1\nfield /order/id string required\nfield /order/total number required min 0\nfield status string required enum paid,pending\nbanned 机密";
const order=(i,total)=>JSON.stringify({order:{id:"A0"+i,total},status:"paid"},null,2);
const samples=values=>new Map(values.map((v,i)=>["order-0"+(i+1)+".json",order(i+1,v)]));
const examples={good:order(1,89),repair:"\x60\x60\x60json\n"+order(4,"5")+"\n\x60\x60\x60",messy:'{\n  "order": {\n    "total": -8\n  },\n  "status": "ready",\n  "note": "机密"\n}'};
let lastReferences, comparisonSession, activeTrial;
let precisionDemo=false, measuredReviews=false, holdoutDemo=false, orderDemo=null;
function clearDemoKind(){
  precisionDemo=measuredReviews=holdoutDemo=false;
  orderDemo=null;
}
const precisionValues=["89.90","89.900000000000001"];
let batch=true, result=null, lastBefore=null,lastAfter=null,brief=null,undo=null, revision=0, running=null;
function resetUndo(){undo=null;$("undo").disabled=true}
let recent=[];
function renderRecent(){
  $("recentPanel").hidden=!recent.length;
  const list=$("recentSelect");
  list.replaceChildren();
  list.hidden=recent.length<2;
  if(!recent.length)return;
  $("recentHint").textContent="本页只暂存最近 3 份。刷新或关闭前，请找回副本并保存进度。";
  const describe=item=>item.total+" 组 · 手改 "+item.manual+" 条 · 自动修复 "+item.automatic+" 条";
  for(const [i,item] of recent.entries()){
    list.add(new Option((i===0?"最近":i===1?"上一次":"更早")+" · "+describe(item),String(i)));
  }
  $("recentTitle").textContent=recent.length===1?"刚才的修改还在 · "+describe(recent[0]):"本页有 "+recent.length+" 份修改副本可找回";
}
$("forgetReview").onclick=()=>{
  recent.splice($("recentSelect").selectedIndex,1);
  renderRecent();
};
$("recoverReview").onclick=()=>{
  const item=recent[$("recentSelect").selectedIndex];
  if(item)restoreProgress(null,item);
};
let searching;
function clear() {
  searching?.abort();searching=null;
  $("shortest").disabled=true;
  $("shortResult").hidden=true;
  $("shortResult").replaceChildren();
  stopHealth();$("healthBar").hidden=true;
  $("sourceStatus").textContent="";
  $("centPanel").hidden=true;
  const history=rememberReview(recent,comparisonSession,lastBefore,lastReferences);
  if(history!==recent){recent=history;renderRecent()}
  lastBefore=lastAfter=lastReferences=null;
  $("precisionGuide").hidden=$("precisionDemo").hidden=true;
  closeFailures();
  $("saveProgress").disabled=true;
  progressMessage("下次接着核对");
  $("legacyDemo").hidden=$("codeDemo").hidden=$("conflictDemo").hidden=$("reviewCases").hidden=true;
  comparisonSession=activeTrial=null;$("repairBar").hidden=true;
  revision++;running?.abort();running=null;
  result=null;brief=null;$("fix").disabled=$("download").disabled=true;
  $("status").textContent="";$("report").replaceChildren();$("stats").replaceChildren();
  $("rows").replaceChildren();$("tablebox").hidden=true;$("run").disabled=false;
}
function mode(value){
  $("pairs").hidden=true;$("reconcile").classList.toggle("active",false);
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
    const mark=add(line,"mark",fragment.length?"":"∅");
    const parts=fragment.slice(0,500).join("").split("\uFEFF");
    for(const [index,part] of parts.entries()){
      if(index)add(mark,"span","U+FEFF","invisibleChar").title="正文中的不可见字符，原文未改动";
      mark.append(part);
    }
    if(fragment.length>500)mark.append("…");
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
// MoonBit columns count Unicode scalars. Textarea selections use UTF-16 offsets.
function selectDifference({line,column}){
  const field=$("output"), text=field.value;
  let start=0;
  for(let n=1;n<line;n++){
    const end=text.indexOf("\n",start);
    if(end<0)return;
    start=end+1;
  }
  for(let n=1;n<column && start<text.length;n++){
    start+=text.codePointAt(start)>0xffff?2:1;
  }
  const width=start===text.length?0:text.codePointAt(start)>0xffff?2:1;
  field.focus();
  field.setSelectionRange(start,start+width);
}
function show(r,name){
  $("report").replaceChildren();
  const box=add($("report"),"section","","panel card pad");
  const row=add(box,"div","","row");
  add(row,"h2",name+" · "+(r.ok?"检查通过":"检查未通过"),r.ok?"ok":"bad");
  if(r.referenceOk!==undefined)add(box,"p",r.referenceOk?"参考字段一致":"未能通过参考答案核对",r.referenceOk?"ok":"bad");
  add(row,"small",r.passed+"/"+(r.passed+r.failed)+" 项通过");
  const added=batch?new Set(result.newErrors.find(row=>row.id===name)?.diagnostics):undefined;
  for(const d of r.diagnostics){
    const prefix=added?.has(d)?"本次新增 · ":"";
    add(box,"div",prefix+d.code+"　"+d.line+" 行 "+d.column+" 列　"+d.message,"error "+(d.severity==="warning"?"warn":"bad"));
  }
  if(!batch){
    const mismatch=r.diagnostics.find(d=>d.code==="C009");
    if(mismatch)add(box,"button","定位首处差异").onclick=()=>selectDifference(mismatch);
    renderSnapshotDemo(r,mismatch);
  }
  if(batch){
    for(const row of $("rows").children)row.querySelector("button").setAttribute("aria-pressed",String(row.firstElementChild.textContent===name));
    if(activeTrial?.fixed.has(name)){
      diff(box,comparisonSession.raw.get(name),lastAfter.get(name),"新版原文","试修副本",true);
    }else diff(box,lastBefore.get(name),lastAfter.get(name),"原版","新版");
  }
  if(r.repair.applied.length){
    if(!batch)diff(box,$("output").value,r.repair.output,"当前文本","修复预览",true);
    add(box,"p","建议修复 · "+r.repair.applied.join("，")+"。复查"+(r.repair.ok?"通过。":"仍有问题。"),"card");
    const details=add(box,"details","","card");add(details,"summary","预览修复结果");add(details,"pre",r.repair.output);
  }
  if(r.referenceExcerpt){
    add(box,"p","参考字段摘录 · 仅用于核对参考答案，可能省略其他必填内容。","card");
    add(box,"pre",r.referenceExcerpt);
  }
  if(r.minimal!==null && r.minimal!==(batch?lastAfter.get(name):$("output").value)){
    const d=add(box,"details","","card");add(d,"summary",r.referenceOk===undefined?"查看缩减后的失败样本":"查看能复现全部报错的精简样本");add(d,"pre",r.minimal);
  }
  if(batch) add(box,"button","在单条检查中打开","card").onclick=()=>{
    $("expected").value=lastReferences?.get(name)??"";
    $("output").value=lastAfter.get(name);$("contract").value=$("batchrule").value;
    mode(false);run();window.scrollTo(0,0);
  };
}
const failureLabels={
  C001:"JSON 无效",C003:"缺必填字段",C004:"类型不符",C005:"选项不符",
  C006:"长度不符",C007:"格式不符",C008:"含禁用词",C009:"快照变化",
  C010:"顶层类型不符",C011:"规则无效",C012:"数值越界",C013:"重复字段",
  C014:"多份结果或多余片段",C016:"缺参考字段",C017:"与参考值不符",C018:"条件要求补字段",C019:"条件禁止字段"
};
let queue=null, editing=null;
let observationTask;
function closeFailures(){
  observationTask?.abort();observationTask=null;
  editing?.abort();editing=null;
  if($("failureDialog").open)$("failureDialog").close();
  queue=null;
  $("failureCase").replaceChildren();
  $("failureReasons").replaceChildren();
}
$("closeFailures").onclick=closeFailures;
$("failureDialog").oncancel=closeFailures;
function setEditing(active){
  $("failureFooter").hidden=active;
  $("failureReasons").hidden=active;
}
function addEditControls(box,row,rating,output){
  const controls=add(box,"div","","actions");
  controls.id="editActions";
  if(!activeTrial && (comparisonSession.edits.size||comparisonSession.autoIds.size)){
    add(controls,"button","返回修改副本继续核对","primary").onclick=()=>{
      displayComparison(true);openFailures();
    };
    return;
  }
  const feedback=add(box,"div","","error bad");
  feedback.id="editFeedback";
  feedback.setAttribute("role","alert");
  const quick=rating && row.id==="09" && output.includes('"rating":3,') &&
    lastReferences?.get(row.id)==='{"rating":3.5}';
  if(quick){
    const button=add(controls,"button","试改为 3.5 分","primary");
    button.id="fixRating";
    button.onclick=()=>submit(output.replace('"rating":3,','"rating":3.5,'));
  }
  const edit=add(controls,"button","手动修改",quick?"":"primary");
  edit.id="editFailure";
  add(controls,"small","仅修改副本，通过复查才保留。");
  let draft;
  edit.onclick=()=>{
    setEditing(true);
    controls.replaceChildren();
    feedback.textContent="";
    draft=add(controls,"textarea","");
    draft.id="editReply";
    draft.setAttribute("aria-label","修改后的输出");
    draft.spellcheck=false;
    draft.value=output;
    const initial=draft.value;
    const save=add(controls,"button","复查并保存到副本","primary");
    save.id="applyEdit";
    save.disabled=true;
    draft.oninput=()=>{save.disabled=draft.value===initial;feedback.textContent=""};
    save.onclick=()=>submit(draft.value);
    const cancel=add(controls,"button","取消修改");
    cancel.id="cancelEdit";
    cancel.onclick=()=>{editing?.abort();editing=null;showFailure(queue.index)};
    draft.focus();
  };
  async function submit(text){
    if(editing)return;
    const controller=new AbortController();
    editing=controller;
    const buttons=controls.querySelectorAll("button:not(#cancelEdit)");
    for(const b of buttons)b.disabled=true;
    if(draft)draft.readOnly=true;
    setEditing(true);
    feedback.textContent="";
    const pending=add(controls,"small","正在复查…");
    try{
      const response=await checkInWorker({bytes,rule:comparisonSession.rule,text,reference:lastReferences?.get(row.id)},controller.signal);
      if(controller.signal.aborted)return;
      if(response.error)throw Error(response.error);
      const checked=response.result;
      if(!checked.ok){
        const errors=checked.diagnostics.filter(d=>d.severity==="error");
        throw Error(errors.map(d=>"第 "+d.line+" 行 · "+d.message).join(" / ")||"未通过复查");
      }
      const previous=result, {code,index}=queue;
      comparisonSession.edits.set(row.id,{text,checked});
      displayComparison(true);
      showEditOutcome(row.id,previous,code,index);
    }catch(e){
      if(controller.signal.aborted)return;
      feedback.textContent="未保存。"+e.message;
      if(!draft)setEditing(false);
      feedback.scrollIntoView({block:"nearest"});
    }finally{
      if(editing===controller)editing=null;
      pending.remove();
      for(const b of buttons)b.disabled=false;
      if(draft)draft.readOnly=false;
    }
  }
}
function showEditOutcome(id,previous,code,index){
  const box=$("failureCase");
  box.replaceChildren();
  $("failureReasons").replaceChildren();
  queue=null;
  setEditing(true);
  const left=result.after.total-result.after.passed;
  $("failureTitle").textContent="修改副本 · 复查通过";
  $("failureScope").textContent="原始回复和成绩保留不变。";
  const outcome=add(box,"div","");
  outcome.id="editOutcome";
  add(outcome,"strong","样本 "+id+" 已通过"+(lastReferences?"规则和参考答案":"规则")+"核对");
  add(outcome,"p","新版通过 "+previous.after.passed+" → "+result.after.passed+" 条 · 新增失败 "+previous.regressions.length+" → "+result.regressions.length+" 条");
  add(outcome,"p",left?"还有 "+left+" 条未通过。":"所有样本均已通过。");
  const actions=add(box,"div","","actions card");
  const next=add(actions,"button",left?"继续核对":"返回对比并查看副本","primary");
  next.id="continueReview";
  next.onclick=()=>left?openFailures(code,index):closeFailures();
  const undoEdit=add(actions,"button","撤销这次修改");
  undoEdit.id="undoEdit";
  undoEdit.onclick=()=>{undoReviewed();openFailures(code,index)};
  add(actions,"button","下载副本（含原文）").onclick=()=>$("saveBatch").click();
  const progress=add(actions,"button","保存进度（含两版原文和参考答案）");
  progress.id="saveOutcome";
  progress.onclick=()=>saveProgress(progress);
  const prior=comparisonSession.raw.get(id), revised=lastAfter.get(id);
  if(measuredReviews && id==="09" && revised===prior.replace('"rating":3,','"rating":3.5,')){
    const pair=add(box,"div","","grid card");
    for(const [label,score,cls] of [["AI 原始评分","3 分","observed"],["副本评分 · 与原评论一致","3.5 分","expected"]]){
      const panel=add(pair,"div","",cls);
      add(panel,"b",label);add(panel,"strong",score,"ratingValue");
    }
    const details=add(box,"details","","card");
    add(details,"summary","查看修改前后的原文差异");
    diff(details,prior,revised,"新版原文","修改副本",true);
  }else diff(box,prior,revised,"新版原文","修改副本",true);
  box.scrollTop=0;
  next.focus({preventScroll:true});
}
function showFailure(index){
  if(!queue||index<0||index>=queue.rows.length)return;
  setEditing(false);
  observationTask?.abort();observationTask=null;
  queue.index=index;
  const row=queue.rows[index], box=$("failureCase");
  box.replaceChildren();
  const heading=add(box,"div","","row");
  add(heading,"h3","样本 "+row.id);
  const lost=result.regressions.includes(row.id);
  const changed=result.newErrors.some(entry=>entry.id===row.id);
  add(heading,"strong",lost?"新增失败":changed?"原有失败中出现新问题":"持续失败",lost?"bad":"warn");
  const output=lastAfter.get(row.id);
  const reference=lastReferences?.get(row.id);
  const excerpt=row.referenceExcerpt;
  const rating=measuredReviews && excerpt && row.diagnostics.some(d=>d.code==="C017");
  for(const d of row.diagnostics){
    if(d.severity!=="error" || (queue.code && d.code!==queue.code))continue;
    const reason=rating && d.code==="C017"?"AI 把原评论的评分抄错了。":d.message+" · 第 "+d.line+" 行，第 "+d.column+" 列";
    add(box,"div",reason,"error bad");
  }
  const original=comparisonSession.materials?.get(row.id);
  if(original!==undefined){
    const context=add(box,"div","","sourceNote");
    add(context,"b","原始材料");
    add(context,"div",original||"（空材料）");
    if(row.diagnostics.some(d=>d.code==="C017")){
      // A single observation cannot determine the model's reasoning.
      const task=new AbortController();
      observationTask=task;
      checkInWorker({bytes,observation:true,reference,output,original},task.signal).then(response=>{
        if(task.signal.aborted||!context.isConnected)return;
        for(const field of response.observations||[]){
          add(context,"b",field.field+" · 复查线索");
          add(context,"div",field.hint.evidence+" "+field.hint.advice);
        }
      }).catch(()=>{if(!task.signal.aborted)add(context,"div","未能分析线索，请手动核对。")});
    }
  }
  if(reference!==undefined && !row.referenceOk){
    const pair=add(box,"div","","grid card");
    const expected=add(pair,"div","","expected");
    const observed=add(pair,"div","","observed");
    if(rating){
      // These two values come only from the bundled ratings fixture.
      add(expected,"b","原评论评分");
      add(expected,"strong",JSON.parse(reference).rating+" 分","ratingValue");
      add(observed,"b","AI 写成了");
      add(observed,"strong",JSON.parse(excerpt).rating+" 分","ratingValue");
    }else{
      add(expected,"b","参考答案");add(expected,"pre",reference);
      add(observed,"b",excerpt?"AI 输出摘录":"当前输出");
      add(observed,"pre",excerpt||output||"（空回复）");
    }
  }
  addEditControls(box,row,rating,output);
  if(reference===undefined || row.referenceOk || excerpt){
    const raw=add(box,"details","","card");
    raw.open=!excerpt;
    add(raw,"summary","查看当前输出原文");add(raw,"pre",output||"（空回复）");
  }
  if(reference!==undefined && row.referenceOk){
    const ref=add(box,"details","","card");
    add(ref,"summary","查看已核对一致的参考答案");add(ref,"pre",reference);
  }
  const prior=add(box,"details","","card");
  add(prior,"summary","查看原版本回复");add(prior,"pre",lastBefore.get(row.id)||"（空回复）");
  $("prevFailure").disabled=index===0;
  $("nextFailure").disabled=index===queue.rows.length-1;
  $("savePosition").textContent="保存进度（含两版原文和参考答案）";
  $("failurePosition").textContent=(index+1)+" / "+queue.rows.length;
  box.scrollTop=0;
}
function openFailures(initial="",start=0){
  if(!comparisonSession)return;
  const {all,byCode}=failureGroups(result);
  if(!all.length)return;
  const reasons=$("failureReasons");
  reasons.replaceChildren();
  const source=activeTrial?"试修副本":"新版";
  $("failureTitle").textContent=source+"待核对 · "+all.length+" 条";
  $("failureScope").textContent=(holdoutDemo?"200 条模拟评论 · 400 条模型实测回复。":measuredReviews?"20 条模拟评论 · 40 条模型实测回复。":"新增失败排在前面。")+"同一条回复可能有多种问题。";
  for(const [code,rows] of [["",all],...byCode]){
    const button=add(reasons,"button",(code?failureLabels[code]||code:"全部")+" "+rows.length);
    button.dataset.code=code;
    button.onclick=()=>{
      queue={rows,code,index:0};
      for(const other of reasons.children)other.setAttribute("aria-pressed",String(other===button));
      $("downloadFailures").textContent="下载这 "+rows.length+" 条（含原文）";
      showFailure(0);
    };
  }
  const choice=[...reasons.children].find(button=>button.dataset.code===initial);
  (choice||reasons.firstElementChild).click();
  if(choice&&start)showFailure(Math.min(start,queue.rows.length-1));
  if(!$("failureDialog").open)$("failureDialog").showModal();
  else $("closeFailures").focus();
}
$("openFailures").onclick=()=>openFailures();
$("prevFailure").onclick=()=>showFailure(queue.index-1);
$("nextFailure").onclick=()=>showFailure(queue.index+1);
$("downloadFailures").onclick=()=>{
  if(queue)downloadSamples("promptkit-failures.jsonl",failureJsonl(lastAfter,queue.rows));
};

function progressMessage(message,error=false){
  $("progressStatus").textContent=message;
  $("progressStatus").className=error?"bad":"";
}
function saveProgress(button){
  if(!comparisonSession)return;
  const cursor=queue?{code:queue.code,id:queue.rows[queue.index].id}:null;
  const text=reviewProgress(comparisonSession,lastBefore,lastReferences,!!activeTrial,cursor);
  downloadSamples("promptkit-review.json",text,"application/json");
  progressMessage("已请求下载进度文件。下次点「打开进度」选择该文件。");
  if(button)button.textContent="再次保存进度（含原文和参考答案）";
}
$("saveProgress").onclick=()=>saveProgress();
$("savePosition").onclick=()=>saveProgress($("savePosition"));
$("openProgress").onclick=()=>$("progressFile").click();

function sampleFile(name,source){
  const transfer=new DataTransfer();
  transfer.items.add(new File([source],name));
  return transfer.files;
}

$("progressFile").onchange=async()=>{
  const file=$("progressFile").files[0];
  $("progressFile").value="";
  if(file)await restoreProgress(file);
};
// Only a deliberate click commits a partial restore. No file-supplied text
// is rendered as HTML, and Escape cannot reuse an earlier dialog choice.
async function confirmRestore(plan,demo){
  const dialog=$("partialRestore"), list=$("restoreSkipped");
  const count=plan.edits.size+plan.autoIds.size, skipped=plan.skipped.length;
  $("restoreOrigin").textContent=demo?"模拟订单 · 旧版进度复查":"进度复查";
  $("restoreTitle").textContent=skipped?count+" 条修改可恢复，"+skipped+" 条需重查":"上次核对的位置已失效";
  $("restoreInfo").textContent=demo
    ?"订单号必须是 3 位数字。旧版放过了 45X，这次只恢复另外两笔。"
    :skipped?"以下修改未通过本次复查，对应样本将保留新版原文。"
    :"已复查 "+count+" 条修改。打开后将返回对比页。";
  list.replaceChildren();
  list.hidden=!skipped;
  for(const {id,kind} of plan.skipped){
    const line=add(list,"li","");
    add(line,"bdi",id);
    line.append(kind==="manual"?" · 跳过手动修改":" · 跳过自动修复");
  }
  $("restorePosition").textContent=plan.lostPosition&&skipped?"上次核对的位置已失效，将返回对比页。":"";
  $("acceptRestore").textContent=count?"恢复通过的修改":"打开原始对比";
  dialog.returnValue="";
  dialog.showModal();
  await new Promise(resolve=>dialog.addEventListener("close",resolve,{once:true}));
  list.replaceChildren();
  return dialog.returnValue==="apply";
}
function tryLegacyReview(){
  const file=new File([legacyOrderProgress()],"example.json",{type:"application/json"});
  return restoreProgress(file,null,true);
}
$("legacyDemo").onclick=tryLegacyReview;
async function restoreProgress(file,item=null,demo=false){
  const token=revision, controller=new AbortController();
  const busy=$("progressBusy");
  busy.oncancel=()=>controller.abort();
  $("cancelRestore").onclick=()=>{controller.abort();busy.close()};
  busy.showModal();
  try{
    const source=item?item.source:decodeInput(await file.arrayBuffer());
    if(controller.signal.aborted||token!==revision)return;
    const data=parseReviewProgress(source);
    const response=await checkInWorker({...data,bytes,batch:true,restore:true},controller.signal);
    if(controller.signal.aborted||token!==revision)return;
    if(response.error)throw Error(response.error);
    const {result:original,brief:stats,trial,restored}=response;
    const pending=restored.skipped.length || restored.lostPosition;
    if(pending){
      busy.close();
      const accepted=await confirmRestore(restored,demo);
      if(controller.signal.aborted||token!==revision||!accepted)return;
    }
    const lists=[data.before,data.after,data.references].map((samples,i)=>
      samples?sampleFile(["before.jsonl","after.jsonl","reference.jsonl"][i],samplesJsonl(samples)):null);
    // Free the selected slot before preserving the outgoing comparison.
    if(item){
      recent=recent.filter(saved=>saved!==item);
      renderRecent();
      mode(true);
    }else clear();
    clearDemoKind();
    clearSources();
    $("before").files=lists[0];$("after").files=lists[1];
    if(data.references)$("refFiles").files=lists[2];else $("refFiles").value="";
    $("batchrule").value=data.rule;
    $("strict").checked=data.strict;
    $("privacy").value="brief";
    $("settings").open=false;
    lastBefore=data.before;lastReferences=data.references;
    comparisonSession={original:{result:original,brief:stats},raw:data.after,trial,
      rule:data.rule,edits:restored.edits,autoIds:restored.autoIds};
    $("download").disabled=false;
    displayComparison(data.copy);
    const skipped=restored.skipped.length;
    const prefix=demo?"模拟订单":item?"副本已找回":"进度已恢复";
    progressMessage(prefix+" · 已复查 "+original.after.total+" 组 · 手动修改 "+restored.edits.size+" 条 · 自动修复 "+restored.autoIds.size+" 条"+
      (skipped?" · 跳过 "+skipped+" 条修改":"")+(restored.lostPosition?" · 已返回对比页":""));
    if(busy.open)busy.close();
    if(data.current!==null && !restored.lostPosition)openFailures(data.reason,restored.index);
  }catch(e){
    if(!controller.signal.aborted && token===revision){
      if(item)$("recentTitle").textContent="未能找回，暂存仍保留。"+e.message;
      else progressMessage("未打开，当前进度不变。"+e.message,true);
    }
  }finally{
    if(busy.open && !controller.signal.aborted)busy.close();
  }
}

// Use the same file import, pairing and Wasm path as a user-supplied batch.
async function loadReviewCases(){
  const token=revision;
  $("reviewCases").disabled=true;
  try{
    const paths=["review-run/a.jsonl","review-run/b.jsonl","review-run/ratings.jsonl","contract/review.pcontract"];
    const inputs=embedded?embedded.reviewInputs:await Promise.all(paths.map(async path=>{
      const response=await fetch("../examples/"+path);
      if(!response.ok)throw Error("实测示例未能加载");
      return response.text();
    }));
    if(token!==revision)return;
    const fields=["before","after","refFiles"];
    if($("sourceFiles").files.length||fields.some(id=>$(id).files.length) || $("batchrule").value!==rule)return;
    const lists=fields.map((_,i)=>sampleFile(paths[i].split("/").pop(),inputs[i]));
    fields.forEach((id,i)=>{$(id).files=lists[i]});
    precisionDemo=false;measuredReviews=true;
    $("batchrule").value=inputs[3];
    const pending=run(), check=revision;
    await pending;
    if(check===revision)openFailures("C017");
  }catch(e){if(token===revision)$("status").textContent=e.message}
  finally{$("reviewCases").disabled=false}
}
$("reviewCases").onclick=loadReviewCases;
// Use the same JSONL import and validation path as user-supplied files.
async function loadOrderDemo(kind){
  if(["before","after","refFiles","sourceFiles"].some(id=>$(id).files.length) || $("batchrule").value!==rule)return;
  const {before,after,rule:contract}=kind==="code"?orderCodeExample():{
    before:new Map([["订单-01",'{"金额":89}'],["订单-02",'{"金额":36}']]),
    after:new Map([["订单-01",'{"金额":"89"},"金额":99'],["订单-02",'{"金额":"36"}']]),
    rule:"version 1\nfield 金额 number required"
  };
  const inputs=[["before",before],["after",after]];
  if(kind==="conflict")inputs.push(["refFiles",before]);
  for(const [id,rows] of inputs)$(id).files=sampleFile(id+".jsonl",samplesJsonl(rows));
  clearDemoKind();
  orderDemo=kind;
  $("batchrule").value=contract;
  $("settings").open=false;
  const pending=run(), token=revision;
  await pending;
  if(token!==revision)return;
  if(kind==="conflict" && comparisonSession?.trial)$("tryBatch").click();
  window.scrollTo(0,0);
}
$("conflictDemo").onclick=()=>loadOrderDemo("conflict");
$("codeDemo").onclick=()=>loadOrderDemo("code");
function showPrecisionDemo(){
  const example=!$("after").files.length && $("batchrule").value===rule;
  $("legacyDemo").hidden=$("codeDemo").hidden=$("conflictDemo").hidden=!example||!!$("before").files.length||!!$("refFiles").files.length;
  $("reviewCases").hidden=!example;
  $("precisionDemo").hidden=!example||precisionDemo;
  $("precisionGuide").hidden=!example||!precisionDemo||!!(activeTrial && comparisonSession.edits.size);
  if($("precisionGuide").hidden)return;
  const container=$("precisionValues");
  container.replaceChildren();
  for(const [i,row] of result.after.results.entries()){
    const item=add(container,"div","");
    const converted=activeTrial?.fixed.has(row.id);
    const canFix=comparisonSession.trial?.fixed.has(row.id);
    add(item,"small","第 "+(i+1)+" 笔 · "+(converted?"已转换，复查通过":canFix?"可转换":"保留原文，需核对"),canFix?"ok":"warn");
    add(item,"code",converted?precisionValues[i]:JSON.stringify(precisionValues[i]));
    add(item,"span",canFix?"去掉引号，金额不变。":"按双精度读取会变成 "+Number(precisionValues[i])+"，末尾的 1 会丢失。");
  }
  $("precisionNote").textContent=activeTrial?"副本只改了第 1 笔。请先核对第 2 笔的原始金额，再决定如何处理。":"点下方「试修并复查」，看看哪一笔能通过。";
}
$("precisionDemo").onclick=()=>{precisionDemo=true;run();window.scrollTo(0,0)};
let healthTask;
function stopHealth(){
  healthTask?.abort();healthTask=null;
  if($("healthDialog").open)$("healthDialog").close();
  $("healthDetails").checked=false;
  $("healthPage").removeAttribute("srcdoc");
  $("saveHealth").disabled=true;
}
async function updateHealth(){
  if(!comparisonSession)return;
  healthTask?.abort();
  const task=healthTask=new AbortController();
  $("saveHealth").disabled=true;
  $("healthStatus").hidden=false;$("healthStatus").textContent="正在核对错误线索…";
  $("healthPage").removeAttribute("srcdoc");
  try{
    const response=await checkInWorker({bytes,health:true,result,after:lastAfter,
      references:lastReferences,sources:comparisonSession.materials,
      options:{copy:!!activeTrial,details:$("healthDetails").checked}},task.signal);
    if(task.signal.aborted)return;
    if(response.error)throw Error(response.error);
    $("healthPage").srcdoc=healthHTML(response.health,holdoutDemo&&!activeTrial?holdoutExample(result):{});
    $("healthStatus").hidden=true;
    $("saveHealth").disabled=false;
  }catch(e){if(!task.signal.aborted)$("healthStatus").textContent=e.message}
}
$("openHealth").onclick=()=>{
  $("healthDetails").checked=false;
  $("healthDialog").showModal();updateHealth();
};
$("healthDetails").onchange=updateHealth;
$("closeHealth").onclick=stopHealth;
$("reviewHealth").onclick=()=>{stopHealth();openFailures()};
$("healthDialog").oncancel=stopHealth;
$("saveHealth").onclick=()=>downloadSamples("promptkit-health"+($("healthDetails").checked?"-details":"")+".html",$("healthPage").srcdoc,"text/html;charset=utf-8");
$("sampleHealth").onclick=async()=>{
  const fields=["before","after","refFiles","sourceFiles"];
  const token=revision;
  const names=["a.jsonl","b.jsonl","reference.jsonl","sources.jsonl","ratings.pcontract"];
  $("sampleHealth").disabled=true;
  try{
    const inputs=embedded?embedded.healthInputs:await Promise.all(names.map(async name=>{
      const r=await fetch("../examples/holdout/"+name);
      if(!r.ok)throw Error("实测样本未加载");
      return r.text();
    }));
    if(token!==revision||fields.some(id=>$(id).files.length)||$("batchrule").value!==rule)return;
    const lists=fields.map((_,i)=>sampleFile(names[i],inputs[i]));
    fields.forEach((id,i)=>{$(id).files=lists[i]});
    clearDemoKind();holdoutDemo=true;$("batchrule").value=inputs[4];
    const pending=run(), check=revision;
    await pending;
    if(check===revision&&comparisonSession)$("openHealth").click();
  }catch(e){if(token===revision)$("status").textContent=e.message}
  finally{$("sampleHealth").disabled=false}
};
function displayComparison(copy){
  if(!comparisonSession)return;
  $("saveProgress").disabled=false;
  const {original,raw,trial,edits,autoIds}=comparisonSession;
  progressMessage(edits.size||autoIds.size?"进度仅保留在本页，打开其他进度前请先保存":"下次接着核对");
  activeTrial=copy?reviewedCopy(original.result,raw,trial,edits,autoIds):null;
  const view=activeTrial||original;
  result=view.result;brief=view.brief;lastAfter=activeTrial?.revised||raw;
  stopHealth();
  const h=healthSummary(result);
  $("healthBar").hidden=false;$("healthBar").dataset.verdict=h.verdict;
  $("healthLabel").textContent=(activeTrial?"试修副本 · ":"")+h.headline;
  $("healthHint").textContent=h.reason;
  $("sampleHealth").hidden=["before","after","refFiles","sourceFiles"].some(id=>$(id).files.length)||$("batchrule").value!==rule;
  for(const id of ["stats","rows","report"])$(id).replaceChildren();
  const start=original.result, failed=start.after.total-start.after.passed;
  $("repairBar").hidden=!failed;
  const remaining=result.after.total-result.after.passed;
  $("openFailures").hidden=$("reviewHealth").hidden=!remaining;
  $("openFailures").textContent="逐条核对（"+remaining+"）";
  const pendingAuto=trial && [...trial.fixed].some(id=>!activeTrial?.fixed.has(id));
  const resume=!activeTrial && (edits.size>0||autoIds.size>0);
  $("tryBatch").hidden=!resume && !pendingAuto;
  $("tryBatch").textContent=resume?"查看修改副本":activeTrial?"试修其他样本":"试修并复查";
  $("undoReviewed").hidden=!activeTrial||!edits.size;
  $("restoreBatch").hidden=$("saveBatch").hidden=!activeTrial;
  $("repairLabel").textContent=activeTrial
    ?"试修副本 · 新版通过 "+start.after.passed+" → "+result.after.passed+" 条 · 新增失败 "+start.regressions.length+" → "+result.regressions.length+" 条"
    :"新版有 "+failed+" 条未通过，"+(trial?trial.fixed.size+" 条可试修":"需要人工核对");
  $("repairHint").textContent=activeTrial
    ?"只替换复查通过的输出。下载包含全部新版样本，请妥善保管。"
    :trial?"在副本中按原规则复查，原文件保持不变。":"没有能通过复查的修复建议。";
  if(orderDemo==="conflict" && activeTrial?.fixed.has("订单-02") && !edits.size && result.regressions.includes("订单-01")){
    $("repairLabel").textContent="2 笔模拟订单 · 1 笔已修好，1 笔等你核对";
    $("repairHint").textContent="第 2 笔只改了格式，金额还是 36 元。第 1 笔同时写了 89 和 99 元，已保留原文。点「逐条核对」查看。";
  }
  if(orderDemo==="code" && !activeTrial && !resume && result.regressions.includes("订单-01")){
    $("repairLabel").textContent="两版都通过了 1 笔，出错的订单却换了";
    $("repairHint").textContent="订单号要有 3 位数字。第 2 笔改对了，第 1 笔却把 123 写成了 12X。点「逐条核对」查看。";
  }
  if(edits.size||resume){
    $("repairHint").textContent=activeTrial
      ?"手动修改 "+edits.size+" 条。刷新或关闭页面前，请先保存进度。"
      :"这里是原始结果。点「查看修改副本」可继续核对。";
  }
  showPrecisionDemo();
  paint(result);
}
$("tryBatch").onclick=()=>{
  const {edits,autoIds,trial}=comparisonSession;
  // An automatic fix never replaces a manual one, even after undo.
  if(trial && (activeTrial||(!edits.size&&!autoIds.size))){
    for(const id of trial.fixed)if(!edits.has(id))autoIds.add(id);
  }
  displayComparison(true);
};
function undoReviewed(){
  const edits=comparisonSession.edits;
  edits.delete([...edits.keys()].at(-1));
  displayComparison(true);
}
$("undoReviewed").onclick=undoReviewed;
$("restoreBatch").onclick=()=>displayComparison(false);
$("saveBatch").onclick=()=>{
  if(!activeTrial)return;
  downloadSamples("promptkit-preview.jsonl",samplesJsonl(activeTrial.revised));
};
function downloadSamples(filename,contents,type="application/x-ndjson"){
  const link=document.createElement("a");
  link.download=filename;
  link.href=URL.createObjectURL(new Blob([contents],{type}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function paint(data){
  const {before:a,after:b,improvements,regressions}=data;
  const pct=n=>(100*n).toFixed(1).replace(/\.0$/,"")+"%";
  for(const [title,value,color,rate] of [
    ["原版本通过率",pct(a.passRate),"",a.passRate],
    [activeTrial?"新版副本通过率":"新版本通过率",pct(b.passRate),"",b.passRate],
    ["原版失败转通过",improvements.length+" 条","ok",improvements.length/a.total],
    ["新增失败",regressions.length+" 条",regressions.length?"bad":"ok",regressions.length/a.total]]){
    const el=add($("stats"),"div","","metric panel");add(el,"small",title);add(el,"b",value,color);
    const bar=add(add(el,"div","","bar"),"i","");bar.style.width=pct(rate);
    if(color)bar.style.background=color==="ok"?"#13966c":"#da514d";
  }
  $("tablebox").hidden=false;
  $("caption").textContent=(activeTrial?"试修副本 · ":"")+(holdoutDemo?"商品评分 · 新样本实测":measuredReviews?"评分实测":orderDemo?"模拟订单":$("after").files.length?"本地文件":"示例订单")+" · "+a.total+" 组";
  const changed=new Set(data.newErrors.map(x=>x.id));
  $("summary").textContent=(data.ok?"对比通过":"对比未通过")+(changed.size?" · "+changed.size+" 条旧样本出现新问题":"");$("summary").className=data.ok?"ok":"bad";
  for(const [i,r] of b.results.entries()){
    const old=a.results[i];const row=add($("rows"),"tr","");
    const altered=changed.has(r.id);
    row.dataset.kinds=[old.ok&&!r.ok?"new":"",altered?"changed":"",!old.ok&&r.ok?"fixed":"",!r.ok?"failed":"",r.diagnostics.some(d=>d.severity==="warning")?"warning":""].join(" ");
    add(row,"td",r.id).title=r.id;
    for(const entry of [old,r]) add(row,"td",entry.ok?(entry.diagnostics.length?"有警告":"✓ 通过"):"× 失败",entry.ok?(entry.diagnostics.length?"warn":"ok"):"bad");
    if(activeTrial && comparisonSession.edits.has(r.id))add(row,"td","手改通过","ok");
    else if(activeTrial?.fixed.has(r.id))add(row,"td","试修通过","ok");
    else add(row,"td",altered?"新问题":old.ok===r.ok?(r.ok?"保持通过":"持续失败"):r.ok?"已解决":"新增失败",altered?"warn":old.ok===r.ok?"muted":r.ok?"ok":"bad");
    if((old.ok&&!r.ok)||(altered&&data.strict)) row.className="focus";
    add(add(row,"td",""),"button","查看 →").onclick=()=>{
      show(r,r.id);$("report").scrollIntoView({block:"nearest"});
    };
  }
  $("query").value="";$("filter").value="all";$("empty").hidden=true;
  const first=b.results.find(x=>x.id===regressions[0])||b.results.find(x=>changed.has(x.id))||b.results.find(x=>!x.ok)||b.results.find(x=>activeTrial?.fixed.has(x.id));
  if(first)show(first,first.id);
}
async function files(id) {
  const list=[...$(id).files];
  const map=new Map(await Promise.all(list.map(async f=>{
    // JSONL containers and reference documents consume their own BOM once.
    const keepBom=id==="refFiles" || /\.jsonl$/i.test(f.name);
    return [f.name,decodeInput(await f.arrayBuffer(),keepBom)];
  })));
  if(list.length!==map.size)throw Error("同一版本不能出现重复文件名");
  return selectedSamples(map);
}
// Materials explain a verdict but never participate in grading. Keep the
// validated selection with its dataset and out of saved progress.
let boundSources;
function sourcesForSelection(){
  return ["before","after","refFiles","sourceFiles"].every(id=>$(id).files.length)
    ?$("sourceFiles").files:undefined;
}
function clearSources(){
  boundSources=undefined;
  $("sourceFiles").value="";
  $("sourceStatus").textContent="";
}
$("sourceFiles").oninput=async()=>{
  const session=comparisonSession, input=$("sourceFiles"), status=$("sourceStatus");
  if(session && !lastReferences && ($("before").files.length || session.edits.size || session.autoIds.size)){
    input.value="";
    status.className="bad";
    status.textContent="本次对比没有参考答案，无法分析原始材料。当前进度不变。";
    return;
  }
  if(!session || !lastReferences){
    boundSources=sourcesForSelection();
    status.textContent="";
    clearDemoKind();clear();
    return;
  }
  const token=++revision;
  // Stage the new files separately, so a failed read or a switch to another
  // view cannot leave an unverified selection attached to this comparison.
  const selected=new DataTransfer();
  for(const file of input.files)selected.items.add(file);
  const pending=files("sourceFiles");
  if(boundSources)input.files=boundSources;else input.value="";
  $("run").disabled=true;
  status.className="muted";status.textContent="正在核对原始材料…";
  try{
    const sources=await pending;
    if(token!==revision)return;
    const materials=sources.size?sources:undefined;
    checkSources(session.raw,lastReferences,materials);
    input.files=selected.files;
    boundSources=materials?selected.files:undefined;
    session.materials=materials;
    session.sourcesChanged=true;
    clearDemoKind();
    stopHealth();
    status.textContent=materials?"已匹配 "+sources.size+" 条原始材料，可直接逐条核对。":"已移除原始材料。";
  }catch(e){
    if(token!==revision)return;
    status.className="bad";
    status.textContent="未更换原始材料，当前进度不变。"+e.message;
  }finally{
    if(token===revision)$("run").disabled=false;
  }
};
async function checkInWorker(data,signal){
  const worker=new Worker(workerURL,{type:embedded?"classic":"module"});
  let timer;
  try{
    return await new Promise((resolve,reject)=>{
      worker.onmessage=e=>resolve(e.data);
      worker.onerror=e=>reject(Error(e.message||"检查器加载失败，请用离线版或本地服务器打开。"));
      signal.onabort=()=>reject(Error("已取消检查"));
      timer=setTimeout(()=>reject(Error("检查超时，请缩小输入或简化规则。")),10000);
      worker.postMessage(data);
    });
  }finally{
    signal.onabort=null;
    clearTimeout(timer);
    worker.terminate();
  }
}
async function run(recheckEdits=false){
  // A user may click Run immediately after attaching evidence. Recheck the
  // same reviewed copy through the progress validator, including undo order.
  const session=comparisonSession;
  const review=recheckEdits && session?.sourcesChanged && (session.edits.size || session.autoIds.size)
    ?parseReviewProgress(reviewProgress(session,lastBefore,lastReferences,!!activeTrial,null)):null;
  clear();const token=revision;
  $("status").textContent="正在检查…";$("run").disabled=true;
  const data={bytes,batch,strict:$("strict").checked,rule:$(batch?"batchrule":"contract").value,text:$("output").value};
  let materials;
  try{
    if(review){
      Object.assign(data,review,{restore:true});
      lastBefore=review.before;lastAfter=review.after;lastReferences=review.references;
      materials=session.materials;
    }else if(batch) {
      const load=(id,label)=>files(id).catch(e=>{throw Error(label+" · "+e.message)});
      const [a,b,refs,sources]=await Promise.all([load("before","原版本"),load("after","新版本"),load("refFiles","参考答案"),load("sourceFiles","原始材料")]);
      materials=sources.size?sources:undefined;
      if(token!==revision)return;
      const demo=!a.size&&!b.size;
      if(refs.size && demo)throw Error("请同时选择原版本和新版本的输出。");
      data.references=lastReferences=refs.size?refs:undefined;
      checkSources(b,data.references,materials);
      boundSources=materials?$("sourceFiles").files:undefined;
      const precision=demo && precisionDemo && data.rule===rule;
      data.before=lastBefore=demo?samples(precision?[89.9,89.9]:[89,"36",-20,5]):a;
      data.after=lastAfter=demo?samples(precision?precisionValues:[89,36,20,"5"]):b;
    }
    if(!batch && $("expected").value.trim())data.reference=$("expected").value;
    running=new AbortController();
    const response=await checkInWorker(data,running.signal);
    if(token!==revision)return;
    if(response.error)throw Error(response.error);
    result=response.result;brief=response.brief;
    $("status").textContent="";$("download").disabled=false;
    if(batch){
      comparisonSession={original:{result,brief},raw:lastAfter,trial:response.trial,materials,
        rule:data.rule,edits:response.restored?.edits??new Map(),autoIds:response.restored?.autoIds??new Set()};
      displayComparison(review?.copy??false);
    }
    else{show(result,"当前输出");$("shortest").disabled=result.ok;$("fix").disabled=!result.repair.applied.length}
  }catch(e){if(token===revision)$("status").textContent=e.message}
  finally{if(token===revision){running=null;$("run").disabled=false}}
}
function reset(){
  clearDemoKind();
  resetUndo();$("shortStrings").checked=false;$("strict").checked=false;$("privacy").value="brief";
  clearSources();
  $("before").value=$("after").value=$("refFiles").value=$("expected").value="";
  $("contract").value=$("batchrule").value=rule;
  $("output").value=examples.repair;$("settings").open=false;
  run();
}
for(const id of ["contract","output","batchrule","before","after","strict","expected","refFiles"])$(id).oninput=()=>{
  if(["before","after","refFiles"].includes(id)){
    if(boundSources)clearSources();
    else boundSources=sourcesForSelection();
  }
  if(["batchrule","before","after","refFiles"].includes(id))clearDemoKind();
  resetUndo();clear();
};
$("single").onclick=()=>{mode(false);run()};$("batch").onclick=()=>{mode(true);run()};
$("run").onclick=()=>run(true);$("reset").onclick=reset;
const originalOrder='{"订单号":"A20261222-031","状态":"已付款","金额":89.90}';
const copiedOrder=originalOrder.replace("89.90","89.99");
const snapshotRule="version 1\nfield 金额 number required\nsnapshot "+originalOrder;
function loadSnapshotDemo(){
  resetUndo();
  $("expected").value="";
  $("contract").value=snapshotRule;
  $("output").value=copiedOrder;
  return run();
}
$("snapshotDemo").onclick=loadSnapshotDemo;
const policyExamples={"refund": ["version 1\nfield order string required\nfield action string required enum sale,refund,cancel\nfield paid bool required\nfield amount number required min 0\nfield reason string optional minlen 1\nfield /review/code string optional\nwhen all action=refund paid=true require reason /review/code\nwhen any action=sale action=cancel forbid reason", "{\"order\":\"A02\",\"action\":\"refund\",\"paid\":true,\"amount\":8,\"reason\":\"尺码不合\"}"], "narrow": ["version 1\nfield x number required", "{\"context\":42,\"x\":\"abc\",\"extra\":false}"]};
function openPolicyExample(key){
  resetUndo();
  $("expected").value="";
  [$("contract").value,$("output").value]=policyExamples[key];
  $("shortStrings").checked=key==="narrow";
  return run();
}
$("policyDemo").onclick=()=>openPolicyExample("refund");
$("narrowDemo").onclick=()=>openPolicyExample("narrow");
function renderSnapshotDemo(r,mismatch){
  // The shortcut applies only to this exact fixture, never to user data.
  const value=$("output").value;
  if($("contract").value!==snapshotRule || $("expected").value!=="" ||
     !(r.ok && value===originalOrder || mismatch && value===copiedOrder))return;
  $("centPanel").hidden=false;
  $("centTitle").textContent=r.ok?"复查通过，金额与原单一致":"模拟订单 · AI 多抄了 9 分钱";
  $("centHint").textContent=r.ok?"逐字核对通过。可撤销修复，回到原来的示例。":"第 "+mismatch.column+" 列，末位的 0 被写成了 9。";
  $("centDigit").textContent=r.ok?"0":"9";
  $("centDigit").classList.toggle("wrong",!r.ok);
  $("centAction").textContent=r.ok?"再试一次":"改回 89.90 并复查";
  $("centAction").onclick=()=>{
    if($("centPanel").hidden || $("output").value!==value || $("contract").value!==snapshotRule || $("expected").value!=="")return;
    if(r.ok)return loadSnapshotDemo();
    undo=value;$("undo").disabled=false;
    $("output").value=originalOrder;
    run();
  };
}
const ratingRule="version 1\nfield rating number required";
for(const id of ["good","repair","sample"])$(id).onclick=()=>{resetUndo();$("expected").value="";if([ratingRule,snapshotRule,policyExamples.refund[0],policyExamples.narrow[0]].includes($("contract").value))$("contract").value=rule;$("output").value=examples[id]||examples.messy;run()};
$("ratingDemo").onclick=()=>{
  resetUndo();$("contract").value=ratingRule;
  $("expected").value='{"rating":3.5}';$("output").value='{"rating":3}';run();
};
$("shortStrings").onchange=()=>{
  searching?.abort();searching=null;
  $("shortResult").hidden=true;
  $("shortest").disabled=batch||!result||result.ok;
};
$("shortest").onclick=async()=>{
  const controller=searching=new AbortController(), token=revision, box=$("shortResult");
  const text=$("output").value,strings=$("shortStrings").checked;
  $("shortest").disabled=true;
  box.hidden=false;box.textContent="正在验证候选样本…";
  try{
    const data=await checkInWorker({bytes,shortest:true,text,strings,reference:$("expected").value.trim()?$("expected").value:undefined,rule:$("contract").value},controller.signal);
    if(controller.signal.aborted||token!==revision)return;
    if(data.error)throw Error(data.error);
    const r=data.replay;
    box.replaceChildren();
    add(box,"strong",r.complete?"已验证所选范围内最短":"达到预算，未证实最短");
    add(box,"p","压缩空白后，可删除对象字段和数组末项"+(strings?"，也可删字符串值里的字符":"")+"。保留相同错误。"+($("expected").value.trim()?"与参考不符的值（C017）整体保留。":"")+"共 "+r.checked+" 个候选，"+Array.from(text).length+" → "+Array.from(r.text).length+" 字符。");
    add(box,"pre",r.text);
  }catch(e){
    if(!controller.signal.aborted&&token===revision)box.textContent=e.message;
  }finally{
    if(searching===controller){searching=null;$("shortest").disabled=false}
  }
};
$("fix").onclick=()=>{if(result){undo=$("output").value;$("undo").disabled=false;$("output").value=result.repair.output;run()}};
$("undo").onclick=()=>{if(undo!==null){$("output").value=undo;resetUndo();run()}};
$("download").onclick=()=>{
  if(!result)return;
  const a=document.createElement("a");a.download=activeTrial?"comparison-preview.json":batch?"comparison.json":"check.json";
  const report=$("privacy").value==="brief"?brief:result;
  const payload=activeTrial?{...report,preview:{fixed:activeTrial.fixed.size,manual:comparisonSession.edits.size,original:comparisonSession.original.brief}}:report;
  a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$("licensePane").ontoggle=async()=>{
  if(!$("licensePane").open)return;
  $("licenses").textContent=embedded?.license|| (await Promise.all(["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(p=>fetch("../"+p).then(r=>r.text())))).join("\n\n");
};
function openOrders(){
  $("pairs").hidden=true;$("reconcile").classList.toggle("active",false);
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
      selectSourceLine($("orderSource"),row.line);
    };
  }
  $("fixOrders").hidden=!fixes;$("copyOrders").hidden=!done;
  $("changeOrders").classList.toggle("primary",!done&&!fixes);
  $("undoOrders").hidden=!prior;
}
$("issuesOnly").onchange=()=>{
  for(const tr of $("orderRows").children)tr.hidden=$("issuesOnly").checked && !tr.className;
};
function selectSourceLine(field,line){
  const lines=field.value.split("\n");
  const offset=lines.slice(0,line-1).reduce((sum,s)=>sum+s.length+1,0);
  field.setSelectionRange(offset,offset+lines[line-1].length);
  field.scrollTop=Math.max(0,(line-2)*parseFloat(getComputedStyle(field).lineHeight));
}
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

const exampleOriginal="订单号\t金额\nA01\t89.90\nA02\t36.80\nA03\t20.50\nA04\t5.00";
const exampleAI="订单号\t金额\nA04\t5\nA02\t63.80\nA01\t89.90\nA03\t20.50";
const swapAI="订单号\t金额\nA04\t5\nA02\t20.50\nA01\t89.90\nA03\t36.80";
let pairReport=null, initialPair=null, differencesOnly=false, demoTables=true;
const pairHistory=[];
function openPairs(){
  clear();resetUndo();
  $("quick").hidden=true;$("advanced").hidden=true;$("pairs").hidden=false;
  for(const id of ["reconcile","orders","batch","single"])$(id).classList.toggle("active",id==="reconcile");
}
function editPairTables(){
  pairReport=null;
  if(!pairHistory.length)initialPair=null;
  $("pairChoices").replaceChildren();
  $("pairAlert").textContent="";
  $("pairEdit").hidden=false;$("pairResult").hidden=true;
  $("pairRows").replaceChildren();$("pairError").textContent="";
  $("pairCopyText").value="";$("pairCopyText").hidden=true;
  const demo=$("originalTable").value===exampleOriginal && $("aiTable").value===exampleAI;
  $("newPair").hidden=!demoTables;
  $("swapPair").hidden=!demoTables;
  $("pairGuide").textContent=demo?"四笔模拟订单里有一笔抄错了，试试找出来。":"每张表只放两列，左列为订单号，右列为金额（元）。";
}
function fillPairTables(left,right){
  pairHistory.length=0;
  demoTables=left===exampleOriginal && (right===exampleAI || right===swapAI);
  $("originalTable").value=left;$("aiTable").value=right;
  editPairTables();
}
function applyPairFilter(){
  for(const row of $("pairRows").children)row.hidden=differencesOnly&&!row.className;
  $("filterPair").textContent=differencesOnly?"显示全部":"只看差异";
}
function runPairCheck(){
  const original=$("originalTable").value, output=$("aiTable").value;
  let report;
  try {report=reconcileOrders(orderEngine,original,output)}
  catch(e){
    editPairTables();
    $("pairError").textContent=e.message;
    const field=$(e.side==="source"?"originalTable":"aiTable");
    field.focus();
    if(e.line)selectSourceLine(field,e.line);
    return;
  }
  displayPair(report);
}
function displayPair(report){
  pairReport=report;
  if(!pairHistory.length)initialPair=report;
  const {counts:c,rows,ok,totals:t}=report;
  $("pairEdit").hidden=true;$("pairResult").hidden=false;
  $("pairCopyText").hidden=true;$("pairCopyText").value="";$("pairAlert").textContent="";
  $("pairIntro").classList.toggle("done",ok);
  $("pairCounts").textContent="金额一致 "+c.matched+" · 金额不符 "+c.changed+" · 漏单 "+c.missing+" · 多单 "+c.extra;
  const money=$("pairMoney");money.replaceChildren();
  for(const [label,amount,flag] of [["原单合计",t.original,false],["AI 表合计",t.observed,false],["多写金额",t.over,true],["少写金额",t.under,true]]){
    const tile=add(money,"div","");
    add(tile,"small",label+"（元）");
    add(tile,"b",amount,flag&&amount!=="0.00"?"bad":"");
  }
  $("pairBalance").textContent=t.net==="0.00"?
    ok?"两张表合计相同，逐笔核对也一致。":"合计相同，仍有 "+(rows.length-c.matched)+" 笔差异。":
    "AI 表合计"+(t.net.startsWith("-")?"少写了 "+t.net.slice(1):"多写了 "+t.net)+" 元。";
  if(c.missing||c.extra)$("pairBalance").textContent+=" 多写含多单，少写含漏单。";
  const first=rows.find(r=>r.kind!=="matched");
  $("pairVerdict").textContent=ok?"全部 "+c.matched+" 笔订单的编号和金额都一致":
    c.changed===1&&!c.missing&&!c.extra?first.id+" 原单 "+first.expected+" 元，AI 写成 "+first.observed+" 元":
    "发现 "+(rows.length-c.matched)+" 笔差异";
  $("pairAdvice").textContent=ok?"复制时按原单顺序排列，金额只保留数字和小数点。":
    c.missing||c.extra?"漏单和多单请返回表格核实。工具不会自动增删订单。":"确认原单后可逐笔更正。原文件不会改动。";
  const body=$("pairRows");body.replaceChildren();
  body.parentElement?.parentElement?.scrollTo(0,0);
  const labels={matched:"✓ 一致",missing:"AI 漏单",extra:"AI 多单",changed:"金额不符"};
  for(const r of [...rows].sort((a,b)=>Number(a.kind==="matched")-Number(b.kind==="matched"))){
    const tr=add(body,"tr","",r.kind==="matched"?"":"diffrow");
    add(tr,"td",r.id);add(tr,"td",r.expected??"—");const actual=add(tr,"td",r.observed??"—",r.kind==="matched"?"":"bad");
    if(r.kind==="changed")add(actual,"small",r.delta.startsWith("-")?"少 "+r.delta.slice(1):"多 "+r.delta);
    const cell=add(tr,"td","",r.kind==="matched"?"ok":"bad");
    if(r.kind==="changed"){
      const button=add(cell,"button","改为 "+r.expected);
      button.title="确认后按原单更正 "+r.id;
      button.onclick=()=>applyPairChanges([r.id]);
    }else cell.textContent=labels[r.kind];
  }
  $("previewPair").hidden=c.changed<2;
  $("previewPair").textContent="批量更正（"+c.changed+" 笔）";
  $("undoPair").hidden=!pairHistory.length;
  $("undoPair").textContent=pairHistory.length?"撤销上一步（"+pairHistory.at(-1).length+" 笔）":"撤销上一步";
  $("filterPair").hidden=ok||!c.matched;
  differencesOnly=false;applyPairFilter();
  $("copyPair").textContent=ok?"复制核对后的订单":"复制差异";
  $("copyPair").classList.toggle("primary",ok);
}
$("filterPair").onclick=()=>{differencesOnly=!differencesOnly;applyPairFilter()};
$("reconcile").onclick=openPairs;
$("newPair").onclick=()=>{fillPairTables("","");$("originalTable").focus()};
$("resetPair").onclick=()=>fillPairTables(exampleOriginal,exampleAI);
$("swapPair").onclick=()=>{
  if(!demoTables)return;
  fillPairTables(exampleOriginal,swapAI);
  runPairCheck();
};
$("editPair").onclick=editPairTables;
$("runPair").onclick=()=>runPairCheck();
function applyPairChanges(ids){
  try{
    const edit=correctOrders(orderEngine,$("originalTable").value,$("aiTable").value,ids);
    pairHistory.push(edit.changes);
    $("aiTable").value=edit.output;
    displayPair(edit.report);
    $("pairAlert").textContent="已更正并复查 "+ids.length+" 笔。可以撤销上一步。";
  }catch(e){$("pairAlert").textContent=e.message}
}
$("undoPair").onclick=()=>{
  if(!pairHistory.length)return;
  try{
    const prior=undoOrderChanges($("aiTable").value,pairHistory.at(-1));
    const report=reconcileOrders(orderEngine,$("originalTable").value,prior);
    const count=pairHistory.pop().length;
    $("aiTable").value=prior;
    displayPair(report);
    $("pairAlert").textContent="已撤销 "+count+" 笔更正。";
  }catch(e){$("pairAlert").textContent=e.message}
};
for(const id of ["originalTable","aiTable"])$(id).oninput=()=>{
  pairHistory.length=0;demoTables=false;editPairTables();
};
function updatePairChoice(){
  const boxes=$("pairChoices").querySelectorAll("input");
  const count=$("pairChoices").querySelectorAll("input:checked").length;
  $("chooseAll").checked=count===boxes.length;
  $("chooseAll").indeterminate=count>0 && count<boxes.length;
  $("confirmPair").disabled=!count;
  $("confirmPair").textContent="确认更正 "+count+" 笔";
}
$("previewPair").onclick=()=>{
  const list=$("pairChoices");list.replaceChildren();
  for(const r of pairReport.rows){
    if(r.kind!=="changed")continue;
    const label=add(list,"label","");
    const input=add(label,"input","");
    input.type="checkbox";input.value=r.id;
    add(label,"span",r.id);add(label,"span",r.observed);add(label,"strong",r.expected);
  }
  const {missing,extra}=pairReport.counts;
  $("choiceNote").textContent=missing||extra?
    "另有漏单 "+missing+" 笔、多单 "+extra+" 笔，请单独核实。这里不会增删订单。":
    "仅替换勾选的金额，确认后自动复查。原文件不会改动。";
  updatePairChoice();
  $("pairDialog").showModal();
  list.scrollTop=0;
};
$("chooseAll").onchange=()=>{
  for(const el of $("pairChoices").querySelectorAll("input"))el.checked=$("chooseAll").checked;
  updatePairChoice();
};
$("pairChoices").onchange=updatePairChoice;
$("cancelPair").onclick=()=>$("pairDialog").close();
$("pairDialog").onclose=()=>{if(!$("pairDialog").open)$("pairChoices").replaceChildren()};
$("confirmPair").onclick=()=>{
  const ids=Array.from($("pairChoices").querySelectorAll("input:checked"),el=>el.value);
  if(!ids.length)return;
  $("pairDialog").close();
  applyPairChanges(ids);
};
function refreshSavePreview(){
  const details=$("saveDetails").checked;
  $("saveHint").textContent=details?"明细含每笔订单更正前后的金额，请确认保存位置。":"只保存笔数，不包含订单号、金额或表格原文。";
  $("saveDownload").textContent=details?"下载明细报告":"下载统计报告";
  // Reopening a hidden frame after a viewport change can leave a blank
  // document. Mount a fresh, sandboxed frame inside the visible dialog.
  const current=$("savePreview"), preview=current.cloneNode(false);
  preview.srcdoc=orderReportHTML(initialPair,pairReport,{details,demo:demoTables});
  current.replaceWith(preview);
}
$("savePair").onclick=()=>{
  if(!pairReport)return;
  $("saveDetails").checked=false;
  $("saveDialog").showModal();
  refreshSavePreview();
};
$("saveDetails").onchange=refreshSavePreview;
$("closeSave").onclick=()=>$("saveDialog").close();
$("saveDialog").onclose=()=>{
  if($("saveDialog").open)return;
  $("savePreview").removeAttribute("srcdoc");
  $("saveDetails").checked=false;
};
$("saveDownload").onclick=()=>{
  if(!$("saveDialog").open || !pairReport)return;
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([$("savePreview").srcdoc],{type:"text/html;charset=utf-8"}));
  link.download=$("saveDetails").checked?"promptkit-订单明细.html":"promptkit-核对统计.html";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$("copyPair").onclick=async()=>{
  const current=pairReport;
  const text=current.ok?ordersText(current.rows.map(r=>({id:r.id,amount:r.observed}))):orderDifferences(current);
  const tip="带前导零或很长的订单号，请先将目标列设为文本。";
  try{
    await navigator.clipboard.writeText(text);
    if(current===pairReport)$("pairAlert").textContent="已复制。"+tip;
  }catch{
    if(current!==pairReport||$("pairs").hidden)return;
    const field=$("pairCopyText");field.value=text;field.hidden=false;field.focus();field.select();
    $("pairAlert").textContent="请按 Ctrl+C 或长按选中的内容复制。"+tip;
  }
};
fillPairTables(exampleOriginal,exampleAI);
const params=new URLSearchParams(location.search);
const sample=params.get("case");
if(Object.hasOwn(examples,sample)){
  mode(false);$("contract").value=$("batchrule").value=rule;$("output").value=examples[sample];
  await run();if(params.get("fix")==="1")$("fix").click();
}else{
  $("contract").value=$("batchrule").value=rule;
  $("output").value=examples.repair;
  if(params.get("mode")==="snapshot" || document.body.dataset.example==="snapshot"){
    mode(false);await loadSnapshotDemo();
  }else if(params.get("mode")==="recovery" || document.body.dataset.example==="recovery"){
    // Demonstrate the actual preview and rerun on the four bundled orders.
    mode(true);
    const pending=run(), token=revision;
    await pending;
    if(token===revision && comparisonSession?.trial){
      $("tryBatch").click();
      const rerun=run(), next=revision;
      await rerun;
      if(next===revision && recent.length){
        $("recentTitle").textContent="模拟订单 · 重新运行前已修复 1 条";
        $("recentHint").textContent="点「找回副本」，查看通过率从 75% 回到 100%。";
      }
    }
  }else if(params.get("mode")==="failures" || document.body.dataset.example==="failures"){
    mode(true);await loadReviewCases();
  }else if(params.get("mode")==="legacy" || document.body.dataset.example==="legacy"){
    mode(true);
    const pending=run(),token=revision;
    await pending;
    if(token===revision && comparisonSession)await tryLegacyReview();
  }else if(params.get("mode")==="conflict" || document.body.dataset.example==="conflict"){
    mode(true);await loadOrderDemo("conflict");
  }else if(params.get("mode")==="code" || document.body.dataset.example==="code"){
    mode(true);await loadOrderDemo("code");
  }else if(params.get("mode")==="policy" || document.body.dataset.example==="policy"){
    mode(false);await openPolicyExample("refund");
  }else if(params.get("mode")==="precision" || document.body.dataset.example==="precision"){
    precisionDemo=true;mode(true);run();
  }else if(params.get("mode")==="compare" || document.body.dataset.example==="compare"){mode(true);reset()}
  else if(params.get("mode")==="orders")openOrders();
  else {
    openPairs();
    if(params.get("mode")==="swap" || document.body.dataset.example==="swap")$("swapPair").click();
  }
}
