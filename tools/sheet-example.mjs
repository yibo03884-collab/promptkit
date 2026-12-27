import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {parseJsonl} from "../web/samples.mjs";

const file=name=>new URL("../examples/holdout/"+name,import.meta.url);
const ids=Array.from({length:200},(_,i)=>"H"+String(i+1).padStart(3,"0"));

// Only the two-field objects in this recorded experiment are supported.
// Capture the score token verbatim (including 1.0). Reject unexpected shapes.
function scores(name){
  const rows=parseJsonl(readFileSync(file(name),"utf8"));
  assert.equal(rows.size,ids.length,name);
  return ids.map(id=>{
    const text=rows.get(id);
    assert.ok(text!==undefined,name+" missing "+id);
    const fenced=/^```json\r?\n([\s\S]+)\r?\n```$/.exec(text);
    const match=/^\{\s*"id"\s*:\s*"P[0-9]{4}"\s*,\s*"score"\s*:\s*((?:0|[1-9]\d*)(?:\.\d+)?)\s*\}$/.exec(fenced?.[1]??text);
    assert.ok(match,name+" unexpected rating at "+id);
    return match[1];
  });
}

// The ID identifies the input. Only the score is compared in this sheet.
export function scoreSheet(){
  const [reference,a,b]=["reference.jsonl","a.jsonl","b.jsonl"].map(scores);
  const rows=ids.map((id,i)=>[id,reference[i],a[i],b[i]].join(","));
  return ["编号,正确值,旧版,新版",...rows].join("\n")+"\n";
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const mode=process.argv[2]??"--check";
  if(process.argv.length>3||!["--check","--write"].includes(mode))
    throw Error("Use node tools/sheet-example.mjs [--check | --write]");
  const sheet=scoreSheet(),target=file("scores.csv");
  if(mode==="--write")writeFileSync(target,sheet);
  assert.ok(readFileSync(target).equals(Buffer.from(sheet)),
    "Regenerate scores.csv with node tools/sheet-example.mjs --write");
  console.log("Verified "+ids.length+" score pairs in scores.csv");
}
