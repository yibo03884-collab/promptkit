import {compare} from "./engine.mjs";
import {buildHealth,healthHTML} from "./health.mjs";

// Keep numeric tokens intact. Empty or malformed replies fail the check
// without shrinking the denominator or invalidating the reference column.
const sheetNumber=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/;
function sheetCell(kind,raw){
  if(!raw)return '{"value":null}';
  if(kind==="number" && sheetNumber.test(raw))return '{"value":'+raw+'}';
  return JSON.stringify({value:raw});
}

export function compareSheet(engine,source,kind,details=false){
  if(kind!=="number" && kind!=="text")throw Error("请选择数字或文字核对。");
  const rows=engine.readSheet(source);
  const before=new Map(),after=new Map(),refs=new Map();
  for(const row of rows){
    if(kind==="number"&&!sheetNumber.test(row.expected))
      throw Error("第 "+row.line+" 行的正确值不是数字。请去掉单位和千位逗号，编号请选择文字模式。");
    const token=sheetCell(kind,row.expected);
    // Validate exceptional numeric ranges before comparison. Diagnostics can
    // otherwise repeat the ID and the entire reference instead of the line.
    if(kind==="number" && (row.expected.length>=309 || /e/i.test(row.expected))){
      try{engine.reference(token,token)}
      catch{throw Error("第 "+row.line+" 行的正确值超出数字核对范围。")}
    }
    before.set(row.id,sheetCell(kind,row.before));
    after.set(row.id,sheetCell(kind,row.after));
    refs.set(row.id,token);
  }
  const type=kind==="text"?"string":"number";
  if(!engine.compile("version 1\nfield value "+type+" required").ok)throw Error("表格核对规则加载失败。");
  const c=compare(engine,before,after,false,refs);
  const report=buildHealth(engine,c,after,refs,undefined,{details});
  const pairs=rows.map((row,i)=>{
    const a=c.before.results[i].ok,b=c.after.results[i].ok;
    return {...row,a,b,status:a?(b?"kept":"lost"):(b?"fixed":"missed")};
  });
  return {kind,pairs,report};
}

export function sheetHTML(report,kind){
  return healthHTML(report,{
    title:"表格核对　/　"+(kind==="text"?"文字或编号":"数字或金额"),
    context:"按行对比正确值、旧版和新版。忽略首尾空白，空白回复计为未通过。"
  });
}
