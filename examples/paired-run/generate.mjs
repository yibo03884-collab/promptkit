// Optional local generation only. Run with a separate, empty output directory.
import {getLlama,LlamaChatSession} from "node-llama-cpp";
import {appendFileSync,readFileSync,existsSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {cases,system,tasks,prompt} from "./cases.mjs";
const [size,weights,output,gpu="cpu",width="12"]=process.argv.slice(2);
const hashes={
  small:"74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
  large:"6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e"
};
if(!Object.hasOwn(hashes,size)||!weights||!output)throw Error("Expected small|large, GGUF path and output directory");
if(createHash("sha256").update(readFileSync(weights)).digest("hex")!==hashes[size])throw Error("Model checksum mismatch");
const lanes=Number(width);
if(!Number.isInteger(lanes)||lanes<1||lanes>64)throw Error('Expected 1–64 sequences');
mkdirSync(output,{recursive:true});
const llama=await getLlama({gpu:gpu==="cpu"?false:gpu,build:"never",progressLogs:false});
const model=await llama.loadModel({modelPath:weights});
const ctx=await model.createContext({sequences:lanes,contextSize:512,threads:6});
const seq=Array.from({length:lanes},()=>ctx.getSequence());
const settings={temperature:0,seed:42,maxTokens:64,trimWhitespaceSuffix:false};
console.log(size,lanes,llama.gpu,model.gpuLayers);
const started=Date.now();
for(const [name,t] of Object.entries(tasks))for(const key of ["a","b"]){
  const file=join(output,name+"-"+size+"-"+key+".jsonl"), rows=cases(name);
  const done=existsSync(file)?readFileSync(file,"utf8").trim().split("\n").map(s=>JSON.parse(s)):[];
  if(done.some((r,i)=>r.id!==rows[i]?.id||typeof r.text!=="string"))throw Error("Invalid checkpoint");
  for(let i=done.length;i<rows.length;i+=lanes){
    const batch=await Promise.all(rows.slice(i,i+lanes).map(async({id,input},j)=>{
      const session=new LlamaChatSession({contextSequence:seq[j],systemPrompt:system});
      try{
        const answer=await session.promptWithMeta(prompt(t,key)+"\n材料："+input,settings);
        return {id,text:answer.responseText,stop:answer.stopReason};
      }finally{
        session.dispose({disposeSequence:false});
        await seq[j].clearHistory();
      }
    }));
    appendFileSync(file,batch.map(x=>JSON.stringify(x)+"\n").join(""));
    console.log(name,key,i+batch.length,Math.round((Date.now()-started)/1000));
  }
}
await ctx.dispose();await model.dispose();await llama.dispose();
