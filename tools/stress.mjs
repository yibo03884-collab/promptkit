// Deterministic, independent checks. No model, downloads or fixtures required.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {performance} from "node:perf_hooks";
import {createEngine} from "../web/engine.mjs";
import {parseJsonl, samplesJsonl} from "../web/samples.mjs";

const engine = createEngine(readFileSync(new URL("../dist/promptkit.wasm",import.meta.url)));
const rule = [
  "version 1", "field kind string required enum sale,refund,void",
  "field paid bool required", "field /a~1b/~0code string optional minlen 1",
  "when all kind=refund paid=true require /a~1b/~0code",
  "when any kind=sale kind=void forbid /a~1b/~0code"
].join("\n");
assert.ok(engine.compile(rule).ok);
let seed = 20261228;
const pick = items => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return items[(seed >>> 9) % items.length];
};
const entries = new Map();
let passed=0;
for (let i=0; i<4096; i++) {
  const kind=pick(["sale","refund","void","refund","unknown"]);
  const paid=pick([true,false,true,"true"]);
  const val=pick([undefined,"","R",null,"𠀀",0,"\\","a\nb","✔"]);
  const item = {kind,paid,"a/b":{"~code":val},unrelated:pick(["€", "理由", "🙂", "null"])};
  const raw=JSON.stringify(item,null,i%3);
  const expected=typeof paid==="boolean" && (
    kind==="refund" ? (val===undefined ? !paid : typeof val==="string" && val.length>0)
      : (kind==="sale" || kind==="void") && val===undefined
  );
  assert.equal(engine.inspect(raw).ok,expected,raw);
  if(expected) passed++;
  entries.set("编号"+i,raw);
}
assert.deepEqual(parseJsonl(samplesJsonl(entries)), entries);
assert.ok(passed > 0 && passed < entries.size);
assert.ok(engine.compile("version 1\nfield n number required").ok);
for(let i=0;i<1000;i++){
  const value=(9007199254740990n+BigInt(i)).toString();
  const reply='{"n":'+value+'}';
  assert.ok(engine.reference('{"n":'+value+'0e-1}',reply).ok);
  assert.equal(engine.reference('{"n":'+value+'.000000000000001}',reply).ok,false);
}
const nested=n=>'{"n":1,"other":'+"[".repeat(n)+"0"+"]".repeat(n)+"}";
assert.ok(engine.inspect(nested(199)).ok);
assert.equal(engine.inspect(nested(200)).ok,false);
assert.equal(engine.inspect('{"n":1,"\\u006e":2}').ok,false);
assert.throws(()=>engine.inspect("\ud800"));
assert.ok(engine.inspect('{"n":1,"note":"'+"💡".repeat(60000)+'"}').ok);
assert.equal(engine.shortest('{"n":"'+ "x".repeat(5000)+'"}',true,4096).complete,false);
assert.throws(()=>engine.shortest('{"n":"'+ "x".repeat(16384)+'"}',true,1));
for(let i=0;i<100;i++){
  assert.equal(engine.compile("version 1\nfield id string required pattern [").ok,false);
  assert.ok(engine.compile("version 1\nfield n number required").ok);
  assert.ok(engine.inspect('{"n":1}').ok);
}
console.log(JSON.stringify({seed:20261228,conditions:entries.size,passed,decimalPairs:2000,recovery:100}));
if(process.argv.includes("--timing")){
  assert.ok(engine.compile(rule).ok);
  const durations=[];
  for(let i=0;i<12;i++){
    const start=performance.now();
    let ok=0;
    for(const raw of entries.values()) if(engine.inspect(raw).ok) ok++;
    const ms=performance.now()-start;
    assert.equal(ok,passed);
    if(i>=3)durations.push(ms);
  }
  durations.sort((a,b)=>a-b);
  console.log({node:process.version,platform:process.platform,records:entries.size,
    warmups:3,rounds:durations.length,medianMs:durations[4],maxMs:durations.at(-1)});
}
