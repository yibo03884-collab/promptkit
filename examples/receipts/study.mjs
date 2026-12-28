// Deterministically render the pre-inference plan. No generation or network.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

export const read = name => readFileSync(new URL(name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
export const digest = text => createHash("sha256").update(text).digest("hex");
export const plan = JSON.parse(read("plan.json"));
export const inputs = Object.entries(plan.groups).flatMap(([group, forms], g) =>
  forms.flatMap((form, f) => Array.from({length:10}, (_, i) => {
    const k = g*50 + f*10 + i;
    const id = "W" + (1000 + (k*173 + 817) % 8000);
    const qty = (k*29 + 13) % 97;
    const bad = 1 + (k*7 + 2) % 16;
    const vars = {id, qty, bad, total:qty+bad, old:(qty+17)%97,
      other:qty+2+ k%13, prev:"W" + (9000 + k)};
    const text = form.replace(/\{(\w+)\}/g, (_, key) => {
      assert.ok(Object.hasOwn(vars, key));
      return String(vars[key]);
    });
    return {id:"R"+String(k+1).padStart(3,"0"), group, text, expected:{id,qty}};
  }))
);
const lines = data => data.map(x=>JSON.stringify(x)+"\n").join("");
export const files = {
  "sources.jsonl":lines(inputs.map(({id,text})=>({id,text}))),
  "reference.jsonl":lines(inputs.map(({id,expected})=>({id,text:JSON.stringify(expected)})))
};
export function confirmPlan(){
  assert.equal(inputs.length,200);
  for (const field of ["id","text"]) assert.equal(new Set(inputs.map(i=>i[field])).size,200);
  assert.equal(new Set(inputs.map(i=>i.expected.id)).size,200);
  for (const [name,content] of Object.entries(files)) assert.equal(read(name),content,name);
  const names = ["plan.json","study.mjs","generate.mjs","receipts.pcontract","schema.json",...Object.keys(files)];
  const manifest = names.map(name=>digest(read(name))+"  "+name+"\n").join("");
  assert.equal(read("freeze.sha256"),manifest);
  return digest(manifest);
}
