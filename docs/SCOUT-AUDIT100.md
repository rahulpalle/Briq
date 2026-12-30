# Scout local audit · December 30, 2026 UTC

**In progress.** The public diagnostic measures the unchanged code at `0f67ef5`. Fixes have their own test runs. This is a local engineering comparison. There is no score for any external provider and no model training in this run.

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
- Scout checks physical dimensions, unit symbol case, compound rates, explicit ratios, nested brackets, moves and ownership exchanges. See [NIST SI prefixes](https://www.nist.gov/pml/owm/metric-si-prefixes) and [unit factors](https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b8). The constructed transfer run used the first implementation. Later guards were checked at the utility level.
- Two initial 75-second timeouts involved an explanation request with a letter-only target. The candidate budgets a shorter answer for brief explanations and avoids a single-letter constraint for multiple answers. Request formatting passed isolated tests. Model latency still needs a separate replay. The original errors remain in the baseline.

## Reproduction

Use an isolated checkout with the browser dependencies in the [previous audit](SCOUT-RELIABILITY.md). Set `SCOUT_EXAM_DIR` to an isolated directory with `next/<subject>.json` matching the manifest. The run requires an authenticated loopback model configured with `SCOUT_LOCAL_REASONING_PORT` and `SCOUT_LOCAL_REASONING_KEY`. Regrading and chart creation are read-only and require no model. Run only one writer per directory.

```sh
node tests/scout-audit100.cjs
node tests/scout-audit100.cjs --report
node tests/scout-audit100-view.cjs > progress.html
node --test tests/scout-audit100.test.cjs tests/scout-utilities.cjs
node tests/scout-control-benchmark.cjs --interruptions
node tests/scout-control-benchmark.cjs --conversation
node tests/scout-control-benchmark.cjs --exam
node tests/scout-reliability.cjs --transfer --unit
```

Use an empty, separate output directory for `node tests/scout-reliability.cjs --transfer`. To replay the audio stress test, set `SCOUT_SPEECH_DATA` to the local test archive and run `node tests/scout-speech.cjs --room --holdout`. Keep subsequent repair replays separate from the public diagnostic.
