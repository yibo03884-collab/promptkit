import {readFileSync,writeFileSync} from "node:fs";
import {renderReview} from "../examples/review-run/render.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
// Insert the shared Wasm only when the user opens the replay.
const bundle={
  healthInputs:["a.jsonl","b.jsonl","reference.jsonl","sources.jsonl","ratings.pcontract"].map(f=>read("examples/holdout/"+f)),
  reviewInputs:["a.jsonl","b.jsonl","ratings.jsonl"].map(f=>read("examples/review-run/"+f)).concat(read("examples/contract/review.pcontract")),
  review:renderReview("__PROMPTKIT_WASM__"),
  wasm:readFileSync(new URL("../dist/promptkit.wasm",import.meta.url)).toString("base64"),
  worker:read("web/engine.mjs").replaceAll("export function ","function ")+"\n"+read("web/health.mjs").replaceAll("export function ","function ")+"\n"+read("web/worker.mjs").replace(/^import .*\n/gm,""),
  license:["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(read).join("\n\n")
};
const source=JSON.stringify(bundle).replaceAll("<","\\u003c");
const modules=["engine","samples","orders","order-report","health","app"].map(name=>
  read("web/"+name+".mjs").replaceAll("export function ","function ").replace(/^import .*\n/gm,"")
).join("\n");
const script='<script type="module">\nglobalThis.promptkitBundle='+source+";\n"+modules+"\n</script>";
const html=read("web/index.html").replace('<script type="module" src="./app.mjs"></script>',()=>script);
if(process.argv[2]==="--check"){
  if(read("dist/promptkit.html")!==html){
    throw Error("The offline page is stale. Run node tools/offline.mjs dist/promptkit.html");
  }
  console.log("Offline page matches the published engine, web sources and license files.");
} else {
  writeFileSync(process.argv[2]||"promptkit.html",html);
}
