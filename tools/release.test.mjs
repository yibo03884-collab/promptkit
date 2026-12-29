import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawn,spawnSync} from "node:child_process";
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from "node:fs";
import {createEngine} from "../web/engine.mjs";
import {parseJsonl,samplesJsonl} from "../web/samples.mjs";

const read=p=>readFileSync(p,"utf8");
const root="examples/policy/",rule=root+"refund.pcontract",batch=root+"batch.jsonl";
const engine=()=>createEngine(readFileSync("dist/promptkit.wasm"));
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),"pk-policy-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function cli(status,...args){
  const p=spawnSync(process.execPath,["tools/promptkit.mjs","--json",...args],{encoding:"utf8"});
  assert.equal(p.status,status,p.stderr+p.stdout.slice(0,300));
  return JSON.parse(p.stdout);
}

test("conditional refund policy works on both engines and in the original suite order",()=>{
  const e=engine();
  const source=read(rule);
  assert.ok(e.compile(source).ok);
  const input=parseJsonl(read(batch));
  const report=cli(1,"--suite",rule,batch);
  assert.equal(report.passed,1);
  for(const row of report.results){
    const raw=input.get(row.id);
    const r=spawnSync(process.execPath,["dist/cli.js"],{encoding:"utf8",
      env:{...process.env,PK_CONTRACT:source,PK_OUTPUT:raw,PK_SUITE:undefined}});
    assert.equal(r.status,row.ok?0:1,r.stdout);
    assert.deepEqual(e.inspect(raw).diagnostics,row.diagnostics);
    for(const d of row.diagnostics)assert.ok(r.stdout.includes(d.code),row.id);
  }
});

test("clean saves only verified changes and groups unresolved originals once",t=>{
  const dir=temp(t),dest=join(dir,"新副本");
  const original=read(batch);
  const report=cli(1,"--clean",batch,rule,dest);
  assert.deepEqual(report,{mode:"clean",ok:false,total:5,before:1,after:2,changed:1,pending:3,counts:{C018:1,C019:1,C014:1}});
  const revised=join(dest,"cleaned.jsonl"),replay=cli(1,"--suite",revised,rule);
  assert.equal(replay.passed,2);
  const manual=parseJsonl(read(join(dest,"review.jsonl")));
  assert.deepEqual([...parseJsonl(read(join(dest,"accepted.jsonl"))).keys()],["A01","A04"]);
  assert.deepEqual([...manual.keys()],["A02","A03","A05"]);
  for(const [id,text] of manual)assert.equal(text,parseJsonl(original).get(id));
  const groups=JSON.parse(read(join(dest,"groups.json")));
  assert.deepEqual(groups.changedIds,["A01"]);
  assert.deepEqual(groups.groups,{C018:["A02"],C019:["A03"],C014:["A05"]});
  assert.equal(read(batch),original);
  const saved=read(revised);
  cli(2,"--clean",batch,rule,dest);
  assert.equal(read(revised),saved);
});

test("clean honors references, invalid input leaves no output, directory inputs work",t=>{
  const dir=temp(t),path=name=>join(dir,name);
  const source=path("batch.jsonl"),refs=path("ref.jsonl");
  writeFileSync(source,samplesJsonl(new Map([["../x",'{"x":"4"}']])));
  const policy=root+"narrow.pcontract";
  for(const [id,expected,status] of [["other",4,2],["../x",3,1],["../x",4,0]]){
    writeFileSync(refs,samplesJsonl(new Map([[id,JSON.stringify({x:expected})]])));
    const dest=path(String(status));
    cli(status,"--clean",source,policy,dest,"--reference",refs);
    if(status===2){assert.ok(!existsSync(dest));continue}
    const revised=parseJsonl(read(join(dest,"cleaned.jsonl")));
    assert.equal(read(join(dest,"accepted.jsonl")).length===0,status===1);
    assert.equal(revised.get("../x"),status?'{"x":"4"}':'{"x":4}');
    assert.equal(read(join(dest,"review.jsonl")).length===0,status===0);
    assert.ok(!existsSync(path("x")));
  }
  const historical=cli(1,"--clean","examples/regression","examples/contract/review.pcontract",path("history"));
  assert.deepEqual([historical.total,historical.before,historical.after,historical.pending],[20,13,14,6]);
  writeFileSync(source,"not json");
  cli(2,"--clean",source,policy,path("bad"));
  assert.ok(!existsSync(path("bad")));
});

