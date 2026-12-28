import {test} from "node:test";
import {demoCases,demoHTML} from "../tools/demo.mjs";
import {runDemo,comparePasted} from "../web/demo.mjs";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {trialRating} from "../examples/review-run/trial.mjs";
import {renderReview} from "../examples/review-run/render.mjs";
import {orderReportHTML} from "../web/order-report.mjs";
import {formatInputDiagnostic,createEngine,compare,summary,previewRepairs,failureGroups,reviewedCopy,recheckProgress,planProgressRestore} from "../web/engine.mjs";

import {correctOrders,undoOrderChanges,checkOrders,ordersText,reconcileOrders,orderDifferences,replaceOrderAmount} from "../web/orders.mjs";
import {legacyOrderProgress,orderCodeExample,parseJsonl,selectedSamples,samplesJsonl,failureJsonl,reviewProgress,parseReviewProgress,rememberReview} from "../web/samples.mjs";

const bytes=readFileSync("dist/promptkit.wasm");
const engine=createEngine(bytes);
function cli(status,...args) {
  const r=spawnSync(process.execPath,["tools/promptkit.mjs","--json",...args],{encoding:"utf8",env:{...process.env,PK_SUITE:"unexpected"}});
  assert.equal(r.status,status,r.stderr+" "+r.stdout.slice(0,200));
  return JSON.parse(r.stdout);
}
test("self-contained Wasm, no host imports, no stale contract",()=>{
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
  assert.ok(engine.compile("version 1\nfield x string required").ok);
  assert.ok(!engine.compile("oops").ok);
  assert.ok(!engine.evaluate('{"x":"ok"}').ok);
});
test("package, MoonBit module and workbench announce the same version",()=>{
  const {version}=JSON.parse(readFileSync("package.json","utf8"));
  assert.equal(readFileSync("moon.mod","utf8").match(/^version = "([^"]+)"/m)[1],version);
  for(const file of ["web/index.html","dist/promptkit.html"]){
    assert.ok(readFileSync(file,"utf8").includes("<span>promptkit "+version+" ·"),file);
  }
});
test("Wasm locates the first snapshot change in Unicode text with mixed line endings",()=>{
  const normalize=s=>Array.from(s.replaceAll("\r\n","\n").replace(/\n+$/u,""));
  const baseline=(prefix,separator)=>'{'+separator+'"x":"'+prefix+'0"}';
  let count=0;
  for(const prefix of ["","猫","🐱","👩‍💻","汉🙂字".repeat(35)]){
    for(const sep of ["","\n","\r\n","\n\n"]){
      const old=baseline(prefix,sep);
      assert.ok(engine.compile("version 1\nfield x string required\nsnapshot "+JSON.stringify(old)).ok);
      for(const split of ["","\n","\r\n","\n\n"]){
        for(const digit of ["0","9","猫","🙂",""]){
          const output=baseline(prefix,split).replace('0"}',digit+'"}')+"\r\n\n";
          const a=normalize(old),b=normalize(output);
          const d=engine.evaluate(output).diagnostics.find(d=>d.code==="C009");
          let i=0;
          while(i<a.length&&i<b.length&&a[i]===b[i])i++;
          if(i===a.length&&i===b.length)assert.equal(d,undefined);
          else{
            const lines=b.slice(0,i).join("").split("\n");
            assert.deepEqual([d.line,d.column],[lines.length,Array.from(lines.at(-1)).length+1]);
          }
          count++;
        }
      }
    }
  }
  assert.equal(count,400);
});
test("UTF-8 BOMs on rules, references and output files do not change batch verdicts",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-bom-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const [before,after,refs]=["before","after","refs"].map(name=>join(dir,name));
  for(const d of [before,after,refs])mkdirSync(d);
  const c=join(dir,"rule.pcontract"),jsonl=join(dir,"after.jsonl");
  const bom="\uFEFF",text='{"x":"猫🙂"}',name="reply.json";
  const rule="version 1\r\nfield x string required\r\nsnapshot "+text;
  writeFileSync(c,bom+rule);
  writeFileSync(join(before,name),text);
  writeFileSync(join(after,name),bom+text);
  writeFileSync(join(refs,name),bom+text);
  writeFileSync(jsonl,bom+JSON.stringify({id:name,text})+"\r\n");
  const one=cli(0,c,join(after,name),"--reference",join(refs,name));
  assert.equal(one.referenceOk,true);
  assert.equal(one.repair.output,text);
  assert.deepEqual(one.diagnostics,[]);
  assert.deepEqual(cli(0,"--suite",after,c,"--reference",refs),cli(0,"--suite",before,c,"--reference",refs));
  const args=[c,"--strict","--reference",refs];
  const pair=cli(0,"--compare",before,after,...args);
  assert.deepEqual(pair.before,pair.after);
  assert.deepEqual(pair,cli(0,"--compare",before,jsonl,...args));
  writeFileSync(join(after,name),bom+'{"x":"猫😺"}');
  const changed=cli(1,"--compare",before,after,...args);
  assert.deepEqual(changed.regressions,[name]);
  assert.deepEqual(changed.after.results[0].diagnostics.map(d=>d.code),["C009","C017"]);
});
test("a JSONL signature is metadata, U+FEFF inside a reply is not",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-mark-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=join(dir,"rule"),a=join(dir,"a.jsonl"),b=join(dir,"b.jsonl");
  const bom="\uFEFF",text='{"x":"ab"}';
  const row=text=>JSON.stringify({id:"a",text})+"\n";
  writeFileSync(c,"version 1\nfield x string required\nsnapshot "+text);
  writeFileSync(a,bom+row(text));
  for(const raw of [bom+text,'{"x":"a'+bom+'b"}']){
    writeFileSync(b,bom+row(raw));
    const result=cli(1,"--compare",a,b,c);
    const d=result.after.results[0].diagnostics.find(d=>d.code==="C009");
    assert.deepEqual(result.regressions,["a"]);
    assert.match(d.message,/U\+FEFF/);
    assert.equal(d.column,raw.indexOf(bom)+1);
  }
  writeFileSync(b,bom+bom+row(text));
  assert.match(cli(2,"--compare",a,b,c).message,/JSONL 第 1 行/);
});
test("BOM handling cannot hide invalid input or alter JSON keys or string values",()=>{
  const bom="\uFEFF",rule="version 1\nfield x string required";
  assert.ok(!engine.compile(bom+bom+rule).ok);
  assert.ok(engine.compile(bom+rule).ok);
  const plain='{"x":"ok"}';
  for(const marked of ['{"x":"o'+bom+'k"}','{"x'+bom+'":"ok"}']){
    assert.ok(engine.reference(bom+marked,marked).ok);
    assert.ok(!engine.reference(bom+marked,plain).ok);
  }
  assert.throws(()=>engine.reference(bom+bom+plain,plain),/参考答案无效/);
  assert.throws(()=>engine.reference(bom+'{"/~2":1}',plain),/C015 · 第 1 行第 2 列/);
  assert.equal(engine.compile(bom+"oops\n"+rule).diagnostics[0].column,1);
});
test("pasted JSON and quoted snapshots both preserve the exact JSON spelling",()=>{
  const parts=["","\\",'"',"\n","\r","\t","\\n","🙂","猫","\\\""];
  let checked=0;
  for(const a of parts)for(const b of parts)for(const c of parts){
    const text=JSON.stringify({x:a+b+c,'a"b':["\\",c]});
    for(const value of [text,JSON.stringify(text)]){
      assert.ok(engine.compile("version 1\nfield x string required\nsnapshot "+value).ok);
      assert.ok(engine.evaluate(text).ok,text);
      checked++;
    }
  }
  assert.equal(checked,2000);
});
test("literal backslash n and newline remain distinct in strict paired comparisons",()=>{
  const literal=JSON.stringify({x:"A\\nB"}),newline=JSON.stringify({x:"A\nB"});
  const rule="version 1\nfield x string required\nsnapshot "+literal;
  assert.ok(engine.compile(rule).ok);
  const before=new Map([["order",literal]]);
  const after=new Map([["order",newline]]);
  assert.deepEqual(compare(engine,before,after,true).regressions,["order"]);
  assert.deepEqual(compare(engine,after,before,true).improvements,["order"]);
  const other=new Map([["order",JSON.stringify({x:"A\tB"})]]);
  assert.ok(compare(engine,after,other,false).ok);
  const strict=compare(engine,after,other,true);
  assert.equal(strict.ok,false);
  assert.deepEqual(strict.newErrors[0].diagnostics.map(d=>d.code),["C009"]);
});
test("CLI, suite and JSONL comparisons agree on verbatim JSON snapshots",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-verbatim-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=join(dir,"rule.pcontract"),f=join(dir,"one.json");
  const a=join(dir,"before.jsonl"),b=join(dir,"after.jsonl");
  const text=JSON.stringify({x:'运单 "A01"\nC:\\temp\\orders\\n'});
  const rule="version 1\nfield x string required\nsnapshot "+text;
  const row=value=>JSON.stringify({id:"order",text:value})+"\n";
  writeFileSync(c,rule);
  writeFileSync(f,text);
  writeFileSync(a,row(text));
  writeFileSync(b,row(text.replace("A01","A02")));
  assert.equal(cli(0,c,f).ok,true);
  assert.equal(cli(0,"--suite",a,c).passed,1);
  assert.deepEqual(cli(1,"--compare",a,b,c,"--strict").regressions,["order"]);
  const js=spawnSync(process.execPath,["dist/cli.js"],{env:{...process.env,PK_CONTRACT:rule,PK_OUTPUT:text,PK_SUITE:undefined},encoding:"utf8"});
  assert.equal(js.status,0,js.stdout);
  assert.match(js.stdout,/本次检查\s+PASS\s+8\/8/);
  const encoded=rule.replaceAll("\\","\\\\").replaceAll("\n","\\n");
  for(const source of [rule,rule.replaceAll("\n","\r\n"),encoded]){
    const direct=spawnSync(process.execPath,["dist/cli.js",source,text],{env:{...process.env,PK_SUITE:undefined},encoding:"utf8"});
    assert.equal(direct.status,0,direct.stdout);
    assert.match(direct.stdout,/本次检查\s+PASS\s+8\/8/);
  }
  const bad=spawnSync(process.execPath,["dist/cli.js"],{env:{...process.env,PK_CONTRACT:rule,PK_OUTPUT:text.replace("A01","A02"),PK_SUITE:undefined},encoding:"utf8"});
  assert.equal(bad.status,1,bad.stdout);
  assert.match(bad.stdout,/C009/);
});
test("CLI shows the changed digit and rejects a conflicting second snapshot",()=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-snapshot-"));
  try{
    const c=join(dir,"contract"),f=join(dir,"sample.json");
    const original='{"订单号":"A20261222-031","状态":"已付款","金额":89.90}';
    const changed=original.replace("89.90","89.99");
    const rule="version 1\nfield 金额 number required\nsnapshot "+original;
    writeFileSync(c,rule);
    writeFileSync(f,changed);
    const d=cli(1,c,f).diagnostics.find(d=>d.code==="C009");
    assert.deepEqual([d.line,d.column],[1,44]);
    assert.match(d.message,/「0」.*「9」/);
    assert.ok(!d.message.includes("A2026"));
    writeFileSync(c,rule+"\nsnapshot "+changed);
    const error=cli(2,c,f).diagnostics[0];
    assert.deepEqual([error.code,error.line,error.column],["P016",4,1]);
    writeFileSync(c,rule);
    writeFileSync(f,original+"\r\n");
    assert.ok(cli(0,c,f).ok);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test("compare alerts even when the aggregate improves",()=>{
  const r=cli(1,"--compare","examples/compare/v1","examples/compare/v2","examples/compare/receipt.pcontract");
  assert.equal(r.delta,0.25);
  assert.deepEqual(r.regressions,["order-04.json"]);
  assert.deepEqual(r.improvements,["order-02.json","order-03.json"]);
  assert.equal(r.after.results[3].repair.ok,true);
  assert.equal(r.after.results[3].diagnostics[0].line,4);
});
test("compare requires paired non-empty IDs and tolerates reordered files",()=>{
  assert.ok(engine.compile("version 1\nfield x number required").ok);
  const a=new Map([["a","{}"],["b",'{"x":1}']]);
  const b=new Map([...a].reverse());
  assert.deepEqual(compare(engine,a,b).unchangedFailures,["a"]);
  assert.throws(()=>compare(engine,a,new Map()));
  assert.throws(()=>compare(engine,new Map(),new Map()));
  assert.equal(cli(2,"--compare","examples/compare/v1","examples/regression","examples/compare/receipt.pcontract").mode,"error");
});
test("same file, suite, Wasm and JS agree on escaped input",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-test-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const folder=join(dir,"cases");mkdirSync(folder);
  const path=join(folder,"sample.json"), c=join(dir,"rule.pcontract");
  const source="version 1\nfield title string required";
  const text=JSON.stringify({title:"😀\nC:\\work\\a\t中"});
  writeFileSync(path,text);writeFileSync(c,source);
  const one=cli(0,c,path);
  const batch=cli(0,"--suite",folder,c);
  assert.equal(one.repair.output,text);
  assert.equal(batch.results[0].repair.output,text);
  const js=spawnSync(process.execPath,["dist/cli.js"],{env:{...process.env,PK_CONTRACT:source,PK_OUTPUT:text,PK_SUITE:undefined},encoding:"utf8"});
  assert.equal(js.status,0,js.stdout);
  assert.equal(cli(2,path,path).mode,"contract");
  assert.equal(cli(2,c,"nonexistent.json").mode,"error");
});
test("20 regression fixtures retain expected IDs and repair outcomes",()=>{
  const s=cli(1,"--suite","examples/regression","examples/contract/review.pcontract");
  assert.equal(s.passed,13);
  assert.equal(s.results.filter(r=>r.repair.ok).length,14);
  assert.deepEqual(s.results.filter(r=>!r.ok).map(r=>r.id.slice(0,2)),["14","15","16","17","18","19","20"]);
});
test("recheck shrunk text and proposed repair",()=>{
  const contract="version 1\nfield /order/amount number required min 0";
  assert.ok(engine.compile(contract).ok);
  const text='{\n "extra": 12,\n "order":{"amount":"4"}\n}';
  const r=engine.evaluate(text);
  assert.ok(!r.ok && r.minimal.length<text.length);
  assert.equal(engine.evaluate(r.minimal).diagnostics[0].message,r.diagnostics[0].message);
  assert.ok(engine.evaluate(r.repair.output).ok);
  assert.ok(!engine.evaluate('{"order":{"amount":-1}}').ok);
});

test("invalid optional patterns cannot produce a green comparison",()=>{
  assert.equal(engine.compile("version 1\nfield x string optional pattern (").diagnostics[0].code,"C011");
});
test("regular language subset agrees with JS on 2048 fixed cases",()=>{
  const patterns=["^(a|ab)+c$","^(a|ba)*$","a*b","^[ab]{1,3}$","a+b?","(b|aa){2,}","a.*b","^a?b?$",
    "^(a*)*$","^[^a]+$","b|ab","^(a+)+b$","^.{2,5}$","(ab|b)+a$","^a+$","a$"];
  for (const p of patterns){
    const oracle=new RegExp(p,"u");
    assert.ok(engine.compile("version 1\nfield x string required pattern "+p).ok);
    for(let n=0;n<128;n++){
      const x=n.toString(2).slice(1).replaceAll("0","a").replaceAll("1","b")+(n%5===0?"c":"");
      assert.equal(engine.evaluate(JSON.stringify({x})).ok,oracle.test(x),p+" "+x);
    }
  }
});

test("strict comparison detects new errors inside old failures, ignoring line moves",()=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-pairs-"));
  try {
    const a=join(dir,"a"), b=join(dir,"b"), rule=join(dir,"contract");
    mkdirSync(a);mkdirSync(b);writeFileSync(rule,"version 1\nfield x number required\nfield y string required");
    writeFileSync(join(a,"id"),'{"x":false,"y":"ok"}');
    writeFileSync(join(b,"id"),'{\n"x":false}');
    const args=["--compare",a,b,rule];
    const normal=cli(0,...args);
    assert.deepEqual(normal.regressions,[]);
    assert.deepEqual(normal.newErrors[0].diagnostics.map(x=>x.code),["C003"]);
    assert.equal(cli(1,...args,"--strict").ok,false);
    writeFileSync(join(b,"id"),'{\n"x":false,"y":"ok"}');
    assert.deepEqual(cli(0,...args,"--strict").newErrors,[]);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test("summary never includes samples, filenames, message values or paths",()=>{
  assert.ok(engine.compile("version 1\nfield x string required enum yes,no").ok);
  const secret="CONFIDENTIAL_SAMPLE";
  const text=JSON.stringify({x:secret});
  const m=new Map([[secret,text]]);
  for(const data of [engine.evaluate(text),compare(engine,m,m)]) {
    assert.equal(JSON.stringify(summary(data)).includes(secret),false);
  }
  assert.ok(!JSON.stringify(cli(2,"--summary",secret,secret)).includes(secret));
  const r=cli(1,"--summary","--compare","examples/compare/v1","examples/compare/v2","examples/compare/receipt.pcontract");
  assert.equal(r.regressions,1);
  assert.equal(r.after.codes.C004,1);
  assert.equal(r.after.results,undefined);
});
test("generated single-line reductions retain diagnostics and discard unrelated data",()=>{
  assert.ok(engine.compile("version 1\nfield /payload/0/id number required min 0").ok);
  for(let i=0;i<160;i++){
    const value=i%2===0?-(i+1):"oops";
    const text=JSON.stringify({secret:"收件人😀"+i,payload:[{id:value,note:'\\"\\n,}{}'},[i]],filler:i%3?null:true});
    const r=engine.evaluate(text);
    assert.equal(r.ok,false);
    assert.deepEqual(JSON.parse(r.minimal),{payload:[{id:value}]});
    const signature=obj=>obj.diagnostics.map(d=>[d.code,d.severity,d.message]);
    assert.deepEqual(signature(engine.evaluate(r.minimal)),signature(r));
  }
});
test("safe suggestions never break an accepted record and converge on replay",()=>{
  assert.ok(engine.compile("version 1\nfield id number required min 0\nfield mode string optional enum live,test default invalid").ok);
  for(let i=0;i<240;i++){
    const id=i%3===0?i:i%3===1?String(i):String(-i);
    const r=engine.evaluate(JSON.stringify({id}));
    assert.equal(r.repair.ok,i%3!==2);
    assert.equal(r.repair.output.includes("invalid"),false);
    assert.equal(engine.evaluate(r.repair.output).repair.output,r.repair.output);
  }
});

test("reordered JSONL, directories and mixed input give the same comparison",()=>{
  const a="examples/compare/v1", b="examples/compare/v2", contract="examples/compare/receipt.pcontract";
  const expected=cli(1,"--compare",a,b,contract);
  assert.deepEqual(cli(1,"--compare",a+".jsonl",b+".jsonl",contract),expected);
  assert.deepEqual(cli(1,"--compare",a,b+".jsonl",contract),expected);
  assert.deepEqual(cli(1,"--suite",a+".jsonl",contract),cli(1,"--suite",a,contract));
});
test("JSONL keeps raw replies including empty, multiline and malformed outputs",()=>{
  const entries=[["__proto__",""],["编号🙂","坏\n{json"],["x.jsonl",'{"a":1,"a":2}']];
  const source="\ufeff"+entries.map(([id,text])=>JSON.stringify({id,text})).join("\r\n")+"\r\n";
  assert.deepEqual([...selectedSamples(new Map([["one.JSONL",source]]))],entries);
  assert.throws(()=>selectedSamples(new Map([["one.jsonl",source],["one.txt",""]])),/单独/);
  assert.deepEqual([...selectedSamples(new Map([["one.txt",source]]))],[["one.txt",source]]);
  assert.ok(engine.compile("version 1\nfield a number required").ok);
  assert.deepEqual(compare(engine,parseJsonl(source),parseJsonl(source)).unchangedFailures,entries.map(x=>x[0]));
});
test("invalid JSONL fails before evaluation and summary does not disclose contents",()=>{
  assert.throws(()=>parseJsonl("\ufeff"),/为空/);
  const row='{"id":"private-42","text":"secret"}';
  for(const bad of ["",row,"null","{","[]",'{"id":3,"text":"ok"}','{"id":" ","text":"ok"}',
    '{"id":"x\\n","text":"ok"}','{"id":"x","text":{}}','{"id":"x"}']){
    assert.throws(()=>parseJsonl(row+"\n"+bad+"\n"),/第 2 行/);
  }
  const dir=mkdtempSync(join(tmpdir(),"pk-jsonl-"));
  try{
    const path=join(dir,"private-42.jsonl"),rule="examples/compare/receipt.pcontract";
    writeFileSync(path,row);
    assert.equal(cli(1,"--summary","--suite",path,rule).total,1);
    assert.ok(!JSON.stringify(cli(2,"--summary","--compare",path,"examples/compare/v1.jsonl",rule)).includes("private-42"));
    writeFileSync(path,row+"\n"+row);
    assert.match(cli(2,"--suite",path,rule).message,/第 2 行.*重复/);
    assert.deepEqual(cli(2,"--summary","--suite",path,rule),{ok:false,mode:"error",message:"输入或运行错误"});
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test("1000 JSONL pairs retain regressions and new errors in already failing rows",()=>{
  assert.ok(engine.compile("version 1\nfield a number required\nfield b string required").ok);
  const batch=next=>Array.from({length:1000},(_,i)=>{
    const item=[{a:1,b:"ok"}, {b:"ok"}, {}, {a:1,b:"ok"}][i%4];
    if(next && i%4<3)delete item.b;
    if(next && i%4===2)Object.assign(item,{a:1,b:"ok"});
    return JSON.stringify({id:String(i),text:JSON.stringify(item)});
  });
  const report=summary(compare(engine,parseJsonl(batch(false).join("\n")),parseJsonl(batch(true).reverse().join("\n")),true));
  assert.deepEqual([report.before.passed,report.after.passed,report.regressions,report.improvements,
    report.persistent,report.changedFailures,report.ok],[500,500,250,250,250,250,false]);
});

test("pasted order tables retain exact decimal text and require rechecking before copy",()=>{
  const rows=checkOrders(engine,'\uFEFF订单号\t金额（元）\r\n0001\t￥99.00\r\nB-2\t"0.10"\r\n华北3\t1.20元\r\nD\t0\r\n');
  assert.deepEqual(rows.map(x=>x.suggestion),["99.00","0.10","1.20",undefined]);
  assert.throws(()=>ordersText(rows),/先处理/);
  const fixed=checkOrders(engine,"0001\t99.00\nB-2\t0.10\n华北3\t1.20\nD\t0");
  assert.equal(ordersText(fixed),"订单号\t金额\n0001\t99.00\nB-2\t0.10\n华北3\t1.20\nD\t0");
  assert.deepEqual(checkOrders(engine,"| 订单号 | 金额 |\n| :--- | ---: |\n| A | 8.90元 |"),[
    {line:3,id:"A",amount:"8.90元",suggestion:"8.90"}]);
});
test("ambiguous amounts, missing IDs, duplicate rows and formula-like values stay unresolved",()=>{
  const rows=checkOrders(engine,"A 3元\nA 4\n\t20\nB\t\n=SUM(1)\t0\n@x 12\n+X 12\n-X 1\nX\u202e123 1");
  assert.equal(rows.filter(x=>x.issue&&!x.suggestion).length,9);
  assert.equal(rows.filter(x=>x.issue.includes("重复")).length,2);
  assert.throws(()=>ordersText(rows));
  for(const amount of ["-1","-0","￥-5","1.234","¥5","$9","5%","1e3","00","1,200","=1+2","1 23","1000000000000","9".repeat(1000)]){
    const [row]=checkOrders(engine,"A\t"+amount);
    assert.ok(row.issue && !row.suggestion,amount);
  }
});
test("order input refuses extra fields, oversized data and header-only tables",()=>{
  for(const text of ["", "订单号\t金额","A\t1\tx","| A | 3 | x |","A 1\n".repeat(501),"X".repeat(100001)])
    assert.throws(()=>checkOrders(engine,text));
  const input=Array.from({length:500},(_,i)=>"A"+i+"\t999999999999.99").join("\n");
  assert.equal(ordersText(checkOrders(engine,input)),"订单号\t金额\n"+input);
});

test("reconcile compares amounts by exact ID and decimal value, preserving leading zeroes",()=>{
  const report=reconcileOrders(engine,
    '订单号\t金额\n01\t0\n1\t￥3.10\nA\t999999999999.99\nB\t2\nC\t8.00',
    'C 8\nA 999999999999.98\n1 3.1\n01 0.00\nD "2"');
  assert.deepEqual(report.counts,{matched:3,changed:1,missing:1,extra:1});
  assert.equal(report.ok,false);
  assert.deepEqual(report.rows.map(r=>r.kind),["matched","matched","changed","missing","matched","extra"]);
  assert.equal(orderDifferences(report),"订单号\t原单金额\tAI 金额\t问题\nA\t999999999999.99\t999999999999.98\t金额不符\nB\t2\t\t漏单\nD\t\t2\t多单");
});
test("reconcile blocks ambiguous inputs and never treats a missing amount as zero",()=>{
  for(const bad of ["A 1\nA 1","A\t","\t5","A\t-2","A 1.001","A 12 extra","", "A 1\n\nB 2"]){
    assert.throws(()=>reconcileOrders(engine,bad,"A 0"),e=>e.side==="source");
    assert.throws(()=>reconcileOrders(engine,"A 0",bad),e=>e.side==="output");
  }
  assert.throws(()=>replaceOrderAmount(engine,"A 1\nA 1","A","1.00"));
  assert.throws(()=>replaceOrderAmount(engine,"A 1","B","1.00"));
  assert.throws(()=>replaceOrderAmount(engine,"A 1","A","3\nB 4"));
});
test("a correction changes only the selected row in a reordered Markdown table",()=>{
  const original="X 48\nY 12.30\nZ 9";
  const pasted="| 订单号 | 金额 |\n| :--- | ---: |\n| Y | ￥48 |\n| Z | 9 |\n| X | 48 |";
  const fixed=replaceOrderAmount(engine,pasted,"Y","12.30");
  assert.equal(fixed,pasted.replace("￥48","12.30"));
  assert.equal(reconcileOrders(engine,original,pasted).ok,false);
  assert.equal(reconcileOrders(engine,original,fixed).ok,true);
});
test("CLI reconciliation uses distinct exit codes and a data-free summary",()=>{
  const base="examples/compare/original.tsv", next="examples/compare/output.tsv";
  const result=cli(1,"--reconcile",base,next);
  assert.equal(result.rows.find(x=>x.kind==="changed").id,"A02");
  assert.deepEqual(cli(1,"--summary","--reconcile",base,next),{
    mode:"reconcile",ok:false,counts:{matched:3,changed:1,missing:0,extra:0}});
  assert.equal(cli(0,"--reconcile",base,base).ok,true);
  assert.deepEqual(cli(2,"--summary","--reconcile",base,"examples/compare/v1.jsonl"),
    {ok:false,mode:"error",message:"输入或运行错误"});
});
test("500 pairs with the same aggregate can still have 500 wrong amounts",()=>{
  const rows=Array.from({length:500},(_,i)=>"订单"+i+"\t"+i+".99");
  const swapped=rows.map((_,i)=>"订单"+i+"\t"+(499-i)+".99").reverse();
  const r=reconcileOrders(engine,rows.join("\n"),swapped.join("\n"));
  assert.equal(r.counts.changed,500);
  assert.equal(r.ok,false);
});

test("recorded model comparison replays all 40 outputs, including rating drift outside the contract",()=>{
  const base="examples/review-run/";
  const input=JSON.parse(readFileSync(base+"inputs.json","utf8"));
  const expected=Array.from({length:20},(_,i)=>String(i+1).padStart(2,"0"));
  assert.equal(input.reviews.length,20);
  for(const key of ["a","b"]){
    const raw=readFileSync(base+key+".jsonl","utf8");
    assert.deepEqual([...parseJsonl(raw).keys()],expected);
    for(const line of raw.trimEnd().split("\n"))assert.equal(JSON.parse(line).stop,"eogToken");
  }
  const report=cli(1,"--compare",base+"a.jsonl",base+"b.jsonl","examples/contract/review.pcontract","--strict");
  assert.deepEqual(report.regressions,["01","05","18"]);
  assert.deepEqual(report.improvements,["08"]);
  assert.equal(report.unchangedFailures.length,7);
  assert.equal(report.newErrors.length,5);
  const stats=summary(report);
  assert.deepEqual([stats.before.passed,stats.after.passed,stats.before.passingAfterRepair,stats.after.passingAfterRepair],[12,10,12,10]);
  assert.deepEqual(stats.before.codes,{C002:20,C004:2,C006:8});
  assert.deepEqual(stats.after.codes,{C004:1,C006:10});
  for(const [suite,rating] of [[report.before,3.5],[report.after,3]]){
    const row=suite.results.find(item=>item.id==="09");
    assert.equal(row.ok,true);
    assert.equal(JSON.parse(row.repair.output).rating,rating);
  }
  const replay=spawnSync(process.execPath,[base+"build.mjs","--check"],{encoding:"utf8"});
  assert.equal(replay.status,0,replay.stderr);
});

test("per-record references expose real rating drift without changing the structural baseline",()=>{
  const root="examples/review-run/";
  const input=JSON.parse(readFileSync(root+"inputs.json","utf8"));
  const refs=parseJsonl(readFileSync(root+"ratings.jsonl","utf8"));
  // The source comments, not either model response, determine the expected ratings.
  for(const [i,text] of input.reviews.entries()){
    const ratings=[...text.matchAll(/([0-9]+(?:\.[0-9]+)?)分/g)];
    assert.equal(ratings.length,1);
    assert.deepEqual(JSON.parse(refs.get(String(i+1).padStart(2,"0"))),{rating:Number(ratings[0][1])});
  }
  const args=["--compare",root+"a.jsonl",root+"b.jsonl","examples/contract/review.pcontract","--strict","--reference",root+"ratings.jsonl"];
  const report=cli(1,...args);
  assert.deepEqual(report.regressions,["01","05","09","18"]);
  assert.equal(report.before.passed,12);
  assert.equal(report.after.passed,9);
  const issue=report.after.results.find(r=>r.id==="09");
  assert.equal(issue.referenceOk,false);
  assert.equal(issue.referenceExcerpt,'{"rating":3}');
  assert.equal(issue.minimal,null);
  assert.equal(issue.repair.ok,false);
  assert.deepEqual(issue.repair.applied,[]);
  assert.equal(issue.diagnostics[0].code,"C017");
  const brief=cli(1,...args,"--summary");
  assert.equal(brief.regressions,4);
  assert.equal(brief.after.codes.C017,1);
  assert.equal(brief.after.results,undefined);
  assert.equal(JSON.stringify(brief).includes("rating"),false);
});
test("reference rechecks repairs and never silently substitutes the expected answer",()=>{
  assert.ok(engine.compile("version 1\nfield rating number required").ok);
  const expected='{"rating":3.5}';
  const good=engine.evaluate('{"rating":"3.5"}',expected);
  assert.equal(good.referenceOk,false);
  assert.equal(good.repair.ok,true);
  assert.equal(good.repair.output,expected);
  const bad=engine.evaluate('{"rating":"3"}',expected);
  assert.equal(bad.repair.ok,false);
  assert.equal(bad.repair.output,'{"rating":"3"}');
  assert.equal(bad.minimal,null);
  assert.ok(engine.evaluate('{"rating":3}').ok);
  assert.ok(engine.reference('{"🙂":"猫","/items/0/a~1b":1.00}','{"items":[{"a/b":1}],"🙂":"猫"}').ok);
  assert.throws(()=>engine.reference('{"a":3,"/a":4}',"{}"),/参考答案无效/);
  assert.ok(engine.reference('{"a":null}','{"a":null}').ok);
  assert.equal(engine.evaluate("{",expected).diagnostics.length,1);
});
test("show the diagnostic code and field location for invalid user input",()=>{
  const issue=engine.compile("version 1\nfield /~~01 number optional").diagnostics[0];
  assert.match(formatInputDiagnostic(issue),/^P006 · 第 2 行第 7 列 · 路径/);
  assert.throws(()=>engine.reference('{\n  "/~~01":1}',"{}"),/参考答案无效 · C015 · 第 2 行第 3 列/);
  assert.equal(formatInputDiagnostic({code:"P001",line:0,column:0,message:"缺少版本"}),"P001 · 缺少版本");
});
test("contract and reference accept exactly the well-formed pointer escapes",()=>{
  // The grammar checks the raw spelling independently of MoonBit's scanner.
  const grammar=/^\/(?:[^~]|~[01])*$/u;
  let checked=0;
  function visit(path,remaining){
    const valid=grammar.test(path);
    const result=engine.compile("version 1\nfield "+path+" number optional");
    assert.equal(result.ok,valid,path);
    const reference=JSON.stringify({[path]:1});
    if(valid){
      // A valid path can be absent. It must not be treated as a bad reference.
      assert.equal(engine.reference(reference,"{}").diagnostics[0].code,"C016",path);
    }else{
      assert.equal(result.diagnostics[0].code,"P006",path);
      assert.throws(()=>engine.reference(reference,"{}"),/参考答案无效/,path);
    }
    checked++;
    if(remaining)for(const ch of "~01/猫")visit(path+ch,remaining-1);
  }
  visit("/",5);
  assert.equal(checked,3906);
});
test("CLI flags malformed paths as configuration errors, even for optional fields",()=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-path-"));
  try{
    const c=join(dir,"contract"), f=join(dir,"output.json"), ref=join(dir,"reference.json");
    writeFileSync(f,'{"~~1":1,"~1":2,"/":3}');
    writeFileSync(c,"version 1\nfield /~~01 number optional");
    const issue=cli(2,c,f).diagnostics[0];
    assert.deepEqual([issue.code,issue.line,issue.column],["P006",2,7]);
    writeFileSync(c,"version 1\nfield /~0~01 number required");
    writeFileSync(ref,'{"/~~01":1}');
    assert.match(cli(2,c,f,"--reference",ref).message,/参考答案无效/);
    writeFileSync(ref,'{"/~0~01":1,"/~01":2,"/~1":3}');
    assert.ok(cli(0,c,f,"--reference",ref).referenceOk);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
test("CLI single and suite reference cases reject missing pairs and invalid input without leaking into summaries",()=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-expect-"));
  try{
    const c=join(dir,"contract"), f=join(dir,"a.json"), ref=join(dir,"ref.json");
    const samples=join(dir,"a.jsonl"), references=join(dir,"ref.jsonl");
    writeFileSync(c,"version 1\nfield rating number required");
    writeFileSync(f,'{"rating":3}');
    writeFileSync(ref,'{"rating":3.5}');
    assert.equal(cli(1,c,f,"--reference",ref).referenceOk,false);
    writeFileSync(ref,'{"rating":3}');
    assert.equal(cli(0,"--reference",ref,c,f).referenceOk,true);
    const record=(id,text)=>JSON.stringify({id,text});
    writeFileSync(samples,record("secret-1",'{"rating":3}'));
    writeFileSync(references,record("secret-2",'{"rating":3}'));
    const args=["--suite",samples,c,"--reference",references];
    assert.match(cli(2,...args).message,/编号/);
    writeFileSync(references,record("secret-1",'{"rating":3,"rating":4}'));
    assert.match(cli(2,...args).message,/无效/);
    assert.deepEqual(cli(2,...args,"--summary"),{ok:false,mode:"error",message:"输入或运行错误"});
    writeFileSync(references,record("secret-1",'{"rating":3.00}'));
    assert.equal(cli(0,...args).passed,1);
    cli(2,"--reference",ref,"--demo");
    cli(2,c,f,"--reference");
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test("reference excerpts isolate values, full samples replay both checks",()=>{
  assert.ok(engine.compile("version 1\nfield product string required\nfield rating number required").ok);
  const ref='{"rating":3.5}';
  const raw='{"product":"手机","rating":3.00e0,"notes":"secret"}';
  const result=engine.evaluate(raw,ref);
  assert.equal(result.referenceExcerpt,'{"rating":3.00e0}');
  assert.equal(result.minimal,'{"product":"手机","rating":3.00e0}');
  assert.deepEqual(engine.evaluate(result.minimal,ref).diagnostics,result.diagnostics);
  assert.equal(engine.reference(ref,result.referenceExcerpt).diagnostics[0].code,"C017");
  assert.equal(engine.evaluate(raw,'{"rating":3}').minimal,null);
  assert.equal(engine.evaluate('{"product":"手机"}',ref).referenceExcerpt,null);
  assert.equal(engine.evaluate(raw).referenceExcerpt,undefined);
});
test("reference shrinking supports scalar boundaries and respects preview limits",()=>{
  assert.ok(engine.compile("version 1\nfield rating number required").ok);
  const ref='{"🍎":2}';
  const example='{"rating":1,"🍎":1,"note":"正文"}';
  assert.equal(engine.evaluate(example,ref).referenceExcerpt,'{"🍎":1}');
  for(const text of [" ".repeat(16385)+example,"\n".repeat(101)+example]){
    const r=engine.evaluate(text,ref);
    assert.equal(r.referenceExcerpt,null);
    assert.equal(r.minimal,null);
    assert.equal(r.diagnostics[0].code,"C017");
  }
  assert.throws(()=>engine.evaluate(example,"{}"),/参考答案无效/);
  assert.equal(engine.evaluate(example,ref).diagnostics.length,1);
});

test("rating trial changes one reply on a copy, retaining the reference and the saved run",()=>{
  const read=name=>readFileSync("examples/review-run/"+name+".jsonl","utf8");
  const a=parseJsonl(read("a")), b=parseJsonl(read("b")), refs=parseJsonl(read("ratings"));
  const original=JSON.stringify([[...a],[...b],[...refs]]);
  const validator=createEngine(bytes);
  assert.ok(validator.compile(readFileSync("examples/contract/review.pcontract","utf8")).ok);
  const saved=compare(validator,a,b,true,refs);
  const trial=trialRating(validator,a,b,refs,"09",3.5);
  assert.equal(trial.after.passed,10);
  assert.deepEqual(trial.regressions,["01","05","18"]);
  assert.deepEqual(trial.before,saved.before);
  assert.equal(trial.after.results.find(r=>r.id==="09").ok,true);
  for(const [i,row] of saved.after.results.entries()){
    if(row.id!=="09")assert.deepEqual(trial.after.results[i],row);
  }
  assert.equal(trialRating(validator,a,b,refs,"09",4).after.passed,9);
  assert.deepEqual(trialRating(validator,a,b,refs,"09",3),saved);
  assert.equal(JSON.stringify([[...a],[...b],[...refs]]),original);
  assert.equal(saved.after.passed,9);
});
test("rating trial refuses non-finite values and unrelated number rewrites",()=>{
  const base=new Map([["09",'{"rating":3,"id":9007199254740993}']]);
  assert.throws(()=>trialRating(engine,base,base,new Map(),"09",NaN),/数字评分/);
  assert.throws(()=>trialRating(engine,base,base,new Map(),"09",3.5),/不适合/);
});
test("workbench contains the standalone review offline with one shared Wasm payload",()=>{
  const html=readFileSync("dist/promptkit.html","utf8");
  const report=readFileSync("docs/review-run.html","utf8");
  const data=JSON.parse(html.match(/^globalThis\.promptkitBundle=(.+);$/m)[1]);
  assert.equal(data.review.replace("__PROMPTKIT_WASM__",data.wasm),report);
  assert.equal(renderReview(data.wasm),report);
  assert.equal(html.split(data.wasm).length,2);
  assert.match(html,/sandbox="allow-scripts"/);
});

test("strict comparison catches a second missing reference even at the same location",()=>{
  const e=createEngine(bytes);
  assert.ok(e.compile("version 1\nfield note string optional").ok);
  const rows=text=>new Map([["private-01",text]]);
  const before=rows('{"b":5}'),after=rows("{}"),refs=rows('{"a":1,"b":5}');
  const report=compare(e,before,after,true,refs);
  assert.equal(report.ok,false);
  assert.deepEqual(report.regressions,[]);
  assert.deepEqual(report.after.results[0].diagnostics.map(d=>d.message),["缺少参考字段 a","缺少参考字段 b"]);
  assert.deepEqual(report.newErrors[0].diagnostics.map(d=>d.message),["缺少参考字段 b"]);
  assert.equal(summary(report).after.codes.C016,2);
  assert.equal(summary(report).changedFailures,1);
  assert.equal(compare(e,before,after,false,refs).ok,true);
  assert.equal(compare(e,after,before,true,refs).ok,true);
  for(const raw of ["[]","{",'{"a":1,"a":1}']){
    assert.deepEqual(e.evaluate(raw,'{"a":1,"b":5}').diagnostics,e.evaluate(raw).diagnostics);
  }
});
test("JSONL rejects shadowed keys, including escaped keys, without parsing the model text",()=>{
  const valid=JSON.stringify({id:"一🙂",text:'{"x":1,"x":2}',meta:{id:2,text:'"}:},'},more:[{"id":1}]});
  assert.equal(parseJsonl(valid).get("一🙂"),'{"x":1,"x":2}');
  for(const line of [
    '{"id":"a","id":"b","text":"ok"}',
    '{"id":"a","text":"bad","te\\u0078t":"ok"}',
    '{"id":"a","text":"ok","__proto__":{},"__proto__":null}'
  ])assert.throws(()=>parseJsonl(valid+"\n"+line),/第 2 行.*重复/);
});
test("malformed Unicode cannot silently disappear from a reference or contaminate later calls",()=>{
  const e=createEngine(bytes);
  assert.ok(e.compile("version 1\nfield note string required").ok);
  const clean='{"note":""}';
  for(const ch of ["\ud800","\udfff"]){
    const broken='{"note":"'+ch+'"}';
    assert.throws(()=>e.evaluate(broken,clean),/Unicode/);
    assert.throws(()=>e.evaluate(clean,broken),/Unicode/);
    assert.throws(()=>e.evaluate(broken),/Unicode/);
    assert.throws(()=>parseJsonl(JSON.stringify({id:ch,text:clean})),/第 1 行.*Unicode/);
    assert.throws(()=>parseJsonl(JSON.stringify({id:"a",text:broken})),/第 1 行.*Unicode/);
    assert.equal(e.evaluate(clean,clean).ok,true);
  }
  const good='{"note":"🙂�"}';
  assert.equal(e.evaluate(good,good).ok,true);
});
test("CLI reports strict regression, rejects ambiguous references and invalid bytes before comparison",()=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-strict-"));
  try{
    const files=["before.jsonl","after.jsonl","expected.jsonl","rule"].map(n=>join(dir,n));
    const [a,b,refs,c]=files;
    const pack=text=>JSON.stringify({id:"secret",text});
    writeFileSync(c,"version 1\nfield note string optional");
    writeFileSync(a,pack('{"b":5}'));writeFileSync(b,pack("{}"));writeFileSync(refs,pack('{"a":1,"b":5}'));
    const args=["--compare",a,b,c,"--reference",refs];
    assert.equal(cli(0,...args).ok,true);
    const strict=cli(1,...args,"--strict","--summary");
    assert.equal(strict.changedFailures,1);
    assert.equal(strict.after.codes.C016,2);
    assert.equal(JSON.stringify(strict).includes("secret"),false);
    writeFileSync(refs,'{"id":"secret","text":"bad","text":"{\\"b\\":5}"}');
    assert.match(cli(2,...args).message,/第 1 行.*重复/);
    writeFileSync(refs,pack('{"b":5}'));
    writeFileSync(b,Buffer.concat([Buffer.from('{"id":"secret","text":"'),Buffer.from([0xff]),Buffer.from('"}')]));
    assert.match(cli(2,...args).message,/UTF-8/);
    assert.deepEqual(cli(2,...args,"--summary"),{ok:false,mode:"error",message:"输入或运行错误"});
  }finally{rmSync(dir,{recursive:true,force:true})}
});

test("all 256 presence transitions for four reference fields match the set of newly missing fields",()=>{
  const e=createEngine(bytes);
  assert.ok(e.compile("version 1\nfield note string optional").ok);
  const keys=["订单号","金额","paid","sku"],values=["A01",58,false,null];
  const samples=Array.from({length:16},(_,mask)=>{
    const data={};
    for(const [i,key] of keys.entries())if(mask & (1<<i))data[key]=values[i];
    return new Map([["01",JSON.stringify(data)]]);
  });
  for(const [prev,a] of samples.entries())for(const [next,b] of samples.entries()){
    const report=compare(e,a,b,true,samples[15]);
    const lost=keys.filter((_,i)=>(prev & ~next) & (1<<i));
    assert.equal(report.ok,lost.length===0);
    assert.equal(report.regressions.length,Number(prev===15 && next!==15));
    const added=report.newErrors.flatMap(row=>row.diagnostics.map(d=>d.message));
    assert.deepEqual(added,prev===15?[]:lost.map(key=>"缺少参考字段 "+key));
  }
});
test("paired missing-fields fixture shows one new error despite identical pass rates",()=>{
  const root="examples/missing-fields/";
  const args=["--compare",root+"before.jsonl",root+"after.jsonl",root+"rule.pcontract","--reference",root+"expected.jsonl"];
  const normal=cli(0,...args,"--summary");
  assert.equal(normal.changedFailures,1);
  assert.equal(normal.before.passed,normal.after.passed);
  const strict=cli(1,...args,"--strict");
  assert.deepEqual(strict.newErrors[0].diagnostics.map(d=>d.message),["缺少参考字段 金额"]);
});

test("swapped order fixture reports both directions but no totals in summary",()=>{
  const args=["--reconcile","examples/compare/original.tsv","examples/compare/swapped.tsv"];
  const r=cli(1,...args);
  assert.deepEqual(r.totals,{original:"152.20",observed:"152.20",over:"16.30",under:"16.30",net:"0.00"});
  assert.deepEqual(r.rows.map(row=>row.delta),["0.00","-16.30","16.30","0.00"]);
  assert.equal(r.counts.changed,2);
  assert.deepEqual(cli(1,...args,"--summary"),{ok:false,mode:"reconcile",counts:r.counts});
});
test("missing and extra amounts affect totals and retain explicit nulls",()=>{
  const r=reconcileOrders(engine,"001 2\n02 0.01","02 0.02\n1 3.00");
  assert.deepEqual(r.totals,{original:"2.01",observed:"3.02",over:"3.01",under:"2.00",net:"1.01"});
  assert.equal(r.rows[0].observed,null);
  assert.equal(r.rows[2].expected,null);
  assert.deepEqual(r.rows.map(x=>x.kind),["missing","changed","extra"]);
  assert.throws(()=>engine.reconcile([["A","0.01"]],[["B","5.123"]]),/金额/);
});
test("large decimal sums and signed per-row changes match an independent BigInt calculation",()=>{
  const money=n=>(n<0n?"-":"")+(n<0n?-n:n).toString().padStart(3,"0").replace(/(\d\d)$/,".$1");
  const raw=n=>Array.from({length:500},(_,i)=>[String(i),money(n(i))]);
  const max=99999999999999n;
  const a=raw(()=>max),b=raw(i=>i===0?max-1n:max);
  const r=engine.reconcile(a,b.reverse());
  assert.equal(r.totals.net,"-0.01");
  assert.equal(r.totals.observed,money(max*500n-1n));
  assert.equal(r.totals.original,money(max*500n));
  let seed=73n;
  const next=()=>seed=(seed*48271n+17n)%(max+1n);
  const left=a.map(next),right=b.map(next);
  const s=engine.reconcile(raw(i=>left[i]),raw(i=>right[i]).reverse());
  const diffs=right.map((value,i)=>value-left[i]);
  const sum=xs=>money(xs.reduce((x,y)=>x+y,0n));
  assert.deepEqual(s.rows.map(x=>x.delta),diffs.map(money));
  assert.deepEqual(s.totals,{original:sum(left),observed:sum(right),over:sum(diffs.filter(n=>n>0n)),under:sum(diffs.filter(n=>n<0n).map(n=>-n)),net:sum(diffs)});
});

test("selective corrections preserve unselected Markdown lines and undo exact currency spellings",()=>{
  const source="A 3.00\nB 4.20\nC 7.5\nD 6";
  const output='| 订单号 | 金额 |\r\n| --- | --- |\r\n| B | "1.90" |\r\n| A | ￥4.20 |\r\n| C | 7.50 |\r\n| E | 3元 |\r\n';
  const first=correctOrders(engine,source,output,["B"]);
  assert.equal(first.output,output.replace('"1.90"',"4.20"));
  assert.deepEqual(first.report.counts,{matched:2,changed:1,missing:1,extra:1});
  const second=correctOrders(engine,source,first.output,["A"]);
  assert.equal(second.output,first.output.replace("￥4.20","3.00"));
  assert.deepEqual(second.report.counts,{matched:3,changed:0,missing:1,extra:1});
  assert.equal(second.report.ok,false);
  assert.equal(undoOrderChanges(undoOrderChanges(second.output,second.changes),first.changes),output);
  assert.throws(()=>undoOrderChanges(second.output.replace("3.00","3.01"),second.changes),/已编辑/);
  const batch=correctOrders(engine,source,output,["A","B"]);
  assert.equal(batch.output,second.output);
  assert.equal(undoOrderChanges(batch.output,batch.changes),output);
});
test("a selection containing a missing, extra, matched or duplicated ID is rejected as a whole",()=>{
  const source="a 1\nb 2\nc 3",output="a 9\nb 2\nd 4";
  for(const selection of [[],["a","a"],["a","b"],["a","c"],["a","d"],["a","other"]]){
    assert.throws(()=>correctOrders(engine,source,output,selection),/订单/);
  }
  assert.throws(()=>correctOrders(engine,source,output+"\na 7",["a"]),/重复/);
  assert.equal(correctOrders(engine,source,output,["a"]).output,"a 1\nb 2\nd 4");
});
test("a 500-order correction is rechecked and reversible in one step",()=>{
  const ids=Array.from({length:500},(_,i)=>String(i).padStart(4,"0"));
  const source=ids.map(id=>id+"\t999999999999.99").join("\n");
  const output=[...ids].reverse().map(id=>id+"\t0").join("\n");
  const result=correctOrders(engine,source,output,ids);
  assert.equal(result.changes.length,500);
  assert.equal(result.report.ok,true);
  assert.equal(result.report.totals.observed,"499999999999995.00");
  assert.equal(result.output,source.split("\n").reverse().join("\n"));
  assert.equal(undoOrderChanges(result.output,result.changes),output);
});

test("default order report reads counts only, even when details exist",()=>{
  const report=reconcileOrders(engine,"private-918 123456.78","private-918 999999.01");
  const countsOnly={counts:report.counts,get totals(){throw Error("totals read")},get rows(){throw Error("rows read")}};
  const safe=orderReportHTML(countsOnly,countsOnly);
  assert.equal(safe,orderReportHTML(report,report));
  assert.doesNotMatch(safe,/private-918|123456\.78|999999\.01|<script|https?:\/\//);
  assert.match(safe,/还有 1 笔需要核实/);
  assert.match(safe,/default-src 'none'/);
  assert.doesNotMatch(orderReportHTML(report,report,{details:"false"}),/private-918/);
});
test("explicit details show original and current amounts by ID with missing and extra rows",()=>{
  const source="003 7.50\nB 4\nC 5\nD 8", output="Z 0\nC 5.00\nB 9\n003 6.00";
  const start=reconcileOrders(engine,source,output);
  const edit=correctOrders(engine,source,output,["003"]);
  const html=orderReportHTML(start,edit.report,{details:true});
  assert.match(html,/还有 3 笔需要核实/);
  assert.match(html,/已更正<b>1<\/b>/);
  assert.match(html,/003<\/th><td>7.50<\/td><td>6.00<\/td><td>7.50<\/td><td>已更正/);
  assert.match(html,/D<\/th><td>8<\/td><td>—<\/td><td>—<\/td><td>漏单/);
  assert.match(html,/Z<\/th><td>—<\/td><td>0<\/td><td>0<\/td><td>多单/);
  assert.ok(html.indexOf("B</th>")<html.indexOf("003</th>"));
  const restored=undoOrderChanges(edit.output,edit.changes);
  assert.equal(orderReportHTML(start,reconcileOrders(engine,source,restored),{details:true}),orderReportHTML(start,start,{details:true}));
});
test("detailed order reports escape text and keep the exact decimal representation",()=>{
  const report=engine.reconcile([["<img src=x>&","999999999999.99"]],[["<img src=x>&","999999999999.98"]]);
  const html=orderReportHTML(report,report,{details:true});
  assert.match(html,/&lt;img src=x&gt;&amp;/);
  assert.doesNotMatch(html,/<img|<script/);
  assert.match(html,/999999999999\.98/);
  assert.match(html,/少写 0.01 元/);
});

test("published order report reproduces the two corrected demo rows without hidden inputs",()=>{
  const original=readFileSync("examples/compare/original.tsv","utf8");
  const swapped=readFileSync("examples/compare/swapped.tsv","utf8");
  const before=reconcileOrders(engine,original,swapped);
  const after=correctOrders(engine,original,swapped,["A02","A03"]).report;
  const report=orderReportHTML(before,after,{details:true,demo:true});
  assert.equal(report,readFileSync("docs/order-report.html","utf8"));
  assert.equal((report.match(/class="r1"/g)??[]).length,2);
  assert.match(report,/全部 4 笔核对一致/);
  assert.doesNotMatch(report,/<script|<input|<iframe|<form|<img|https?:\/\//);
});

test("batch repairs recheck by ID and preserve the original comparison",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield rating number required").ok);
  const base=new Map([["甲",'{"rating":3.5}'],["乙",'{"rating":2}'],["丙",'{"rating":4}']]);
  const next=new Map([["丙",'{"rating":"4"}'],["乙",'{"rating":"9"}'],["甲",'{"rating":"3.5"}']]);
  const expected=structuredClone(next);
  const original=compare(engine,base,next,true,base);
  const snapshot=structuredClone(original);
  const trial=previewRepairs(engine,original,next,base);
  assert.deepEqual(trial.fixed,new Set(["甲","丙"]));
  assert.equal(trial.revised.get("乙"),next.get("乙"));
  assert.deepEqual(trial.result.regressions,["乙"]);
  assert.equal(trial.result.after.passed,2);
  assert.deepEqual(trial.result,compare(engine,base,trial.revised,true,base));
  assert.deepEqual(original,snapshot);
  assert.deepEqual(next,expected);
  assert.deepEqual([...parseJsonl(samplesJsonl(trial.revised))],[...trial.revised]);
  assert.deepEqual([...trial.revised.keys()],[...next.keys()]);
  assert.doesNotMatch(JSON.stringify(trial.brief),/甲|乙|丙|rating/);
  assert.equal(previewRepairs(engine,trial.result,trial.revised,base),null);
});

test("preview never trusts a suggested repair without validating it against its reference",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield x number required").ok);
  const base=new Map([["a",'{"x":5}']]), next=new Map([["a",'{"x":"5"}']]);
  const original=compare(engine,base,next,false,base);
  assert.ok(original.after.results[0].repair.ok);
  original.after.results[0].repair.output='{"x":6}';
  assert.equal(previewRepairs(engine,original,next,base),null);
});

test("trial retains strict failures and never rewrites passed, empty or invalid outputs",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield x number required min 0\nfield y string required").ok);
  const good='  { "x": 1, "y": "ok" }\n';
  const next=new Map([["ok",good],["fix",'{"x":"1","y":"ok"}'],["both","{}"],["empty",""],["bad","{oops"]]);
  const base=new Map(next);
  base.set("both",'{"x":1}');
  const original=compare(engine,base,next,true);
  const trial=previewRepairs(engine,original,next);
  assert.deepEqual([...trial.fixed],["fix"]);
  assert.deepEqual(trial.result.regressions,[]);
  assert.deepEqual(trial.result.newErrors.map(item=>item.id),["both"]);
  assert.equal(trial.result.ok,false);
  assert.equal(trial.result.after.passed,2);
  for(const [id,text] of next)if(id!=="fix")assert.equal(trial.revised.get(id),text);
  assert.deepEqual(trial.result,compare(engine,base,trial.revised,true));
});

test("preview JSONL round trips multiline samples and unusual IDs without extra fields",()=>{
  const samples=new Map([['💡"\\','\r\n{"note":"你好"}\n'],["__proto__",""],["a","</script>"]]);
  const text=samplesJsonl(samples);
  assert.deepEqual(parseJsonl(text),samples);
  assert.equal(text.split("\n").length,4);
  for(const line of text.trim().split("\n"))assert.deepEqual(Object.keys(JSON.parse(line)),["id","text"]);
});

test("decimal repair guard matches a BigInt oracle across 3000 decimal tokens",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield x number required").ok);
  // Independent decimal comparison. Strip powers of ten only from integers.
  function key(text){
    const [mantissa,power=0]=text.toLowerCase().split("e");
    const parts=mantissa.split(".");
    let d=BigInt(parts.join(""));
    if(d===0n)return "0";
    let exp=Number(power)-(parts[1]?.length||0);
    while(d%10n===0n){d/=10n;exp++}
    return d+"e"+exp;
  }
  let seed=321;
  function next(limit){seed=seed*16807%2147483647;return seed%limit}
  for(let i=0;i<3000;i++){
    const head=(i%2?"-":"")+(next(9)+1);
    const fraction=Array.from({length:next(22)+1},()=>next(10)).join("");
    const raw=head+"."+fraction+"e"+(i%3?next(36)-20:next(345)-330);
    const n=Number(raw);
    const ok=Math.abs(n)<=Number.MAX_SAFE_INTEGER && key(raw)===key(String(n));
    const text=JSON.stringify({x:raw});
    const r=engine.evaluate(text).repair;
    assert.equal(r.ok,ok,raw);
    assert.equal(r.output,ok?'{"x":'+raw+'}':text);
  }
});

test("decimal protection survives batch preview, JSONL download and reference checking",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield total number required").ok);
  const base=new Map([["safe",'{"total":89.9}'],["long",'{"total":89.900000000000001}']]);
  const next=new Map([["long",'{"total":"89.900000000000001"}'],["safe",'{"total":"89.90"}']]);
  for(const refs of [undefined,base]){
    const r=compare(engine,base,next,true,refs);
    const trial=previewRepairs(engine,r,next,refs);
    assert.deepEqual([...trial.fixed],["safe"]);
    assert.deepEqual(trial.result.regressions,["long"]);
    const copy=parseJsonl(samplesJsonl(trial.revised));
    assert.equal(copy.get("long"),next.get("long"));
    assert.equal(copy.get("safe"),'{"total":89.90}');
    assert.deepEqual(compare(engine,base,copy,true,refs),trial.result);
    assert.doesNotMatch(JSON.stringify(trial.brief),/89\.9|long/);
  }
});

test("CLI reports precision loss without suggesting a lossy conversion",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-decimal-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=join(dir,"rule.pcontract"),sample=join(dir,"sample.json");
  const input='{"total":"0.10000000000000001"}';
  writeFileSync(c,"version 1\nfield total number required");
  writeFileSync(sample,input);
  const result=cli(1,c,sample);
  assert.equal(result.repair.output,input);
  assert.deepEqual(result.repair.applied,[]);
  assert.match(result.diagnostics[0].message,/精度/);
  const stats=cli(1,"--summary",c,sample);
  assert.equal(stats.passingAfterRepair,false);
  assert.deepEqual(stats.codes,{C004:1});
  assert.doesNotMatch(JSON.stringify(stats),/0\.1|total/);
});

test("group real review failures by sample, then prioritize regressions and changed failures",()=>{
  const engine=createEngine(bytes);
  const read=name=>parseJsonl(readFileSync("examples/review-run/"+name+".jsonl","utf8"));
  assert.ok(engine.compile(readFileSync("examples/contract/review.pcontract","utf8")).ok);
  const next=read("b");
  const report=compare(engine,read("a"),next,false,read("ratings"));
  const {all,byCode}=failureGroups(report);
  assert.deepEqual(all.map(row=>row.id),["01","05","09","18","02","03","12","19","20","10","17"]);
  assert.deepEqual(byCode.get("C017").map(row=>row.id),["09"]);
  assert.equal(byCode.get("C006").length,10);
  assert.equal(byCode.get("C004")[0].id,"20");
  assert.ok(byCode.get("C006").some(row=>row.id==="20"));
  assert.deepEqual(parseJsonl(failureJsonl(next,byCode.get("C017"))),new Map([["09",next.get("09")]]));
});

test("two missing fields count once per reason, warnings and passing replies stay out",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield x number required\nfield y number required").ok);
  const base=new Map([["bad","{}"],["warning",'Result: {"x":1,"y":2}'],["pass",'{"x":1,"y":2}']]);
  const data=compare(engine,base,base);
  const {all,byCode}=failureGroups(data);
  assert.equal(summary(data).after.codes.C003,2);
  assert.deepEqual(all.map(row=>row.id),["bad"]);
  assert.deepEqual([...byCode.keys()],["C003"]);
  assert.equal(byCode.get("C003").length,1);
  assert.equal(data.ok,true);
});

test("filtered download preserves candidate order and exact raw text, without original or references",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield n number required").ok);
  const base=new Map([["一",'{"n":1,"private":"old"}'],["二",'{"n":2}'],["三",'{"n":3}']]);
  const next=new Map([["三",'{"n":3}'],["二",""],["一",'{\r\n"n":"1"\r\n}']]);
  const refs=new Map([["一",'{"n":1}'],["二",'{"n":987654}'],["三",'{"n":3}']]);
  const report=compare(engine,base,next,true,refs);
  const group=failureGroups(report);
  const text=failureJsonl(next,group.all);
  assert.deepEqual([...parseJsonl(text)],[["二",""],["一",next.get("一")]]);
  assert.doesNotMatch(text,/old|987654|三/);
  const trial=previewRepairs(engine,report,next,refs);
  assert.deepEqual(failureGroups(trial.result).all.map(row=>row.id),["二"]);
  assert.deepEqual(failureGroups(report).all.map(row=>row.id),["一","二"]);
  assert.equal(failureGroups(compare(engine,base,base)).all.length,0);
});

test("manual review reuses checked replies and matches a full strict comparison",()=>{
  const engine=createEngine(bytes);
  const read=name=>parseJsonl(readFileSync("examples/review-run/"+name+".jsonl","utf8"));
  assert.ok(engine.compile(readFileSync("examples/contract/review.pcontract","utf8")).ok);
  const base=read("a"), next=read("b"), refs=read("ratings");
  const original=compare(engine,base,next,true,refs);
  const snapshot=structuredClone(original);
  const text=next.get("09").replace('"rating":3,','"rating":3.5,');
  const edits=new Map([["09",{text,checked:engine.evaluate(text,refs.get("09"))}]]);
  const view=reviewedCopy(original,next,null,edits);
  assert.equal(view.result.after.passed,10);
  assert.deepEqual(view.result.regressions,["01","05","18"]);
  assert.deepEqual(view.result,compare(engine,base,view.revised,true,refs));
  assert.deepEqual(original,snapshot);
  assert.equal(JSON.parse(next.get("09")).rating,3);
  assert.equal(failureGroups(view.result).byCode.has("C017"),false);
  assert.doesNotMatch(JSON.stringify(view.brief),/rating|音箱/);
  edits.clear();
  assert.equal(reviewedCopy(original,next,null,edits),null);
});

test("manual corrections reject wrong references, invalid content, unknown IDs and passing rows",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield x number required").ok);
  const base=new Map([["a",'{"x":1}'],["b",'{"x":1}']]);
  const next=new Map([["a",'{"x":2}'],["b",'{"x":1}']]);
  const original=compare(engine,base,next,false,base);
  for(const [id,text] of [["a",'{"x":4}'],["a","{"],["b",'{"x":1.0}'],["missing",'{"x":1}']]){
    const checked=engine.evaluate(text,base.get(id));
    assert.throws(()=>reviewedCopy(original,next,null,new Map([[id,{text,checked}]])));
  }
  assert.deepEqual(original.regressions,["a"]);
});

test("undo removes only the requested edit after automatic and manual fixes are combined",()=>{
  const engine=createEngine(bytes);
  assert.ok(engine.compile("version 1\nfield x number required").ok);
  const next=new Map([["c","{}"],["b",'{"x":"2"}'],["a",'{"x":"1"}']]);
  const base=new Map([["a",'{"x":1}'],["b",'{"x":2}'],["c",'{"x":3}']]);
  const original=compare(engine,base,next,true);
  const auto=previewRepairs(engine,original,next);
  const edits=new Map(), selected=new Set(["b"]);
  for(const [id,text] of [["a",'{"x":10}'],["c",'{"x":3}']]){
    edits.set(id,{text,checked:engine.evaluate(text)});
  }
  for(const [id,passed] of [["c",3],["a",2],[null,1]]){
    const view=reviewedCopy(original,next,auto,edits,selected);
    assert.equal(view.result.after.passed,passed);
    assert.equal(view.revised.get("a"),edits.has("a")?'{"x":10}':next.get("a"));
    assert.equal(view.revised.get("b"),'{"x":2}');
    assert.deepEqual([...view.revised.keys()],["c","b","a"]);
    assert.deepEqual(view.result,compare(engine,base,view.revised,true));
    edits.delete(id);
  }
  assert.deepEqual([...auto.fixed],["a","b"]);
});

function loadProgress(text){
  const data=parseReviewProgress(text), engine=createEngine(bytes);
  assert.ok(engine.compile(data.rule).ok);
  const original=compare(engine,data.before,data.after,data.strict,data.references);
  const trial=previewRepairs(engine,original,data.after,data.references);
  const restored=recheckProgress(engine,original,trial,data);
  return {data,original,trial,restored};
}
function mixedProgress(){
  const engine=createEngine(bytes);
  const rule="version 1\nfield x number required";
  assert.ok(engine.compile(rule).ok);
  const before=new Map([["a",'{"x":1}'],["b",'{"x":2}'],["c",'{"x":3}'],["d",'{"x":4}']]);
  const raw=new Map([["c","{}"],["a",'{\r\n"x":"1"\r\n}'],["d",""],["b",'{"x":8}']]);
  const result=compare(engine,before,raw,true,before);
  const trial=previewRepairs(engine,result,raw,before);
  const edits=new Map([["b",{text:before.get("b")}],["c",{text:before.get("c")}]]);
  const session={rule,original:{result},raw,trial,edits,autoIds:new Set(["a"])};
  return reviewProgress(session,before,before,true,{id:"d",code:"C001"});
}

test("offline progress preserves order and rechecks mixed edits against the original reference",()=>{
  const text=mixedProgress();
  assert.doesNotMatch(text,/diagnostics|passed|checked|passRate/);
  const {data,original,trial,restored}=loadProgress(text);
  assert.equal(original.strict,true);
  assert.deepEqual([...data.after.keys()],["c","a","d","b"]);
  assert.equal(data.after.get("a"),'{\r\n"x":"1"\r\n}');
  assert.deepEqual([...restored.edits.keys()],["b","c"]);
  assert.deepEqual([...restored.autoIds],["a"]);
  const view=reviewedCopy(original,data.after,trial,restored.edits,restored.autoIds);
  assert.equal(view.result.after.passed,3);
  assert.equal(original.after.passed,0);
  assert.equal(failureGroups(view.result).byCode.get(data.reason)[restored.index].id,"d");
  restored.edits.delete("c");
  const undone=reviewedCopy(original,data.after,trial,restored.edits,restored.autoIds);
  assert.equal(undone.revised.get("c"),"{}");
  assert.equal(undone.result.after.passed,2);
});

test("progress rejects mismatched edits, stale repairs, changed references and unavailable positions",()=>{
  const base=JSON.parse(mixedProgress());
  const record=(id,text)=>JSON.stringify({id,text})+"\n";
  for(const change of [
    {manual:record("b",'{"x":5}')},{manual:record("missing",'{"x":2}')},
    {manual:record("a",'{"x":1}')},{automatic:record("a",'{"x":1.0}')},
    {automatic:record("b",'{"x":2}')},{manual:"",automatic:""},
    {current:"a"},{reason:"C017"},{reason:"invalid"},{before:record("b","{}")},
    {references:base.references.replace("2","9")}
  ])assert.throws(()=>loadProgress(JSON.stringify({...base,...change})));
});

test("progress parser rejects duplicate keys, unrelated reports and unexpected success flags",()=>{
  const text=mixedProgress(), base=JSON.parse(text);
  for(const source of ["", "null", "[]", '{"passed":true}', text.slice(0,-1),
      '{"str\\u0069ct":false,'+text.slice(1),JSON.stringify({...base,format:"v3"}),
      JSON.stringify({...base,strict:1}),JSON.stringify({...base,checked:true}),
      JSON.stringify({...base,manual:base.manual+base.manual}),
      JSON.stringify({...base,after:base.after+base.after})]){
    assert.throws(()=>parseReviewProgress(source));
  }
});

test("progress without references can restore a clean comparison or a failure filter",()=>{
  const rule="version 1\nfield x number required";
  const raw=new Map([["💡",'{"x":1,"note":"</script>"}'],["quoted\"","{}"],["__proto__","{}"]]);
  const session={rule,original:{result:{strict:false}},raw,autoIds:new Set(),edits:new Map()};
  const saved=reviewProgress(session,raw,undefined,false,{id:"__proto__",code:"C003"});
  const {data,restored}=loadProgress(saved);
  assert.deepEqual(data.after,raw);
  assert.equal(data.references,undefined);
  assert.equal(restored.index,1);
  assert.equal(data.copy,false);
  raw.delete('quoted"');raw.delete("__proto__");
  const clean=loadProgress(reviewProgress(session,raw,undefined,false,null));
  assert.equal(clean.original.after.passed,1);
  assert.equal(clean.data.current,null);
});

test("recent reviews recheck the original inputs and retain manual undo order",()=>{
  const {data,original,trial,restored}=loadProgress(mixedProgress());
  const session={original:{result:original},rule:data.rule,raw:data.after,trial,...restored};
  const recent=rememberReview([],session,data.before,data.references);
  assert.equal(recent.length,1);
  assert.deepEqual([recent[0].total,recent[0].manual,recent[0].automatic],[4,2,1]);
  session.edits.clear();
  session.autoIds.clear();
  data.after.set("a","later input");
  data.references.clear();
  const recovered=loadProgress(recent[0].source);
  assert.equal(recovered.data.copy,true);
  assert.equal(recovered.data.strict,true);
  assert.deepEqual([...recovered.restored.edits.keys()],["b","c"]);
  assert.deepEqual([...recovered.restored.autoIds],["a"]);
  assert.equal(recovered.data.after.get("a"),'{\r\n"x":"1"\r\n}');
  assert.equal(recovered.data.references.size,4);
});

test("recent reviews keep three distinct changed batches and ignore unchanged comparisons",()=>{
  const {data,original,trial,restored}=loadProgress(mixedProgress());
  const session={original:{result:original},rule:data.rule,raw:data.after,trial,...restored};
  let history=[];
  for(const name of ["first","second","third","second","fourth"]){
    const raw=new Map(data.after);
    raw.set("d",name);
    history=rememberReview(history,{...session,raw},data.before,data.references);
  }
  assert.deepEqual(history.map(saved=>loadProgress(saved.source).data.after.get("d")),["fourth","second","third"]);
  assert.equal(rememberReview(history,null),history);
  assert.equal(rememberReview(history,{edits:new Map(),autoIds:new Set()}),history);
});

test("automatic-only recovery preserves exact candidate text and excludes unrelated state",()=>{
  const engine=createEngine(bytes),rule="version 1\nfield x number required";
  assert.ok(engine.compile(rule).ok);
  const before=new Map([["💡",'{"x":1}']]);
  const raw=new Map([["💡",'{"x":"1.00"}']]);
  const result=compare(engine,before,raw);
  const trial=previewRepairs(engine,result,raw);
  const [saved]=rememberReview([],{rule,raw,trial,original:{result},edits:new Map(),
    autoIds:new Set(["💡"]),draft:"not reviewed"},before);
  assert.doesNotMatch(saved.source,/not reviewed|diagnostics/);
  const state=loadProgress(saved.source);
  assert.equal(state.trial.revised.get("💡"),'{"x":1.00}');
  assert.equal(state.data.references,undefined);
});

test("extraction keeps extra JSON fragments intact and accepts ordinary notes",()=>{
  const e=createEngine(bytes);
  assert.ok(e.compile("version 1\nfield amount number required").ok);
  const a='{"amount":89}';
  for(const raw of [a+',"amount":99',a+' ]','null\r\n'+a,a+'\n"two"',a+' ,-9.99e+2']){
    const r=e.evaluate(raw);
    assert.equal(r.ok,false);
    assert.equal(r.diagnostics[0].code,"C014");
    assert.equal(r.repair.output,raw);
    assert.deepEqual(r.repair.applied,[]);
  }
  const notes="12 orders checked\n".repeat(1200);
  const r=e.evaluate(notes+a+" 89 orders processed");
  assert.equal(r.ok,true);
  assert.equal(r.diagnostics[0].code,"C002");
});

test("batch preview never discards a conflicting amount to match the reference",()=>{
  const e=createEngine(bytes);
  assert.ok(e.compile("version 1\nfield amount number required").ok);
  const base=new Map([["conflict",'{"amount":89}'],["clean",'{"amount":36}']]);
  const raw='{"amount":"89"},"amount":99';
  const next=new Map([["conflict",raw],["clean",'{"amount":"36"}']]);
  const report=compare(e,base,next,true,base);
  const trial=previewRepairs(e,report,next,base);
  assert.deepEqual(trial.fixed,new Set(["clean"]));
  assert.equal(trial.revised.get("conflict"),raw);
  assert.deepEqual(trial.result.regressions,["conflict"]);
  const rows=failureGroups(trial.result).byCode.get("C014");
  assert.deepEqual(rows.map(row=>row.id),["conflict"]);
  assert.deepEqual(parseJsonl(failureJsonl(trial.revised,rows)),new Map([["conflict",raw]]));
  assert.doesNotMatch(JSON.stringify(summary(trial.result)),/conflict|amount|89|99/);
});

test("CLI returns a regression and counts C014 in the anonymous JSONL summary",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-fragment-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const rule=join(dir,"r.pcontract"),a=join(dir,"a.jsonl"),b=join(dir,"b.jsonl");
  writeFileSync(rule,"version 1\nfield amount number required");
  const row=text=>JSON.stringify({id:"private-order",text})+"\r\n";
  writeFileSync(a,row('{"amount":89}'));
  writeFileSync(b,row('{"amount":89},"amount":99'));
  const args=["--compare",a,b,rule,"--strict"];
  assert.deepEqual(cli(1,...args).regressions,["private-order"]);
  const stats=cli(1,"--summary",...args);
  assert.equal(stats.regressions,1);
  assert.equal(stats.after.codes.C014,1);
  assert.doesNotMatch(JSON.stringify(stats),/private-order|amount|89|99/);
});

test("bracket escapes agree with Unicode JS regex on shared ASCII classes and literal ranges",()=>{
  const e=createEngine(bytes);
  const classes=["\\D","\\S","\\W","^\\D","^\\W","^\\S","\\s\\S","^\\w\\W",
    "\\D0","^\\W_","A-Z\\d-","\\t-\\r","\\--0","A-\\]","^\\D5","\\W_"];
  const chars=Array.from({length:128},(_,n)=>String.fromCodePoint(n))
    .concat(["汉","９","🙂","\u{10ffff}"]);
  for(const body of classes){
    const pattern="^["+body+"]$";
    const oracle=new RegExp(pattern,"u");
    assert.ok(e.compile("version 1\nfield x string required pattern "+pattern).ok,pattern);
    for(const x of chars){
      assert.equal(e.evaluate(JSON.stringify({x})).ok,oracle.test(x),pattern+" "+x.codePointAt(0));
    }
  }
  assert.equal(e.evaluate('{"x":"_"}').ok,true);
  assert.ok(e.compile("version 1\nfield x string required\npattern ^[\\s\\S]+$").ok);
  assert.ok(e.evaluate(JSON.stringify({x:"汉\n😊"})).ok);
});

test("order code example finds the lost pass even when the pass rate is unchanged",()=>{
  const e=createEngine(bytes);
  const {rule,before,after}=orderCodeExample();
  assert.ok(e.compile(rule).ok);
  for(const strict of [false,true]){
    const result=compare(e,before,new Map([...after].reverse()),strict);
    assert.equal(result.ok,false);
    assert.equal(result.before.passRate,0.5);
    assert.equal(result.after.passRate,0.5);
    assert.deepEqual(result.regressions,["订单-01"]);
    assert.deepEqual(result.improvements,["订单-02"]);
    assert.equal(summary(result).after.codes.C007,1);
    assert.equal(previewRepairs(e,result,after),null);
    const failed=failureGroups(result).byCode.get("C007");
    assert.equal(failed.length,1);
    assert.equal(parseJsonl(failureJsonl(after,failed)).get("订单-01"),'{"订单号":"12X"}');
  }
});

test("CLI separates mismatched IDs from invalid class ranges even for optional fields",t=>{
  const dir=mkdtempSync(join(tmpdir(),"pk-range-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {rule,before,after}=orderCodeExample();
  const c=join(dir,"rule.pcontract"),a=join(dir,"a.jsonl"),b=join(dir,"b.jsonl");
  writeFileSync(c,rule);
  writeFileSync(a,samplesJsonl(before));
  writeFileSync(b,samplesJsonl(after));
  const args=["--compare",a,b,c];
  assert.deepEqual(cli(1,...args).regressions,["订单-01"]);
  const stats=cli(1,"--summary",...args);
  assert.equal(stats.after.codes.C007,1);
  assert.doesNotMatch(JSON.stringify(stats),/订单|12X|45X/);
  const e=createEngine(bytes);
  for(const pattern of ["[A-\\d]","[\\S-Z]","[a-\\1]"]){
    const bad="version 1\nfield unused string optional pattern "+pattern;
    writeFileSync(c,bad);
    const r=e.compile(bad);
    assert.equal(r.ok,false);
    assert.equal(r.diagnostics[0].code,"C011");
    assert.deepEqual(cli(2,"--summary",...args).codes,["C011"]);
  }
});

function inspectSavedReview(source){
  const data=parseReviewProgress(source);
  const e=createEngine(bytes);
  assert.ok(e.compile(data.rule).ok);
  const original=compare(e,data.before,data.after,data.strict,data.references);
  const trial=previewRepairs(e,original,data.after,data.references);
  const plan=planProgressRestore(e,original,trial,data);
  return {data,original,trial,plan};
}

test("partial restore keeps two verified order edits and original text for the rejected ID",()=>{
  const source=legacyOrderProgress();
  assert.throws(()=>loadProgress(source));
  const {data,original,trial,plan}=inspectSavedReview(source);
  assert.deepEqual([...plan.edits.keys()],["订单-01","订单-03"]);
  assert.deepEqual(plan.skipped,[{id:"订单-02",kind:"manual"}]);
  const view=reviewedCopy(original,data.after,trial,plan.edits,plan.autoIds);
  assert.equal(view.result.after.passed,2);
  assert.equal(view.revised.get("订单-02"),'{"订单号":"45"}');
  assert.deepEqual(view.result.regressions,["订单-02"]);
  const saved=reviewProgress({original:{result:original},rule:data.rule,raw:data.after,trial,...plan},data.before,data.references,true,null);
  assert.doesNotMatch(saved,/45X|skipped/);
  assert.deepEqual([...loadProgress(saved).restored.edits.keys()],["订单-01","订单-03"]);
  assert.equal(data.manual.get("订单-02"),'{"订单号":"45X"}');
  assert.equal(original.after.passed,0);
});

test("partial restore rechecks each reference and requires exact automatic repairs",()=>{
  const input=JSON.parse(mixedProgress());
  input.automatic=samplesJsonl(new Map([["a",'{"x":1.0}']]));
  const manual=parseJsonl(input.manual);
  manual.set("b",'{"x":5}');
  input.manual=samplesJsonl(manual);
  input.copy=false;
  const {plan,data}=inspectSavedReview(JSON.stringify(input));
  assert.equal(data.copy,false);
  assert.deepEqual([...plan.edits.keys()],["c"]);
  assert.equal(plan.autoIds.size,0);
  assert.deepEqual(plan.skipped,[{id:"a",kind:"automatic"},{id:"b",kind:"manual"}]);
  assert.equal(plan.lostPosition,false);
  assert.equal(plan.index,0);
  assert.equal(data.references.get("b"),'{"x":2}');
  assert.deepEqual([...data.after.keys()],["c","a","d","b"]);
});

test("partial restore skips stale positions without selecting a different sample",()=>{
  const input=JSON.parse(mixedProgress());
  input.current="b";
  const {plan}=inspectSavedReview(JSON.stringify(input));
  assert.equal(plan.lostPosition,true);
  assert.equal(plan.index,-1);
  assert.deepEqual(plan.skipped,[]);
  assert.equal(plan.edits.size,2);
  assert.deepEqual([...plan.autoIds],["a"]);
});

test("partial restore rejects ambiguous ownership, unknown IDs, broken inputs and empty recoveries",()=>{
  const base=JSON.parse(mixedProgress());
  const unknown=samplesJsonl(new Map([["unknown",'{"x":1}']]));
  for(const change of [
    {manual:base.manual+unknown},{automatic:unknown},{current:"unknown"},
    {manual:base.manual+base.automatic},{after:base.after+base.after},
    {references:unknown},{manual:"",automatic:""},
    {manual:samplesJsonl(new Map([["b",'{"x":999}']])),automatic:""}
  ])assert.throws(()=>inspectSavedReview(JSON.stringify({...base,...change})),
    /编号|重复|缺少副本修改|均未通过复查/);
});

test("saved extraction replies reproduce the report and six CLI comparisons",()=>{
  const dir="examples/paired-run/";
  const run=spawnSync(process.execPath,[dir+"report.mjs","--check"],{encoding:"utf8"});
  assert.equal(run.status,0,run.stderr);
  const data=JSON.parse(readFileSync(dir+"results.json","utf8"));
  assert.equal(data.inputs,300);
  assert.equal(data.replies,1200);
  assert.equal(data.stops.eogToken+data.stops.maxTokens,data.replies);
  for(const name of ["orders","returns","ratings"])for(const size of ["small","large"]){
    const file=dir+"data/"+name,group=file+"-"+size;
    const result=data.raw[name+"-"+size];
    const actual=cli(result.regressions?1:0,"--summary","--compare",group+"-a.jsonl",group+"-b.jsonl",
      file+".pcontract","--reference",file+"-reference.jsonl");
    assert.equal(actual.before.total,100);
    assert.equal(actual.before.passed,result.a.pass);
    assert.equal(actual.after.passed,result.b.pass);
    assert.equal(actual.regressions,result.regressions);
    assert.equal(actual.improvements,result.improvements);
    assert.equal(actual.persistent,result.neither);
  }
});

test("offline demo embeds both local pages and reproduces each counterexample",()=>{
  const html=readFileSync("dist/demo.html","utf8").replaceAll("\r\n","\n");
  assert.ok(demoHTML()===html,"Run node tools/demo.mjs to refresh the demo");
  const scenarios=demoCases();
  assert.deepEqual(scenarios.map(s=>s.name),["orders","ratings","returns"]);
  for(const s of scenarios){
    const [first,second]=s.rows;
    const saved=JSON.stringify(s);
    const {original}=runDemo(engine,s);
    assert.equal(original.before.passRate,0.5);
    assert.equal(original.after.passRate,0.5);
    assert.deepEqual(original.regressions,[first.id]);
    assert.deepEqual(original.improvements,[second.id]);
    const trial=runDemo(engine,s,String(first.expected[first.field]));
    assert.equal(trial.current.after.passRate,1);
    assert.equal(trial.original.after.passRate,0.5);
    assert.equal(trial.b.get(second.id),second.b);
    assert.equal(JSON.stringify(s),saved);
    assert.equal(runDemo(engine,s).b.get(first.id),first.b);
    assert.ok(runDemo(engine,s,"   ").error);
  }
});
test("demo trial runs the real reference check without rounding or guessing",()=>{
  const [orders,ratings,returns]=demoCases();
  assert.equal(runDemo(engine,orders).formats.after.passed,2);
  for(const bad of ["-1","NaN","13.18e0","013.18",'13.18,"paid":0']){
    assert.ok(runDemo(engine,orders,bad).error);
  }
  for(const [s,wrong] of [[orders,"13.1800000000000001"],[ratings,"3.5"],[returns,"T4013"]]){
    const {current}=runDemo(engine,s,wrong);
    assert.deepEqual(current.regressions,[s.rows[0].id]);
    assert.ok(current.after.results[0].diagnostics.some(x=>x.code==="C017"));
  }
});

test("pasted decimals keep their exact spelling and reject non-numeric fragments",()=>{
  const e=createEngine(bytes);
  const row=comparePasted(e,"number","13.180","13.18","13.1800000000000001");
  assert.deepEqual(row.results.map(r=>r.ok),[true,false]);
  assert.equal(row.results[1].differences[0].observed,"13.1800000000000001");
  for(const value of ["NaN","  ","13,000","13.18元","1,\\\"id\\\":2","01"])
    assert.throws(()=>comparePasted(e,"number","1","1",value));
});

test("pasted IDs, field checks and evidence stay separate from the bundled case",()=>{
  const e=createEngine(bytes),scenario=demoCases()[0];
  const original=runDemo(e,scenario).original;
  assert.deepEqual(comparePasted(e,"text"," 0123","123","0123 ").results.map(x=>x.ok),[false,true]);
  const entry=comparePasted(e,"json",'{"score":1.5}','{"score":1.5,"extra":42}','{"score":4}',"商品 1.5 分，服务 4 分。");
  assert.equal(entry.results[0].ok,true);
  assert.equal(entry.results[1].differences[0].hint.kind,"other_field");
  const mismatch=comparePasted(e,"json",'{"id":"X"}','{}','{"id":"X","id":"Y"}');
  assert.ok(mismatch.results.every(r=>!r.ok&&r.notes.length&&!r.differences.length));
  for(const invalid of ["{}", "null", ""]){
    assert.throws(()=>comparePasted(e,"json",invalid,"{}","{}"));
  }
  assert.throws(()=>comparePasted(e,"text","x","x","x","x".repeat(12001)));
  assert.throws(()=>comparePasted(e,"text","a","a","\ud800"));
  assert.deepEqual(runDemo(e,scenario).original,original);
});

test("trial invitation is a fixed, opt-in link with no sample or result in the URL",()=>{
  const html=demoHTML();
  assert.match(html,/<a class="feedback" href="https:\/\/github\.com\/yibo03884-collab\/promptkit\/issues\/new\?template=trial\.yml" target="_blank" rel="noopener noreferrer">/);
  const template=readFileSync(".github/ISSUE_TEMPLATE/trial.yml","utf8");
  for(const id of ["stage","outcome","quotation"])assert.ok(template.includes("id: "+id));
  assert.ok(!/<(?:script|img|link|iframe)\b[^>]*(?:src|href)=["']https?:\/\//i.test(readFileSync("web/demo.html","utf8")));
});

function rawCli(args,vars={}){
  const env={...process.env,PK_CONTRACT:undefined,PK_OUTPUT:undefined,PK_SUITE:undefined,...vars};
  return spawnSync(process.execPath,["dist/cli.js",...args],{encoding:"utf8",env});
}
test("direct CLI never discards user data that looks like a script path",()=>{
  const rule="version 1\nfield x number required";
  for(const text of ["oops.js","file.mjs","result.cjs","bad.wasm"]){
    const r=rawCli([rule,text]);
    assert.equal(r.status,1,r.stdout);
    assert.match(r.stdout,/C001/);
    assert.doesNotMatch(r.stdout,/good\.json/);
  }
  assert.equal(rawCli([rule]).status,2);
  assert.equal(rawCli([rule,"{}","{}"]).status,2);
  assert.equal(rawCli([], {PK_OUTPUT:"{}"}).status,2);
  assert.equal(rawCli([]).status,0);
  assert.equal(rawCli(["version 1\nfield title string required pattern ^file.js",'{"title":"no"}']).status,1);
});
test("invalid regular expressions are contract errors across all command modes",()=>{
  const rule="version 1\nfield x string optional pattern [";
  const r=rawCli([rule,"{}"]);
  assert.equal(r.status,2);
  assert.match(r.stdout,/C011/);
  assert.equal(rawCli([],{PK_CONTRACT:rule,PK_SUITE:'[{"id":"a","text":"{}"}]'}).status,2);
});
test("direct environment suites reject empty or ambiguous manifests before scoring",()=>{
  const PK_CONTRACT="version 1\nfield x number required";
  const row={id:"订单",text:'{"x":3}'};
  const suite=rows=>rawCli([],{PK_CONTRACT,PK_SUITE:rows});
  const good=JSON.stringify([row]);
  assert.equal(suite(good).status,0);
  assert.equal(suite(JSON.stringify([{...row,text:""}])).status,1);
  for(const invalid of ["[]",JSON.stringify([row,row]),JSON.stringify([{...row,id:" \t"}]),
    JSON.stringify([{...row,id:"A\nB"}]),'prefix '+good,good.replace('"text":','"text":"{}", "text":')]){
    const run=suite(invalid);
    assert.equal(run.status,2,run.stdout);
  }
});
test("submission suite order and documented order evaluate the same twenty fixtures",()=>{
  const contract="examples/contract/review.pcontract",dir="examples/regression";
  const current=cli(1,"--suite",dir,contract);
  assert.equal(current.passed,13);
  assert.deepEqual(cli(1,"--suite",contract,dir),current);
  assert.deepEqual(cli(1,"--suite",contract,dir,"--summary"),cli(1,"--suite",dir,contract,"--summary"));
});
test("Chinese pattern escapes match literal CJK endpoints through both shipped engines",()=>{
  const e=createEngine(bytes),rule="version 1\nfield x string required pattern ^[\\u4e00-\\u9fa5].*";
  assert.ok(e.compile(rule).ok);
  for(const x of ["中","一","龥","A","1","🙂"]){
    const text=JSON.stringify({x}),ok=/^[一-龥]/u.test(x);
    assert.equal(e.evaluate(text).ok,ok);
    assert.equal(rawCli([rule,text]).status,ok?0:1);
  }
});

test("the contract and reply diagnostics both locate the offending input",()=>{
  const e=createEngine(bytes),prefix="field n string required pattern ";
  const bad=e.compile("version 1\r\n"+prefix+"[").diagnostics[0];
  assert.deepEqual([bad.code,bad.line,bad.column],["C011",2,prefix.length+1]);
  assert.ok(e.compile("version 1\nfield n string required").ok);
  for(const [text,line] of [["",1],["{\n",2],["{\r\n",2],["\n\n",3]]){
    const d=e.evaluate(text).diagnostics[0];
    assert.deepEqual([d.code,d.line,d.column],["C001",line,1]);
  }
});

test("both manifest readers reject C1 control characters and preserve ordinary Unicode IDs",()=>{
  const PK_CONTRACT="version 1\nfield x number required";
  for(const id of ["订单①", "ab\u007fcd", "a\u0080b", "a\u0085b", "a\u009fb","a\u00a0b","\ufeff"]){
    const row={id,text:'{"x":1}'},line=JSON.stringify(row);
    const valid=id==="订单①"||id==="a\u00a0b";
    if(valid)assert.equal(parseJsonl(line).get(id),row.text);
    else assert.throws(()=>parseJsonl(line));
    assert.equal(rawCli([],{PK_CONTRACT,PK_SUITE:JSON.stringify([row])}).status,valid?0:2);
  }
});

test("default-ignorable marks at a wrapper boundary cannot hide a second answer",()=>{
  const e=createEngine(bytes);
  assert.equal(e.compile("version 1\nfield a number required").ok,true);
  const markers=/\p{Default_Ignorable_Code_Point}/u;
  let tested=0;
  for(let cp=0;cp<=0x10ffff;cp++){
    const mark=String.fromCodePoint(cp);
    if(!markers.test(mark))continue;
    const raw='{"a":"1"}\n'+mark+'2'+mark;
    const r=e.evaluate(raw);
    assert.equal(r.diagnostics[0].code,"C014","U+"+cp.toString(16));
    assert.equal(r.ok,false);
    assert.equal(r.repair.ok,false);
    assert.equal(r.repair.output,raw);
    tested++;
  }
  assert.ok(tested>4000);
  for(const mark of ["\u200e","\u00ad","\u2066","\u{e0100}"]){
    const text=JSON.stringify({a:1,caption:"x"+mark+"y"});
    assert.ok(e.evaluate(text).ok);
    assert.ok(!e.reference('{"caption":"xy"}',text).ok);
  }
});
