#!/usr/bin/env node
import {cleanBatch} from "./clean.mjs";
import {compareSheet,sheetHTML} from "../web/sheet.mjs";
import {buildHealth,checkSources,healthHTML,healthText} from "../web/health.mjs";
import {writeFileSync,readFileSync, readdirSync, statSync} from "node:fs";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {reconcileOrders,orderDifferences} from "../web/orders.mjs";
import {decodeInput,parseJsonl} from "../web/samples.mjs";
import {createEngine, suite, compare, summary} from "../web/engine.mjs";

const args = process.argv.slice(2);
const brief=args.includes("--summary");
const strict=args.includes("--strict");
const rejectWrappers=args.includes("--reject-wrappers");
const json = args.includes("--json") || brief;
const health=args.includes("--health")||args.includes("--report")||args.includes("--sheet");
const details=args.includes("--details");
let argv=args.filter(a=>!["--json","--summary","--strict","--reject-wrappers","--health","--details"].includes(a));
const help = [
  "promptkit [--json | --summary] <contract> <output>",
  "promptkit [--json | --summary] --suite <directory|file.jsonl> <contract>",
  "promptkit [--json | --summary] --compare [--strict] <before> <after> <contract>",
  "  --reject-wrappers treats C002 as an error for check, --suite, --clean and --compare without --health",
  "  before/after: directory or .jsonl file with string fields id and text",
  "promptkit [--json | --summary] --reconcile <original.tsv> <output.tsv>",
  "  --reference <file|directory|file.jsonl> for check, --suite or --compare",
  "  --compare accepts --health [--sources <directory|file.jsonl>] [--report <new.html>] [--details]",
  "  --report implies --health. --details includes private sample data and cannot use --summary.",
  "promptkit [--json | --summary] --sheet <number|text> <file.csv|file.tsv> [--report <new.html>] [--details]",
  "  UTF-8 columns: id,expected,before,after. Without --details only aggregates are included.",
  "promptkit [--json] --clean [--reject-wrappers] <directory|file.jsonl> <contract> <new-directory> [--reference <directory|file.jsonl>]",
  "promptkit [--json] --shortest <contract> <output> [--strings] [--limit <1..65536>] [--reference <file>]",
  "promptkit --demo",
].join("\n");
// A plain output file loses one UTF-8 signature here. Contracts, references,
// JSONL and order tables handle their own signature at the document boundary.
const file = path=>decodeInput(readFileSync(path),true);
const outputFile = path=>decodeInput(readFileSync(path));
function batchInput(dir,readSample=outputFile) {
  const stat=statSync(dir);
  if(!stat.isDirectory()){
    if(stat.isFile() && /\.jsonl$/i.test(dir))return parseJsonl(file(dir));
    throw Error("批量输入需要目录或 .jsonl 文件");
  }
  const ids = readdirSync(dir,{withFileTypes:true})
    .filter(e=>e.isFile() && !e.name.startsWith(".")).map(e=>e.name).sort();
  return new Map(ids.map(id=>[id,readSample(join(dir,id))]));
}
function diagnostics(list) {
  return list.map(d=>d.severity+"["+d.code+"] "+d.line+":"+d.column+" "+d.message).join("\n");
}
function snippets(r){
  const lines=[];
  if(r.referenceExcerpt)lines.push("参考字段摘录（仅核对参考答案）",r.referenceExcerpt);
  if(r.minimal!==null)lines.push("缩减样本",r.minimal);
  return lines;
}
function render(r,label) {
  const lines=[label+"  "+(r.ok?"PASS":"FAIL")+"  "+r.passed+"/"+(r.passed+r.failed)];
  if (r.diagnostics.length) lines.push(diagnostics(r.diagnostics));
  if (r.repair.applied.length) lines.push("自动修复",...r.repair.applied,
    "修复后 "+(r.repair.ok?"PASS":"FAIL")+"（BEGIN）",r.repair.output,"  （END）");
  if(r.referenceOk!==undefined)lines.push(...snippets(r));
  return lines.join("\n");
}
// Use the same intake policy before cleanup, on each proposed change,
// and on the entire serialized copy.
function cliEngine(){
  const engine=createEngine(readFileSync(new URL("../dist/promptkit.wasm",import.meta.url)));
  if(rejectWrappers){
    // R1 is already counted as failed on C002. Only its severity changes.
    const evaluate=engine.evaluate;
    engine.evaluate=(text,reference)=>{
      const r=evaluate(text,reference);
      if(!r.diagnostics.some(d=>d.code==="C002"))return r;
      const reject=d=>d.code==="C002"?{...d,severity:"error"}:d;
      r.ok=false;
      if("formatOk" in r)r.formatOk=false;
      r.diagnostics=r.diagnostics.map(reject);
      if(!r.repair.applied.length || r.repair.diagnostics.some(d=>d.code==="C002")){
        r.repair.ok=false;
        r.repair.diagnostics=r.repair.diagnostics.map(reject);
      }
      return r;
    };
  }
  return engine;
}
function main(){
  if (["--help","-h"].includes(argv[0])) {console.log(help);return 0}
  function option(name){
    const i=argv.indexOf(name);
    if(i<0)return;
    const v=argv[i+1];
    if(!v||v.startsWith("--"))throw Error(help);
    argv.splice(i,2);
    if(argv.includes(name))throw Error(help);
    return v;
  }
  const reportPath=option("--report"),sourcesPath=option("--sources");
  if(reportPath&&!/\.html?$/i.test(reportPath))throw Error("请为体检报告指定新的 .html 文件");
  if(details&&(brief||!health)||sourcesPath&&!health)throw Error(help);
  const index=argv.indexOf("--reference");
  let referencePath;
  if(index>=0){
    referencePath=argv[index+1];
    if(!referencePath || referencePath.startsWith("--"))throw Error(help);
    argv.splice(index,2);
    if(!argv.length || argv.includes("--reference") || ["--demo","--reconcile"].includes(argv[0]))throw Error(help);
  }
  if(rejectWrappers && (health || !argv.length || ["--shortest","--reconcile","--demo"].includes(argv[0])))throw Error(help);
  if(argv[0]==="--clean" || argv[0]==="--shortest"){
    const clean=argv[0]==="--clean";
    if(strict||health||brief||sourcesPath)throw Error(help);
    let strings=false,limit=4096;
    if(!clean){
      const index=argv.indexOf("--strings");
      if(index>=0){strings=true;argv.splice(index,1)}
      const n=option("--limit");
      if(n!==undefined){
        if(!/^[1-9][0-9]{0,4}$/.test(n)||Number(n)>65536)throw Error(help);
        limit=Number(n);
      }
    }
    if(argv.length!==(clean?4:3)||argv.slice(1).some(a=>!a||a.startsWith("--")))throw Error(help);
    const engine=cliEngine();
    const rule=engine.compile(file(argv[clean?2:1]));
    if(!rule.ok){
      if(json)console.log(JSON.stringify({mode:"contract",ok:false,diagnostics:rule.diagnostics}));
      else console.error(diagnostics(rule.diagnostics));
      return 2;
    }
    if(clean){
      const r=cleanBatch(engine,batchInput(argv[1]),referencePath?batchInput(referencePath,file):undefined,argv[3]);
      console.log(json?JSON.stringify(r):"共 "+r.total+" 条，通过 "+r.before+" → "+r.after+"，已改 "+r.changed+" 条，待人工核对 "+r.pending+" 条。通过项见 accepted.jsonl，待核对项见 review.jsonl，错误位置见 groups.json。");
      return r.ok?0:1;
    }
    const text=outputFile(argv[2]);
    const replay=engine.shortest(text,strings,limit,referencePath?file(referencePath):undefined);
    const r={mode:"shortest",ok:replay.complete,scope:strings?"structure-and-strings":"structure",
      preserveC017Values:Boolean(referencePath),originalLength:Array.from(text).length,length:Array.from(replay.text).length,...replay};
    console.log(json?JSON.stringify(r):(r.complete?"已验证所选范围内最短":"已达到预算，仅为已找到的较短样本")+" · "+r.scope+(r.preserveC017Values?" · 整体保留与参考不符的值（C017）":"")+" · "+r.checked+" 个候选 · "+r.originalLength+" → "+r.length+" 字符\n"+r.text);
    return r.complete?0:1;
  }
  if(argv[0]==="--sheet"){
    const [,kind,path]=argv;
    if(argv.length!==3 || !["text","number"].includes(kind) || path.startsWith("--") ||
        strict || referencePath || sourcesPath)throw Error(help);
    if(statSync(path).size>524288)throw Error("表格文件过大，请分批核对。");
    const engine=cliEngine();
    const {report}=compareSheet(engine,file(path),kind,details);
    if(reportPath)writeFileSync(reportPath,sheetHTML(report,kind),{flag:"wx",mode:0o600});
    console.log(json?JSON.stringify({mode:"sheet",kind,...report}):healthText(report));
    return report.ok?0:1;
  }
  if((strict||health) && argv[0]!=="--compare") throw Error(help);
  if (!json && (!argv.length || (argv.length===1 && argv[0]==="--demo"))) {
    const env={...process.env};
    for(const key of ["PK_OUTPUT","PK_CONTRACT","PK_SUITE"]) delete env[key];
    const demo=spawnSync(process.execPath,[fileURLToPath(new URL("../dist/cli.js",import.meta.url))],{env,stdio:"inherit"});
    if(demo.error) throw demo.error;
    return demo.status ?? 2;
  }
  const mode = argv[0]==="--reconcile"?"reconcile":argv[0]==="--compare"?"compare":argv[0]==="--suite"?"suite":"check";
  if (argv.length!==({compare:4,suite:3,check:2,reconcile:3})[mode] ||
      (mode==="check" && argv[0].startsWith("--"))) throw Error(help);
  const engine=cliEngine();
  if(mode==="reconcile"){
    const report=reconcileOrders(engine,file(argv[1]),file(argv[2]));
    const {ok,counts,totals}=report;
    if(json)console.log(JSON.stringify({mode,...(brief?{ok,counts}:report)}));
    else {
      console.log("金额一致 "+counts.matched+" · 金额不符 "+counts.changed+" · 漏单 "+counts.missing+" · 多单 "+counts.extra);
      console.log("原单合计 "+totals.original+" 元 · AI 表合计 "+totals.observed+" 元 · 净差 "+totals.net+" 元");
      console.log("多写 "+totals.over+" 元（含多单） · 少写 "+totals.under+" 元（含漏单）");
      if(!ok)console.log(orderDifferences(report));
    }
    return ok?0:1;
  }
  // Accept the original contract-first example when the roles are unambiguous.
  if(mode==="suite" && !/\.jsonl$/i.test(argv[1]) && statSync(argv[1]).isFile() &&
      (statSync(argv[2]).isDirectory() || /\.jsonl$/i.test(argv[2]))) {
    [argv[1],argv[2]]=[argv[2],argv[1]];
  }
  const contract=engine.compile(file(mode==="check"?argv[0]:argv.at(-1)));
  if(!contract.ok){
    if(health)throw Error("规则无效，请先检查规则文件");
    if(json) console.log(JSON.stringify(brief?{mode:"contract",ok:false,codes:contract.diagnostics.map(d=>d.code)}:{mode:"contract",...contract}));
    else console.error(diagnostics(contract.diagnostics));
    return 2;
  }
  const references=referencePath===undefined?undefined:
    mode==="check"?file(referencePath):batchInput(referencePath,file);
  let data;
  if (mode==="compare") {
    const before=batchInput(argv[1]),after=batchInput(argv[2]);
    const sources=sourcesPath?batchInput(sourcesPath):undefined;
    checkSources(after,references,sources);
    data=compare(engine,before,after,strict,references);
    if(health){
      const report=buildHealth(engine,data,after,references,sources,{details});
      if(reportPath)writeFileSync(reportPath,healthHTML(report),{flag:"wx",mode:0o600});
      console.log(json?JSON.stringify({mode,...report}):healthText(report));
      return data.ok?0:1;
    }
    if (!json) {
      console.log("通过 "+data.before.passed+"/"+data.before.total+" → "+data.after.passed+"/"+data.after.total);
      console.log("改善 "+data.improvements.length+" · 新增失败 "+data.regressions.length+" · 持续失败 "+data.unchangedFailures.length);
      console.log("持续失败中出现新错误的样本 "+data.newErrors.length);
      const ids=new Set(data.regressions);
      for(const r of data.after.results) if(ids.has(r.id)) console.log(render(r,r.id));
      for(const entry of data.newErrors) console.log(entry.id+" · 新错误\n"+diagnostics(entry.diagnostics));
    }
  } else if (mode==="suite") {
    const s=suite(engine,batchInput(argv[1]),references);
    data={ok:s.passed===s.total,...s};
    if (!json) {
      for (const r of s.results) {
        console.log((r.ok?"✓ ":"✗ ")+r.id+"  "+r.passed+"/"+(r.passed+r.failed));
        if (!r.ok) {
          console.log(diagnostics(r.diagnostics));
          for(const line of snippets(r)) console.log(line);
        }
      }
      console.log("通过率："+s.passed+"/"+s.total+" = "+(s.passRate*100).toFixed(1)+"%");
    }
  } else {
    data=engine.evaluate(outputFile(argv[1]),references);
    if(!json) console.log(render(data,"本次检查"));
  }
  if(json) console.log(JSON.stringify({mode,...(brief?summary(data):data)}));
  return data.ok?0:1;
}
try {process.exitCode=main()} catch(e) {
  const message=brief?"输入或运行错误":health?
    (e.code==="EEXIST"?"报告文件已存在，请换一个文件名。":
      e.message===help||(argv[0]==="--sheet"&&/^(第 \d+ 行|表格|文件不是有效的 UTF-8|请粘贴)/.test(e.message))||e.message.startsWith("原始材料")||e.message.startsWith("分析原始材料")||e.message.startsWith("请为体检报告")?
        e.message:"输入或运行错误，请检查文件、规则和样本编号。"):e.message;
  if(json) console.log(JSON.stringify({ok:false,mode:"error",message}));
  else console.error(message);
  process.exitCode=2;
}
