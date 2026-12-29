# promptkit

[200 warehouse receipts](examples/receipts/) show why the input policy matters. With raw JSON required, 135 earlier replies pass versus 82 later ones. Allowing fences changes that to 142 and 156. The same 400 recorded responses produced identical decisions with Python jsonschema under matching policies and reference data. Use `--reject-wrappers` on checks, suites, cleanup or comparisons to turn C002 into an error. See the [pytest fixture](integrations/pytest/) and [Neovim integration test](integrations/neovim/).

[Separate accepted records from unresolved replies](examples/receipts/). With wrapper rejection and reference checks enabled, 82 of 200 candidate replies passed unchanged. Removing wrappers and rechecking admitted another 74. The review file retains the 44 unresolved originals, including R067. This replay measures records, not time saved.

[Five refund cases](examples/policy/) demonstrate conditional fields, batch cleanup (`--clean`), exhaustive deletion search within a budget (`--shortest`), and editor diagnostics (`promptkit-lsp --stdio`).

Compare saved model outputs locally. A better aggregate pass rate can hide a new failure. The included example improves from two to three passing orders out of four, yet order 04 changes from a number to a string. The comparison returns exit code 1 for that regression.

[中文](README.md) · [Test methodology](docs/validation.md) · [Paired fixtures](examples/compare/)

