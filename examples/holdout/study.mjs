// Deterministically render the pre-inference plan. No generation or network.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

export const read = name => readFileSync(new URL(name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
export const digest = text => createHash("sha256").update(text).digest("hex");
export const plan = JSON.parse(read("plan.json"));
export const inputs = plan.groups.flatMap(({ name, forms }, g) =>
  forms.flatMap((form, f) => plan.scores.map((_, i) => {
    const k = (g * 5 + f) * plan.scores.length + i;
    const id = "H" + String(k + 1).padStart(3, "0");
    const product = "P" + (9000 + (k * 317) % 1000);
    const [score, old, other] = plan.scores[(i + g + 3 * f) % plan.scores.length];
    const vars = { product, score, old, other };
    const text = form.replace(/\{(\w+)\}/g, (_, field) => {
      assert.ok(Object.hasOwn(vars, field));
      return String(vars[field]);
    });
    return { id, text, expected: { id: product, score }, group: name };
  }))
);
const jsonl = rows => rows.map(row => JSON.stringify(row) + "\n").join("");
export const files = {
  "sources.jsonl": jsonl(inputs.map(({ id, text }) => ({ id, text }))),
  "reference.jsonl": jsonl(inputs.map(({ id, expected }) => ({ id, text: JSON.stringify(expected) }))),
  "ratings.pcontract": plan.rule
};
export function confirmPlan() {
  assert.equal(inputs.length, 200);
  assert.equal(new Set(inputs.map(row => row.text)).size, 200);
  assert.equal(new Set(inputs.map(row => row.expected.id)).size, 200);
  for (const [name, content] of Object.entries(files)) assert.equal(read(name), content, name);
  const names = ["plan.json", "study.mjs", "generate.mjs", ...Object.keys(files)];
  const manifest = names.map(name => digest(read(name)) + "  " + name + "\n").join("");
  assert.equal(read("freeze.sha256"), manifest);
  return digest(manifest);
}
