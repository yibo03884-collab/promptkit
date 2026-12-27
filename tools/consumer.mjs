// Spin up a separate local MoonBit module, importing promptkit via a local moon.work workspace.
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,writeFileSync,rmSync,mkdirSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
const dir=mkdtempSync(join(tmpdir(),"pk-consumer-"));
const root=fileURLToPath(new URL("../",import.meta.url)).replaceAll("\\","/");
try{
  // Keep Node from inheriting a package configuration above the temp folder.
  writeFileSync(join(dir,"package.json"),JSON.stringify({private:true,type:"module"}));
  const client=join(dir,"client");
  mkdirSync(client);
  mkdirSync(join(dir,"library"));
  for(const item of ["moon.mod","src"]) cpSync(join(root,item),join(dir,"library",item),{recursive:true});
  const save=(file,data)=>writeFileSync(join(client,file),data);
  const example=join(root,"examples","quickstart");
  const guide=readFileSync(join(example,"README.md"),"utf8").replaceAll("\r\n","\n");
  const manifest=guide.match(/^```moonbit\n([\s\S]*?)^```$/m);
  assert.ok(manifest,"Missing client moon.mod in quickstart guide");
  const version=readFileSync(join(root,"moon.mod"),"utf8").match(/^version = "([^"]+)"/m)[1];
  assert.ok(manifest[1].includes('"yibo03884-collab/promptkit@'+version+'"'));
  save("moon.mod",manifest[1]);
  save("moon.pkg",'import {\n  "yibo03884-collab/promptkit/src/contract",\n  "yibo03884-collab/promptkit/src/check",\n  "yibo03884-collab/promptkit/src/suite",\n} for "test"\n');
  save("client_test.mbt",String.raw`///|
test "validate without the UI" {
  let c = match @contract.compile_contract("version 1\nfield /order/id number required min 1") {
    Ok(v) => v
    Err(_) => abort("invalid contract")
  }
  assert_true(@check.is_repairable_number("89.90"))
  assert_false(@check.is_repairable_number("89.900000000000001"))
  assert_true(@check.check(c, "{\"order\":{\"id\":1}}").ok)
  guard @check.check_reference("{\"rating\":3.5}", "{\"rating\":3}") is Ok(checked) else {abort("valid reference rejected")}
  assert_false(checked.ok)
  guard @suite.reconcile_orders([("A","1"),("B","2")],[("B","1"),("A","2")]) is Ok(records) else {abort("invalid record")}
  assert_false(records.ok)
  assert_eq(records.totals.net, "0.00")
  assert_eq(records.totals.over, "1.00")
  guard @check.Reference::parse("{\"rating\":3.5}") is Ok(expected) else {abort("invalid reference")}
  let sample = @contract.Sample::new("09","{\"rating\":3,\"extra\":1}")
  let excerpt = @suite.minimize_with_reference(None, sample, expected)
  assert_eq(excerpt.text, "{\"rating\":3}")
  assert_false(expected.check(excerpt.text).ok)
  assert_false(@check.check(c, "{\"order\":{\"id\":0}}").ok)
}
`);
  // Verify the published example against the saved records, then compile it
  // unmodified in the client module, with no access to the web or CLI packages.
  const source=readFileSync(join(example,"main.mbt"),"utf8");
  const record=file=>{
    const rows=readFileSync(join(root,"examples","review-run",file),"utf8")
      .trim().split(/\r?\n/).map(line=>JSON.parse(line)).filter(row=>row.id==="09");
    assert.equal(rows.length,1,file);
    return rows[0].text;
  };
  const reply=record("b.jsonl"), reference=record("ratings.jsonl");
  const literals=[...source.matchAll(/^[ \t]*#\|([^\r\n]*)/gm)].map(match=>match[1]);
  assert.deepEqual(literals,[reply,reference],"Quickstart no longer matches saved sample 09");
  const demo=join(client,"quickstart");
  mkdirSync(demo);
  for(const name of ["moon.pkg","main.mbt"]) cpSync(join(example,name),join(demo,name));
  execFileSync("moon",["work","init","library","client"],{cwd:dir,stdio:"inherit"});
  execFileSync("moon",["test","--target","js","."],{cwd:client,stdio:"inherit"});
  for(const target of ["wasm","js"]){
    const run=()=>execFileSync("moon",["run","quickstart","--target",target],{
      cwd:client,encoding:"utf8"
    }).trim().split(/\r?\n/);
    const expected=[
      "rating is a number = true",
      "reference = "+reference,
      "rating matches reference = false",
      "C017 字段 rating 与参考答案不一致",
      'sample 09 reduced = {"rating":3}'
    ];
    const actual=run();
    assert.deepEqual(actual,expected,target);
    const readme=readFileSync(join(root,"README.md"),"utf8").replaceAll("\r\n","\n");
    assert.ok(readme.includes("\n"+actual.join("\n")+"\n"),"README quickstart output changed");
    // Follow the README exercise in this disposable copy only.
    const corrected=JSON.stringify({...JSON.parse(reply),rating:JSON.parse(reference).rating});
    save("quickstart/main.mbt",source.replace(reply,corrected));
    assert.deepEqual(run(),[...expected.slice(0,2),"rating matches reference = true"],target);
    save("quickstart/main.mbt",source);
    console.log("External MoonBit quickstart verified on "+target+" with both ratings");
  }
}finally{rmSync(dir,{recursive:true,force:true})}
