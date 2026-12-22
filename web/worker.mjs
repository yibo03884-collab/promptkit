import {createEngine,compare} from "./engine.mjs";
self.onmessage=({data})=>{
  try {
    const engine=createEngine(data.bytes);
    const c=engine.compile(data.rule);
    if(!c.ok) return self.postMessage({error:c.diagnostics.map(d=>d.line+" 行 · "+d.message).join(" / ")});
    const result=data.batch?compare(engine,data.before,data.after):engine.evaluate(data.text);
    self.postMessage({result});
  } catch(e) {self.postMessage({error:e.message})}
};
