// Generate a standalone snapshot. In summary mode neither rows nor totals
// are read. Keep the downloaded document free of scripts and remote content.
function reportText(text){
  return String(text??"—").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}

function reportDetails(initial,current){
  const first=new Map(initial.rows.map(row=>[row.id,row]));
  const entries=current.rows.map(row=>{
    const prior=first.get(row.id);
    const corrected=prior.kind==="changed" && row.kind==="matched";
    const label=corrected?"已更正":({matched:"一致",changed:"金额不符",missing:"漏单",extra:"多单"})[row.kind];
    const rank=row.kind!=="matched"?0:corrected?1:2;
    return {rank,html:`<tr class="r${rank}"><th scope="row">${reportText(row.id)}</th><td>${reportText(row.expected)}</td><td>${reportText(prior.observed)}</td><td>${reportText(row.observed)}</td><td>${label}</td></tr>`};
  });
  entries.sort((a,b)=>a.rank-b.rank);
  return `<h2>逐笔核对 <small>单位为元</small></h2>
    <p class="hint">先列待核实的订单，再列已更正的订单。横线表示该表中没有这笔订单。</p>
    <table><thead><tr><th>订单号</th><th>原单</th><th>初次核对</th><th>当前</th><th>结果</th></tr></thead>
    <tbody>${entries.map(x=>x.html).join("")}</tbody>
    <tfoot><tr><th>合计</th><td>${reportText(current.totals.original)}</td><td>${reportText(initial.totals.observed)}</td><td>${reportText(current.totals.observed)}</td><td></td></tr></tfoot></table>
    <p class="hint">当前多写 ${reportText(current.totals.over)} 元，少写 ${reportText(current.totals.under)} 元。多写含多单，少写含漏单。</p>`;
}

export function orderReportHTML(initial,current,{details=false,demo=false}={}){
  const a=initial.counts,b=current.counts;
  const remaining=c=>c.changed+c.missing+c.extra;
  const fixed=a.changed-b.changed;
  const title=remaining(b)?`还有 ${remaining(b)} 笔需要核实`:`全部 ${b.matched} 笔核对一致`;
  const countsRow=(label,c)=>`<tr><th scope="row">${label}</th><td>${c.matched}</td><td>${c.changed}</td><td>${c.missing}</td><td>${c.extra}</td></tr>`;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>promptkit · 订单核对报告</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f5fa;color:#152a45;font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{width:min(880px,100%);margin:auto;padding:26px}
header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header b{font:bold 22px Arial;letter-spacing:-.7px;color:#184fc1}
small,.hint,footer{color:#526983;font-size:14px;font-weight:400}
h1{font-size:23px;margin:12px 0 0}h2{font-size:18px;margin:22px 0 8px}p{margin:6px 0 12px}
section{margin-top:16px;border:1px solid #dce4ef;border-radius:16px;overflow:hidden;background:#fff;padding:22px}
.status{font-size:24px;font-weight:700;color:#006d51}.wait{color:#aa4316}
.nums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:15px}
.nums div{background:#f2f6fc;border-radius:10px;padding:10px 14px;color:#475f79;font-size:14px}.nums b{display:block;font-size:26px;color:#172e51}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:15px}th,td{padding:10px 7px;text-align:right;overflow-wrap:anywhere;border-bottom:1px solid #e2e9f1}
th:first-child{text-align:left;width:24%}thead,tfoot{background:#eff4fa}thead{color:#405873}tfoot{font-weight:650}
.r1 td:last-child,.r1 td:nth-child(4){color:#00674e;font-weight:650}.r0{background:#fff5ed;color:#963c13}
footer{margin-top:16px}tr{break-inside:avoid}h2{break-after:avoid}
@media(max-width:600px){main{padding:12px}section{padding:12px}th,td{padding:8px 3px;font-size:12px}.nums{gap:5px}.nums div{font-size:12px;padding:8px}.nums b{font-size:22px}small,.hint,footer{font-size:12px}.status{font-size:21px}}
@media print{body{background:white}main{padding:0}section{overflow:visible;border:0;padding:0}tfoot{display:table-row-group}}
</style></head><body><main>
<header><b>promptkit</b><small>${demo?"模拟订单 · ":""}${details?"含订单号和金额，请妥善保管":"仅统计 · 不含订单号或金额"}</small></header>
<h1>订单核对报告</h1>
<section><div class="status${remaining(b)?" wait":""}">${title}</div>
<div class="nums"><div>初次差异<b>${remaining(a)}</b></div><div>已更正<b>${fixed}</b></div><div>剩余差异<b>${remaining(b)}</b></div></div>
<h2>核对结果 <small>单位为笔</small></h2>
<table><thead><tr><th>阶段</th><th>一致</th><th>金额不符</th><th>漏单</th><th>多单</th></tr></thead>
<tbody>${countsRow("初次核对",a)}${countsRow("当前",b)}</tbody></table>
${details===true?reportDetails(initial,current):""}
</section><footer>本报告按订单号与原单逐笔核对，反映保存时的状态。已撤销的更正不计入结果。手动编辑表格后，下一次核对作为新的起点。</footer>
</main></body></html>`;
}
