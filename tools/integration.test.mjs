import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createEngine,compare} from "../web/engine.mjs";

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
