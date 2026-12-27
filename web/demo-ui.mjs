const $=id=>document.getElementById(id);
const put=(id,text)=>$(id).textContent=text;
const tabs=[...document.querySelectorAll(".tabs button")];
const icon=(el,name)=>el.setAttribute("href","#"+name);
const fmt=(row,v)=>row.unit==="元"?"¥"+v:row.unit?v+" "+row.unit:v;
const copy=[
  ["换了一版提示词，AI 填的两笔金额发生了变化。","先别换。耳机的 ¥13.18 被抄成 ¥13.81。","新版改对了水杯，却抄错了耳机。试试用原值复查。"],
  ["同一批评价，AI 会把快递评分填到商品栏吗？","商品得了 3 分，新版填了快递的 3.5 分。","另一条商品编号改对了。请按商品评分复查。"],
  ["同一批退货记录，AI 要分清工单编号和退货数量。","编号应为 T4012，新版多写了“工单”两个字。","另一条退货数量改对了。请只保留工单编号。"]
];
let index=0,mode="start",engine,state;
const scenario=()=>bundle.scenarios[index];

function ticket(key,result,values){
  const card=$(key),old=key==="a",fixed=!old&&mode==="fixed";
  const percent=Math.round(result.passRate*100);
  card.querySelector(".letter").textContent=key.toUpperCase();
  card.querySelector(".version").textContent=old?"旧版回复":fixed?"新版 · 试改副本":"新版回复";
  card.querySelector(".percent").textContent=percent;
  card.querySelector(".score p").textContent="答对 "+result.passed+" / "+result.total+" 条";
  card.querySelector("circle:last-child").setAttribute("stroke-dasharray",percent+" 100");
  card.querySelectorAll(".row").forEach((el,i)=>{
    const row=scenario().rows[i],ok=result.results[i].ok;
    const value=fmt(row,demoObject(values.get(row.id))[row.field]);
    el.dataset.state=mode==="start"?"":ok?"ok":"bad";
    icon(el.querySelector(".pic use"),row.icon);
    el.querySelector(".label>span:last-child").textContent=row.label;
    const cell=el.querySelector(".value");
    cell.querySelector("span").textContent=value;
    icon(cell.querySelector("use"),ok?"check":"cross");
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
  $("symbol").dataset.diff=mode==="start"?"no":"yes";
  put("symbol",fixed?"→":edit?"⇄":"=");
  const title=$("title");
  title.replaceChildren();
  const emphasis=document.createElement("span");
  if(fixed){
    emphasis.textContent=Math.round(state.current.after.passRate*100)+"%";
    title.append("改对一处，副本通过率升至 ",emphasis);
  }else{
    emphasis.textContent="50%";
    title.append("两版都对了 ",emphasis,"，能换新版吗？");
  }
  put("subtitle",fixed?"两条样本都已通过。原始成绩保留，其他样本仍需单独验证。":content[0]);
  put("source",s.size?"实测回放 · Qwen2.5 "+(s.size==="small"?"0.5B":"1.5B")+" · 精选两组":"模拟订单 · 两笔实付金额");
  put("headline",fixed?"副本两条都答对了。":edit?content[1]:"两版分数一样，错的是同一条吗？");
  put("tip",fixed?"原始回复仍然保留。可以撤销试改，或换个案例看看。":edit?content[2]:"按编号对照原始记录，看看新版改对了什么，又错在哪。");
  icon($("hintIcon"),fixed?"check":"search");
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
try{
  engine=createEngine(Uint8Array.from(atob(bundle.wasm),c=>c.charCodeAt(0)));
  for(const key of ["a","b"]){
    $(key).append($("ticket").content.cloneNode(true));
    for(let i=0;i<2;i++)$(key).append($("line").content.cloneNode(true));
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
  choose(0);
}catch(e){$("failure").hidden=false;console.error(e)}
