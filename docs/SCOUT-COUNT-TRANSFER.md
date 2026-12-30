# Local Scout arithmetic and code checks

On December 30, 2026 the local application improved from **96 to 114 correct answers out of 117** in each mode. The 9B model weights stayed unchanged. This cycle used the release at a09ed26 as a starting point. No production changes were made.

## What improved

The built-in calculator can now answer questions about small integer arrays. It recognizes a restricted set of array literals, ranges, callback arithmetic, filtering, mapping, slicing, selection and reductions. It parses these expressions without running user code. Unsupported syntax, unsafe integers, nonintegral results and ambiguous options fall through to regular reasoning. An explicit request to explain code also falls through.

For counts, the calculator requires a stated total, the first group and a description of the remainder. It checks whether the question asks for the first group or the remainder. It counts an included subgroup once and declines conflicting units and impossible subgroup sizes.

## Evidence and limitations

| Browser evaluation | Chat | Call transcript |
| --- | ---: | ---: |
| Previous sample with 9B, before these calculations | 96/117 | 96/117 |
| Same sample through the revised application | 114/117 | 114/117 |
| Separate generated calculation questions | 100/100 | 100/100 |
| New local workplace tasks with persistence checks | 100/100 | 100/100 |

The replay used the [same 117 inputs](SCOUT-UPGRADE-TRIAL.md) in each mode. Each mode sent 77 questions to the local reasoning service. The calculator answered the other 40 questions without a model call. Those 40 had scored 22/40 using the earlier model route. The revised application preserved all 22 and fixed 18, split evenly between business and code. All 117 produced replies, with no disagreement between modes. Three previously missed questions remained incorrect, one each in world history, public relations and econometrics.

The [validation results](scout-count-results.json) retain all 40 unmatched model requests in each mode. This is an application replay with different routing. It does not qualify a model for promotion. The 27B candidate and experimental speech classifier remain disabled.

The separate set used seed 44204478. It has 20 examples each of range counts, filtered sums, first matching indices, included subgroups and partitions. The evaluator checked for repeated question stems after lowercasing, removing whitespace and stripping answer options. It checked the archived 11,700 questions, the model comparison, the local training split and both validation splits. The new cases vary inputs within five structures. They do not measure general software engineering or business judgment.

The workplace run used seed 2678298887 with 25 examples each of assignments, HTTP log counting, gross profit and list edits. Both channels used isolated browser storage. Call started at the final transcript. There were no real account actions, microphone measurements or hosted requests.

The deterministic answer function returned identical results, including deferrals, before and after the change on the 11,700 archived inputs. No full rerun of those models was performed. The original 1,700-question assessment remains at 1,375 for Chat and 1,374 for Call. All 1,227 Node checks in this cycle passed.

## Reproduction

Use the environment variables from [the model trial](SCOUT-UPGRADE-TRIAL.md) with the original private input files available. The comparison below uses the original local 9B profile without an adapter. Run one local model at a time. Keep archived logs unchanged. The original output of this cycle is in /private/tmp/scout-transfer-a09ed26.BuqNLjoo on the test Mac.

```sh
OUT=$(mktemp -d)
PRIOR="$LAB/matched"
node tests/scout-count-transfer.cjs sample "$OUT" 44204478
node tests/scout-count-transfer.cjs replay "$OUT" "$PRIOR"
node tests/scout-workplace.cjs fresh 2678298887 "$OUT/workflows.jsonl"
mkdir "$OUT/app"
cp "$PRIOR/manifest.json" "$OUT/app/manifest.json"
git hash-object src/features/scout/scout-utilities.js > "$OUT/app/utility.hash"
SCOUT_GGUF=/private/tmp/scout-rematch-8ace8e9/qwen35-q6.gguf node tools/scout-local.mjs tools/scout-lab/model-trial.cjs run "$OUT/app"
node tools/scout-lab/count-report.cjs "$PRIOR" "$OUT"
```
