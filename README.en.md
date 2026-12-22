# promptkit

Compare saved model outputs locally. A better aggregate pass rate can hide a new failure. The included example improves from two to three passing orders out of four, yet order 04 changes from a number to a string. The comparison returns exit code 1 for that regression.

[中文](README.md) · [Test methodology](docs/validation.md) · [Paired fixtures](examples/compare/)

## Open the standalone demo

[Download the single HTML file](dist/promptkit.html) using GitHub’s **Download raw file** button, then open it in a modern browser. The demo includes four paired examples, the WebAssembly engine and attribution notices. No development tools are required.

## Run

Use Node.js 18 or later from the repository root. No model, network connection, or package installation is needed.

```sh
node tools/serve.mjs
```

Open [the local workbench](http://127.0.0.1:8787/web/index.html) or build a standalone page with `node tools/offline.mjs promptkit.html`. The UI and diagnostics are in Chinese. The browser runs a MoonBit WebAssembly module in a worker. Nothing is uploaded. Keep exported reports private if your input is sensitive.

```sh
node tools/promptkit.mjs examples/contract/news.pcontract examples/samples/good.json --json
node tools/promptkit.mjs --suite examples/regression examples/contract/review.pcontract
node tools/promptkit.mjs --compare examples/compare/v1 examples/compare/v2 examples/compare/receipt.pcontract --json
```

Single and suite modes fail on any error. Comparison fails only for a pass that became a failure. Both directories must contain the same nonempty set of visible filenames. The last two examples intentionally return 1. Add --strict to catch newly introduced errors in samples that already failed. It compares the multiset of error codes and messages, ignoring positions. Use --summary for aggregate counts without names, messages or output text. The browser exports this compact report by default. Invalid input paths, pairing errors and invalid contracts return 2.

## Contracts

```text
version 1
field /order/id string required
field /order/total number required min 0
field status string required enum paid,pending
```

Plain field names are literal. Leading slashes select JSON Pointer paths, including array indices. Numbers use double precision and inclusive limits. The engine checks structure, types, enums, length, regular expressions, forbidden words and snapshots. It does not judge semantics. Recognized wrappers are warnings. Inspect suggested edits before using them. Reduction first tries removing lines and then tries up to 96 structural edits on object members and trailing array elements. It preserves the diagnostic multiset. Reduced text is not anonymized.

## Build and verify

```sh
moon test --target js
moon build --target js --release
moon build cmd/browser --target wasm --release
node tools/sync-dist.mjs --check
node tools/offline.mjs --check
node --test tools/integration.test.mjs
node tools/consumer.mjs
```

Use moon 0.1.20261207 for byte comparisons. The separate consumer demonstrates local integration through a MoonBit workspace. The test corpus and schema validator used by tools/benchmark.mjs are optional and are not bundled.

Apache-2.0. Retain [LICENSE](LICENSE), [NOTICE](NOTICE) and [upstream notices](third_party/moonbit-core/) with distributed builds.
