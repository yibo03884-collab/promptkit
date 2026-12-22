// Usage: node tools/benchmark.mjs <func-calling-singleturn.json>
// Accept a complete dataset or a prefix ending in an incomplete record.
// No model or tool is invoked. Never write sample text into the public report.
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {createEngine} from "../web/engine.mjs";
const require=createRequire(import.meta.url);
const Ajv=require("ajv");
const engine=createEngine(readFileSync(new URL("../dist/promptkit.wasm",import.meta.url)));
const schema={type:"object",required:["name","arguments"],properties:{
  name:{type:"string",minLength:1},arguments:{type:"object"}}};
const contract="version 1\nfield name string required minlen 1\nfield arguments object required";
assert.ok(engine.compile(contract).ok);
const validate=new Ajv().compile(schema);
const check=text=>{try{return validate(JSON.parse(text))}catch{return false}};
function* records(source){
  let quoted=false,escape=false,depth=0,start=0;
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(escape){escape=false;continue}
    if(quoted&&c==="\\"){escape=true;continue}
    if(c==='"')quoted=!quoted;
    else if(!quoted&&c==="{"){if(!depth)start=i;depth++}
    else if(!quoted&&c==="}"&&--depth===0)yield JSON.parse(source.slice(start,i+1));
  }
}
const external=[];
for(const row of records(readFileSync(process.argv[2],"utf8"))){
  const turn=row.conversations.find(t=>t.from==="gpt");
  const match=turn?.value.match(/<tool_call>([\s\S]*?)<\/tool_call>/);
  if(match)external.push(match[1].trim());
  if(external.length===500)break;
}
assert.equal(external.length,500);
function score(list,expected) {
  const counts={count:list.length,ajvPass:0,promptkitPass:0,different:0,edited:0};
  for(const text of list){
    const a=check(text),b=engine.evaluate(text);
    counts.ajvPass+=+a;counts.promptkitPass+=+b.ok;counts.different+=+(a!==b.ok);
    counts.edited+=+(b.repair.output!==text);
    if(expected!==undefined){assert.equal(a,expected);assert.equal(b.ok,expected)}
  }
  return counts;
}
const baseline=score(external);
const good=external.filter(check).slice(0,100).map(text=>JSON.parse(text));
assert.equal(good.length,100);
const mutated=good.flatMap(o=>[
  JSON.stringify({arguments:o.arguments}),
  JSON.stringify({...o,name:""}),
  JSON.stringify({...o,arguments:[]}),
  JSON.stringify({...o,arguments:null}),
  JSON.stringify(o).slice(0,-1),
]);
const negative=score(mutated,false);
const wrapped=good.map(o=>"\x60\x60\x60json\n"+JSON.stringify(o)+"\n\x60\x60\x60");
const fenced=score(wrapped);
let exactRestorations=0;
for(const [i,text] of wrapped.entries()) {
  const r=engine.evaluate(text);
  if(r.repair.output===JSON.stringify(good[i])&&check(r.repair.output)&&r.diagnostics.some(d=>d.code==="C002"))exactRestorations++;
}
assert.equal(exactRestorations,100);
console.log(JSON.stringify({ajv:require("ajv/package.json").version,baseline,negative,fenced,exactRestorations},null,2));
