// Rebuild an offline report from already saved outputs. No inference or downloads.
import {readFileSync,writeFileSync} from "node:fs";
import {renderReview} from "./render.mjs";
const html=renderReview(readFileSync(new URL("../../dist/promptkit.wasm",import.meta.url)).toString("base64"));
const path=new URL("../../docs/review-run.html",import.meta.url);
if(process.argv.includes("--check")){
  if(readFileSync(path,"utf8")!==html)throw Error("Rebuild with node examples/review-run/build.mjs");
}else writeFileSync(path,html);
