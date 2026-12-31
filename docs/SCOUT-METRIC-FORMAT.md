# Local Scout business answer formatting

On December 30, 2026, Chat and the final Call transcript each improved from **20/100 to 100/100** on a focused browser check of business calculations and answer formats. No weights changed. These results measure the offline application with model fallback unavailable. See the [aggregate results](scout-metric-format-results.json).

## What went wrong

A request for just a number could return a full sentence, including currency symbols and extra commentary. A request for a particular number of decimals could cause the calculator to defer the entire question. In the baseline each mode returned 40 replies with the wrong format and had 40 missing or failed turns. All 80 counted as misses.

The calculator now reads a trailing format instruction only when it can resolve the complete business question and any requested symbol matches the metric. It rounds the original integer ratio directly to the requested precision, from zero to six places, preserving trailing zeros. For example, a return of 1.2497 rounds to 1.2 at one place. Rounding first to two places would give 1.25 and could incorrectly produce 1.3. The usual full answer stays available for questions without a formatting instruction. Explanations, actions, incompatible units and invalid amounts stay outside this shortcut.

## Measurements

| Offline browser run | Chat | Call transcript |
| --- | ---: | ---: |
| Baseline e3a9bc7 on seed 2605609469 | 20/100 | 20/100 |
| Same inputs after the repair | 100/100 | 100/100 |
| Held-out draw with seed 592326175 | 100/100 | 100/100 |
| Workplace tasks with seed 2616792839 | 100/100 | 100/100 |
| Technical release notes with seed 2205536633 | 100/100 | 100/100 |

Each business draw included 20 unformatted controls and 20 each for short answers, bare numbers, fixed precision and required symbols. The 20 controls remained correct. The calculator receives the question alone. The evaluator builds its references independently with bounded integer remainders and compares replies exactly. The two draws vary numbers and precision within the same structures. The release-note checks cover grouping and wording for structured commits. The workplace checks cover assignments, HTTP error counts, profit and list edits. Both suites check persistent workspace state after reload.

The validator checked for duplicate stems across the new sets and against the prior archive, replay, training splits and earlier generated inputs. The calculator's answer or deferral stayed identical on 11,700 archived inputs, 117 earlier replay inputs and 400 earlier generated questions. A temporary three-way merge of the local calculator with 74f2118 also matched on all 11,817 archive and replay inputs and passed both new business draws. The combined source remained read-only.

All 1,232 regression checks and 23 simulated voice conversation checks passed. Separate simulated calls verified file context, shared history, hangup and a single final transcript dispatch with streaming enabled. They used synthetic signals and local fixtures.

The [earlier application replay](SCOUT-COUNT-TRANSFER.md) remains 114/117 per mode. The world history, public relations and econometrics misses remain open. No model ran or trained in this cycle. The original broad assessment and [model comparison](SCOUT-UPGRADE-TRIAL.md) were not rescored. The 27B candidate and experimental stop classifier remain disabled. There is no new microphone, hosted or Grok Bot result.

## Reproduction

Use the local data variables from [the upgrade trial](SCOUT-UPGRADE-TRIAL.md) and a fresh output directory. The original local logs are in /private/tmp/scout-format-e3a9bc7.N0nuw07O. Keep the complete baseline log even when its strict full-score assertion fails.

```sh
export PRIOR=/private/tmp/scout-transfer-a09ed26.BuqNLjoo/app
export OUT=$(mktemp -d)
mkdir "$OUT/before" "$OUT/after" "$OUT/holdout"
echo '{"seed":2605609469,"workflow":2616792839,"writing":2205536633}' > "$OUT/seeds.json"
# Use the new test generator with the unmodified e3a9bc7 application first.
node tests/scout-metric-format.cjs "$OUT/before" 2605609469
# Run the rest with the repaired application.
git hash-object src/features/scout/scout-utilities.js > "$OUT/source.hash"
node tests/scout-metric-format.cjs "$OUT/after" 2605609469
node tests/scout-metric-format.cjs "$OUT/holdout" 592326175
node tests/scout-workplace.cjs fresh 2616792839 "$OUT/workflows.jsonl"
node tests/scout-workplace.cjs releases 2205536633 "$OUT/writing.jsonl"
node tools/scout-lab/array-ratio-report.cjs "$OUT" "$PRIOR" metric-format
```
