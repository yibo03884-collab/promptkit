import {createEngine,compare,summary,previewRepairs} from "./engine.mjs";
self.onmessage=({data})=>{
  try {
    const engine=createEngine(data.bytes);
    const c=engine.compile(data.rule);
    if(!c.ok) return self.postMessage({error:c.diagnostics.map(d=>d.line+" 行 · "+d.message).join(" / ")});
    const result=data.batch?compare(engine,data.before,data.after,data.strict,data.references):engine.evaluate(data.text,data.reference);
    const trial=data.batch?previewRepairs(engine,result,data.after,data.references):null;
    self.postMessage({result,brief:summary(result),trial});
  } catch(e) {self.postMessage({error:e.message})}
};
