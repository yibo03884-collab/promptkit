import {readFileSync,writeFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const bundle={
  wasm:readFileSync(new URL("../dist/promptkit.wasm",import.meta.url)).toString("base64"),
  worker:read("web/engine.mjs").replaceAll("export function ","function ")+"\n"+read("web/worker.mjs").replace(/^import .*\n/,""),
  license:["NOTICE","LICENSE","third_party/moonbit-core/LICENSE"].map(read).join("\n\n")
};
const source=JSON.stringify(bundle).replaceAll("<","\\u003c");
const script='<script type="module">\nglobalThis.promptkitBundle='+source+";\n"+read("web/app.mjs")+"\n</script>";
writeFileSync(process.argv[2]||"promptkit.html",read("web/index.html").replace('<script type="module" src="./app.mjs"></script>',()=>script));
