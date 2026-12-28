import {readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {cases,tasks,prompt,system,rule} from "../examples/paired-run/cases.mjs";
import {frozenReceipts} from "../examples/receipts/replay.mjs";
import {plan as receiptPlan} from "../examples/receipts/study.mjs";
import {scoreSheet} from "./sheet-example.mjs";
import {parseJsonl} from "../web/samples.mjs";
import {createEngine} from "../web/engine.mjs";
import {runDemo,demoObject} from "../web/demo.mjs";
import assert from "node:assert/strict";

const path=p=>new URL("../"+p,import.meta.url);
const read=p=>readFileSync(path(p),"utf8").replaceAll("\r\n","\n");
function recorded(name,size,selection){
  const t=tasks[name];
  const load=key=>parseJsonl(read("examples/paired-run/data/"+[name,size,key].join("-")+".jsonl"));
  const a=load("a"),b=load("b");
  return {name,rule:rule(t),size,system,prompts:[prompt(t,"a"),prompt(t,"b")],
    rows:selection.map(([id,label,field,unit,icon])=>{
      const data=cases(name).find(x=>x.id===id);
      return {...data,label,field,unit,icon,a:a.get(id),b:b.get(id)};
    })};
}
const money=(id,label,icon,paid,other,changed)=>{
  const text=value=>JSON.stringify({id,paid:value});
  return {id,label,icon,field:"paid",unit:"元",expected:{id,paid},
    input:"订单 "+id+"，"+label+"实付 "+paid+" 元。",
    a:text(changed?paid:other),b:text(changed?other:paid)};
};
export function demoCases(){
  return [
    {name:"orders",rule:rule(tasks.orders),rows:[
      money("A1024","耳机","headset",13.18,13.81,true),
      money("A1025","水杯","cup",42.21,42.12,false)
    ]},
    recorded("ratings","small",[["016","商品评分","score","分","star"],["047","商品编号","id","","tag"]]),
    recorded("returns","large",[["042","工单编号","id","","tag"],["034","退货数量","qty","件","box"]])
  ];
}

// Read the independent MoonBit client's recorded outcome. The CI job also
// rebuilds the client and compares the complete evidence file byte for byte.
function ledgerExample(){
  const data=JSON.parse(read("integrations/ratings-ledger/evidence.json"));
  assert.deepEqual([data.unchecked.lowScores,data.source.lowScores,data.import.formatPassed,
    data.import.verified,data.quarantineCount,data.misrouted.length],[34,34,100,87,13,3]);
  return data.misrouted.map(({id,predicted,expected,score})=>{
    assert.ok(/^\d{3}$/.test(id)&&[predicted,expected].every(x=>/^P\d{4}$/.test(x))&&score===1);
    return '<tr><td>'+id+' · 1 星</td><td>'+predicted+'</td><td>'+expected+'</td></tr>';
  }).join("");
}

export function demoHTML(){
  const scenarios=demoCases();
  const bytes=readFileSync(path("dist/promptkit.wasm"));
  const engine=createEngine(bytes);
  for(const s of scenarios){
    const {original}=runDemo(engine,s);
    assert.deepEqual(original.regressions,[s.rows[0].id]);
    assert.deepEqual(original.improvements,[s.rows[1].id]);
    for(const row of s.rows){
      for(const key of ["a","b"]){
        const reply=demoObject(row[key]);
        assert.deepEqual({...reply,[row.field]:row.expected[row.field]},row.expected);
      }
    }
  }
  const materials=Object.fromEntries(parseJsonl(read("examples/holdout/sources.jsonl")));
  const receipts={...frozenReceipts(),prompts:[receiptPlan.a,receiptPlan.b]};
  const bundle=JSON.stringify({receipts,scenarios,scores:scoreSheet(),materials,health:read("docs/health.html"),workbench:read("dist/promptkit.html"),report:read("docs/paired-run.html"),wasm:bytes.toString("base64")}).replaceAll("<","\\u003c");
  const scripts=["web/engine.mjs","web/samples.mjs","web/health.mjs","web/sheet.mjs",
    "web/demo.mjs","web/sheet-ui.mjs","web/receipts.mjs","web/receipt-ui.mjs","web/demo-ui.mjs"].map(f=>
    read(f).replace(/^import .*\n/gm,"").replaceAll("export function ","function ")).join("\n");
  const notices=["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(read).join("\n\n")
    .replaceAll("&","&amp;").replaceAll("<","&lt;");
  return read("web/demo.html").replace("<!--ART-->",()=>read("web/demo-art.svg")).replace("<!--CSS-->",()=>read("web/demo.css")+"\n"+read("web/receipt.css")).replace("<!--LEDGER-->",ledgerExample).replace("<!--LICENSE-->",()=>notices)
    .replace("/*DEMO*/",()=>"const bundle="+bundle+";\n"+scripts);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const target="dist/demo.html",html=demoHTML();
  if(process.argv[2]==="--check"){
    if(read(target)!==html)throw Error("Run node tools/demo.mjs to rebuild the demo");
  }else writeFileSync(path(target),html);
}