test("clean deduplicates rows with multiple errors and unwraps only clean replies",t=>{
  const dir=temp(t),src=join(dir,"in.jsonl");
  const good=parseJsonl(read(batch)).get("A04");
  writeFileSync(src,samplesJsonl(new Map([["one","{}"],["two","```json\n"+good+"\n```"]])));
  const out=join(dir,"out"),r=cli(1,"--clean",src,rule,out);
  assert.equal(r.counts.C003,1);
  assert.equal(parseJsonl(read(join(out,"review.jsonl"))).size,1);
  assert.equal(parseJsonl(read(join(out,"cleaned.jsonl"))).get("two"),good);
});

test("shortest distinguishes exhaustive and limited results including references",t=>{
  const dir=temp(t),args=["--shortest",root+"narrow.pcontract",root+"narrow.reply.json"];
  const r=cli(0,...args,"--strings");
  assert.equal(r.text,'{"x":""}');
  assert.equal(r.complete,true);
  assert.equal(r.checked,36);
  assert.equal(cli(0,...args).text,'{"x":"abc"}');
  assert.equal(cli(1,...args,"--limit","1").complete,false);
  cli(2,...args,"--limit","0");
  const ref=join(dir,"ref.json");
  writeFileSync(ref,'{"x":3}');
  assert.equal(cli(0,...args,"--strings","--reference",ref).preserveC017Values,true);
  assert.equal(cli(0,...args,"--strings","--reference",ref).text,'{"x":"abc"}');
  writeFileSync(ref,"bad");
  cli(2,...args,"--reference",ref);
});

test("independent exhaustive oracle on short string and object projections",()=>{
  const e=engine();
  assert.ok(e.compile("version 1\nfield x string required banned a").ok);
  for(const x of ["a","ab","🙂a","aaa","b🙂ab","z a","a\\x","a\nx"]){
    const chars=Array.from(x);
    const candidates=new Set();
    for(let mask=0;mask<2**chars.length;mask++){
      const token=chars.filter((_,i)=>mask&(1<<i)).join("");
      for(const obj of [{x:token},{x:token,z:0},{z:0},{}])candidates.add(JSON.stringify(obj));
    }
    const original=JSON.stringify({x,z:0});
    const r=e.shortest(original,true);
    assert.ok(r.complete);
    assert.equal(r.checked,candidates.size);
    const sizes=[...candidates].filter(s=>JSON.parse(s).x?.includes("a")).map(s=>Array.from(s).length);
    assert.equal(Array.from(r.text).length,Math.min(...sizes));
    assert.equal(e.inspect(r.text).diagnostics[0].code,"C008");
  }
});

