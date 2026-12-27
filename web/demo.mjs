import {compare} from "./engine.mjs";

// Only the fields exposed in the trial are edited. Original model records stay intact.
export function runDemo(engine,scenario,value){
  const {rule,rows}=scenario;
  if(!engine.compile(rule).ok)throw Error("Invalid demo contract");
  const samples=key=>new Map(rows.map(r=>[r.id,r[key]]));
  const refs=new Map(rows.map(r=>[r.id,JSON.stringify(r.expected)]));
  const a=samples("a"),b=samples("b");
  const original=compare(engine,a,b,false,refs);
  const formats=compare(engine,a,b);
  let current=original;
  if(value!==undefined){
    const row=rows.find(x=>x.id===original.regressions[0]);
    if(!row)throw Error("No regression to review");
    const raw=value.trim();
    const isNumber=typeof row.expected[row.field]==="number";
    if(!raw || raw.length>24 || (isNumber && !/^(0|[1-9]\d*)(\.\d+)?$/.test(raw))){
      return {error:isNumber?"请填写数字，例如 "+row.expected[row.field]:"请填写完整编号"};
    }
    // Keep decimal digits as typed. Conversion through Number can hide mistakes.
    const token=isNumber?raw:JSON.stringify(raw);
    const obj=demoObject(row.b);
    if(!Object.hasOwn(obj,row.field))throw Error("Missing editable field");
    const changed="{"+Object.entries(obj).map(([k,v])=>JSON.stringify(k)+":"+
      (k===row.field?token:JSON.stringify(v))).join(",")+"}";
    b.set(row.id,changed);
    current=compare(engine,a,b,false,refs);
  }
  return {original,current,formats,a,b};
}

export function demoObject(text){
  const fenced=text.match(/^\x60{3}json\s*\n([\s\S]*?)\n\x60{3}\s*$/i);
  return JSON.parse(fenced?fenced[1]:text);
}
