import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {confirmPlan, inputs, digest, read} from "./study.mjs";
import {createEngine} from "../../web/engine.mjs";
import {inspectReceipts, receiptView} from "../../web/receipts.mjs";

export function frozenReceipts() {
  assert.equal(confirmPlan(), "b90a8f07f11c5699f5ca0bd3eb0edac9420c45214c52636628a9974cbbbe1ba0");
  function load(key, sha) {
    const raw = read(key+".jsonl");
    assert.equal(digest(raw),sha,key);
    const rows = raw.trimEnd().split("\n").map(line=>JSON.parse(line));
    assert.equal(rows.length, inputs.length);
    rows.forEach(({id,text,stop},i)=>{
      assert.equal(id,inputs[i].id);
      assert.equal(typeof text,"string");
      assert.equal(stop,"eogToken");
    });
    return rows;
  }
  const a=load("a","45b976a6adc553fb2eec7ed1d13b4eb3611b426087b176b4e5dce8e7be8b1457");
  const b=load("b","493224f9d2735305729a6c85dc6ced53a98e6ce7e05c60e8228fa65629314934");
  return {rule:read("receipts.pcontract"), rows:inputs.map((sample,i)=>({
    ...sample, a:a[i].text, b:b[i].text
  }))};
}

function stats(rows,strict) {
  const {total,before,after,buckets,hidden}=receiptView(rows,strict);
  const format = key=>rows.filter(r=>r[key].format && !(strict && r[key].wrapped)).length;
  return {total,before,after,formatA:format("old"),formatB:format("next"),hidden,
    ...Object.fromEntries(Object.entries(buckets).map(([key,list])=>[key,list.length]))};
}

export function replay(){
  const wasm=readFileSync(new URL("../../dist/promptkit.wasm",import.meta.url));
  const rows=inspectReceipts(createEngine(wasm),frozenReceipts());
  const groups=[...new Set(inputs.map(r=>r.group))];
  const summarize = strict => ({
    all:stats(rows,strict),
    groups:Object.fromEntries(groups.map(g=>[g,stats(rows.filter(r=>r.group===g),strict)])),
    regressions:receiptView(rows,strict).buckets.lost.map(r=>r.id)
  });
  return {strict:summarize(true),default:summarize(false)};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const result=replay();
  if(process.argv[2]==="--check")assert.deepEqual(result,JSON.parse(read("results.json")));
  console.log(JSON.stringify(result,null,2));
}
