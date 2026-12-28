import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmdirSync,unlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createEngine,compare} from "../web/engine.mjs";
import {comparePasted} from "../web/demo.mjs";
import {compareSheet,sheetHTML} from "../web/sheet.mjs";
import {scoreSheet} from "./sheet-example.mjs";
import {cases} from "../examples/paired-run/cases.mjs";
import {buildHealth,holdoutExample,checkSources,healthSummary,healthText,healthHTML} from "../web/health.mjs";
import {parseJsonl,samplesJsonl} from "../web/samples.mjs";

const read=path=>readFileSync(path,"utf8");
const wasm=readFileSync("dist/promptkit.wasm");
const rule="version 1\nfield x number required";
const good='{"x":1}',wrong='{"x":2}';
const one=text=>new Map([["case",text]]);
function checker(contract=rule){
  const e=createEngine(wasm);
  assert.ok(e.compile(contract).ok);
  return e;
}
function cli(status,...args){
  const result=spawnSync(process.execPath,["tools/promptkit.mjs",...args],{encoding:"utf8"});
  assert.ifError(result.error);
  assert.equal(result.status,status,result.stderr+" "+result.stdout.slice(0,250));
  return result;
}
function scratch(t){
  const dir=mkdtempSync(join(tmpdir(),"pk-health-"));
  t.after(()=>{
    for(const name of readdirSync(dir))unlinkSync(join(dir,name));
    rmdirSync(dir);
  });
  return name=>join(dir,name);
}

test("health distinguishes a clean verification, unchecked values and strict changes",()=>{
  const e=checker(),refs=one(good);
  const check=(a,b,strict=false)=>healthSummary(compare(e,one(a),one(b),strict,refs));
  const pass=check(wrong,good);
  assert.equal(pass.verdict,"pass");
  assert.equal(pass.verified,true);
  assert.equal(pass.improvements,1);
  assert.equal(pass.net,1);
  const unchecked=healthSummary(compare(e,one(good),one(wrong)));
  assert.equal(unchecked.verified,false);
  assert.equal(unchecked.ok,true);
  assert.equal(unchecked.verdict,"review");
  assert.equal(unchecked.after.hidden,0);
  const persistent=check(wrong,wrong,true);
  assert.equal(persistent.verdict,"review");
  assert.equal(persistent.changed,0);
  const soft=check("{}",wrong),strict=check("{}",wrong,true);
  assert.equal(soft.verdict,"review");
  assert.equal(strict.verdict,"block");
  assert.equal(strict.regressions,0);
  assert.equal(strict.persistent,1);
  assert.equal(strict.changed,1);
  assert.equal(strict.hiddenRegressions,0);
  assert.equal(strict.after.hidden,1);
  const dropped=check(good,"{}");
  assert.equal(dropped.verdict,"block");
  assert.equal(dropped.hiddenRegressions,0);
  assert.equal(dropped.net,-1);
});

test("row priorities put regressions first and count repeated field clues once per row",()=>{
  const e=checker();
  const both='{"x":1,"y":1}',miss='{"x":2,"y":2}';
  const a=new Map([["old",wrong],["changed",wrong],["lost",both],["type",good],["fixed",wrong]]);
  const b=new Map([["type",'{"x":"1"}'],["fixed",good],["changed","{}"],["lost",miss],["old",wrong]]);
  const refs=new Map([...a.keys()].map(id=>[id,id==="lost"?both:good]));
  const c=compare(e,a,b,false,refs);
  const h=buildHealth(e,c,b,refs,undefined,{details:true,copy:true});
  assert.equal(h.copy,true);
  assert.deepEqual(h.rows.map(r=>r.id),["lost","type","changed","old"]);
  assert.deepEqual(h.rows.map(r=>r.hidden),[true,false,false,true]);
  assert.equal(h.rows[2].changed,true);
  assert.equal(h.rows[0].fields.length,2);
  assert.deepEqual(h.rows[0].errors,[]);
  assert.ok(h.rows[2].errors.some(d=>d.code==="C016"));
  const counts=Object.fromEntries(h.clues.map(g=>[g.kind,[g.count,g.regressions]]));
  assert.deepEqual(counts,{unknown:[2,1],type:[1,1],rule:[2,1],missing:[1,0]});
  assert.equal(h.regressions,2);
  assert.equal(h.hiddenRegressions,1);
  assert.deepEqual(h.before,{passed:2,rulePassed:5,hidden:3});
  assert.deepEqual(h.after,{passed:1,rulePassed:3,hidden:2});
  assert.deepEqual(healthSummary(c),healthSummary(compare(e,a,b,false,refs)));
});