const frame=msg=>{
  const body=JSON.stringify({jsonrpc:"2.0",...msg});
  return "Content-Length: "+Buffer.byteLength(body)+"\r\n\r\n"+body;
};
function exchange(messages){
  const input=messages.map(frame).join("");
  const p=spawnSync(process.execPath,["tools/promptkit-lsp.mjs","--stdio"],{input,timeout:6000});
  assert.equal(p.status,0,p.stderr.toString());
  const replies=[];
  let b=p.stdout;
  while(b.length){
    const header=b.indexOf("\r\n\r\n");
    assert.ok(header>0);
    const size=Number(b.subarray(0,header).toString().split(":")[1]);
    replies.push(JSON.parse(b.subarray(header+4,header+4+size)));
    b=b.subarray(header+4+size);
  }
  return replies;
}
const init={id:1,method:"initialize",params:{capabilities:{}}};
const stop=[{id:9,method:"shutdown"},{method:"exit"}];
const open=(uri,text)=>({method:"textDocument/didOpen",params:{textDocument:{uri,version:1,text}}});
const change=(uri,version,text)=>({method:"textDocument/didChange",params:{textDocument:{uri,version},contentChanges:[{text}]}});
const close=uri=>({method:"textDocument/didClose",params:{textDocument:{uri}}});
test("LSP rechecks unsaved sibling files, rejects stale versions and clears closed diagnostics",()=>{
  const r="file:///tmp/退货.pcontract",s="file:///tmp/退货.reply.json";
  const messages=exchange([init,open(s,read(root+"refund.reply.json")),open(r,read(rule)),
    change(s,2,parseJsonl(read(batch)).get("A04")),change(s,1,"broken"),
    change(s,3,'{}'),change(r,2,"version 1\nfield x string required pattern ["),
    {method:"textDocument/completion",id:4,params:{textDocument:{uri:r}}},
    close(r),close(s),...stop]);
  assert.equal(messages[0].result.capabilities.textDocumentSync.change,1);
  assert.equal(messages.at(-1).result,null);
  assert.ok(messages.find(m=>m.id===4).result.some(row=>row.label==="when"));
  const notices=messages.filter(m=>m.params?.uri===s).map(m=>m.params);
  assert.deepEqual(notices.map(m=>m.diagnostics[0]?.code),[undefined,"C018",undefined,"C003",undefined,undefined,undefined]);
  assert.equal(notices[2].version,2);
  assert.ok(messages.some(m=>m.params?.uri===r&&m.params.diagnostics[0]?.code==="C011"));
});

test("LSP converts MoonBit scalar positions to UTF-16, including BOM and CRLF",()=>{
  const r="file:///p.pcontract",s="file:///p.reply.json";
  const prefix='{"🙂":"𠀀","x":';
  const msgs=exchange([init,open(r,"version 1\r\nfield x number required"),open(s,"\ufeff"+prefix+'"x"}'),change(s,2,"{\r\n"),...stop]);
  const issues=msgs.filter(m=>m.params?.uri===s).map(m=>m.params.diagnostics[0]);
  assert.deepEqual(issues[0].range.start,{line:0,character:prefix.length+1});
  assert.deepEqual(issues[1].range.start,{line:1,character:0});
});

test("LSP exits after shutdown while the client still holds stdin open",async t=>{
  const child=spawn(process.execPath,["tools/promptkit-lsp.mjs","--stdio"],{timeout:6000});
  t.after(()=>{if(child.exitCode===null)child.kill()});
  let body="",sent=false;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data",chunk=>{
    body+=chunk;
    if(!sent&&body.includes('"id":9')&&body.includes('"result":null')){
      sent=true;
      child.stdin.write(frame(stop[1]));
    }
  });
  const ended=new Promise((resolve,reject)=>{
    child.once("error",reject);
    child.once("close",resolve);
  });
  child.stdin.write(frame(init)+frame(stop[0]));
  assert.equal(await ended,0);
  assert.ok(sent);
});

test("LSP locates many errors after a non-BMP scalar on a single line",()=>{
  const r="file:///long.pcontract",s="file:///long.reply.json";
  const names=Array.from({length:350},(_,i)=>"field"+i);
  const src="version 1\n"+names.map(k=>"field "+k+" number required").join("\n");
  const reply=JSON.stringify({note:"💡",...Object.fromEntries(names.map(k=>[k,"错"]))});
  const notices=exchange([init,open(r,src),open(s,reply),...stop]);
  const issues=notices.find(m=>m.params?.uri===s).params.diagnostics;
  assert.equal(issues.length,names.length);
  for(const [i,k] of names.entries()){
    const start=reply.indexOf('"错"',reply.indexOf('"'+k+'"'));
    assert.equal(issues[i].range.start.character,start);
  }
});

