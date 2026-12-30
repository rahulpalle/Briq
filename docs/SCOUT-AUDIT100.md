# Scout local audit · December 30, 2026 UTC

**Completed on the earlier 4B build.** The [interactive audit](scout-audit100.html) and [results by subject](scout-audit100.json) cover 10,000 pairs on revision `0f67ef5`. A second grading pass reproduced the same result byte for byte.

| Mode | Correct | Accuracy |
|---|---:|---:|
| Chat | 6,322 / 10,000 | 63.22% |
| Call transcript | 6,321 / 10,000 | 63.21% |
| Both correct | 6,320 / 10,000 | 63.20% |

Of the 100 suites, three passed every question in both modes. The two modes differed on 31 answers. The 30 request errors count as misses across 20,000 attempts. This run measures the earlier configuration. Later fixes have separate tests. The [matched model comparison](SCOUT-REMATCH.md) uses a different sample.

## Final check at the end of the scheduled audit

The worker exited after recording all 20,000 turns, with zero unpaired items. A read-only regrade matched the saved diagnostic file byte for byte. The 6,320 paired successes fell short of the qualification target. No retries or later model runs were included.

The first repair build completed all **3,600 workspace pairs** and **1,400 simulated service pairs** correctly. Each mode had zero fixture errors. These checks used isolated test data and made no model requests. They measure the handling of scripted actions. They do not establish general reasoning accuracy or live service delivery. The progress figures further down are interim snapshots.

## How to interpret the scores

The [earlier reliability audit](SCOUT-RELIABILITY.md) reported 664/700 on seven repeated samples. Regrading the original [80-suite exam](SCOUT-EXAM80.md) still leaves 24 suites with misses and 7,313/8,000 passing in each mode. The original qualification gate stays in place.

The new [diagnostic](../tests/scout-audit100.cjs) interleaves 33 MMLU subjects and 67 BIG-bench tasks, with one item per subject in each round. There are 10,000 distinct prompts and two browser turns per prompt. The [source manifest](../tests/scout-exam100-sources.json) pins the raw datasets and selected examples. Regrading checks both hashes, each question, the normalized answer against the target, failed requests and duplicate attempts. A question enters the chart when both turns have finished. A timeout counts as a miss. A differing response may be wrong in both modes. Scores use exact matches, which can penalize explanations even where a prompt asks for one. Early rankings are unstable.

The normal composer and the final voice transcript use local Scout tools and Qwen3-4B-Instruct-2507 Q4_K_M on llama.cpp b13810. Transcript tests bypass the microphone and recognizer. Latencies include browser and model work under concurrent load. A separate replay runs 100 variations of 36 workspace workflows and 14 service scenarios per mode on the first repair build. These 10,000 turns use isolated accounts and simulated services. No real messages are sent. No live delivery, remote persistence or third-party capability is certified here.

## Repair log

| Test | Before | First repair | What was exercised |
| --- | ---: | ---: | --- |
| Interruptions | 38/172 | 172/172 | Repeated controls, corrections, shared capture checks |
| Existing review controls | — | 38/38 | Explicit approval boundaries |
| Conversation controls | — | 63/63 | Follow-ups and review handling |
| Constructed transfer | — | 2,048/2,048 | 1,024 prompts from eight templates through both browser paths |
| Node regressions | — | 1,138/1,138 | Zero skipped |
| Noisy playback speech detected | 2,569/2,586 | 2,573/2,586 | All speech labels combined |
| Noisy playback “stop” detected | 238/242 | 238/242 | Subset of speech |
| Noisy playback background rejected | 167/200 | 174/200 | 26 false activations remain |
| Clean playback speech detected | 2,565/2,586 | 2,564/2,586 | One fewer non-stop detection |
| Clean playback “stop” detected | 242/242 | 242/242 | Subset of speech |

