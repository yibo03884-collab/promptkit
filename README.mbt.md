# promptkit

Check saved model replies locally with MoonBit. Validate required fields and types, compare reference values, preview conservative repairs and locate regressions between two runs. No network access or model key is needed for validation.

## Installation

In a MoonBit project run `moon add yibo03884-collab/promptkit@0.3.0`. The example below uses the `src/contract` and `src/check` packages.

When a contract contains patterns, use `@check.compile_checked(source)` to validate the patterns as well as syntax and point to the start of each invalid expression. `@contract.compile_contract` still parses syntax only. String constraints on fields other than `string` or `any` now produce P006.

## Check a rating

The customer gave a product 3.5 stars. A model returned 3. The number passes the type check, but the reference reveals the mismatch.

Add the following imports to the consuming package's `moon.pkg` after adding the module. CI compiles these snippets in a separate client against the packaged library.

```moonbit nocheck
///|
import {
  "yibo03884-collab/promptkit/src/contract",
  "yibo03884-collab/promptkit/src/check",
} for "test"
```

Save this as `rating_test.mbt` and run `moon test`.

```moonbit nocheck
///|
test "rating must agree with the source" {
  let rule = "version 1\nfield rating number required"
  guard @contract.compile_contract(rule) is Ok(contract) else {
    abort("invalid contract")
  }
  let reply = "{\"rating\":3}"
  assert_true(@check.check(contract, reply).ok)
  guard @check.Reference::parse("{\"rating\":3.5}") is Ok(reference) else {
    abort("invalid reference")
  }
  assert_false(reference.check(reply).ok)
  assert_true(reference.check("{\"rating\":3.5}").ok)
}
```

Only the supplied fields are compared. Without a reference the checker cannot infer the real rating. A formatting repair cannot decide which of two conflicting numbers is correct.

## More examples

Run `moon run examples/quickstart` in the extracted source tree to reduce the failing reply to the field that differs. See the [full guide](https://github.com/yibo03884-collab/promptkit#readme) for the CLI, browser demo and recorded model replies.

Apache-2.0. See LICENSE and NOTICE.

## Conditional rules and replay search in 0.3.0

Declare all fields, then use `when all action=refund paid=true require reason /review/code` or `when any action=sale action=cancel forbid reason`. Conditions compare typed scalar fields. C018 reports missing fields and C019 reports forbidden ones. Existing contract files still work. If constructing a `Contract` record directly, add `conditions: []`.

Import `yibo03884-collab/promptkit/src/suite` for `@suite.shortest_replay(contract, sample, strings=true)`. The result carries `text`, `checked` and `complete` on success. Only a complete search establishes shortest length in Unicode scalars under object member deletion, array suffix deletion and optional string character deletion. Mismatched reference values (C017) are kept intact. Supply a single failing JSON object without wrappers, duplicate keys or snapshots. Larger cases can exhaust the search budget. The default fast minimizer remains available.
