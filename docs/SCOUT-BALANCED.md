# Scout reasoning audit

[Interactive chart](scout-balanced.html) · [Full subject results](scout-balanced-results.json) · [Earlier refinement](SCOUT-REFINEMENT.md)

## What changed

Scout answered **249 of the original 300 questions correctly in each mode (83.0%)**, up from 226 (75.3%). It recovered 24 cases and lost one German pronoun translation. Thirteen subject scores improved and 87 held steady. All three questions passed in 62 subjects. Three trials per subject are too few to establish mastery.

| Question set | Earlier chat / call | First pass | Revised chat / call | Revised turn errors |
|---|---:|---:|---:|---:|
| Original 300 | 226 / 226 | 237 / 236 | 249 / 249 | 0 |
| Separate 300 | 186 / 186 | 201 / 201 | 211 / 211 | 0 |

On the separate set Scout gained 32 answers and lost seven. Three of those losses involved pronouns in translation, two involved identifying speakers, one involved sarcasm and one involved inference.

The second set covers different questions on the same 100 subjects. It measures how well the changes transfer within this question bank. Its reference is the earlier frozen app at `0f67ef5`. The original set uses the later [refinement results](scout-refinement-results.json) as its reference. Since these builds differ, keep the two comparisons separate. Each pass used 600 questions, twice each. The two passes account for **2,400 browser turns on 600 distinct questions**. The live site and the original six-hour diagnostic remain separate.

## Follow-up after the complete runs

The two full reruns above used the code saved in `da7181f`. The later fixes had focused reruns. The tables retain the original scores. Changes in the retested cases are listed here so improvements and losses both remain visible.

* The separate 80-question language sample fell from 53/80 on `0f67ef5` to 45/80 in both modes on `da7181f`. Speaker identification dropped from 15/20 to 5/20. German pronoun translation rose from 9/20 to 12/20, sarcasm stayed at 16/20 and implicit facts slipped from 13/20 to 12/20.
* Restoring ordinary option letters for speaker comparisons brought the same 20 cases back to 15/20. Over all 100 speaker questions, the first follow-up got 61 right per mode with three turn errors. Two source passages containing “in words” triggered unnecessary long replies. Keeping quotations out of format detection fixed both cases. The rerun scored **63/100** per mode, with no differing replies or request errors. The 20 are part of the 100. The other 60 language questions did not receive a third attempt.
* In the original 300, the three speaker cases went from 3/3 to 0/3. In the separate 300 they went from 0/3 to 2/3. The tradeoff favors the larger speaker sample over the original three examples. The change to request formatting was checked across the entire 10,000-question bank. Only the 100 speaker prompts differed from the full-run version.
* The new calculator handles integer linear systems, required common factors and decimal rounding comparisons. Across all 10,000 prompts exactly three direct outputs changed. These were all three high-school math misses in the separate 300. The tools now answer 1,676 correctly, defer 8,324 and return no incorrect direct answers in this bank. Both browser paths passed the three fixes and all 48 new math examples. The final regression run passed 1,181 tests.
* As a check on the impact, the latest observed results for just the nine retested questions changed the original set by −3 and the separate set by +5. Carrying forward other results gives 246/300 (82%) and 216/300 (72%). Those figures combine different builds. Neither represents a new complete rerun.

## Why 100% would be misleading

* Some answers still require stronger inference. On the original 300 the app missed all three questions about implicit facts and all three ASCII-rendered kanji meanings. The local fallback uses a small text model. A multi-step prompt can help on some inputs and hurt on others.
* In each set three pronoun questions explicitly request an explanation. The grader accepts only one letter. This can penalize following the requested format. The score retains all such misses. It does not assume any explanation was correct.
* The earlier, separate [date assessment](SCOUT-SUBJECT-AUDIT.md) also includes inconsistent answer keys. Two questions specify a January 2, 1958 wedding and the fifth anniversary. A month before that anniversary is December 2, 1962. A week before is December 26, 1962. The options omit both dates and the keys point to 1960. Those questions are outside the 600 in this audit.
* Calls start with final transcripts. The test checks routing and reasoning after recognition. It cannot show whether Scout heard a speaker correctly or how well it handles noise and interruptions. The [earlier recorded-speech checks](SCOUT-REFINEMENT.md) remain the relevant evidence for those behaviors.

