import {readFileSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {createEngine,compare} from "../web/engine.mjs";
import {parseJsonl} from "../web/samples.mjs";
import {buildHealth,healthHTML,holdoutExample} from "../web/health.mjs";

const path=name=>new URL("../"+name,import.meta.url);
const read=name=>readFileSync(path("examples/holdout/"+name),"utf8");
const load=name=>parseJsonl(read(name+".jsonl"));
const engine=createEngine(readFileSync(path("dist/promptkit.wasm")));
assert.ok(engine.compile(read("ratings.pcontract")).ok);
const a=load("a"),b=load("b"),refs=load("reference");
const c=compare(engine,a,b,false,refs);
const h=buildHealth(engine,c,b,refs,load("sources"),{details:true});
assert.deepEqual([h.total,h.before.passed,h.after.passed,h.hiddenRegressions],[200,178,185,3]);
assert.deepEqual(c.regressions,["H061","H082","H094"]);
assert.deepEqual(h.rows.slice(0,3).map(r=>r.fields[0].hint.kind),["unknown","other_field","other_field"]);
const html=healthHTML(h,holdoutExample(c));
const target=path("docs/health.html");
if(process.argv[2]==="--check"){
  assert.ok(readFileSync(target,"utf8")===html,"Run node tools/health-example.mjs to refresh the sample report");
}else writeFileSync(target,html);
console.log("Verified health report against all 200 pairs");