test("reject-wrappers makes C002 actionable without changing the default or counting R1 twice",t=>{
  const dir=temp(t),path=join(dir,"wrapped.txt");
  writeFileSync(path,'```json\n{"x":1}\n```');
  const cmd=[root+"narrow.pcontract",path];
  const normal=cli(0,...cmd);
  const gated=cli(1,"--reject-wrappers",...cmd);
  assert.equal(gated.diagnostics[0].severity,"error");
  assert.equal(gated.diagnostics[0].code,"C002");
  assert.equal(gated.failed,normal.failed);
  assert.equal(gated.repair.ok,true);
  assert.equal(normal.diagnostics[0].severity,"warning");
  for(const arg of ["--demo","--clean","--shortest","--sheet","--reconcile"])
    cli(2,"--reject-wrappers",arg);
});

test("strict cleanup rechecks both receipt batches, preserves conflicts and still flags R067",t=>{
  const dir=temp(t),prefix="examples/receipts/";
  const contract=prefix+"receipts.pcontract",ref=prefix+"reference.jsonl";
  const policy=["--reject-wrappers","--reference",ref];
  const expected=parseJsonl(read(ref)),copies=[];
  for(const [name,before,after,changed,pending] of [["a",135,142,7,58],["b",82,156,74,44]]){
    const src=prefix+name+".jsonl",out=join(dir,name),snapshot=read(src);
    const report=cli(1,"--clean",src,contract,out,...policy);
    assert.deepEqual([report.before,report.after,report.changed,report.pending],[before,after,changed,pending]);
    const path=join(out,"cleaned.jsonl"),copy=parseJsonl(read(path));
    const manual=parseJsonl(read(join(out,"review.jsonl")));
    const accepted=parseJsonl(read(join(out,"accepted.jsonl")));
    assert.equal(accepted.size,after);
    const log=JSON.parse(read(join(out,"groups.json")));
    assert.equal(read(src),snapshot);
    assert.deepEqual([...manual.keys()],log.locations.map(row=>row.id));
    assert.deepEqual(log.groups.C017,[...manual.keys()]);
    assert.equal(manual.size,pending);
    const edits=[];
    for(const [id,text] of parseJsonl(snapshot)){
      const value=copy.get(id);
      if(value!==text)edits.push(id);
      if(manual.has(id)){
        assert.ok(!accepted.has(id));
        assert.equal(manual.get(id),text);
        assert.equal(value,text);
      }else{
        assert.equal(accepted.get(id),value);
        // A plain JSON consumer must be able to ingest every released record.
        assert.deepEqual(JSON.parse(accepted.get(id)),JSON.parse(expected.get(id)));
      }
    }
    assert.deepEqual(edits,log.changedIds);
    assert.equal(edits.length,changed);
    const again=join(dir,name+"-again");
    assert.equal(cli(1,"--clean",path,contract,again,...policy).changed,0);
    assert.equal(read(join(again,"cleaned.jsonl")),read(path));
    assert.equal(cli(1,"--summary","--suite",path,contract,...policy).passed,after);
    if(name==="b"){
      assert.deepEqual(report.counts,{C002:19,C017:44});
      assert.deepEqual(log.locations.find(row=>row.id==="R067").errors,[
        {code:"C002",line:2,column:1},{code:"C017",line:4,column:10}
      ]);
    }
    copies.push(path);
  }
  assert.deepEqual(cli(1,"--compare",...copies,contract,...policy).regressions,["R067"]);
});

test("strict cleanup accepts a verified unwrapping and fails closed on missing references",t=>{
  const dir=temp(t),src=join(dir,"raw.jsonl"),ref=join(dir,"refs.jsonl"),dest=join(dir,"copy");
  const command=["--reject-wrappers","--clean",src,root+"narrow.pcontract",dest,"--reference",ref];
  writeFileSync(src,samplesJsonl(new Map([["z","```json\n{\"x\":1}\n```"]])));
  writeFileSync(ref,samplesJsonl(new Map([["y",'{"x":1}']])));
  cli(2,...command);
  assert.ok(!existsSync(dest));
  writeFileSync(ref,samplesJsonl(new Map([["z",'{"x":1}']])));
  const r=cli(0,...command);
  assert.deepEqual([r.before,r.after,r.changed,r.pending],[0,1,1,0]);
  assert.deepEqual(JSON.parse(read(join(dest,"groups.json"))).locations,[]);
  cli(2,...command);
});

