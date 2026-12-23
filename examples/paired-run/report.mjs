// Replay saved responses through the distributed MoonBit engine. No model required.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {createEngine,compare} from "../../web/engine.mjs";
import {parseJsonl,samplesJsonl} from "../../web/samples.mjs";
import {cases,tasks,system,prompt,rule} from "./cases.mjs";

const mode=process.argv[2];
if(!["--check","--write"].includes(mode))throw Error("Use --check or --write");
const path=name=>new URL(name,import.meta.url);
const read=name=>readFileSync(path(name),"utf8").replaceAll("\r\n","\n");
const files=new Map(),records=[],prompts={},sha256={},texts=new Set();
const engine=createEngine(readFileSync(path("../../dist/promptkit.wasm")));
const keys=["a","b"],sizes=["small","large"];
const count=(arr,cond)=>arr.filter(cond).length;
const stops={eogToken:0,maxTokens:0};
// Exploratory second pass. Strip one complete JSON fence only, never edit fields.
function unwrap(text){
  return text.match(/^\x60{3}json[ \t]*\r?\n([^\x60]*)\r?\n\x60{3}\s*$/i)?.[1]??text;
}
function load(file,ids){
  const source=read("data/"+file), data=parseJsonl(source);
  assert.deepEqual([...data.keys()],ids,file);
  sha256[file]=createHash("sha256").update(source).digest("hex");
  for(const line of source.trimEnd().split("\n")){
    const {stop}=JSON.parse(line);
    assert.ok(Object.hasOwn(stops,stop),file);
    stops[stop]++;
  }
  for(const text of data.values())texts.add(text);
  return data;
}
function score(pair,refs,rows,view){
  const format=compare(engine,...pair);
  const checked=compare(engine,...pair,false,refs);
  for(const [side,key] of [["before","a"],["after","b"]]){
    checked[side].results.forEach((result,i)=>{
      const base=format[side].results[i];
      assert.equal(result.id,rows[i].id);
      assert.ok(!result.error && !base.error);
      rows[i][key][view]=result.ok?"pass":base.ok?"wrong":"invalid";
    });
  }
}
for(const [name,t] of Object.entries(tasks)){
  const inputs=cases(name),ids=inputs.map(x=>x.id);
  assert.equal(new Set(inputs.map(x=>x.input)).size,100);
  assert.equal(inputs.length,100);
  const refs=new Map(inputs.map(x=>[x.id,JSON.stringify(x.expected)]));
  assert.ok(engine.compile(rule(t)).ok);
  for(const text of refs.values())assert.ok(engine.evaluate(text,text).ok);
  files.set("data/"+name+".pcontract",rule(t));
  files.set("data/"+name+"-reference.jsonl",samplesJsonl(refs));
  prompts[name]={label:t.label,system,a:prompt(t,"a"),b:prompt(t,"b")};
  for(const size of sizes){
    const pair=keys.map(key=>load([name,size,key].join("-")+".jsonl",ids));
    const rows=inputs.map(x=>({...x,name,size,a:{text:pair[0].get(x.id)},b:{text:pair[1].get(x.id)}}));
    score(pair,refs,rows,"raw");
    score(pair.map(set=>new Map([...set].map(([id,text])=>[id,unwrap(text)]))),refs,rows,"unwrapped");
    records.push(...rows);
  }
}
function summarize(rows,view){
  const tally=key=>Object.fromEntries(["pass","wrong","invalid"].map(status=>[status,count(rows,r=>r[key][view]===status)]));
  const a=tally("a"),b=tally("b");
  const both=count(rows,r=>r.a[view]==="pass"&&r.b[view]==="pass");
  return {pairs:rows.length,a,b,improvements:b.pass-both,regressions:a.pass-both,both,
    neither:rows.length-a.pass-b.pass+both,missed:a.wrong+b.wrong,
    pairsWithMiss:count(rows,r=>r.a[view]==="wrong"||r.b[view]==="wrong"),
    silentRegressions:count(rows,r=>r.a[view]==="pass"&&r.b[view]==="wrong")};
}
function breakdown(view){
  const result={all:summarize(records,view)};
  for(const size of sizes){
    const subset=records.filter(r=>r.size===size);
    result[size]=summarize(subset,view);
    for(const name of Object.keys(tasks))result[name+"-"+size]=summarize(subset.filter(r=>r.name===name),view);
  }
  return result;
}
const info={inputs:new Set(records.map(r=>r.input)).size,replies:records.length*2,distinctTexts:texts.size,stops,
  fences:records.reduce((sum,r)=>sum+count(keys,k=>unwrap(r[k].text)!==r[k].text),0)};
assert.equal(info.inputs,300);
assert.equal(info.replies,1200);
const results={...info,raw:breakdown("raw"),unwrapped:breakdown("unwrapped"),sha256};
files.set("results.json",JSON.stringify(results,null,2)+"\n");
const data=JSON.stringify({info,prompts,records}).replaceAll("<","\\u003c");
const template=read("report.in.html");
assert.equal(template.split("/*DATA*/").length,2);
files.set("../../docs/paired-run.html",template.replace("/*DATA*/",()=>data));
for(const [name,value] of files){
  if(mode==="--write")writeFileSync(path(name),value);
  else if(read(name)!==value)throw Error("Out of date: "+name);
}
console.log(JSON.stringify({...info,raw:results.raw.all,unwrapped:results.unwrapped.all}));
