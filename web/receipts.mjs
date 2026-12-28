// One pass through the published MoonBit engine. The strict view additionally
// rejects the existing C002 wrapper warning. Neither view repairs a reply.
export function inspectReceipts(engine, bundle) {
  const compiled = engine.compile(bundle.rule);
  if (!compiled.ok) throw Error("收货规则无法编译");
  const ids = new Set();
  return bundle.rows.map(row => {
    if (!row.id || ids.has(row.id)) throw Error("收货单编号缺失或重复");
    ids.add(row.id);
    const inspect = text => {
      const result = engine.evaluate(text, JSON.stringify(row.expected));
      return {
        format: result.formatOk, match: result.ok,
        wrapped: result.diagnostics.some(d => d.code === "C002"),
        codes: result.diagnostics.map(d => d.code)
      };
    };
    return {...row, old:inspect(row.a), next:inspect(row.b)};
  });
}

export function receiptView(rows, strict) {
  const buckets = {lost:[], fixed:[], failed:[], kept:[]};
  const passes = r => r.match && !(strict && r.wrapped);
  for (const row of rows) {
    const a = passes(row.old), b = passes(row.next);
    const status = a ? (b ? "kept" : "lost") : (b ? "fixed" : "failed");
    buckets[status].push({...row, status, aPass:a, bPass:b});
  }
  const {kept, lost, fixed, failed} = buckets;
  return {buckets, before:kept.length+lost.length, after:kept.length+fixed.length,
    hidden:lost.filter(r => r.next.format && !(strict && r.next.wrapped)).length,
    total:kept.length+lost.length+fixed.length+failed.length};
}
