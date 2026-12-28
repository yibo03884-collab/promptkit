import {inspectReceipts,receiptView} from "./receipts.mjs";

export function enableReceipts(data, makeEngine) {
  const el = id=>document.getElementById(id);
  const set = (id,v)=>{el(id).textContent=v};
  const labels={lost:"从对变错",fixed:"从错变对",failed:"两次都错",kept:"两次都对"};
  let rows, view, strict=true, active="lost", selected;
  function renderSlip(row){
    selected=row.id;
    const items=view.buckets[active], i=items.indexOf(row);
    const reason=(key)=>{
      const info=key==="a"?row.old:row.next;
      const raw=row[key];
      // The frozen dataset contains only bare objects and single JSON fences.
      // Decoding here is for display. Verdicts come from the WASM engine.
      const value=JSON.parse(info.wrapped?raw.slice(8,-4):raw);
      const problems=[];
      if(strict && info.wrapped)problems.push("带代码围栏");
      if(value.id!==row.expected.id)problems.push("单号填成 "+value.id);
      if(value.qty!==row.expected.qty)problems.push("数量填成 "+value.qty);
      return {text:problems.join("，"),qty:value.qty};
    };
    const a=reason("a"), b=reason("b");
    set("slipId",row.id);
    set("slipGroup",row.group);
    set("slipStatus",labels[active]);
    el("slipStatus").dataset.state=active;
    set("slipText",row.text);
    set("slipTruth",row.expected.qty+" 件");
    for(const [key,r,ok] of [["A",a,row.aPass],["B",b,row.bPass]]){
      set("slip"+key,r.qty+" 件");
      el("slip"+key).dataset.pass=String(ok);
    }
    const describe=(name,r,ok)=>name+(ok?"通过":r.text||"未通过");
    const note=!strict && (row.old.wrapped || row.next.wrapped)?"已忽略围栏。":"";
    set("slipReason",note+describe("旧版",a,row.aPass)+"，"+describe("新版",b,row.bPass)+"。");
    function original(id,raw){
      const host=el(id);
      host.replaceChildren();
      for(const part of raw.split(/(```json|```)/g)){
        if(part.startsWith("```")){
          const mark=document.createElement("mark");
          mark.textContent=part;host.append(mark);
        }else host.append(part);
      }
    }
    original("rawOld",row.a);original("rawNew",row.b);
    set("slipIndex",(i+1)+" / "+items.length);
    el("slipPrev").disabled=el("slipNext").disabled=items.length===1;
    el("slipPrev").onclick=()=>renderSlip(items[(i+items.length-1)%items.length]);
    el("slipNext").onclick=()=>renderSlip(items[(i+1)%items.length]);
    for(const btn of el("receiptList").children)
      btn.setAttribute("aria-pressed",String(btn.textContent===selected));
  }

  function showGroup(key,id){
    active=key;
    for(const btn of el("receiptFilters").children)
      btn.setAttribute("aria-pressed",String(btn.dataset.group===key));
    const list=el("receiptList"), items=view.buckets[key];
    list.replaceChildren();
    for(const item of items){
      const btn=document.createElement("button");
      btn.textContent=item.id;
      btn.onclick=()=>{
        renderSlip(item);
        if(el("slipId").getBoundingClientRect().top<0)
          el("slipId").closest("section").scrollIntoView({block:"start"});
      };
      list.append(btn);
    }
    renderSlip(items.find(r=>r.id===id)??items[0]);
  }

  function score(policy){
    strict=policy;
    view=receiptView(rows,strict);
    el("bareOnly").setAttribute("aria-pressed",String(strict));
    el("allowFence").setAttribute("aria-pressed",String(!strict));
    set("policyNote",strict?"回复须直接可读。外面多了三枚反引号也会被退回。":"去掉代码块标记，仍要逐笔核对单号和数量。");
    set("receiptA",view.before);set("receiptB",view.after);
    const change=view.after-view.before;
    set("receiptDelta",(change>0?"多过 ":"少过 ")+Math.abs(change)+" 单");
    el("receiptDelta").dataset.gain=String(change>0);
    const count=key=>rows.filter(r=>r[key].wrapped).length;
    set("policyReason",strict?
      "旧版有 "+count("old")+" 条回复带围栏，新版有 "+count("next")+" 条。点开原始回复，就能看到多出的标记。":
      "新版改对了 "+view.buckets.fixed.length+" 单，却把原先答对的 "+view.buckets.lost.length+" 单填错了。按预先约定，暂时保留旧版。");
    const filters=el("receiptFilters");
    filters.replaceChildren();
    for(const [key,items] of Object.entries(view.buckets)){
      const btn=document.createElement("button");
      btn.textContent=labels[key]+" "+items.length;
      btn.dataset.group=key;
      btn.disabled=!items.length;
      btn.onclick=()=>showGroup(key);
      filters.append(btn);
    }
    // Keep the chosen category visible, even if its first regression changes.
    showGroup(view.buckets[active].length?active:"lost",selected);
  }

  function route(){
    const show=location.hash==="#receipts" || (document.body.dataset.start==="receipts" && !location.hash);
    el("warehouse").hidden=!show;
    el("demo").hidden=show;
    document.querySelector("header nav").hidden=show;
    document.querySelector(".backProof").hidden=!show;
    document.querySelector(".brand").href="#demo";
    if(show && !rows){
      rows=inspectReceipts(makeEngine(),data);
      set("promptA","A　"+data.prompts[0]);
      set("promptB","B　在 A 后追加　"+data.prompts[1].slice(data.prompts[0].length));
      el("bareOnly").onclick=()=>score(true);
      el("allowFence").onclick=()=>score(false);
      score(true);
    }
    if(show || location.hash==="#demo"){
      window.scrollTo(0,0);
      (show?el("receiptTitle"):document.querySelector(".proofLink")).focus({preventScroll:true});
    }
  }
  window.addEventListener("hashchange",route);
  route();
}
