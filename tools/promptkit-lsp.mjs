#!/usr/bin/env node
// Full document sync over stdio. Only open documents participate. No filesystem
// lookups based on editor URIs, no project configuration or network access.
import {readFileSync} from "node:fs";
import {createEngine} from "../web/engine.mjs";
const engine=createEngine(readFileSync(new URL("../dist/promptkit.wasm",import.meta.url)));
const docs=new Map();
const maxBytes=4*1024*1024;
let initialized=false,stopped=false,ended=false,buffer=Buffer.alloc(0);

function send(msg){
  const body=JSON.stringify({jsonrpc:"2.0",...msg});
  process.stdout.write("Content-Length: "+Buffer.byteLength(body)+"\r\n\r\n"+body);
}
function fail(id,code,message){send({id,error:{code,message}})}
function publish(uri,problems){
  const doc=docs.get(uri);
  const lines=(doc?.text??"").split(/\r\n|\n|\r/);
  // Build each touched line's scalar-to-UTF-16 index once. A compact JSON
  // reply can put thousands of independent diagnostics on the same line.
  const offsets=new Map();
  const diagnostics=problems.map(d=>{
    const line=Math.min(lines.length-1,Math.max(0,(d.line||1)-1));
    const text=lines[line];
    if(!offsets.has(line)){
      const bom=line===0&&text.startsWith("\ufeff")?1:0;
      const indices=[bom];
      if(d.column || !/^L00[12]$/.test(d.code)){
        for(const ch of text.slice(bom))indices.push(indices.at(-1)+ch.length);
      }
      offsets.set(line,indices);
    }
    const indices=offsets.get(line);
    const character=indices[Math.max(0,(d.column||1)-1)]??text.length;
    const width=text.codePointAt(character)>0xffff?2:character<text.length?1:0;
    return {range:{start:{line,character},end:{line,character:character+width}},
      source:"promptkit",code:d.code,severity:d.severity==="warning"?2:1,message:d.message};
  });
  send({method:"textDocument/publishDiagnostics",params:{uri,version:doc?.version,diagnostics}});
}
function check(uri){
  const base=uri.replace(/\.(pcontract|reply\.json)$/,"");
  const rule=base+".pcontract",reply=base+".reply.json";
  if(!docs.has(rule)){
    if(docs.has(reply))publish(reply,[]);
    return;
  }
  const source=docs.get(rule).text.replace(/\r\n?/g,"\n");
  if(source.length>131072||/[\uD800-\uDFFF]/u.test(source)){
    publish(rule,[{code:"L002",message:"契约过长或含不完整的 Unicode 字符"}]);
    if(docs.has(reply))publish(reply,[]);
    return;
  }
  const compiled=engine.compile(source);
  publish(rule,compiled.diagnostics??[]);
  if(!docs.has(reply))return;
  const text=docs.get(reply).text.replace(/^\ufeff/,"").replace(/\r\n?/g,"\n");
  if(!compiled.ok)return publish(reply,[]);
  if(text.length>131072)return publish(reply,[{code:"L001",message:"回复过长，请使用命令行检查"}]);
  if(/[\uD800-\uDFFF]/u.test(text))return publish(reply,[{code:"L002",message:"回复含不完整的 Unicode 字符"}]);
  publish(reply,engine.inspect(text).diagnostics);
}

function message({id,method,params}){
  const request=id!==undefined;
  if(method==="exit"){
    ended=true;
    process.exitCode=stopped?0:1;
    process.stdin.destroy();
    return;
  }
  if(stopped){if(request)fail(id,-32600,"Shutting down");return}
  if(method==="initialize"&&request&&!initialized){
    initialized=true;
    send({id,result:{capabilities:{positionEncoding:"utf-16",textDocumentSync:{openClose:true,change:1},
      completionProvider:{triggerCharacters:[" "]}}}});
    return;
  }
  if(!initialized){if(request)fail(id,-32002,"Not initialized");return}
  if(method==="shutdown"&&request){
    stopped=true;
    docs.clear();
    send({id,result:null});
    return;
  }
  const item=params?.textDocument,uri=item?.uri;
  const supported=typeof uri==="string" && /\.(pcontract|reply\.json)$/.test(uri);
  if(method==="textDocument/completion"&&request){
    const list=supported&&uri.endsWith(".pcontract")&&docs.has(uri)
      ?["version","field","when","all","any","require","forbid","required","optional","number","bool","string","array","object","null","pattern","banned","enum","min","max","minlen","maxlen","default","snapshot"]:[];
    send({id,result:list.map(label=>({label,kind:14}))});
    return;
  }
  if(request){fail(id,-32601,"Method not found");return}
  if(!supported)return;
  if(method==="textDocument/didClose"){
    docs.delete(uri);
    publish(uri,[]);
    check(uri);
    return;
  }
  let text;
  if(method==="textDocument/didOpen")text=item.text;
  else if(method==="textDocument/didChange"&&docs.has(uri)){
    if(item.version<=docs.get(uri).version)return;
    const change=params.contentChanges?.at(-1);
    if(!change||change.range!=null)return;
    text=change.text;
  }else return;
  if(typeof text!=="string"||!Number.isInteger(item.version))return;
  docs.set(uri,{text,version:item.version});
  try{check(uri)}catch{
    publish(uri,[{code:"L002",message:"内容无法检查，请检查 Unicode 字符及输入大小"}]);
    if(uri.endsWith(".pcontract")&&docs.has(uri.slice(0,-".pcontract".length)+".reply.json"))publish(uri.slice(0,-".pcontract".length)+".reply.json",[]);
  }
}

function framingError(){
  fail(null,-32700,"Invalid message frame");
  ended=true;
  process.exitCode=1;
  process.stdin.destroy();
}
process.stdin.on("data",chunk=>{
  if(ended)return;
  buffer=Buffer.concat([buffer,chunk]);
  while(!ended){
    const i=buffer.indexOf("\r\n\r\n");
    if(i<0){if(buffer.length>8192)framingError();return}
    const lengths=buffer.toString("ascii",0,i).split("\r\n").filter(line=>/^Content-Length:/i.test(line));
    const match=lengths[0]?.match(/^Content-Length:\s*(\d+)\s*$/i);
    if(i>8192||!match||lengths.length!==1||Number(match[1])>maxBytes)return framingError();
    const end=i+4+Number(match[1]);
    if(buffer.length<end)return;
    const body=buffer.subarray(i+4,end);
    buffer=buffer.subarray(end);
    let msg;
    try{msg=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(body))}
    catch{fail(null,-32700,"Parse error");continue}
    if(msg?.jsonrpc!=="2.0"||typeof msg.method!=="string"){
      fail(null,-32600,"Invalid request");continue;
    }
    message(msg);
  }
});
process.stdin.on("end",()=>{if(!ended&&buffer.length)framingError()});