- Repeating “stop” or “cancel” could enqueue work. Reversing a send with “no, wait” could move the draft out of view. Browser replay now checks the pending review, queue and outgoing calls with simulated audio and services. The targeted variants share a few command patterns.
- The audio worklet adapts to abrupt changes in ambient volume. [Speech Commands test recordings](https://storage.googleapis.com/download.tensorflow.org/data/speech_commands_test_set_v0.02.tar.gz) by Pete Warden, CC BY 4.0, were replayed with and without a synthetic hum and hiss. Playback is a simulated flag. This measures speech onset, including whether a clip labeled “stop” triggered capture. It does not measure recognition of the word. This set has been inspected during tuning and needs independent follow-up.
- Scout checks physical dimensions, unit symbol case, compound rates, explicit ratios, nested brackets, moves and ownership exchanges. See [NIST SI prefixes](https://www.nist.gov/pml/owm/metric-si-prefixes) and [unit factors](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8). The constructed transfer run used the first implementation. Later guards were checked at the utility level.
- Two initial 75-second timeouts involved an explanation request with a letter-only target. The candidate budgets a shorter answer for brief explanations and avoids a single-letter constraint for multiple answers. Request formatting passed isolated tests. Model latency still needs a separate replay. The original errors remain in the baseline.

## Second repair pass

The same 10,000 prompts were checked separately against the standalone browser utilities. This calls a JavaScript function with the question alone. It compares the returned value with the reference only after the call. Empty results are deferrals to a reasoning model. None of these counts replace a browser score. This sample was inspected during development.

| Revision | Exact answers | Incorrect answers | Deferred |
| --- | ---: | ---: | ---: |
| Baseline | 200 | 0 | 9,800 |
| First repair | 905 | 0 | 9,095 |
| Second repair | 967 | 0 | 9,033 |

Conversions account for the additional 62 answers. Among 500 unit questions, the second repair answers 467 correctly and defers 33. It handles temperature offsets, pressure, explicitly named ton standards, singular and plural custom units and rounded choices. The choices have to match in unit and magnitude and have a unique result. Ambiguous units and instructions asking for more than a conversion still need the model.

The separate browser sample for this change has eight generated patterns and 64 cases per pattern, with each case sent through both entry points. All 512 chat and 512 transcript turns matched the expected result. The updated Node suite passed 1,140/1,140 checks with zero skipped in an isolated checkout with installed dependencies and the local provider fixture. Initial setup runs lacked the Vercel modules or permission to start that loopback server. These results stay separate from the 100-suite public baseline. Resuming a generated sample now checks the expected prompt, target and stored pass flag against each saved answer.

At 10:52 UTC the first repair passed 360 paired workspace scenarios, or 720/720 turns. Service scenarios are scheduled after workspace cases. Both groups use test fixtures.

### Workspace replay and explanation handling · 12:52 UTC

The isolated workspace replay on `85af26b` completed **3,600/3,600 paired scenarios** across 36 families. All 7,200 browser turns passed, with no model requests or browser errors. Median chat and call times were 539 and 550 ms. The call path starts at the final transcript. These are controlled fixtures. The separate service replay had reached 70/1,400 pairs at that check.

The frozen `0f67ef5` diagnostic had completed 5,393/10,000 pairs, with 3,412 correct in both modes, 16 mismatched replies and 17 failed turns. Thirteen of those errors occurred on pronoun disambiguation. The 53 paired attempts in that subject had no exact matches. Its prompts ask for an explanation but the grader accepts only a single option label. The original grading and failures are unchanged.

The follow-up to the [paired refinement audit](SCOUT-REFINEMENT.md) addresses one source of long responses. A phrase naming supplied sentences or examples could cause the local server to budget 1,024 tokens for a simple explanation. Scout now distinguishes that input from a request for detail, keeps the complete user prompt and budgets 192 tokens for short explanations. Explicit requests for examples, multiple sentences or detailed analysis keep the full budget.

A mock inspection of all 144 explanation-related prompts in the manifest found 100 shorter budgets, all in the pronoun family. The other 44 retained their previous budget. No prompts or option grammars changed. The browser check exercises eight additional requests per mode, including short answers and explicit length requirements. These checks measure request formatting. Any reduction in model timeouts or improvement in answer quality needs a separate inference replay.

## Reproduction

Use an isolated checkout with the browser dependencies in the [previous audit](SCOUT-RELIABILITY.md). Set `SCOUT_EXAM_DIR` to an isolated directory with `next/<subject>.json` matching the manifest. The run requires an authenticated loopback model configured with `SCOUT_LOCAL_REASONING_PORT` and `SCOUT_LOCAL_REASONING_KEY`. Regrading and chart creation are read-only and require no model. Run only one writer per directory.

```sh
node tests/scout-audit100.cjs
node tests/scout-audit100.cjs --report
node tests/scout-audit100.cjs --utilities
node tests/scout-audit100-view.cjs > progress.html
node --test tests/scout-audit100.test.cjs tests/scout-utilities.cjs
node tests/scout-local-reasoning.cjs
node tests/scout-control-benchmark.cjs --interruptions
node tests/scout-control-benchmark.cjs --conversation
node tests/scout-control-benchmark.cjs --exam
node tests/scout-reliability.cjs --transfer --unit
node tests/scout-reliability.cjs --measures --unit
```

For browser replays, set `SCOUT_EXAM_DIR` to an empty, separate output directory and repeat the last two commands without the `--unit` flag. To replay the audio stress test, set `SCOUT_SPEECH_DATA` to the local test archive and run `node tests/scout-speech.cjs --room --holdout`. Keep subsequent repair replays separate from the public diagnostic.
