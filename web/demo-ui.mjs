const $=id=>document.getElementById(id);
const put=(id,text)=>$(id).textContent=text;
const tabs=[...document.querySelectorAll(".tabs button")];
const icon=(el,name)=>el.setAttribute("href","#"+name);
const fmt=(row,v)=>row.unit==="元"?"¥"+v:row.unit?v+" "+row.unit:v;
const copy=[
  ["换了提示词，AI 还是只抄对一笔。","两次抄错的是同一笔吗？","耳机的价格，","被抄错了。","新版改对了水杯，却把耳机的 13.18 元写成了 13.81 元。","按原单改回去，再核对一次。"],
  ["AI 在整理商品评价。","它能分清商品评分和快递评分吗？","商品得分，","串了行。","商品是 3 分，快递是 3.5 分。新版填进了快递分，却改对了商品编号。","按商品评分再核对一次。"],
  ["AI 在整理退货单。","它把工单编号和退货数量都抄对了吗？","工单编号，","多了两个字。","新版改对了数量，却在编号 T4012 前多写了“工单”。","只保留编号，再核对一次。"]
];
let index=0,mode="start",engine,state;
const scenario=()=>bundle.scenarios[index];

function ticket(key,result,values){
  const card=$(key),old=key==="a",fixed=!old&&mode==="fixed";
  const percent=Math.round(result.passRate*100);
  card.querySelector(".head i").textContent=key.toUpperCase();
  card.querySelector(".head span").textContent=old?"旧版":fixed?"试改副本":"新版";
  card.querySelector(".percent").textContent=percent;
  card.querySelector(".score p").textContent=result.passed+" / "+result.total+" 通过";
  card.querySelectorAll(".row").forEach((el,i)=>{
    const row=scenario().rows[i],ok=result.results[i].ok;
    const value=fmt(row,demoObject(values.get(row.id))[row.field]);
    el.dataset.state=mode==="start"?"":ok?"ok":"bad";
    el.dataset.long=String(value).length>=7?"yes":"no";
    const cell=el.querySelector(".value");
    cell.querySelector("span").textContent=value;
    icon(cell.querySelector(".mark use"),ok?"check":"cross");
    cell.setAttribute("aria-label",value+(mode==="start"?"":ok?" 正确":" 错误"));
    cell.setAttribute("role","img");
  });
}
function evidence(){
  const host=$("evidence"),s=scenario();
  host.replaceChildren();
  const add=(tag,text,parent=host)=>{
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  };
  add("p",s.size?"以下两组来自模拟输入的模型实测，特意选了一组退步和一组改善。50% 仅代表这里的两组。":"两笔手写的模拟订单，用于说明总分相同时，错误也可能换了一笔。");
  for(const row of s.rows){
    add("h3",row.label+" · "+row.id);
    add("p",row.input);
    const raw=add("div","");raw.className="raw";
    add("pre","A · 旧版原文\n"+row.a,raw);
    add("pre","B · 新版原文\n"+row.b,raw);
    add("p","参考值　"+JSON.stringify(row.expected));
  }
  if(s.prompts){
    add("h3","生成时使用的提示词");
    add("p","系统　"+s.system);
    for(const [i,p] of s.prompts.entries())add("p",(i?"B　":"A　")+p+"（另起一行附上材料）");
  }
  add("h3","MoonBit 检查规则");
  add("pre",s.rule).id="rule";
  const f=state.formats;
  add("p","只看格式，旧版通过 "+f.before.passed+" 条，新版通过 "+f.after.passed+" 条。上方还逐条核对了参考值。");
}
function render(){
  const s=scenario(),row=s.rows[0],fixed=mode==="fixed",edit=mode==="edit";
  const content=copy[index];
  const stage=document.querySelector(".stage");
  stage.classList.remove("animate");
  ticket("a",state.current.before,state.a);
  ticket("b",state.current.after,state.b);
  stage.dataset.mode=mode;
  stage.querySelectorAll(".record").forEach((el,i)=>{
    const r=s.rows[i];
    icon(el.querySelector("use"),r.icon);
    el.querySelector("b").textContent=r.label;
    el.querySelector("small").textContent=mode==="start"?r.id:"原值 "+fmt(r,r.expected[r.field]);
  });
  put("subject",["订单","评价","退货"][index]);
  put("firstLine",fixed?"改回一处，":edit?content[2]:"都答对一半，");
  put("secondLine",fixed?"两条都对了。":edit?content[3]:"该换新版吗？");
  put("source",s.size?"实测选录　/　Qwen2.5 "+(s.size==="small"?"0.5B":"1.5B"):"提示词对比　/　模拟订单");
  put("headline",fixed?"副本通过了这两条核对。":edit?content[4]:content[0]);
  put("tip",fixed?"原始记录不变，其他样本仍需验证。":edit?content[5]:content[1]);
  $("editbox").hidden=!edit;
  if(edit){
    $("draft").value=String(row.expected[row.field]);
    $("draft").inputMode=row.unit?"decimal":"text";
  }
  $("action").dataset.mode=mode;
  $("undo").hidden=!fixed;
  put("cta",fixed?"下一个案例":edit?"复查副本":index===0?"逐笔核对":"逐条核对");
  $("primary").disabled=false;
  $("draft").removeAttribute("aria-invalid");
  $("message").hidden=true;
  void stage.offsetWidth;
  stage.classList.add("animate");
}
function choose(i){
  index=i;mode="start";
  tabs.forEach((button,k)=>button.setAttribute("aria-pressed",String(i===k)));
  state=runDemo(engine,scenario());
  $("details").open=false;
  evidence();render();
}
function submit(event){
  event.preventDefault();
  if(mode==="fixed"){choose((index+1)%tabs.length);return}
  if(mode==="edit"){
    const trial=runDemo(engine,scenario(),$("draft").value);
    if(trial.error || trial.current.regressions.length || trial.current.after.passed!==trial.current.after.total){
      put("message",trial.error||"还和原始记录不一致，请再试一次。");
      $("message").hidden=false;
      $("draft").setAttribute("aria-invalid","true");
      $("draft").focus();$("draft").select();
      return;
    }
    state=trial;mode="fixed";
  }else mode="edit";
  render();
}
function enableTrial(){
  const fields=["truth","older","newer","context"].map($);
  const result=$("trialResult");
  function clearResult(){result.replaceChildren();result.hidden=true}
  const samples={
    number:["只填数字，不带单位。小数按数值核对。","13.18","13.18","13.81"],
    text:["忽略首尾空白，其余文字须完全相同。","T4012","工单T4012","T4012"],
    json:["只核对正确值里列出的字段。每栏填写一个 JSON 对象。",'{"score":1.5}','{"score":1.5}','{"score":4}']
  };
  function selectKind(){
    const kind=$("kind").value;
    const [help,...examples]=samples[kind];
    put("method",help);
    examples.forEach((sample,i)=>fields[i].placeholder=sample);
    $("contextField").hidden=kind!=="json";
    clearResult();
  }
  function line(tag,text){
    const el=document.createElement(tag);
    el.textContent=text;result.append(el);
  }
  $("trial").oninput=clearResult;
  $("kind").onchange=selectKind;
  $("erase").onclick=()=>{
    fields.forEach(el=>el.value="");clearResult();fields[0].focus();
  };
  $("trial").onsubmit=event=>{
    event.preventDefault();
    clearResult();result.hidden=false;
    try{
      const kind=$("kind").value;
      const [expected,a,b,source]=fields.map(el=>el.value);
      const report=comparePasted(engine,kind,expected,a,b,kind==="json"?source:"");
      line("h3",report.verdict);
      report.results.forEach((r,i)=>{
        const name=i?"新版":"旧版";
        line("b",name+(r.ok?"通过":"未通过"));
        for(const d of r.differences){
          const display=(raw,t)=>t==="string"?JSON.stringify(raw):raw;
          line("p",(kind==="json"?d.field+"　":"")+"应为 "+display(d.expected,d.expectedType)+"，实际为 "+display(d.observed,d.observedType)+"。");
          if(d.hint.kind!=="unknown")line("p",d.hint.evidence+" "+d.hint.advice);
        }
        for(const note of r.notes)line("p",note);
      });
    }catch(e){line("p",e.message)}
    result.scrollIntoView({block:"nearest"});
  };
  selectKind();
}
try{
  engine=createEngine(Uint8Array.from(atob(bundle.wasm),c=>c.charCodeAt(0)));
  for(const el of document.querySelectorAll(".record"))el.append($("record").content.cloneNode(true));
  for(const key of ["a","b"]){
    $(key).append($("ticket").content.cloneNode(true));
    for(let i=0;i<2;i++)$(key).querySelector(".score").before($("line").content.cloneNode(true));
  }
  for(const key of ["report","workbench","health"]){
    const href=URL.createObjectURL(new Blob([bundle[key]],{type:"text/html;charset=utf-8"}));
    for(const link of document.querySelectorAll('[data-page="'+key+'"]'))link.href=href;
  }
  tabs.forEach((button,i)=>button.onclick=()=>choose(i));
  $("resetCase").onclick=()=>choose(index);
  $("undo").onclick=()=>{state=runDemo(engine,scenario());mode="edit";render();$("primary").focus()};
  $("draft").oninput=()=>{
    $("message").hidden=true;
    $("draft").removeAttribute("aria-invalid");
  };
  $("action").onsubmit=submit;
  enableTrial();choose(0);
  enableSheet(engine,bundle.scores,bundle.materials);
  enableReceipts(bundle.receipts,()=>createEngine(Uint8Array.from(atob(bundle.wasm),c=>c.charCodeAt(0))));
}catch(e){$("failure").hidden=false;console.error(e)}
