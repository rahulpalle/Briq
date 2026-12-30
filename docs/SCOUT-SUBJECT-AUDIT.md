# Local Scout subject audit

**200 of 230 questions passed in both chat and final voice transcripts (87.0%).** The strict all-correct check failed. This is a paired replay of the local application on the original samples. It measures question handling after transcription. It does not measure the microphone, transcription quality, speech playback, production traffic or competitive standing.

[Reproduce the evaluation](../tools/scout-lab/README.md#reproduce-the-seven-subject-scores) · [Scores and missed question IDs](scout-subject-results.json) · [Earlier evaluation](SCOUT-QUEUE-AND-REASONING.md)

## Two complete replays

Each cell shows correct answers. The same three-slot local Qwen3-4B-Instruct-2507 Q4_K_M server handled both modes. The model weights were unchanged. Previous columns are recorded application results on the same samples. Scoring uses the original dataset keys, denominators, checksums and answer matching. The samples have been inspected during development, so these scores describe regressions on known questions.

| Subject | Previous chat | Previous voice | First replay per mode | Final chat | Final voice |
|---|---:|---:|---:|---:|---:|
| BIG-Bench Hard date understanding | 16/20 | 16/20 | 17/20 | 17/20 | 17/20 |
| GSM8K word problems | 13/20 | 12/20 | 17/20 | 18/20 | 18/20 |
| MMLU world history | 9/10 | 9/10 | 9/10 | 9/10 | 9/10 |
| MMLU computer science | 8/10 | 8/10 | 9/10 | 9/10 | 9/10 |
| MMLU physics | 5/10 | 5/10 | 7/10 | 7/10 | 7/10 |
| CRUXEval Python output | 3/10 | 3/10 | 10/10 | 10/10 | 10/10 |
| Broader knowledge, including the preceding four subjects | 149/190 | 149/190 | 164/190 | 165/190 | 165/190 |
| **Unique questions** | **178/230** | **177/230** | **198/230** | **200/230** | **200/230** |

Each full run comprised 460 turns. The first two subjects use zero-based positions 180–199. Each of the [19 breadth subjects](../tests/scout-breadth-sources.json) uses the same ten examples as before. Both modes missed the same 32 questions on the first run and the same 30 questions on the final run. On each breadth run, 177 paired local requests matched with no request differences or recorded browser failures. Some questions were resolved by Scout before model inference. The public math and date runner records misses and elapsed times without recording per-question HTTP status.

Under concurrent local load, the median final date turn took 744 ms in chat and 634 ms in voice. Median GSM8K turns took 21.8 s and 20.9 s respectively. Their 95th percentiles were 36.3 s and 31.8 s. These samples include contention with other evaluations. They cannot establish isolated latency or a speed advantage for either mode.

Five positions per mode changed from correct to missed on the first run. Those were date 180, GSM8K 184 and 193, ARC-Easy 7 and StrategyQA 3. Both modes recovered ARC-Easy 7 and GSM8K 193 on the final run. The other three remain regressions against the key.

## Follow-up checks

After the first full replay, I tightened large-integer comparisons, distinguished paired choices from selecting two independent options, and added short physical relationships for relevant questions. I compared the calculation helper outputs on all 230 inputs and found no changes from the precision guard. Comparing choice routing and guidance across the 190 prompts identified eight changed inputs in three subjects. I replayed all three subjects in full. The focused scores below are separate from the two complete 230-question results.

| Subject | First run per mode | Focused rerun per mode |
|---|---:|---:|
| ARC-Easy | 8/10 | 9/10 |
| QuaRTz | 10/10 | 10/10 |
| MMLU physics | 7/10 | 7/10 |
| **Total** | **25/30** | **26/30** |

A separate comparison tested physical relationships on 37 additional MMLU high school and college physics questions. I excluded the original ten, de-duplicated by question text and selected single-choice items where the formula guidance changed the request. The loopback endpoint answered **18/37 before and 20/37 after**. Four became correct and two became incorrect. These are paired endpoint requests on a selected subset, with no browser, speech or application helpers. The change is too small to establish a reliable general gain. Both regressions remain in the data.

The diagnostic replay of GSM8K 193 produced the correct arithmetic but ended with a labelled equation. Scout now checks an exact single-operation equality before returning the number for a standalone numeric story. The check uses fixed-point arithmetic and leaves invalid or ambiguous lines intact. I reran the complete original exam on the resulting code. Neither public dataset runner was changed.

## Why the score is still short

All conflicting or ambiguous items remain scored against the supplied keys. Indices below start at zero.

- On date 180 and 184, five years after January 2, 1958 is January 2, 1963. A month earlier is December 2, 1962, and a week earlier is December 26, 1962. Neither date is offered. Scout reports the missing choice.
- On date 185, subtracting 36 hours from January 1, 2015 at midnight gives December 30 at noon. Yesterday was December 29, option B. The key selects December 28.
- Computer science 9 uses Python 2 print syntax in a question specifying Python 3. Parsing the statement with Python 3 raises a syntax error. The supplied key expects a printed string.
- GSM8K 184 asks how much more likely one event is than another. The probabilities are 50% and 25%. The difference is 25 percentage points and the relative increase is 100%. The key uses the former. GSM8K 187 leaves compounding unspecified. The key uses simple interest. The application should surface assumptions when they change the result.
- Even after accounting for these conflicts, substantive weaknesses remain in multi-step reasoning, interpreting the complete explanation behind each physics option, and picking plausible continuations. OpenBookQA and StrategyQA both scored 6/10. HellaSwag and AQuA each scored 7/10.

## Implementation and scope

Scout now uses bounded arithmetic for supported equations, rates, measurement conversions, probabilities and physical quantities. Single-choice computation requires compatible dimensions and one matching value. The local Python evaluator supports bounded sorting and simple key projections without executing submitted programs. For numerical stories the local model has shorter, explicit calculation instructions. The inputs, targets and original runners were left intact. No deployed model, external account or live service was changed.

Separately, the utility-only scan on 10,000 questions found 974 correct direct answers, zero wrong direct answers and 9,026 deferrals, up from 967 direct answers. Deferrals still require another method. The 1,215 generated permutations test five calculation families with varied numbers and answer positions. They are regression checks, excluded from model accuracy.

The [separate 48-question application screen](SCOUT-SCREEN48.md) passed 48/48 in both modes immediately before the final equation formatting change. This is an application result with tools. The standalone model score is separate. On the final code, 1,154 Node tests passed with no skips, and seven grader tests passed. An additional check verified 500 valid and 500 invalid final equations against the local handler with simulated model output.

The [strict grader](../tools/scout-lab/subjects.py) fails on any miss and rejects incomplete runs. A failure should prompt inspection of the recorded IDs. Keep subsequent attempts and separate the full run, selected retests and new transfer questions.
