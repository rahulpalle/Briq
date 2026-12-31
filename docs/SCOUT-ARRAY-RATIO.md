# Local Scout array searches and decimal rounding

On December 30, 2026, the offline application on the isolated repair branch improved from **32/100 to 100/100 in each mode** on a targeted set. Both Chat and the final Call transcript also passed 100/100 on a separate random draw and 100/100 on fresh workplace tasks. [Aggregate results](scout-array-ratio-results.json) include gains, losses, failed turns and previous correct and missed groups.

## What changed

The existing bounded parser now supports forward and reverse index searches, including negative starting positions, and the numeric results of find, findLast and findLastIndex. It parses only the allowed integer expressions. No question is executed as JavaScript. A missing value, unsupported expression or ambiguous choice still defers to the usual route.

Business metrics now use integer cents and ratios, rounding once to two decimal places with ties away from zero. Previously, subtracting nearly equal floating-point amounts could turn a small margin into zero or display negative zero. For example, $200 revenue and $199.99 in costs give a gross margin of 0.005%, displayed as 0.01%.

## Measurements

| Browser test | Chat | Call transcript |
| --- | ---: | ---: |
| Unchanged baseline 6dc6b90 on seed 348351007 | 32/100 | 32/100 |
| Same inputs with the repair | 100/100 | 100/100 |
| Held-out draw with seed 3622175962 | 100/100 | 100/100 |
| Persisted local tasks with seed 175417783 | 100/100 | 100/100 |

The paired run kept all 32 earlier successes. Each mode gained 60 JavaScript searches and eight business calculations, including six margins and two acquisition costs. The baseline retained all 30 failed or missing replies per mode as misses. There were none after the repair. Half the code questions required an exact option label. The second draw used the same five structures. The validator checked both draws and the new tasks against each other, the archived inputs, the earlier 117 cases, local training and validation splits, and earlier generated sets. The reference answers use independent bounded loops and integer arithmetic. The browser receives just the question.

No model ran or trained in this cycle. These are offline application results without model fallback. The calculator returned the same answer or deferral on all 11,700 archived inputs and on the 117 earlier replay inputs. That includes prior successes and mistakes. The earlier application replay remains 114/117 in each mode, with world history, public relations and econometrics unresolved. The historical 1,700-question assessment and [model comparison](SCOUT-UPGRADE-TRIAL.md) were not rescored. The 27B candidate and experimental stop classifier remain disabled.

All 23 simulated voice conversation checks passed, including interruptions, cancellation and preserving queued work. Real microphones, hosted services and external deliveries were outside this test. The first regression run lacked the optional PGlite dependency. With the locally available locked version 0.6.4 supplied through NODE_PATH, all 1,230 checks passed. A temporary three-way merge with 74f2118 matched the isolated branch on 11,817 old calculator inputs and both fresh draws. The reference worktree stayed untouched.

## Reproduction

Use the local data variables in [the model trial](SCOUT-UPGRADE-TRIAL.md). The original private output directory is /private/tmp/scout-ratio-6dc6b90.hCWqjijp. Use a fresh output directory for another run. The baseline fails the strict full-score assertion after writing all rows. Retain those rows.

```sh
export PRIOR=/private/tmp/scout-transfer-a09ed26.BuqNLjoo/app
export OUT=$(mktemp -d)
mkdir "$OUT/before" "$OUT/after" "$OUT/holdout"
echo '{"seed":348351007,"workflow":175417783}' > "$OUT/seeds.json"
# Run with the evaluator available and the unmodified 6dc6b90 application.
node tests/scout-array-ratio-transfer.cjs "$OUT/before" 348351007
# Run the remaining commands with the repaired application.
git hash-object src/features/scout/scout-utilities.js > "$OUT/source.hash"
node tests/scout-array-ratio-transfer.cjs "$OUT/after" 348351007
node tests/scout-array-ratio-transfer.cjs "$OUT/holdout" 3622175962
node tests/scout-workplace.cjs fresh 175417783 "$OUT/workflows.jsonl"
node tools/scout-lab/array-ratio-report.cjs "$OUT" "$PRIOR"
```