## Fixes and checks

The shared calculator now solves position constraints with bounded search, checks every reflected vertex and computes rectangle areas from diagonal lengths and aspect ratios. For number-sequence choices it recognizes repeated integer ratios and constant differences through second order, including Arabic and Persian digits. It defers ambiguous matches. Across all 10,000 questions the tools directly answered 1,673 correctly, up from 1,570. They returned zero incorrect answers and deferred 8,327 questions to other paths. This measures direct tool coverage only.

The local fallback can choose a short class name before mapping it to the original option letter. The initial attempt introduced errors on sentiment questions and suggested an unavailable neutral option in a binary inference task. The revision limits the supported categories, scopes inference guidance and removes prompts that hurt earlier cases. Two quoted history passages triggered multi-select detection on relative clauses. Each timed out in both modes on the first pass. All four turns completed correctly after limiting that detection to relevant instructions.

The final run compared fingerprints of browser requests to the local reasoning API. In 492 pairs the requests matched exactly. The other 108 pairs used no local reasoning request in either mode. One time-reasoning item in the original set produced different incorrect answers despite identical requests. The first pass had a discrepancy on a different question, which both modes then answered correctly. The tests cannot establish the precise cause of the variation inside inference.

The median turn in chat took 2.84 seconds on the original set and 2.91 seconds on the separate set. In call transcripts it took 2.87 and 3.02 seconds respectively. Other local benchmarks shared the machine. Timings include application handling after transcript submission and exclude microphone capture and playback. They are unsuitable as production latency estimates.

At the time of the complete reruns, the regression suite passed 1,176 tests. Independent enumeration checked 255 combinations of clues. A separate set of 160 generated reflections checked signs, axes and choice order. These examples are included inside the test suite. They do not add to the public benchmark score. The local browser checks also covered cross-mode corrections, interruption, format handling and service failure.

## Reproduction

Use the [pinned dataset and local prerequisites](SCOUT-AUDIT100.md), with Qwen3-4B-Instruct-2507 Q4_K_M served on loopback by llama.cpp b13810, three workers and separate empty output directories for each build. No training, provider requests or changes to the grader are required. The [selection](../tests/scout-balanced.cjs) uses rounds 1–3 and 41–43 from the existing manifests. The browser receives the prompt only. The original scorer validates the question and answer fingerprints, rejects duplicate attempts and counts every failed request as incorrect.

```sh
export SCOUT_WORKERS=3
export SCOUT_AUDIT_BASE="$audit/run"
export SCOUT_PRIOR_DIR="$audit/refine/subject"
export SCOUT_FIRST_PASS_DIR="$audit/reason-pass/replay"
export SCOUT_EXAM_DIR="$audit/reason-pass/verify"
node tests/scout-balanced.cjs
node tests/scout-balanced.cjs --report
node tools/scout-lab/balanced.cjs --write
```

For the supplemental checks, run `node tests/scout-balanced.cjs --language` on the full-run build and `node tests/scout-balanced.cjs --dialogue` on each speaker revision, with separate empty output directories. The math follow-up runs offline with `SCOUT_PREVIOUS_UTILITIES` pointing to the previous trusted copy of `scout-utilities.js`. Run `node tests/scout-balanced-math.cjs` without a model port.

The chart generator needs all four original attempt directories. Set `SCOUT_FOLLOWUP_DIR` to the folder containing `transfer.json`, `extra-math.json`, `speaker/dialogue.jsonl` and `quotes/dialogue.jsonl` to include the focused reruns. It never writes to the baseline or modifies the raw logs. The chart and JSON in this folder open independently of those directories.