test("frozen receipts reproduce both policy decisions in CLI and WASM",async()=>{
  const {replay}=await import("../examples/receipts/replay.mjs");
  const data=replay();
  const prefix="examples/receipts/";
  assert.deepEqual(data,JSON.parse(read(prefix+"results.json")));
  for(const strict of [false,true]){
    const r=cli(1,...(strict?["--reject-wrappers"]:[]),"--compare",
      prefix+"a.jsonl",prefix+"b.jsonl",prefix+"receipts.pcontract","--reference",prefix+"reference.jsonl");
    const view=strict?data.strict:data.default;
    assert.deepEqual(r.regressions,view.regressions);
    assert.equal(r.before.passed,view.all.before);
    assert.equal(r.after.passed,view.all.after);
    assert.equal(r.improvements.length,view.all.fixed);
    assert.equal(r.unchangedFailures.length,view.all.failed);
    assert.equal(r.after.results.filter(x=>x.formatOk).length,view.all.formatB);
  }
});

test("R067: a format pass, a regression and a reviewed copy have different release decisions",t=>{
  const dir=temp(t), prefix="examples/receipts/";
  const candidate=join(dir,"candidate.jsonl"), reference=join(dir,"reference.jsonl");
  const cmd=["--compare",prefix+"a.jsonl",candidate,prefix+"receipts.pcontract"];
  const refs=parseJsonl(read(prefix+"reference.jsonl"));
  // Processing order may change between runs. Pair only by sample ID.
  const replies=new Map([...parseJsonl(read(prefix+"b.jsonl"))].reverse());
  writeFileSync(candidate,samplesJsonl(replies));
  writeFileSync(reference,samplesJsonl(refs));
  const checked=[...cmd,"--reference",reference];
  const shape=cli(0,"--summary",...cmd);
  assert.deepEqual([shape.before.passed,shape.after.passed,shape.regressions],[200,200,0]);
  const original=cli(1,...checked);
  assert.deepEqual(original.regressions,["R067"]);
  const row=original.after.results.find(r=>r.id==="R067");
  assert.equal(row.formatOk,true);
  assert.equal(row.referenceOk,false);
  assert.equal(row.repair.ok,false);
  assert.equal(row.repair.output,replies.get("R067"));
  const error=row.diagnostics.find(d=>d.code==="C017");
  assert.deepEqual([error.line,error.column],[4,10]);

  // Simulate one human edit, leaving the Markdown wrapper and all other rows intact.
  replies.set("R067",replies.get("R067").replace('"qty": 80','"qty": 84'));
  writeFileSync(candidate,samplesJsonl(replies));
  const reviewed=cli(0,"--summary",...checked);
  assert.deepEqual([reviewed.before.passed,reviewed.after.passed,reviewed.regressions,
    reviewed.improvements,reviewed.persistent],[142,157,0,15,43]);
  // No new failures does not mean every order is ready to import.
  const batch=cli(1,"--summary","--suite",candidate,prefix+"receipts.pcontract","--reference",reference);
  assert.deepEqual([batch.total,batch.passed],[200,157]);
  const direct=cli(1,"--reject-wrappers",...checked);
  assert.ok(direct.regressions.includes("R067"));
  const wrapped=direct.after.results.find(r=>r.id==="R067");
  assert.equal(wrapped.referenceOk,true);
  assert.deepEqual(wrapped.diagnostics.filter(d=>d.severity==="error").map(d=>d.code),["C002"]);

  refs.delete("R067");
  writeFileSync(reference,samplesJsonl(refs));
  assert.equal(cli(2,"--summary",...checked).mode,"error");
});
