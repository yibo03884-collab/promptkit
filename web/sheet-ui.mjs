// The demo builder embeds this file after the engine and before demo-ui.mjs.
function enableSheet(engine,sample,materials){
  const get=id=>document.getElementById("sheet"+id);
  const input=get("Input"),kind=get("Kind"),file=get("File"),area=get("Result");
  const filters=[...get("Filters").querySelectorAll("button")];
  const marks={lost:"×",fixed:"✓",missed:"−",kept:"•"};
  const labels={lost:"改错",fixed:"改对",missed:"都错",kept:"都对"};
  const section=document.getElementById("sheet");
  let data,imported,revision=0,preset=false;
  function removeEvidence(){
    get("Evidence").replaceChildren();
    get("Evidence").hidden=true;
  }
  // Never infer a connection to the experiment from a pasted identifier.
  function inspect(row){
    if(!preset){
      let start=0;
      for(let i=1;i<row.line;i++)start=input.value.indexOf("\n",start)+1;
      const end=input.value.indexOf("\n",start);
      input.focus();
      input.setSelectionRange(start,end<0?input.value.length:end);
      input.scrollTop=(row.line-1)*parseFloat(getComputedStyle(input).lineHeight);
      input.scrollIntoView({block:"center"});
      return;
    }
    const source=materials[row.id];
    const panel=get("Evidence");
    const name=document.createElement("b");
    name.textContent=row.id+"　模拟原文";
    const quote=document.createElement("p");quote.textContent=source;
    const note=document.createElement("p");
    const key=v=>'{"score":'+v+'}';
    const evidence=engine.diagnose(key(row.expected),key(row.after),source)[0]?.hint;
    note.textContent=row.b?"新版评分与参考值一致。":evidence&&evidence.kind!=="unknown"?
      evidence.evidence+" 这是一条复查线索。":"新版评分和参考值不同，现有材料不足以说明原因。";
    panel.replaceChildren(name,quote,note);
    panel.hidden=false;
  }

  function invalidate(){
    revision++;
    data=null;
    removeEvidence();
    area.hidden=true;
    get("Rows").replaceChildren();
    get("Map").replaceChildren();
    get("Error").hidden=true;
    get("Error").textContent="";
    input.removeAttribute("aria-invalid");
    get("Run").disabled=false;
    get("Example").hidden=!!input.value&&input.value!==sample;
    get("Shortcut").textContent=input.value&&input.value!==sample?"回到表格":"试算 200 组";
  }
  function fail(message){
    invalidate();
    get("Error").textContent=message;
    get("Error").hidden=false;
    input.setAttribute("aria-invalid","true");
  }
  function save(name,type,text){
    const link=document.createElement("a");
    const url=URL.createObjectURL(new Blob([text],{type}));
    link.href=url;link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function showRows(filter,index){
    removeEvidence();
    const body=get("Rows");
    body.replaceChildren();
    for(const button of filters)button.setAttribute("aria-pressed",String(filter===button.dataset.filter));
    for(const [i,button] of [...get("Map").children].entries()){
      button.setAttribute("aria-pressed",String(i===index));
      button.tabIndex=i===(index??0)?0:-1;
    }
    for(const [i,row] of data.pairs.entries()){
      if(index!==undefined?i!==index:filter!=="all"&&row.status!==filter)continue;
      const tr=document.createElement("tr");
      tr.dataset.change=row.status;
      for(const [k,value] of [row.id,row.expected,row.before,row.after,labels[row.status]].entries()){
        const cell=document.createElement(k?"td":"th");
        if(k===0){
          cell.scope="row";
          const link=document.createElement("button");
          link.textContent=value;
          link.title=preset?"查看这条评分的模拟原文":"定位到第 "+row.line+" 行";
          link.onclick=()=>{
            inspect(row);
            if(preset)get("Evidence").scrollIntoView({block:"nearest"});
          };
          cell.append(link);
        }else cell.textContent=value||"（空白）";
        if((k===2&&!row.a)||(k===3&&!row.b))cell.className="sheetBad";
        tr.append(cell);
      }
      body.append(tr);
    }
    body.closest(".sheetList").scrollTop=0;
    if(index!==undefined&&preset)inspect(data.pairs[index]);
  }
  function plot(){
    const map=get("Map");
    map.replaceChildren();
    map.style.setProperty("--columns",Math.min(20,data.pairs.length));
    data.pairs.forEach((row,i)=>{
      const button=document.createElement("button");
      button.dataset.mark=row.status;
      button.textContent=marks[row.status];
      button.title=row.id+" · "+labels[row.status]+" · 第 "+row.line+" 行";
      button.setAttribute("aria-label",button.title);
      button.onclick=()=>showRows(null,i);
      map.append(button);
    });
    map.scrollTop=0;
    map.onkeydown=e=>{
      const offset={ArrowRight:1,ArrowLeft:-1,ArrowUp:-20,ArrowDown:20}[e.key];
      if(!offset)return;
      e.preventDefault();
      const next=map.children[[...map.children].indexOf(e.target)+offset];
      if(next){next.focus();next.click()}
    };
  }
  function render(){
    preset=preset&&input.value===sample&&kind.value==="number";
    const {report:r}=data;
    get("Guide").textContent=preset?"点编号查看模拟原文。这里只核对商品评分。":"点编号可返回输入框，定位到该记录的起始行。";
    const counts={all:r.total,lost:r.regressions,fixed:r.improvements,missed:r.persistent,kept:r.before.passed-r.regressions};
    const title=get("Title");
    get("Source").textContent=(preset?"实测评分":"表格核对")+"　/　"+r.total+" 组";
    title.replaceChildren();
    if(r.regressions){
      const delta=r.net>0?"多答对 "+r.net+" 条，":r.net<0?"少答对 "+(-r.net)+" 条，":"答对数没变，";
      title.append(delta+"\n");
      const em=document.createElement("em");
      em.textContent=r.regressions+" 条";
      title.append(em,"从对变错。");
    }else title.textContent=r.headline+"。";
    get("Tally").textContent="旧版答对 "+r.before.passed+" 条　→　新版 "+r.after.passed+" 条";
    get("Advice").textContent=r.regressions?
      (r.improvements?"新版改对了 "+r.improvements+" 条。":"")+"先复查标红的错答。":
      r.persistent?"先复查两版都错的 "+r.persistent+" 条。":"这批新版回复都和正确值一致。";
    for(const button of filters){
      const count=counts[button.dataset.filter];
      button.querySelector("b").textContent=count;
      button.disabled=!count;
      button.onclick=()=>showRows(button.dataset.filter);
    }
    plot();
    showRows(r.regressions?"lost":r.persistent?"missed":r.improvements?"fixed":"all");
    area.hidden=false;
    title.focus({preventScroll:true});
    area.scrollIntoView({block:"start"});
  }
  function run(){
    invalidate();
    try{
      data=compareSheet(engine,imported??input.value,kind.value);
      render();
    }catch(e){
      fail(e.message);
      get("Error").scrollIntoView({block:"nearest"});
    }
  }
  function example(){
    section.open=true;
    if(input.value&&input.value!==sample){
      section.scrollIntoView({block:"start"});
      input.focus({preventScroll:true});
      return;
    }
    imported=undefined;
    preset=true;
    kind.value="number";
    input.value=sample;
    input.scrollTop=0;
    run();
  }
  get("Back").onclick=()=>section.scrollIntoView({block:"start"});
  get("Shortcut").onclick=example;
  get("Example").onclick=example;
  get("Run").onclick=run;
  get("Clear").onclick=()=>{
    preset=false;
    input.value=file.value="";
    imported=undefined;
    invalidate();input.focus();
  };
  get("Save").onclick=()=>{
    if(data)save("promptkit-summary.html","text/html;charset=utf-8",sheetHTML(data.report,data.kind));
  };
  get("Template").onclick=()=>save("promptkit-scores.csv","text/csv;charset=utf-8","\uFEFF"+sample.replaceAll("\n","\r\n"));
  input.oninput=()=>{preset=false;imported=undefined;invalidate()};
  kind.onchange=()=>{preset=false;invalidate()};
  get("Load").onclick=()=>file.click();
  file.onchange=async()=>{
    const selected=file.files[0];
    if(!selected)return;
    file.value="";
    invalidate();
    const token=revision;
    get("Run").disabled=true;
    try{
      if(!/\.(csv|tsv|txt)$/i.test(selected.name))throw Error("请选 CSV、TSV 或 TXT 文件。Excel 工作簿可直接复制四列粘贴。");
      if(selected.size>524288)throw Error("文件太大，请拆成小表后导入。");
      const raw=decodeInput(await selected.arrayBuffer(),true);
      if(token!==revision)return;
      // Textareas normalize line endings. Keep the original for the same
      // comparison as the CLI until the first manual edit.
      preset=false;
      imported=raw;
      input.value=raw;
      input.scrollTop=0;
      invalidate();
    }catch(e){
      if(token===revision)fail(e.message+(input.value?" 输入框仍保留上一次的内容。":""));
    }
  };
  for(const button of filters)button.setAttribute("aria-controls","sheetRows");
  invalidate();
  if(location.hash==="#scores")example();
}
