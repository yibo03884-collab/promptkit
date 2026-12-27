// Optional. The output directory must not exist. Never rewrites the recorded runs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { plan, inputs, confirmPlan } from "./study.mjs";

const [weights, output, dependencyRoot] = process.argv.slice(2);
if (!weights || !output) throw Error("node generate.mjs weights.gguf new-directory [dependency-root]");
console.log("Frozen plan", confirmPlan());
const hash = createHash("sha256");
for await (const chunk of createReadStream(weights)) hash.update(chunk);
assert.equal(hash.digest("hex"), plan.model.sha256, "Wrong model");
const require = createRequire(dependencyRoot ? resolve(dependencyRoot, "package.json") : import.meta.url);
const { getLlama, LlamaChatSession } = await import(pathToFileURL(require.resolve("node-llama-cpp")).href);
const llama = await getLlama({ gpu: plan.backend, build: "never", progressLogs: false });
try {
  const model = await llama.loadModel({ modelPath: weights });
  const context = await model.createContext(plan.context);
  const width = plan.context.sequences;
  const sequences = Array.from({ length: width }, () => context.getSequence());
  console.log("Runtime", process.version, llama.gpu, model.gpuLayers, width);
  assert.equal(llama.gpu, plan.backend);
  mkdirSync(output);
  for (const key of ["a", "b"]) {
    for (let i = 0; i < inputs.length; i += width) {
      const batch = await Promise.all(inputs.slice(i, i + width).map(async ({ id, text }, j) => {
        const session = new LlamaChatSession({
          contextSequence: sequences[j], systemPrompt: plan.system
        });
        try {
          const answer = await session.promptWithMeta(plan[key] + plan.separator + text, plan.settings);
          return { id, text: answer.responseText, stop: answer.stopReason };
        } finally {
          session.dispose({ disposeSequence: false });
          await sequences[j].clearHistory();
        }
      }));
      appendFileSync(join(output, key + ".jsonl"), batch.map(r => JSON.stringify(r) + "\n").join(""));
      console.log(key, i + batch.length);
    }
  }
} finally {
  await llama.dispose();
}
