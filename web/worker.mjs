import {buildHealth} from "./health.mjs";
import {formatInputDiagnostic,createEngine,compare,summary,previewRepairs,planProgressRestore} from "./engine.mjs";
self.onmessage=({data})=>{
  try {
    const engine=createEngine(data.bytes);
    if(data.observation)return self.postMessage({observations:engine.diagnose(data.reference,data.output,data.original)});
    if(data.health)return self.postMessage({health:buildHealth(engine,data.result,data.after,data.references,data.sources,data.options)});
    const c=engine.compile(data.rule);
    if(!c.ok) return self.postMessage({error:c.diagnostics.map(formatInputDiagnostic).join(" / ")});
    if(data.shortest)return self.postMessage({replay:engine.shortest(data.text,data.strings,4096,data.reference)});
    const result=data.batch?compare(engine,data.before,data.after,data.strict,data.references):engine.evaluate(data.text,data.reference);
    const trial=data.batch?previewRepairs(engine,result,data.after,data.references):null;
    const restored=data.restore?planProgressRestore(engine,result,trial,data):null;
    self.postMessage({result,brief:summary(result),trial,restored});
  } catch(e) {self.postMessage({error:e.message})}
};
