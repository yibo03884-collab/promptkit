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

// Keep the scratch comparison independent of the selected case. The checker
// compares decimal tokens itself, including digits beyond Number precision.
export function comparePasted(engine,kind,expected,a,b,source=""){
  if(!["number","text","json"].includes(kind))throw Error("请选择核对方式。");
  const labels=["正确值","旧版回复","新版回复","原始材料"];
  const [ref,oldText,newText,material]=[expected,a,b,source].map((input,i)=>{
    if(typeof input!=="string" || /[\uD800-\uDFFF]/u.test(input))throw Error(labels[i]+"有不完整字符。");
    if(input.length>12000)throw Error(labels[i]+"太长。单条试用请控制在 12,000 个字符以内。");
    // Match MoonBit's Unicode White_Space set. A pasted U+FEFF is data.
    const value=input.replace(/^\p{White_Space}+|\p{White_Space}+$/gu,"");
    if(i===3)return value;
    if(!value)throw Error("请填写"+labels[i]+"。");
    if(kind==="json")return input;
    if(kind==="text")return JSON.stringify({值:value});
    if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(value))
      throw Error(labels[i]+"请只填数字，去掉单位和货币符号。编号请用文字模式。");
    return '{"值":'+value+'}';
  });
  const results=[oldText,newText].map(text=>{
    const {ok,diagnostics}=engine.reference(ref,text);
    const differences=diagnostics.some(d=>d.code==="C017")?engine.diagnose(ref,text,material):[];
    const notes=diagnostics.filter(d=>!differences.length||d.code!=="C017").map(d=>d.message);
    return {ok,differences,notes};
  });
  const [old,next]=results;
  const verdict=old.ok?next.ok?"两版都符合参考值。":"旧版答对了，新版出错。":
    next.ok?"新版改对了这一条。":"两版都没通过，请复核原文。";
  return {verdict,results};
}
