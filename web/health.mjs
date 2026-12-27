// The checker decides which rows failed. Explanations never change those decisions.
const healthKinds={
  other_field:["与另一项的值相同","给相邻字段分别命名，只提取目标字段。"],
  prior_value:["沿用了旧值","要求使用最后确认的值，加入改前、改后的对照样例。"],
  midpoint:["恰好落在新旧值中间","要求直接抄最终值，不计算新旧值的平均数。"],
  digit_swap:["相邻数字换位","逐位核对金额，保留小数位。"],
  decimal_shift:["相差整十倍或百倍","统一金额单位，核对小数点。"],
  discount_gap:["差额等于优惠金额","直接读取最终实付金额，避免重复扣减。"],
  quantity_sum:["退货与换货之和","分别输出退货量和换货量，禁止相加。"],
  inactive_id:["与非目标编号相同","先找当前生效的记录，再抄对应编号。"],
  type:["数据类型不同","在提示词中明确字符串、数字等类型。"],
  unknown:["线索不足","人工核对原文与参考答案，补一组容易混淆的反例再试。"],
  missing:["参考字段缺失","检查字段名、嵌套路径和数组下标。"],
  rule:["未通过规则检查","根据错误位置修正输出结构，再核对内容。"]
};
function healthCounts(rows){
  const passed=rows.filter(r=>r.ok).length;
  const rulePassed=rows.filter(r=>r.formatOk??r.ok).length;
  return {passed,rulePassed,hidden:rulePassed-passed};
}
export function healthSummary(c){
  const verified=c.after.results.every(r=>typeof r.referenceOk==="boolean");
  const regressions=c.regressions.length, improvements=c.improvements.length;
  const before=healthCounts(c.before.results),after=healthCounts(c.after.results);
  const persistent=c.unchangedFailures.length, changed=c.newErrors.length;
  const lost=new Set(c.regressions);
  const hiddenRegressions=c.after.results.filter(r=>lost.has(r.id)&&r.formatOk).length;
  const verdict=!c.ok?"block":persistent||!verified?"review":"pass";
  const headline=verdict==="block"?"先别换新版":verdict==="pass"?"本批核对全部通过":"还需要复核";
  const net=after.passed-before.passed;
  const reason=regressions?"有 "+regressions+" 条从对变错。"+(hiddenRegressions===regressions?"只查规则，一条也发现不了。":hiddenRegressions?"只查规则会漏掉其中 "+hiddenRegressions+" 条。":""):
    !c.ok?"严格模式下，持续失败的样本中出现了新错误。":
    persistent?"没有新增失败，仍有 "+persistent+" 条两版都没通过。":
    !verified?"没有参考答案，无法确认字段值是否正确。":"新版通过了所有已设规则和参考字段核对。";
  return {ok:c.ok,strict:c.strict,total:c.after.total,verified,before,after,net,
    improvements,regressions,persistent,changed,hiddenRegressions,verdict,headline,reason};
}
export function checkSources(samples,references,sources){
  if(!sources)return;
  if(!references)throw Error("分析原始材料需要同时提供参考答案");
  if(samples.size!==sources.size||[...samples.keys()].some(id=>!sources.has(id)))
    throw Error("原始材料与样本的编号必须一一对应");
}
// Count once per category per failed sample. Never put user data in aggregate fields.
export function buildHealth(engine,c,outputs,references,sources,options={}){
  checkSources(outputs,references,sources);
  const h=healthSummary(c),groups=new Map(),rows=[];
  const lost=new Set(c.regressions),changed=new Set(c.newErrors.map(x=>x.id));
  const priority=[[],[],[]];
  for(const row of c.after.results)if(!row.ok)
    priority[lost.has(row.id)?0:changed.has(row.id)?1:2].push(row);
  for(const row of priority.flat()){
    const {id}=row,errors=row.diagnostics.filter(d=>d.severity==="error");
    const codes=new Set(errors.map(d=>d.code));
    const source=sources?.get(id)??"";
    const fields=codes.has("C017")&&references?
      engine.diagnose(references.get(id),outputs.get(id),source):[];
    const kinds=new Set(fields.map(f=>f.hint.kind));
    if(codes.has("C016"))kinds.add("missing");
    if(codes.has("C017")&&!fields.length)kinds.add("unknown");
    if(!(row.formatOk??row.ok)||!kinds.size)kinds.add("rule");
    for(const kind of kinds){
      const [label,advice]=healthKinds[kind];
      if(!groups.has(kind))groups.set(kind,{kind,label,advice,count:0,regressions:0});
      const group=groups.get(kind);
      group.count++;
      if(lost.has(id))group.regressions++;
    }
    if(options.details)rows.push({id,source,regression:lost.has(id),changed:changed.has(id),
      hidden:!!row.formatOk,fields,errors:errors.filter(d=>d.code!=="C017"||!fields.length)});
  }
  const clues=[...groups.values()].sort((a,b)=>b.regressions-a.regressions||b.count-a.count);
  return {...h,hasSources:!!sources,copy:!!options.copy,clues,...(options.details?{rows}:{})};
}
export function healthText(h){
  const lines=[h.headline+" · "+h.reason,
    "通过 "+h.before.passed+"/"+h.total+" → "+h.after.passed+"/"+h.total+
    " · 改善 "+h.improvements+" · 新增失败 "+h.regressions+" · 持续失败 "+h.persistent,
    h.verified?"新版仅查规则会漏掉 "+h.after.hidden+" 条参考不符。":"仅检查规则，未核对参考答案。"];
  for(const g of h.clues)lines.push(g.label+" "+g.count+" 条 · "+g.advice);
  for(const r of h.rows||[]){
    lines.push(JSON.stringify(r.id)+(r.regression?" · 新增失败":" · 持续失败"));
    for(const f of r.fields)lines.push(JSON.stringify([f.field,f.expected,f.observed])+" "+f.hint.evidence+" "+f.hint.advice);
    for(const d of r.errors)lines.push(d.code+" "+JSON.stringify(d.message));
  }
  return lines.join("\n");
}
function healthEscape(value){
  return String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
function healthRow(r,index){
  const e=healthEscape;
  const show=(v,t)=>e(t==="string"?JSON.stringify(v):v);
  const fields=r.fields.map(f=>
    '<div class="value"><strong dir="auto">'+e(f.field)+'</strong>'+
      '<span>实际 <b class="red">'+show(f.observed,f.observedType)+'</b></span>'+
      '<span>应为 <b>'+show(f.expected,f.expectedType)+'</b></span></div>'+
    '<p><b>'+e(healthKinds[f.hint.kind][0])+'</b>　'+e(f.hint.evidence)+'</p>'+
    '<p class="next"><b>建议</b>　'+e(f.hint.advice)+'</p>').join("");
  const status=r.regression?"新增失败":r.changed?"持续失败，有新错误":"持续失败";
  return '<details'+(r.regression&&index<3?" open":"")+'><summary><span dir="auto">'+e(r.id)+'</span>'+
    '<b'+(r.regression?' class="red"':'')+'>'+status+'</b>'+
    (r.hidden?'<em>仅查规则会漏掉</em>':"")+'</summary><div class="proof">'+
    (r.source?'<blockquote dir="auto">'+e(r.source)+'</blockquote>':"")+fields+
    r.errors.map(d=>'<p><b class="red">'+e(d.code)+'</b> · '+e(d.line)+':'+e(d.column)+'　'+e(d.message)+'</p>').join("")+
    '</div></details>';
}
export function healthHTML(h,example={}){
  const e=healthEscape;
  const pct=n=>Number((h.total?100*n/h.total:0).toFixed(1))+"%";
  const verdict=h.verdict==="block"?"暂停切换":h.verdict==="pass"?"本批通过":"待复核";
  const delta=h.net>0?"多通过 "+h.net+" 条":h.net<0?"少通过 "+(-h.net)+" 条":"通过数持平";
  const track=(label,r,cls)=>'<div class="track '+cls+'"><b>'+label+'</b>'+
    '<span class="bar" aria-hidden="true"><i style="width:'+pct(r.passed)+'"></i></span>'+
    '<strong>'+r.passed+' / '+h.total+'</strong><b>'+pct(r.passed)+'</b></div>';
  const metric=(title,value,cls="")=>'<div><span>'+title+'</span><strong class="'+cls+'">'+value+'</strong></div>';
  const scope=h.verified?"规则 + 参考字段":"只查规则";
  const counts=metric("从错到对",h.improvements)+metric("从对到错",h.regressions,h.regressions?"red mark":"")+
    metric("两次都错",h.persistent)+metric("两次都对",h.before.passed-h.regressions);
  const intro=h.verified?(h.copy?"副本":"新版")+"有 "+h.after.rulePassed+" 条通过规则检查，其中 "+h.after.hidden+" 条没通过参考核对。":
    "未提供参考答案，符合规则的内容仍可能出错。";
  const breakdown=example.segments?.map(s=>
    '<tr'+(s.after<s.before?' class="red"':'')+'><th scope="row">'+e(s.name)+'</th>'+
    '<td>'+e(s.before)+' / '+e(s.total)+'</td><td>'+e(s.after)+' / '+e(s.total)+'</td>'+
    '<td>'+(s.after>s.before?"+":"")+(s.after-s.before)+'</td></tr>').join("");
  const clues=h.clues.map(g=>'<div class="clue"><div><b>'+e(g.label)+'</b>　'+g.count+' 条'+
    (g.regressions?' <em>新增 '+g.regressions+'</em>':'')+'</div><p>'+e(g.advice)+'</p></div>').join("");
  const details=h.rows?.length?'<section><h2>逐条复查</h2><p>新增失败排在前面。点击编号查看依据。</p>'+
    h.rows.map(healthRow).join("")+'</section>':"";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>promptkit · AI 输出体检报告</title><style>
:root{--paper:#f8f6ef;--ink:#22221e;--red:#b53422;--dim:#615d54;--line:#c8c3b7;
  --serif:"Times New Roman","Songti SC","STSong","SimSun","Noto Serif CJK SC",serif}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.7 Arial,"PingFang SC","Microsoft YaHei",sans-serif;
  font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{width:min(864px,91%);margin:auto;padding:28px 0 48px}
h1,h2,p,blockquote{margin:0}
h1,h2,header b,header span,blockquote,.grid strong{font-family:var(--serif)}
p,small,footer,.title,.grid span{color:var(--dim)}
.red,em,.next b{color:var(--red)}
em{font-style:normal;white-space:nowrap}
header,.title,.track,.grid div,summary,.value{display:flex;align-items:center;gap:16px}
header{border-bottom:3px double var(--ink);padding-bottom:10px}
header b{font-size:31px;font-style:italic;line-height:1;letter-spacing:-1.3px}
header span{font-weight:bold;letter-spacing:.08em;font-size:17px}
header small{margin-left:auto;font-size:13px}
article{padding:22px 0 26px}
.title{justify-content:space-between;font-size:14px}
.title em{font-weight:bold;letter-spacing:.12em}
.title em:before{content:"";display:inline-block;width:2em;border-top:1px solid;margin:0 .7em .28em 0}
h1{font-size:clamp(36px,6.5vw,54px);line-height:1.25;letter-spacing:.02em;width:fit-content;margin:15px 0}
.hold{position:relative}
.hold:after{content:"";position:absolute;left:38%;right:-2%;bottom:-.08em;height:.14em;
  border-top:2px solid var(--red);border-radius:50%;transform:rotate(-2deg)}
article p{color:var(--ink);font-size:clamp(16px,2vw,18px);text-wrap:balance}
section{border-top:1px solid var(--ink);padding:22px 0 28px}
h2{font-size:23px;line-height:1.4;color:var(--ink)}
section>p{margin-top:8px;font-size:14px;text-wrap:balance}
.track{margin-top:12px;line-height:1.3}
.track strong,.track b:last-child{text-align:right}
.track strong{width:7em;font-size:16px;font-weight:normal}
.track b:last-child{width:4em;font-size:19px}
.bar{flex:1;height:6px;background:#dfdbcf}
.bar i{display:block;height:100%;background:var(--ink)}
.a i{background:#928e84}
.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:22px 0 12px;padding:14px 0;border-block:1px solid var(--line)}
.grid div{justify-content:center;gap:18px;padding:3px 0}
.grid div+div{border-left:1px solid var(--line)}
.grid strong{position:relative;font-size:32px;line-height:1;font-weight:normal}
.mark:after{content:"";position:absolute;inset:-.08em -.38em -.13em;border:1.5px solid var(--red);
  border-radius:60% 45% 54% 43%;transform:rotate(-11deg)}
.scenes{display:grid;grid-template-columns:minmax(0,1.9fr) minmax(0,1fr);gap:38px;align-items:start;margin-top:10px}
table{width:100%;border-collapse:collapse;text-align:right}
th,td{padding:8px 0;border-bottom:1px solid var(--line)}
th:first-child{text-align:left}
th{font-size:14px;font-weight:normal}
thead th{font-size:13px;color:var(--dim)}
tr.red th,tr.red td:last-child{font-weight:bold}
.scenes p{position:relative;font:17px/1.85 var(--serif);margin-top:6px;color:var(--ink);padding-left:1.35em}
.scenes p:not(:empty):before{content:"※";position:absolute;left:0;color:var(--red)}
.clue{display:grid;grid-template-columns:40% 1fr;gap:12px;border-top:1px solid var(--line);padding:13px 0}
.clue:last-child{padding-bottom:0}
.clue em,summary em{font-size:13px}
.clue em{margin-left:.4em}
p+.clue,p+details{margin-top:16px}
details{border-top:1px solid var(--line)}
summary{list-style:none;cursor:pointer;padding:12px 0}
summary::-webkit-details-marker{display:none}
summary span,.value strong{font:600 15px/1.6 Consolas,monospace;min-width:4.5em}
summary em{margin-left:auto}
summary:after{content:"+";font-size:20px;line-height:1}
summary b:last-child{margin-right:auto}
details[open] summary:after{content:"−"}
summary:hover span{text-decoration:underline;text-underline-offset:4px}
summary:focus-visible{outline:2px solid var(--red);outline-offset:3px}
.proof{padding:2px 0 22px 84px}
blockquote{font-size:18px;padding-left:14px;border-inline-start:2px solid var(--red);white-space:pre-wrap}
.value{flex-wrap:wrap;gap:6px 22px;margin:12px 0}
.value strong,.value b{white-space:pre-wrap;unicode-bidi:isolate}
.value span{color:var(--dim);font-size:14px}
.value b{color:var(--ink);font-size:18px;margin-left:4px}
.value .red{text-decoration:line-through 1px var(--red)}
.proof p{margin-top:6px}
.proof p b{color:var(--ink)}
.proof .next b{color:var(--red)}
footer{border-top:3px double var(--ink);padding:16px 0;font-size:13px}
footer p{margin-top:5px}
@media(max-width:740px){
  .grid div{flex-direction:column;gap:6px}
  .scenes{grid-template-columns:1fr;gap:12px}
  .scenes p{font-size:16px;text-wrap:pretty}
  .clue{display:block}
  .clue p{margin-top:4px}
  .proof{padding-left:0}
}
@media(max-width:550px){
  main{padding:18px 0 32px}
  body{font-size:14px}
  header{gap:8px}
  header b{font-size:24px}
  header span{font-size:14px;letter-spacing:0}
  header small{font-size:11px}
  article{padding:16px 0 18px}
  article .title{font-size:12px;gap:8px}
  .title em:before{display:none}
  h1{margin:14px 0}
  h2{font-size:20px}
  section{padding:18px 0 22px}
  .track{gap:9px}
  .track strong{font-size:14px;width:5.7em}
  .track b:last-child{font-size:16px;width:3.4em}
  .grid{padding:9px 0;margin-top:16px}
  .grid span{font-size:13px}
  .grid strong{font-size:27px}
  th,td{font-size:13px}
  summary{gap:8px}
  summary span{min-width:0;max-width:34%}
  summary em{font-size:12px}
  summary:after{font-size:18px}
  blockquote{font-size:16px;padding-left:10px}
  .proof p,blockquote{text-wrap:balance}
  .value{gap:4px 14px}
  .value strong{min-width:0}
}
@media(max-width:360px){
  header{gap:6px}
  header b{font-size:21px}
  header span{font-size:13px}
  article .title{flex-wrap:wrap;gap:3px;font-size:11px}
  .title em{letter-spacing:.05em}
  .track{gap:5px}
  .grid span,thead th{font-size:12px}
}
@media print{
  body{background:white;font-size:11pt}
  main{width:100%;padding:0}
  header,article,.grid,details,.clue,tr,.scenes{break-inside:avoid}
  h2,section>p{break-after:avoid}
  details::details-content{content-visibility:visible}
  .bar{print-color-adjust:exact}
  summary:after{display:none}
}
</style></head><body><main>
<header><b>promptkit</b><span>AI 输出体检报告</span><small>`+e(scope)+`</small></header>
<article><div class="title"><span>`+e(example.title||(h.copy?"试修副本与原版对比":"原版与新版对比"))+`</span><em>`+verdict+`</em></div>
<h1`+(h.verdict==="block"?' class="hold"':'')+`>`+e(h.headline)+`</h1><p>`+e(h.reason)+`</p></article>
<section><div class="title"><h2>`+h.total+` 组对照</h2><b>`+delta+`</b></div>`+
  track("原版",h.before,"a")+track(h.copy?"副本":"新版",h.after,"b")+
  '<div class="grid">'+counts+'</div><p>'+intro+'</p></section>'+
  (breakdown?'<section><h2>哪些场景变差了？</h2><div class="scenes">'+
    '<table><thead><tr><th>输入场景</th><th>原版通过</th><th>新版通过</th><th>净变化</th></tr></thead>'+
    '<tbody>'+breakdown+'</tbody></table><p>'+e(example.note||"")+'</p></div></section>':"")+
  (clues?'<section><h2>错误线索与下一步</h2><p>每类按样本去重，同一条可能出现在多类。相同数值只能提供线索，无法证明模型为什么这样回答。</p>'+clues+'</section>':"")+
  details+'<footer>对比检查'+(h.ok?"通过":"未通过")+' · '+(h.strict?"严格模式":"普通模式")+' · 持续失败中有 '+h.changed+' 条出现新错误。'+
  '<p>建议只适用于这批样本和已核对的字段。'+(h.hasSources?"已提供原始材料。":"未提供原始材料。")+(h.rows?"含样本明细，请确认后再分享。":"仅含汇总，未附样本明细。")+'</p>'+
  (example.context?'<p>'+e(example.context)+'</p>':"")+'</footer></main></body></html>';
}

// Only for the built-in, unedited recording. Never infer a group from a user's ID.
export function holdoutExample(c){
  const segments=["单独评分","物流或服务干扰","商品改分","改分兼有干扰"].map((name,i)=>{
    const ids=Array.from({length:50},(_,j)=>"H"+String(50*i+j+1).padStart(3,"0"));
    const count=s=>s.results.filter(row=>row.ok&&ids.includes(row.id)).length;
    return {name,total:ids.length,before:count(c.before),after:count(c.after)};
  });
  return {
    title:"商品评分　/　Qwen2.5 1.5B　/　补充提示前后",
    segments,
    note:"新版要求区分商品与服务评分，并保留最后改分。三条新增失败都出现在第二组，其中两条填入了与客服或物流相同的分数。先复查这三条，再用新样本验证。",
    context:"200 份模拟材料，20 种句式，每份用两版提示各生成一次，共 400 条真实模型回复。10 条改善有 6 条集中在同一句式。结果不能推算到真实业务。离线复验见 examples/holdout。"
  };
}