**[Download the interactive demo in Chinese](https://github.com/yibo03884-collab/promptkit/raw/refs/heads/main/dist/promptkit-demo.zip)** and extract the ZIP. Open `demo.html` in a browser. It includes the full workbench and the recorded run, all offline. Compare the two versions, then edit a copy and check again. The order example is synthetic. The other two scenarios each show a deliberately selected regression and improvement from the recorded run. The 50% shown is for those pairs only.

![A new prompt fixes one price but breaks the other. An edit to a copy passes both checks.](docs/demo.gif)

**Check one spreadsheet.** Click **试算 200 组** to replay the [200 scores](examples/holdout/scores.csv), then **H082** for the source review. For your own data, open **用一张表，批量核对两版回答**, paste four columns with the header `id,expected,before,after` and click **核对整张表**. You can also run `node tools/promptkit.mjs --sheet number examples/holdout/scores.csv --summary`. The sample returns 1 for three regressions. [Guide and input limits](docs/try.md#english)

To [try your own data](docs/try.md#english), open **用自己的两版回答试试**. Paste the reference, old answer and new answer, then press **核对这条**. Inputs stay local. [Feedback](https://github.com/yibo03884-collab/promptkit/issues/new?template=trial.yml) is optional and public. Please leave out sample data.

## More passes, three new mistakes

A prompt change raised the pass count from 178 to 185 on [200 new synthetic product reviews](examples/holdout/). The same local model answered each review once per prompt. Ten answers improved, three regressed and twelve failed both times. All three new mistakes passed the structural rules. In H082 the new answer matched the service rating of 4 instead of the product rating of 1.5. In H061 the evidence was inconclusive.

Open the demo and select **体检报告** for the offline report. In the workbench, select **版本对比 → 试用 200 组实测** to replay the 400 replies. For your own files, see the [report guide](docs/health.md). The CLI defaults to aggregate counts. Use `--details` only if the report may include private source text and field values.

The [ratings ledger](integrations/ratings-ledger/) is a separate MoonBit application built by this project's maintainers. It replays 100 earlier replies using the local workspace by default. Pass `--registry` to test the 0.3.0 package from Mooncakes. Both lists contained 34 low scores, but three one-star reviews would have gone to the wrong product. This simulated workflow sends no tickets.

## Install and try it

Install the [MoonBit toolchain](https://www.moonbitlang.com/download/) and check `moon version --all`. This release was verified with `moonc v1.0.0-rc3`. Extract the [source archive](https://github.com/yibo03884-collab/promptkit/archive/refs/heads/main.zip) and run `moon run examples/quickstart` in the directory containing `moon.mod`. The expected C017 diagnostic identifies an incorrect rating.

To install from Mooncakes in your own project, run `moon add yibo03884-collab/promptkit@0.3.0` and follow the library example below.

[Mooncakes](https://mooncakes.io/docs/yibo03884-collab/promptkit) · [Library example](README.mbt.md) · [Independent client](examples/quickstart/) · [CI](https://github.com/yibo03884-collab/promptkit/actions/workflows/stable_check.yml)

## Replay 1,200 recorded replies

Two sizes of Qwen2.5 Instruct each answered 300 synthetic inputs with two prompts. The detailed prompt passed 520 of 600 checks, up from 423, but 12 previously correct answers failed. Seven of those still passed structural checks. Across both prompts, 129 structurally valid replies disagreed with the reference fields. The 1,200 replies contain 675 distinct texts.

[Download the offline report in Chinese](https://github.com/yibo03884-collab/promptkit/raw/main/docs/paired-run.html) or inspect the [data and procedure](examples/paired-run/). Recompute the scores locally without installing a model.

```sh
node examples/paired-run/report.mjs --check
```

## Run the MoonBit example

From the root of the source checkout, run the [quickstart](examples/quickstart/main.mbt) with MoonBit. The default Wasm target needs no browser, Node.js or model key.

```sh
moon run examples/quickstart
```

Sample 09 has a numeric rating of 3. The type check succeeds. Comparing it with the reference of 3.5 reports C017. The example removes unrelated fields and prints `sample 09 reduced = {"rating":3}`. In a copy of the example, change the rating in `reply` to 3.5 and run it again. The reference check now passes. See the [local workspace guide](examples/quickstart/) for use from a second module.

## Why two 50% pass rates can hide a regression

In the [offline workbench](dist/promptkit.html), choose **版本对比 → 样本、契约与严格模式 → 试试订单号对比**. Order 02 improves from `45X` to `456`, while order 01 changes from `123` to `12X`. Both versions pass one out of two samples. The tool flags the new failure and leaves the original text intact. This demo checks only the three-digit format. Use a reference to verify the actual number.

The example uses `^[^\D]{3}$`, equivalent to `^[0-9]{3}$`. The ASCII classes `\d`, `\w`, `\s` and their complements `\D`, `\W`, `\S` work inside and outside brackets. A range requires single-character endpoints. Write `[A\d-]` for A, digits or a literal hyphen. A range such as `[A-\d]` now reports C011.

## Review conflicting amounts

Open the [offline workbench](dist/promptkit.html) and choose **版本对比 → 看看金额冲突**. The first simulated reply contains `{"金额":"89"},"金额":99`. Even with 89 as the reference, the workbench preserves the entire reply for review (C014). It converts `"36"` to a number in the second reply and checks the copy again. Choose **逐条核对** to inspect the remaining conflict.

## Find the first changed digit

Open the [offline workbench](dist/promptkit.html) and choose **单条检查 → 金额差一位**. The [simulated order](docs/snapshot.png) shows 89.99 instead of 89.90. Select **定位首处差异** to highlight the last digit, or **改回 89.90 并复查** to recheck the original amount. This shortcut applies only to the bundled example.

Declare one `snapshot` per contract. C009 reports the first mismatch using one-based lines and Unicode code point columns. CRLF and LF compare equal and trailing newlines are ignored. Spacing and key order still matter. Use a reference to compare only selected fields.

Paste a one-line JSON object directly after `snapshot` to preserve the JSON escapes inside strings. For example, copy the object below verbatim into the output box. It passes. Changing `\n` to `\\n` changes a line break into a literal backslash and n, so the check fails.

~~~text
version 1
field note string required
snapshot {"note":"他说\"收到\"\n保存到 C:\\temp"}
~~~

If you enclose the entire snapshot in double quotes, escape its contents one additional time.

## Review failures by cause

In the [offline workbench](dist/promptkit.html) select **版本对比 → 核对实测回复**. The [review dialog](docs/failure-review.png) opens on the rating mismatch in reply 09. Of 20 candidate replies, 11 failed. Reply 20 has both a length and a type error. A reply counts once within each cause.

After comparing your own files, choose **逐条核对**. New failures appear first, followed by existing failures with new errors and other persistent failures. Preview mode lists only the remaining failures. The download contains all raw candidate replies in the selected group in candidate order, with just id and text. Comparing this subset again requires matching IDs in the baseline and any reference file.

Choose **手动修改** on a failed reply, edit the output, then select **复查并保存到副本**. The workbench retains the draft on failure and only updates the copy if the reply passes the same rules and any reference for that ID. [See the rating example](docs/review-edit.png). Without references, passing confirms only the rules. Undoing a manual edit preserves other automatic repairs.

**返回原结果** temporarily shows the original results. Select **查看修改副本** to resume. When changing inputs, rerunning a comparison or switching modes, the current tab keeps up to three distinct edited copies in memory. Select **找回副本** in the [recovery bar](docs/recovery.png) to recheck and restore one. Unchanged runs do not displace edited copies. **移除这份暂存** removes only the selected in-memory entry.

Reloading or closing the tab clears these copies. Use **保存进度** to download a progress file first. Saving from the review queue also records your current filter and sample.

Reopen the workbench, select **版本对比 → 打开进度** and choose promptkit-review.json. The workbench revalidates the inputs and corrections before [restoring progress](docs/review-progress.png). Saving is manual. Progress files contain both sets of raw replies, rules, optional references and accepted changes, so keep them private. Unverified drafts are excluded. Use the default JSON summary for counts only.

### Recover the valid part of an older review

Select **版本对比 → 样本、契约与严格模式 → 试试恢复旧进度**. The sample contains three edited order numbers. The current checker rejects `45X`. Select **恢复通过的修改** to keep the other two corrections. The second order returns to its original reply, `45`, for review. Cancel or press Escape to leave the current comparison untouched.

Manual edits must pass the rules and any references again. Automatic edits must match the recomputed result exactly. You can save a new file without the rejected edits. If the saved position is unavailable, the workbench asks before returning to the comparison. Unknown IDs, conflicting edits and files with no usable corrections among the saved edits are rejected.

## Preview batch repairs offline

Download the [workbench](dist/promptkit.html), open it locally and select **版本对比 → 试修并复查**. In the four-order demo, changing the string "5" to the number 5 brings the copy from three passes to four. **返回原结果** restores the original comparison. [See the preview](docs/repair-preview.png).

Only failed samples that pass a fresh check against the same contract and optional reference change. Without references, passing only confirms the rules. The default JSON report contains counts, including the original summary under preview.original. **下载副本（含原文）** separately saves all candidate outputs in candidate order as JSONL with only id and text. This file contains raw data and can be reimported.

### Decimal precision

From the default comparison, choose **试试长小数 → 试修并复查** to see [two simulated amounts](docs/precision.png). The copy unquotes "89.90" and keeps the trailing zero. It leaves "89.900000000000001" quoted because a double would round it to 89.9.

MoonBit callers can preflight a numeric string with @check.is_repairable_number(raw). Converting strings and inserting number defaults requires a finite value within ±(2^53−1) and an equal decimal value after a Double round trip. The exponent limit for decimal comparison also applies. This guard does not change how existing numeric fields or min/max bounds use double precision.

## Missing fields on an already failing row

In [this order](examples/missing-fields/), the first output lacks the order ID and the second lacks both ID and amount. Both pass rates are zero. Strict comparison blocks the newly missing amount. The report lists both missing fields even though they share a source position.

    node tools/promptkit.mjs --compare examples/missing-fields/before.jsonl examples/missing-fields/after.jsonl examples/missing-fields/rule.pcontract --reference examples/missing-fields/expected.jsonl --strict

Expect exit code 1. Invalid UTF-8 files, duplicate top-level JSONL keys and unpaired surrogates in decoded IDs or text stop the run with exit code 2. Malformed model JSON inside valid text remains a sample failure.

## Try a rating correction offline

Download the [standalone replay](docs/review-run.html) with **Download raw file** and open it locally. Click **按原评分复查** to check the original ratings, then **试改为 3.5 分** to change review 09 on a copy. The detailed prompt now passes 10 of 20 checks instead of 9, while three regressions remain. The saved records and original totals stay intact. The same demo opens from **体验评分复查** in the [workbench](dist/promptkit.html).

## A recorded model run

Two prompts produced 40 local Qwen replies on 20 fictional product reviews. The longer prompt removed the formatting wrappers, yet three previously passing summaries became too short. Review 09 passed both checks despite a changed rating. Download the [offline replay](docs/review-run.html) or inspect [the prompts and unedited response text](examples/review-run/).

## Verify expected fields

Open the [offline report](docs/review-run.html) and click **按原评分复查** to recheck the same 40 responses with a supplied rating for each review. Four replies now regress, including review 09. The original structural check caught three.

    node tools/promptkit.mjs --compare examples/review-run/a.jsonl examples/review-run/b.jsonl examples/contract/review.pcontract --reference examples/review-run/ratings.jsonl --strict --summary

For a single output, --reference takes a JSON object with scalar values such as {"rating":3.5,"/items/0/id":"A"}. For --suite and --compare use a directory or JSONL file with matching IDs and one reference object per entry. Only selected fields are compared. Values retain their type and JSON numbers are compared by decimal value within the parser's supported range. Invalid references stop the run with exit 2. Repairs are rechecked against references. With references, `minimal` preserves both sets of diagnostics. The optional `referenceExcerpt` reproduces a value mismatch under the reference check alone and may omit contract fields. Both use up to 96 structural deletion attempts each and return `null` if no shorter sample is produced. Both can contain sensitive input. Use `--summary` to share counts only. See the MoonBit function @check.check_reference in [the external client test](tools/consumer.mjs).

## Open the standalone demo

[Download the single HTML file](dist/promptkit.html) using GitHub’s **Download raw file** button, then open it in a modern browser. The demo includes four paired examples, the WebAssembly engine and attribution notices. No development tools are required.

On the first tab click **开始核对** to compare original and transcribed orders by exact ID. A02 reads 63.80 instead of 36.80. The report separates changed amounts, missing IDs and extra IDs. Row order is irrelevant. Equivalent decimal spellings compare equal. Duplicate IDs or invalid amounts block the comparison. The supplied original determines what counts as correct.

    node tools/promptkit.mjs --reconcile examples/compare/original.tsv examples/compare/output.tsv --summary

After reconciliation, click **保存核对报告** to preview and download a standalone HTML report. It contains counts only by default. Select **包含订单号和金额明细** to include identifiers and original, initial and current amounts. Reopening the dialog resets this choice. Undo affects the counts. Editing either table manually starts a new comparison. [Example report](docs/order-report.html).

Click **看金额对调示例** to see two swapped amounts. Both totals equal 152.20. One order is overstated by 16.30 and another understated by 16.30. To review both amounts, click **批量更正**, select **全选**, then click **确认更正 2 笔**. Only selected amounts change. Missing and extra IDs stay unresolved. The workbench rechecks the full table. **撤销上一步** undoes one operation, including a whole batch. Manual edits, replacing the tables or reloading the page clear the history. The command below exits with code 1.

    node tools/promptkit.mjs --reconcile examples/compare/original.tsv examples/compare/swapped.tsv --json

The MoonBit API `@suite.reconcile_orders` compares pairs of ID and amount strings in integer cents. Each row reports the observed amount minus the original as a decimal string. Extra orders contribute to `totals.over` and missing orders to `totals.under`. The summary excludes IDs and amounts.

The example intentionally exits with 1. Matching tables exit with 0 and invalid input with 2. Omit --summary to see discrepancies. Use --json for the complete report including identifiers and amounts.

The **订单检查** tab checks order IDs and amounts locally. Click **一键修复并复查** to fix the quoted number in the sample. Use **粘贴我的订单** for up to 500 two-column rows of IDs and nonnegative amounts in yuan, with up to 12 digits before the decimal point and two after. Duplicate IDs, missing values and ambiguous amounts require manual review. Only formatting is checked. Switch to **版本对比** for paired regression testing.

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

Single and suite modes fail on any error. Comparison fails only for a pass that became a failure. Directory pairs must contain the same nonempty set of visible filenames. The last two examples intentionally return 1. Add --strict to catch newly introduced errors in samples that already failed. It compares the multiset of error codes and messages, ignoring positions. Use --summary for aggregate counts without names, messages or output text. The browser exports this compact report by default. Invalid input paths, pairing errors and invalid contracts return 2.

## UTF-8 files with a byte order mark

The CLI and browser accept UTF-8 contracts, references and sample files with or without a leading BOM. A file signature does not affect a snapshot. Inside a string, U+FEFF is data. The same applies at the start of a reply stored in a JSONL `text` field. The browser labels changed U+FEFF characters in the diff and keeps the original text in saved progress.

## One file per version

Pass a UTF-8 .jsonl file in place of either directory in --compare or the directory in --suite. The browser accepts one .jsonl file per version. Try [v1](examples/compare/v1.jsonl) and [v2](examples/compare/v2.jsonl) with the default contract. The second file is reversed to demonstrate pairing by exact ID.

    {"id":"order-01.json","text":"{\"amount\":9}"}
    {"id":"order-02.json","text":"unfinished reply\n{"}

Each line needs a unique nonblank string id without control characters and a string text containing the raw reply. Empty or malformed replies are evaluated. Blank lines, invalid records, duplicate IDs and unmatched IDs stop the run. In a mixed comparison, IDs must match filenames including extensions.

## Contracts

```text
version 1
field /order/id string required
field /order/total number required min 0
field status string required enum paid,pending
```

Plain field names are literal. Leading slashes select JSON Pointer paths, including array indices. Escape `~` as `~0` and `/` as `~1`. For example, `/a~1b/~01` selects the number in `{"a/b":{"~1":2}}`. Invalid escapes are configuration errors in both contracts and references. Numbers use double precision and inclusive limits. The engine checks structure, types, enums, length, regular expressions, forbidden words and snapshots. It does not judge semantics. Recognized wrappers are warnings. Inspect suggested edits before using them. Reduction first tries removing lines and then tries up to 96 structural edits on object members and trailing array elements. It preserves the diagnostic multiset. Reduced text is not anonymized.

In 0.3.0, add `conditions: []` to hand-built `Contract` records. Standalone sequences of concatenated literals such as `truefalse` now raise C014. Prose such as `truefalse examples` remains a warning. Bare assignments to declared or repeated top-level keys are treated as ambiguous. Detection uses colons. An equals sign or an unknown bare key without a comma can still be interpreted as commentary.

In 0.2.25, string constraints (`enum`, `minlen`, `maxlen`, `pattern` and field-level `banned`) require `string` or `any` and only apply to strings. In a field list, quote individual items if needed. Empty comma-separated entries are ignored. Patterns support `\uXXXX` and valid surrogate pairs. Use `@check.compile_checked` for contract diagnostics including pattern positions. A detached quoted key, even in commentary, can raise C014. The checker cannot interpret contradictions expressed in prose.

After restoring a comparison with references, select the source files again to inspect the evidence. This preserves accepted edits and undo history. The progress file omits the source files.

## Build and verify

Run the full checks in a source checkout. `python tools/check-engines.py` compares JS and Wasm reports on 20 fixtures, then replays all seven reduced failures. Pass `--timing` to measure the suite locally. `python tools/check-npm-package.py` checks local README targets and runs examples from an offline npm archive using Python 3.12 or later.

```sh
moon test --target js
moon build --target js --release
moon build cmd/browser --target wasm --release
node tools/sync-dist.mjs --check
node tools/offline.mjs --check
node --test tools/integration.test.mjs tools/health.test.mjs tools/release.test.mjs
node tools/consumer.mjs
```

Use moon 0.1.20261218 for byte comparisons. The separate consumer demonstrates local integration through a MoonBit workspace. The test corpus and schema validator used by tools/benchmark.mjs are optional and are not bundled.

After editing the interactive demo or its embedded reports run `node tools/demo.mjs` and `python tools/demo-zip.py --write` to refresh the download.

With Python 3, run `python tools/check-package.py` to verify the archive contents, run the extracted tests and exercise the package guide in an independent client. This does not publish anything.

Apache-2.0. Retain [LICENSE](LICENSE), [NOTICE](NOTICE) and [upstream notices](third_party/moonbit-core/) with distributed builds.
