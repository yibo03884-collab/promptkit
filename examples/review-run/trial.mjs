import {compare} from "../../web/engine.mjs";

// Only the saved, compact numerical rating example can be edited here.
// Reject a non-round-trippable record instead of reformatting unrelated values.
export function trialRating(engine,base,changed,refs,id,rating){
  if(!Number.isFinite(rating))throw Error("请输入数字评分");
  const raw=changed.get(id);
  const row=JSON.parse(raw);
  if(typeof row?.rating!=="number" || JSON.stringify(row)!==raw)
    throw Error("这条回复不适合试改评分");
  const copy=new Map(changed);
  copy.set(id,JSON.stringify({...row,rating}));
  return compare(engine,base,copy,true,refs);
}
