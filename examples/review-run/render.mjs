import {readFileSync} from "node:fs";
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
export function renderReview(wasm){
  const data={
    ...JSON.parse(read("inputs.json")),
    references:read("ratings.jsonl"),
    original:read("a.jsonl"), changed:read("b.jsonl"),
    rule:read("../contract/review.pcontract"),
    wasm,
    license:["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(f=>read("../../"+f)).join("\n\n")
  };
  const modules=["engine","samples"].map(name=>read("../../web/"+name+".mjs").replaceAll("export function ","function ")).join("\n");
  const trial=read("trial.mjs").replace(/^import .*\n/,"").replace("export function ","function ");
  const script="const runData="+JSON.stringify(data).replaceAll("<","\\u003c")+";\n"+modules+"\n"+trial;
  return read("report.in.html").replace("/* EMBED */",()=>script);
}