test("the Wasm preserves decimal spelling beyond JS precision and separates strings from numbers",()=>{
  const e=checker();
  const refs=one('{"x":9007199254740993.120,"y":3}');
  const b=one('{"x":9007199254740993.121,"y":"3"}');
  const c=compare(e,refs,b,false,refs);
  const h=buildHealth(e,c,b,refs,undefined,{details:true});
  assert.equal(h.hiddenRegressions,1);
  const [x,y]=h.rows[0].fields;
  assert.equal(x.expected,"9007199254740993.120");
  assert.equal(x.observed,"9007199254740993.121");
  assert.equal(y.hint.kind,"type");
  assert.equal(y.expectedType,"number");
  assert.equal(y.observedType,"string");
  for(const view of [healthHTML(h),healthText(h)]){
    assert.ok(view.includes(x.expected));
    assert.ok(view.includes(x.observed));
  }
  assert.match(healthHTML(h),/&quot;3&quot;/);
});

test("source IDs must match, and missing or conflicting evidence stays unknown",()=>{
  const e=checker("version 1\nfield score number required");
  const refs=one('{"score":5}'),b=one('{"score":4.5}');
  assert.throws(()=>checkSources(b,undefined,one("text")),/参考/);
  assert.throws(()=>checkSources(b,refs,new Map([["other","text"]])),/编号/);
  assert.throws(()=>checkSources(b,refs,new Map([...one("text"),["other","text"]])),/编号/);
  const c=compare(e,refs,b,false,refs);
  for(const [text,kind] of [
    [undefined,"unknown"],["服务 4.5，物流 4.5","unknown"],
    ["评分从 4 调到 5 分，物流 4.5","unknown"],["服务 14.5 分","unknown"],
    ["对商品 P2041 的打分从 4 调到 5 分。","midpoint"],["商品评分 5 分，服务 4.5 分","other_field"]
  ]){
    const h=buildHealth(e,c,b,refs,text?one(text):undefined,{details:true});
    assert.equal(h.rows[0].fields[0].hint.kind,kind,text);
    assert.equal(h.clues[0].kind,kind);
    assert.equal(h.hasSources,!!text);
    assert.equal(h.verdict,"block");
  }
});

test("amount, quantity and identifier evidence stays attached to the right sample",()=>{
  const cases=[
    ["digit_swap","paid",1.2,1.02,""],
    ["decimal_shift","amount",12.34,1234,""],
    ["discount_gap","paid",173.19,170.19,"订单号 A2406，实付 173.19 元，已优惠 3 元。"],
    ["quantity_sum","qty",4,7,"换货 3 件，退货 4 件"],
    ["inactive_id","id","A1457","A0999","旧单 A0999 已取消。新订单 A1457 实付 65.68 元。"]
  ];
  const records=i=>new Map(cases.map(row=>[row[0],JSON.stringify({x:1,[row[1]]:row[i]})]));
  const a=records(2),b=records(3),e=checker();
  const evidence=new Map(cases.map(row=>[row[0],row[4]]).reverse());
  const h=buildHealth(e,compare(e,a,b,false,a),b,a,evidence,{details:true});
  assert.equal(h.hiddenRegressions,cases.length);
  for(const row of h.rows)assert.equal(row.fields[0].hint.kind,row.id);
});

