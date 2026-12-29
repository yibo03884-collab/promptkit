// A batch is validated in full before the new directory is created. Only
// fixed output names are used. A record ID is data, never a filesystem path.
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {suite} from "../web/engine.mjs";
import {samplesJsonl,parseJsonl} from "../web/samples.mjs";

export function cleanBatch(engine,input,references,folder){
  const original=suite(engine,input,references);
  const revised=new Map(input),changed=[];
  for(const {id,repair} of original.results){
    if(repair.ok && repair.applied.length && repair.output!==input.get(id)){
      const verified=engine.evaluate(repair.output,references?.get(id));
      if(verified.ok){
        revised.set(id,repair.output);
        changed.push(id);
      }
    }
  }
  const lines=samplesJsonl(revised);
  const copy=parseJsonl(lines);
  const after=suite(engine,copy,references);
  const accepted=new Map(),pending=new Map(),groups=new Map(),locations=[];
  for(const row of after.results){
    if(row.ok){
      accepted.set(row.id,copy.get(row.id));
      continue;
    }
    pending.set(row.id,copy.get(row.id));
    // Keep all field positions for review, but count a sample just once per code.
    // Do not copy reply contents, reference values or diagnostic messages here.
    const errors=row.diagnostics.filter(d=>d.severity==="error")
      .map(({code,line,column})=>({code,line,column}));
    locations.push({id:row.id,errors});
    const codes=new Set(errors.map(d=>d.code));
    for(const code of codes){
      if(!groups.has(code))groups.set(code,[]);
      groups.get(code).push(row.id);
    }
  }
  const counts=Object.fromEntries([...groups].map(([code,ids])=>[code,ids.length]));
  const report={mode:"clean",ok:!pending.size,total:input.size,before:original.passed,
    after:after.passed,changed:changed.length,pending:pending.size,counts};
  const details={...report,changedIds:changed,groups:Object.fromEntries(groups),locations};
  mkdirSync(folder,{mode:0o700});
  for(const [name,body] of [["cleaned.jsonl",lines],["accepted.jsonl",samplesJsonl(accepted)],
    ["review.jsonl",samplesJsonl(pending)],
    ["groups.json",JSON.stringify(details,null,2)+"\n"]]){
    writeFileSync(join(folder,name),body,{flag:"wx",mode:0o600});
  }
  return report;
}
