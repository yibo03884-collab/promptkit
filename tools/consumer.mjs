// Spin up a separate local MoonBit module, importing promptkit via a local moon.work workspace.
import {mkdtempSync,writeFileSync,rmSync,mkdirSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
const dir=mkdtempSync(join(tmpdir(),"pk-consumer-"));
const root=fileURLToPath(new URL("../",import.meta.url)).replaceAll("\\","/");
try{
  const client=join(dir,"client");
  mkdirSync(client);
  mkdirSync(join(dir,"library"));
  for(const item of ["moon.mod","src"]) cpSync(join(root,item),join(dir,"library",item),{recursive:true});
  const save=(file,data)=>writeFileSync(join(client,file),data);
  save("moon.mod",'name = "sample/client"\nversion = "0.1.0"\nimport { "promptkit/promptkit@0.2.17", }\n');
  save("moon.pkg",'import {\n  "promptkit/promptkit/src/contract",\n  "promptkit/promptkit/src/check",\n  "promptkit/promptkit/src/suite",\n} for "test"\n');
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
  execFileSync("moon",["work","init","library","client"],{cwd:dir,stdio:"inherit"});
  execFileSync("moon",["test","--target","js","."],{cwd:client,stdio:"inherit"});
}finally{rmSync(dir,{recursive:true,force:true})}