const tag='</details><script>privateScript</script><img src=x>&"\'';
const secret=/private(?:ID|Field|Expected|Actual|Source|Script|Missing)/;
const id="privateID"+tag,key="privateField"+tag;
const privateRows=text=>new Map([[id,text]]);
const refs=privateRows(JSON.stringify({x:1,[key]:"privateExpected"+tag,["privateMissing"+tag]:"?"}));
const next=privateRows(JSON.stringify({x:2,[key]:"privateActual"+tag}));
const sources=privateRows("privateSource"+tag);
function inert(html){
  assert.match(html,/Content-Security-Policy[^>]*default-src 'none'/i);
  assert.doesNotMatch(html,/<(?:script|img|iframe|object|embed|link)\b/i);
  assert.doesNotMatch(html,/<[^>]+\son\w+\s*=/i);
}
test("default health has no private fields, detailed HTML escapes every untrusted value",()=>{
  const e=checker(),c=compare(e,refs,next,false,refs);
  const pub=buildHealth(e,c,next,refs,sources);
  assert.equal("rows" in pub,false);
  for(const view of [JSON.stringify(pub),healthText(pub),healthHTML(pub)])assert.doesNotMatch(view,secret);
  inert(healthHTML(pub));
  const full=buildHealth(e,c,next,refs,sources,{details:true});
  const html=healthHTML(full,{
    title:tag,context:tag,note:tag,segments:[{name:tag,before:1,after:0,total:1}]
  });
  inert(html);
  for(const suffix of ["ID","Field","Expected","Actual","Source","Missing"]){
    assert.ok(html.includes("private"+suffix+"&lt;/details&gt;"),suffix);
  }
  assert.match(html,/&amp;&quot;&#39;/);
  assert.match(healthText(full),/privateID/);
  assert.equal(full.rows[0].source,sources.get(id));
});

const root="examples/holdout/";
const pair=["--compare",root+"a.jsonl",root+"b.jsonl",root+"ratings.pcontract"];
const reference=["--reference",root+"reference.jsonl"];
const materials=["--sources",root+"sources.jsonl"];
test("holdout masks three regressions under rules alone and identifies two distractors",()=>{
  const files=["a","b","reference","sources"].map(name=>parseJsonl(read(root+name+".jsonl")));
  const [a,b,r,s]=files,e=checker(read(root+"ratings.pcontract"));
  const rules=buildHealth(e,compare(e,a,b),b);
  assert.equal(rules.regressions,0);
  assert.equal(rules.verdict,"review");
  const c=compare(e,a,b,false,r);
  const h=buildHealth(e,c,b,r,s,{details:true});
  assert.deepEqual(holdoutExample(c).segments.map(row=>[row.before,row.after]),[[50,50],[38,36],[48,50],[42,49]]);
  assert.equal(h.verdict,"block");
  assert.equal(h.total,200);
  assert.deepEqual(h.before,{passed:178,rulePassed:198,hidden:20});
  assert.deepEqual(h.after,{passed:185,rulePassed:199,hidden:14});
  assert.deepEqual([h.net,h.improvements,h.regressions,h.persistent,h.hiddenRegressions],[7,10,3,12,3]);
  assert.deepEqual(h.rows.slice(0,3).map(row=>[row.id,row.fields[0].hint.kind]),[
    ["H061","unknown"],["H082","other_field"],["H094","other_field"]
  ]);
  assert.equal(h.rows.length,15);
  assert.equal(h.clues[0].kind,"other_field");
  assert.equal(h.clues[0].count,7);
  assert.equal(h.clues[0].regressions,2);
  const html=healthHTML(h);
  assert.match(html,/92\.5%/);
  assert.equal(html.match(/<details\b/g).length,15);
  assert.equal(html.match(/<details open\b/g).length,3);
  const baseline=buildHealth(e,compare(e,r,a,false,r),a,r,s);
  assert.deepEqual(Object.fromEntries(baseline.clues.map(g=>[g.kind,g.count])),
    {unknown:14,prior_value:6,midpoint:2,rule:2});
  const detailed=cli(1,...pair,...reference,...materials,"--health","--details","--json");
  assert.deepEqual(JSON.parse(detailed.stdout),{mode:"compare",...h});
  const brief=cli(1,"--health","--summary",...pair,...reference,...materials);
  assert.deepEqual(JSON.parse(brief.stdout),{mode:"compare",...buildHealth(e,c,b,r,s)});
  assert.doesNotMatch(brief.stdout,/H082|P9677|客服服务 4/);
  assert.deepEqual(JSON.parse(cli(0,...pair,"--health","--json").stdout),{mode:"compare",...rules});
});

function fixture(t){
  const path=scratch(t);
  const a=path("a.jsonl"),b=path("b.jsonl"),s=path("sources.jsonl"),p=path("rule.pcontract");
  writeFileSync(p,rule);
  for(const [file,rows] of [[a,refs],[b,next],[s,sources]])writeFileSync(file,samplesJsonl(rows));
  return {path,a,b,s,p,args:["--compare",a,b,p,"--reference",a,"--sources",s]};
}
test("CLI report implies health, writes once, and includes private material only on request",t=>{
  const {path,args}=fixture(t);
  const report=path("报告.html"),details=path("details.html");
  const pub=cli(1,...args,"--report",report);
  const saved=read(report);
  inert(saved);
  assert.match(pub.stdout,/先别换新版/);
  assert.doesNotMatch(saved+pub.stdout+pub.stderr,secret);
  const again=cli(2,...args,"--report",report,"--details");
  assert.equal(read(report),saved);
  assert.doesNotMatch(again.stdout+again.stderr,secret);
  const full=cli(1,...args,"--report",details,"--json","--details");
  inert(read(details));
  assert.match(read(details),/privateSource&lt;/);
  assert.equal(JSON.parse(full.stdout).rows[0].id,id);
});

test("CLI preserves pass and strict exit codes and does not replace ordinary comparison JSON",t=>{
  const {a,b,p}=fixture(t);
  const ref=a+"-ref.jsonl",args=["--compare",a,b,p,"--reference",ref,"--json"];
  writeFileSync(ref,samplesJsonl(one(good)));
  writeFileSync(a,samplesJsonl(one("{}")));
  writeFileSync(b,samplesJsonl(one(good)));
  const pass=JSON.parse(cli(0,...args,"--health").stdout);
  assert.equal(pass.verdict,"pass");
  assert.deepEqual(pass.clues,[]);
  assert.deepEqual(JSON.parse(cli(0,...args).stdout).improvements,["case"]);
  writeFileSync(b,samplesJsonl(one(wrong)));
  assert.equal(JSON.parse(cli(0,...args,"--health").stdout).verdict,"review");
  const blocked=JSON.parse(cli(1,...args,"--health","--strict").stdout);
  assert.equal(blocked.verdict,"block");
  assert.equal(blocked.strict,true);
  assert.equal(blocked.changed,1);
});

test("invalid CLI options and mismatched inputs never expose IDs or leave a report",t=>{
  const {path,a,b,s,p,args}=fixture(t);
  const report=path("invalid.html"),missing=path("privateSource.jsonl");
  const invalid=[
    ["--suite",a,p,"--health"],
    ["--compare",a,b,p,"--details"],
    args,
    ["--compare",a,b,p,"--health","--sources",s],
    [...args,"--report",path("invalid.txt")],
    [...args,"--report",report,"--report",report],
    [...args,"--health","--summary","--details"],
    [...args,"--health","--sources",s],
    [...args,"--health","--report"],
    [...args,"--health","--sources"],
    ["--compare",a,b,p,"--reference",a,"--health","--sources",missing],
  ];
  for(const cmd of invalid){
    const result=cli(2,"--json",...cmd);
    assert.equal(JSON.parse(result.stdout).ok,false);
    assert.doesNotMatch(result.stdout+result.stderr,secret);
  }
  writeFileSync(s,samplesJsonl(one("privateSource")));
  for(const json of [[],["--json"]]){
    const result=cli(2,...args,...json,"--report",report);
    assert.doesNotMatch(result.stdout+result.stderr,secret);
    assert.equal(existsSync(report),false);
  }
  writeFileSync(b,samplesJsonl(one("privateActual")));
  for(const options of [[],["--details"]]){
    const mismatch=cli(2,...args,"--health","--json",...options);
    assert.doesNotMatch(mismatch.stdout+mismatch.stderr,secret);
  }
  writeFileSync(p,"version 1\nprivateField bad");
  const invalidRule=cli(2,...args,"--report",report,"--json");
  assert.doesNotMatch(invalidRule.stdout+invalidRule.stderr,secret);
  assert.equal(existsSync(report),false);
});

test("original seven rule-passing rating regressions reproduce their concrete clues",()=>{
  const base="examples/paired-run/data/ratings-";
  const refs=parseJsonl(read(base+"reference.jsonl"));
  const sources=new Map(cases("ratings").map(row=>[row.id,row.input]));
  const e=checker(read(root+"ratings.pcontract"));
  const counts={};
  for(const size of ["small","large"]){
    const load=k=>parseJsonl(read(base+size+"-"+k+".jsonl"));
    const a=load("a"),b=load("b");
    const c=compare(e,a,b,false,refs);
    const h=buildHealth(e,c,b,refs,sources,{details:true});
    for(const row of h.rows.filter(row=>row.regression&&row.hidden)){
      assert.equal(row.fields.length,1);
      const kind=row.fields[0].hint.kind;
      counts[kind]=(counts[kind]||0)+1;
    }
  }
  assert.deepEqual(counts,{other_field:5,midpoint:2});
});

const header="编号,正确值,旧版,新版\n";
test("spreadsheet outcomes agree row by row with the complete archived study",()=>{
  const source=scoreSheet();
  assert.equal(source,read(root+"scores.csv"));
  assert.match(source,/H003,2,2,2\.0\n/);
  const {pairs,report:r}=compareSheet(checker(),source,"number");
  const load=key=>parseJsonl(read(root+key+".jsonl"));
  const c=compare(checker(read(root+"ratings.pcontract")),load("a"),load("b"),false,load("reference"));
  assert.deepEqual(pairs.map(p=>[p.id,p.a,p.b]),c.before.results.map((a,i)=>[a.id,a.ok,c.after.results[i].ok]));
  assert.deepEqual([r.total,r.before.passed,r.after.passed,r.regressions,r.improvements,r.persistent],[200,178,185,3,10,12]);
  assert.deepEqual(pairs.filter(p=>p.status==="lost").map(p=>p.id),["H061","H082","H094"]);
  assert.equal(r.verdict,"block");
  assert.equal(r.rows,undefined);
  assert.deepEqual(JSON.parse(cli(1,"--sheet","number",root+"scores.csv","--summary").stdout),{mode:"sheet",kind:"number",...r});
});

test("spreadsheet decimals, exponents and identifiers avoid Number coercion",()=>{
  const data=header+"001,1.00,1e0,1.0000000000000001\n1,9007199254740993,9007199254740992,9007199254740993\nz,0,-0,0.000";
  const e=checker(),result=compareSheet(e,data,"number",true);
  assert.deepEqual(result.pairs.map(p=>[p.id,p.status]),[["001","lost"],["1","fixed"],["z","kept"]]);
  assert.equal(result.report.rows[0].fields[0].observed,"1.0000000000000001");
  for(const invalid of ["0123","1e9999999","9".repeat(512)])assert.throws(()=>compareSheet(e,header+"a,"+invalid+",123,0123","number"),/第 2 行/);
  assert.equal(compareSheet(e,header+"a,0123,123,0123","text").pairs[0].status,"fixed");
});

test("empty or malformed replies count toward the denominator while bad references stop scoring",()=>{
  const e=checker();
  const {report:r,pairs}=compareSheet(e,header+'a,5,5,\nb,5,,5\nc,5,"5,000",5元\nd,5,5,"5,""x"":1"',"number");
  assert.deepEqual(pairs.map(p=>p.status),["lost","fixed","missed","lost"]);
  assert.deepEqual([r.total,r.after.passed,r.after.rulePassed,r.persistent],[4,1,1,1]);
  for(const row of ["id,,1,","id,NaN,1,1","id,  ,1,2","id,5,1","id,1,1,1,2"])
    assert.throws(()=>compareSheet(e,header+row,"number"),/第 2 行/);
  assert.throws(()=>compareSheet(e,header+"ok,1,1,1","auto"));
  assert.equal(compareSheet(e,header+"a,yes,,","text").report.verdict,"review");
});

test("quoted TSV with BOM and line breaks preserves physical row numbers",()=>{
  const input='\ufeffid\texpected\tbefore\tafter\r\n😀\t"A,\t""B"""\t"A,\t""B"""\t"C\r\nD"\r\n003\t好\t好\t好';
  const e=checker(),{pairs}=compareSheet(e,input,"text");
  assert.deepEqual(pairs.map(p=>[p.id,p.line,p.status]),[["😀",2,"lost"],["003",4,"kept"]]);
  assert.equal(pairs[0].expected,'A,\t"B"');
  assert.equal(pairs[0].after,"C\r\nD");
  assert.throws(()=>e.readSheet(input+"\r\n003\tx\ty\tz"),/第 5 行.*第 4 行/);
  assert.throws(()=>e.readSheet(input+"\n\ud800"));
  assert.equal(e.readSheet(input)[1].id,"003");
});

test("500 rows run together and oversized batches do not get partial scores",()=>{
  const source=header+Array.from({length:500},(_,i)=>i+",1,1,"+(i===499?2:1)).join("\n");
  const e=checker(),{report:r,pairs}=compareSheet(e,source,"number");
  assert.deepEqual([r.total,r.regressions,pairs.at(-1).status],[500,1,"lost"]);
  assert.throws(()=>compareSheet(e,source+"\n500,1,1,1","number"),/第 502 行/);
  assert.throws(()=>compareSheet(e,header+"x".repeat(131072),"text"),/表格/);
  assert.throws(()=>compareSheet(e,header+"A,1,1,"+"x".repeat(4097),"text"),/4096/);
});

test("sheet CLI excludes private contents unless details are requested",t=>{
  const f=scratch(t),path=f("secret_filename.csv"),html=f("summary.html"),expanded=f("detail.html");
  const source=header+"secret_key,secret_ref,secret_ref,<img src=secret_raw>\n";
  writeFileSync(path,source);
  const args=["--sheet","text",path];
  const result=cli(1,...args,"--report",html);
  assert.doesNotMatch(result.stdout+result.stderr+read(html),/secret_/);
  assert.equal(read(html),sheetHTML(compareSheet(checker(),source,"text").report,"text"));
  const detail=JSON.parse(cli(1,...args,"--report",expanded,"--details","--json").stdout);
  assert.equal(detail.rows[0].id,"secret_key");
  assert.match(read(expanded),/&lt;img src=secret_raw&gt;/);
  assert.doesNotMatch(read(expanded),/<img src=secret_raw>/);
  assert.doesNotMatch(cli(2,...args,"--report",html,"--details").stderr,/secret_/);
  assert.doesNotMatch(read(html),/secret_/);
});

test("sheet CLI rejects ambiguous flags and invalid input before writing reports",t=>{
  const f=scratch(t),input=f("private.csv"),html=f("private.html");
  const args=["--sheet","number",input,"--report",html];
  writeFileSync(input,header+"privateRow,1,1,1");
  for(const extra of [["--strict"],["--reference",input],["--sources",input],["--summary","--details"],["--sheet","number",input]])
    cli(2,...args,...extra);
  assert.equal(existsSync(html),false);
  writeFileSync(input,header+"privateRow,privateValue,1,1");
  const failed=cli(2,...args);
  assert.match(failed.stderr,/第 2 行/);
  assert.doesNotMatch(failed.stderr,/private/);
  writeFileSync(input,Buffer.from([0xc0,0x80]));
  assert.match(cli(2,...args).stderr,/UTF-8/);
  assert.equal(existsSync(html),false);
  writeFileSync(input,header+"A,1,2,1");
  assert.equal(JSON.parse(cli(0,...args,"--summary").stdout).verdict,"pass");
  assert.match(read(html),/本批核对全部通过/);
});

test("single and sheet text trials agree on invisible and Unicode characters",()=>{
  const e=checker();
  for(const [mark,ok] of [["\ufeff",false],["\u0085",true],["\u3000",true],["\u200b",false]]){
    const a=mark+"X",b="X"+mark;
    const single=comparePasted(e,"text","X",a,b).results.map(r=>r.ok);
    const [pair]=compareSheet(e,header+`id,X,${a},${b}`,"text").pairs;
    assert.deepEqual(single,[ok,ok]);
    assert.deepEqual(single,[pair.a,pair.b]);
  }
});
