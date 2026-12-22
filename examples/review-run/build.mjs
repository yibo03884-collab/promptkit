// Rebuild an offline report from already saved outputs. No inference or downloads.
import {readFileSync,writeFileSync} from "node:fs";
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
const data={
  ...JSON.parse(read("inputs.json")),
  references:read("ratings.jsonl"),
  original:read("a.jsonl"), changed:read("b.jsonl"),
  rule:read("../contract/review.pcontract"),
  wasm:readFileSync(new URL("../../dist/promptkit.wasm",import.meta.url)).toString("base64"),
  license:["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(f=>read("../../"+f)).join("\n\n")
};
const modules=["engine","samples"].map(name=>read("../../web/"+name+".mjs").replaceAll("export function ","function ")).join("\n");
const script="const runData="+JSON.stringify(data).replaceAll("<","\\u003c")+";\n"+modules;
const html=read("report.in.html").replace("/* EMBED */",()=>script);
const path=new URL("../../docs/review-run.html",import.meta.url);
if(process.argv.includes("--check")){
  if(readFileSync(path,"utf8")!==html)throw Error("Rebuild with node examples/review-run/build.mjs");
}else writeFileSync(path,html);
