// Replay archived replies. Does not install dependencies or load weights.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { compare, createEngine } from "../../web/engine.mjs";
import { parseJsonl } from "../../web/samples.mjs";
import { cases, prompt, tasks, rule, system } from "../paired-run/cases.mjs";
import { read, digest, plan, inputs, confirmPlan } from "./study.mjs";

const mode = process.argv[2] ?? "--check";
assert.ok(["--check", "--write"].includes(mode), "Use --check or --write");
const freeze = confirmPlan();
assert.equal(freeze, "3f1e455727c68320a11e3f940c24510829f2391c44a28f4cbc46f5158210c251");
assert.equal(plan.system, system);
assert.equal(plan.a, prompt(tasks.ratings, "b"));
assert.ok(plan.b.startsWith(plan.a) && plan.b !== plan.a);
assert.equal(plan.rule, rule(tasks.ratings));
const previous = cases("ratings");
for (const row of inputs) {
  assert.ok(!previous.some(x => x.input === row.text || x.expected.id === row.expected.id));
}
const engine = createEngine(readFileSync(new URL("../../dist/promptkit.wasm", import.meta.url)));
assert.ok(engine.compile(plan.rule).ok);
const refs = parseJsonl(read("reference.jsonl"));
const ids = [...refs.keys()];
for (const text of refs.values()) assert.ok(engine.evaluate(text, text).ok);
const sha256 = {};
const stops = {};
const replies = ["a.jsonl", "b.jsonl"].map(name => {
  const file = read(name);
  const rows = parseJsonl(file);
  assert.deepEqual([...rows.keys()], ids, name);
  sha256[name] = digest(file);
  const counts = stops[name] = { eogToken: 0, maxTokens: 0 };
  for (const line of file.trimEnd().split("\n")) {
    const { stop } = JSON.parse(line);
    assert.ok(Object.hasOwn(counts, stop));
    counts[stop]++;
  }
  return rows;
});

function evaluate(set) {
  const select = map => new Map(set.map(id => [id, map.get(id)]));
  const [a, b] = replies.map(select);
  const format = compare(engine, a, b);
  const full = compare(engine, a, b, false, select(refs));
  const silent = full.regressions.filter(id => format.after.results.find(r => r.id === id).ok);
  const side = key => ({
    pass: full[key].passed,
    wrong: format[key].passed - full[key].passed,
    invalid: set.length - format[key].passed
  });
  const delta = full.after.passed - full.before.passed;
  assert.equal(delta, full.improvements.length - full.regressions.length);
  assert.equal(set.length, full.before.passed + full.improvements.length + full.unchangedFailures.length);
  return {
    pairs: set.length, a: side("before"), b: side("after"), delta,
    formatOnly: {
      a: format.before.passed, b: format.after.passed, ok: format.ok,
      improvements: format.improvements, regressions: format.regressions
    },
    improvements: full.improvements.length, regressions: full.regressions.length,
    both: full.before.passed - full.regressions.length, neither: full.unchangedFailures.length,
    silentRegressions: silent.length, ok: full.ok,
    ids: { improvements: full.improvements, regressions: full.regressions, silent }
  };
}
const all = evaluate(ids);
const groups = {};
for (const { name } of plan.groups) {
  const set = inputs.filter(x => x.group === name).map(x => x.id);
  assert.equal(set.length, 50);
  groups[name] = evaluate(set);
}
for (const key of ["delta", "regressions", "improvements", "pairs", "silentRegressions"]) {
  assert.equal(Object.values(groups).reduce((sum, g) => sum + g[key], 0), all[key]);
}
const texts = replies.flatMap(map => [...map.values()]);
const report = {
  freeze, sha256, stops, replies: texts.length, distinctTexts: new Set(texts).size, all, groups
};
const output = JSON.stringify(report, null, 2) + "\n";
if (mode === "--write") writeFileSync(new URL("results.json", import.meta.url), output);
else assert.equal(read("results.json"), output, "Recorded results differ from replay");
console.log(JSON.stringify({ ...report, groups: undefined }));
