# Scout conditional code and offline model training

On December 30, 2026, both Chat and the final Call transcript improved from **20/100 to 100/100** on a focused JavaScript test. Both also passed a separate draw of 100 questions. The [browser results](scout-branch-results.json) cover the offline application with model fallback unavailable. All 80 missing or failed baseline replies in each mode counted as misses. The 20 previously correct replies stayed correct.

## How the application changed

The bounded integer array parser now handles logical negation, short-circuit AND and OR, nested conditionals and right-to-left reductions with an explicit initial value. It checks both branches for unsupported syntax, then computes only the selected branch. For example, a zero divisor in a branch that is never taken need not prevent a correct answer. A branch containing an unknown function still makes the parser decline the entire expression. It never executes submitted JavaScript.

| Browser run | Seed | Chat | Call transcript |
| --- | ---: | ---: | ---: |
| Original d491af9 | 3159210201 | 20/100 | 20/100 |
| Same questions with the parser change | 3159210201 | 100/100 | 100/100 |
| Independent draw | 405021693 | 100/100 | 100/100 |
| Workplace tasks with persistence checks | 2894353545 | 100/100 | 100/100 |
| Technical release notes | 2376207798 | 100/100 | 100/100 |

Each question draw contains 20 controls and 20 each for compound conditions, conditional mapping, reverse reductions and negation. The second draw uses the same five structures with new values and answer choices. The evaluator derives references with separate loops, balances correct positions across A through D, gives Scout only the question and requires the exact option label. It checks for overlap with earlier samples, archived inputs, past generated sets and the training splits. The browser logs retain incomplete turns.

The calculator made identical decisions on 11,700 archived questions, the 117 earlier replay items and 600 earlier generated questions. The validator checked prior correct and missed groups separately. A temporary three-way merge with 74f2118 matched the isolated calculator on the 11,817 archived and replay inputs and passed both fresh draws. The combined worktree stayed read-only.

All 1,233 JavaScript regressions, 16 Python checks and 26 simulated conversation tests passed. Separate simulated audio and streaming fixtures checked that a matching final transcript was dispatched once.

## Separate model experiment

The [training and model results](scout-branch-model.json) measure a four-choice answer projection on frozen 4-bit Qwen3.5-9B activations. Six rounds gave more weight to training mistakes. The new step adjusts the correction to preserve a small positive lead for answers the base model got right on the training split. A discrete check still rejects losses on that split. The correction was frozen before extracting fresh model features. Model-only scoring uses one forward pass per question and compares both projections on identical activations.

| Model-only split | Base | Candidate | Gained | Lost |
| --- | ---: | ---: | ---: | ---: |
| Training only | 250/308 | 263/308 | 13 | 0 |
| Previous check | 71/87 | 73/87 | 3 | 1 |
| Previous dev | 65/83 | 65/83 | 4 | 4 |
| New code questions | 32/100 | 31/100 | 4 | 5 |
| Second code draw | 34/100 | 31/100 | 4 | 7 |

The training set consists of 308 independent examples. The two previously used validation groups remain regression checks. The candidate lost five earlier correct validation answers and failed the promotion criteria. On the two new draws it fixed eight answers and lost twelve, falling from 66/200 to 62/200. The correction stays disabled. No model weights were added to the application. Neither the 27B candidate nor the experimental stop classifier was enabled.

The earlier [application replay](SCOUT-COUNT-TRANSFER.md) remains 114/117 per mode. World history, public relations and econometrics remain unresolved. The 6-bit model, original 1,700-question assessment, real microphones and hosted services were not retested. No matched Grok Bot comparison is available.

## Reproduction

Use the environment, Python interpreter and original frozen local caches from the [choice training guide](SCOUT-CHOICE-TRAINING.md) and [upgrade trial](SCOUT-UPGRADE-TRIAL.md). Original local logs are under /private/tmp/scout-branches-d491af9.dE32aYPg. Use a new output folder, run jobs serially and retain the complete baseline log when its full-score assertion fails.

```sh
export PY=/private/tmp/scout-lab-env/bin/python
export VECLIB_MAXIMUM_THREADS=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
export PRIOR=/private/tmp/scout-transfer-a09ed26.BuqNLjoo/app
export OUT=$(mktemp -d)
mkdir "$OUT/before" "$OUT/after" "$OUT/holdout"
echo '{"seed":3159210201,"workflow":2894353545,"writing":2376207798}' > "$OUT/seeds.json"
# Use the test generator with the unmodified d491af9 application.
node tests/scout-branch-transfer.cjs "$OUT/before" 3159210201
# Run the rest on the repair branch.
"$PY" -B tools/scout-lab/adaptive_choice.py "$WORK" "$OUT/candidate" --margins
git hash-object src/features/scout/scout-utilities.js > "$OUT/source.hash"
node tests/scout-branch-transfer.cjs "$OUT/after" 3159210201
node tests/scout-branch-transfer.cjs "$OUT/holdout" 405021693
node tests/scout-workplace.cjs fresh 2894353545 "$OUT/workflows.jsonl"
node tests/scout-workplace.cjs releases 2376207798 "$OUT/writing.jsonl"
node tools/scout-lab/array-ratio-report.cjs "$OUT" "$PRIOR" branches
"$PY" -B tools/scout-lab/branch_screen.py "$WORK" "$OUT"
```
