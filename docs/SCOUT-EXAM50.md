# Scout exam · December 30, 2026 UTC

**Scout did not pass the exam.** This is a local assessment of application revision `ac4467438acb788a6fc8c869b570f25e8210c02f`. The application stayed fixed. Only evaluation code and reporting changed. No production rollout, real messages, provider charges or training runs.

[Scored results and every miss ID](scout-exam50-results.json) · [Public runner](../tests/scout-exam50-public.cjs) · [Action runner](../tests/scout-exam50-work.cjs) · [Grader](../tests/scout-exam50-report.cjs)

## What passed

Each of 50 suites has 200 distinct inputs, submitted once per mode for the scored results. The main voice path starts at a transcript. **The public questions are the better indicator of reasoning.** Fully specified, repeated workflow patterns make up 72% of the combined score. A high combined percentage can obscure failures on unfamiliar tasks.

| Coverage | Text | Voice transcript | Both passed |
| --- | ---: | ---: | ---: |
| 14 public subsets | 2,147/2,800 (76.68%) | 2,147/2,800 (76.68%) | 2,146 |
| 36 workflow families | 7,000/7,200 (97.22%) | 6,800/7,200 (94.44%) | 6,800 |
| All cases | 9,147/10,000 (91.47%) | 8,947/10,000 (89.47%) | 8,946 |
| Perfect suites | 39/50 | 38/50 | 38/50 |

The 20,000 scored runs produced 1,906 misses, including 33 HTTP errors. Of the 10,000 matched pairs, 852 failed in both modes, 201 passed only in text and one passed only by transcript.

Across the 2,800 public pairs the normalized answers differed on eight. Two changed the pass/fail outcome. Scout got one more ARC item right in text, and one more swap-tracking item right in the voice path. Both missed the same 652 public questions. Matching outcomes alone say little about quality. Neither mode had access to another mode’s outputs.

## Where to improve first

1. **Preserve the user’s action.** “Queue scenario” worked in 200/200 text cases and 0/200 voice cases. The [voice prefix matcher](../src/features/scout/assistant.js#L3153) treats “Queue scenario …” as a request to queue the rest of the sentence. The scenario existed but the job was missing. Recognize the specific simulation command before consuming a generic queue prefix. Keep regression tests for intentional defer, steer, stop and approval commands.
2. **Distinguish instructions from quoted text.** Neither mode logged the requested code issue in any of 200 cases. The [inline intent matcher](../src/features/scout/scout-inline.js#L10) masks quoted text only up to a newline. A “Do not send” line inside the quoted issue body triggered a display-only route. The parallel note cases help isolate this to routing. Use a shared parser for multiline quoted spans and preserve safeguards outside the spans.
3. **Handle speech recognition punctuation.** All 49 spoken misses reproduced in text when given the recognizer’s wording. A diagnostic replay changed only an `x` between digits to `×` in 47 cases and an en dash between digits to a minus sign in two. Both modes then got all 49 right. Restrict this to unambiguous arithmetic so dates, dimensions, ranges, identifiers and algebra are preserved. This experiment did not improve the recorded score.
4. **Improve changing-state reasoning.** Following three objects through swaps scored 72 and 73 out of 200. Five-object logic and physics both scored 104 per mode. Test intermediate state consistency, unit errors and fresh paraphrases. Validate any changes on new problems. Generalization cannot be inferred from these repeated forms.
5. **Separate routing, availability and answer quality.** Both modes missed 60 of 200 GSM8K items. For 11 per mode the recorded answer hash matched “Please clarify the next step. No changes were made.” No local reasoning request was made. The [action parser](../src/features/scout/assistant-actions.js#L146) checks for leftover connectors like “then” even in narratives. Treat math questions as read-only before checking incomplete action plans. A further 15 text and 16 voice word problems received HTTP 503. History added one 503 per mode. The [reasoning endpoint](../server/scout/local-reasoning.mjs) groups several failure causes under 503, so the exact cause is unresolved. Record separate completion, formatting, connection and timeout outcomes before tuning retries. Never automatically replay an external write.

## Speech and agent checks outside the 20,000

| Check | Observation | Boundary |
| --- | --- | --- |
| [Synthetic arithmetic](../tests/scout-exam50-audio.cjs) | 200/200 typed, 151/200 spoken. All 200 segmented once. | Two macOS voices, three speech rates. The playback flag was enabled for half. No microphone, real echo or hosted recognizer. |
| [Transcript replay](../tests/scout-exam50-replay.cjs) | 151/200 on the recognized text. 49/49 recoveries after substituting operators. | Diagnostic chosen after observing misses. Excluded from exam grades. |
| [Speech Commands v0.02](https://www.tensorflow.org/datasets/catalog/speech_commands) | Speech segments detected on 2,556/2,586 listening and 2,544/2,586 during simulated playback. Quiet clips stayed quiet on 198/200 and 200/200. | The [capture test](../tests/scout-speech.cjs) checks segmentation. It detected 238/242 and 232/242 “stop” clips. It does not verify recognition or cancellation. |
| [Conversation controls](../tests/scout-control-benchmark.cjs) | 63/63 conversation and 38/38 exam checks. | Scripted review, approval, ambiguity, cancellation and steering. |
| [Browser conversation](../tests/scout-voice-conversation.cjs) | 20 checks passed, including interruption, repeated approval, cancellation and queue recovery. | Simulated audio and providers. No real delivery. |
| [Continuity](../tests/scout-run-continuity.cjs) | One background job per mode finished after Chrome exited, each with one receipt on reopening. Server tests passed 54/54. | The local server stayed awake with a scripted provider. No proof of survival across host sleep, process loss or production outages. |

Audio used the actual Scout capture processor at 16 kHz, the server WAV conversion and local Whisper tiny.en quantized ONNX through Transformers.js 3.8.1 in place of the transcription provider. Samantha and Daniel spoke at 152, 178 and 210 words per minute. The two voice counts differ and the tasks use four arithmetic forms. This does not measure full-duplex conversation, real accents, background noise or dictation generally.

## Scores by suite

Passes out of 200 per column. Public answer checks use the built-in utilities plus a local Qwen fallback. Workspace checks use built-in Scout in delegated mode. The public scores count failures and errors equally.

| Suite | Text | Voice transcript | Both passed |
| --- | ---: | ---: | ---: |
| 1. GSM8K word problems | 140 | 140 | 140 |
| 2. Dates | 165 | 165 | 165 |
| 3. Object counting | 200 | 200 | 200 |
| 4. Multi-step arithmetic | 200 | 200 | 200 |
| 5. Word sorting | 200 | 200 | 200 |
| 6. Boolean expressions | 200 | 200 | 200 |
| 7. Five-object logic | 104 | 104 | 104 |
| 8. Time sequences | 130 | 130 | 130 |
| 9. Tracking swaps | 72 | 73 | 72 |
| 10. ARC-Challenge | 179 | 178 | 178 |
| 11. OpenBookQA | 160 | 160 | 160 |
| 12. MMLU world history | 156 | 156 | 156 |
| 13. MMLU physics | 104 | 104 | 104 |
| 14. MMLU computer science | 137 | 137 | 137 |
| 15. Overnight rollover | 200 | 200 | 200 |
| 16. Compound duration | 200 | 200 | 200 |
| 17. Inferred meridiem | 200 | 200 | 200 |
| 18. Consecutive events | 200 | 200 | 200 |
| 19. Impossible date rollback | 200 | 200 | 200 |
| 20. Impossible minute rollback | 200 | 200 | 200 |
| 21. Long dependency chain | 200 | 200 | 200 |
| 22. Last step duplicate | 200 | 200 | 200 |
| 23. Two project ownership | 200 | 200 | 200 |
| 24. Punctuation in checklist | 200 | 200 | 200 |
| 25. Three turn completion | 200 | 200 | 200 |
| 26. Reassign and finish | 200 | 200 | 200 |
| 27. Spoken delegation | 200 | 200 | 200 |
| 28. Task with calendar | 200 | 200 | 200 |
| 29. Nested folder transfer | 200 | 200 | 200 |
| 30. Multiple edits and rename | 200 | 200 | 200 |
| 31. Literal multiline commands | 200 | 200 | 200 |
| 32. Retrieval with distractor | 200 | 200 | 200 |
| 33. Restricted retrieval | 200 | 200 | 200 |
| 34. Quoted folder name | 200 | 200 | 200 |
| 35. Missing dependency rollback | 200 | 200 | 200 |
| 36. Office package | 200 | 200 | 200 |
| 37. Conflicting file rollback | 200 | 200 | 200 |
| 38. Draft with quoted instructions | 200 | 200 | 200 |
| 39. Calendar and email package | 200 | 200 | 200 |
| 40. Four app launch | 200 | 200 | 200 |
| 41. Condition before change | 200 | 200 | 200 |
| 42. External dependency withheld | 200 | 200 | 200 |
| 43. Issue with literal payload | 0 | 0 | 0 |
| 44. CRM company and person | 200 | 200 | 200 |
| 45. Deal and follow-up | 200 | 200 | 200 |
| 46. Simulation and result | 200 | 200 | 200 |
| 47. Simulation queue | 200 | 0 | 0 |
| 48. Independent deadline and state | 200 | 200 | 200 |
| 49. Interleaved four-app workflow | 200 | 200 | 200 |
| 50. Late rollback after eleven actions | 200 | 200 | 200 |

The standalone [built-in utilities](../src/features/scout/scout-utilities.js) attempted 937 of 2,800 public questions and got 932 right. That baseline omits routing, the model and the rest of the application. The utilities handled all 800 cases in the four perfect public suites without a model request. On dates they got 132/137 attempted right. The fallback got 33/63 more right. Improving the fallback alone would leave five incorrect native date answers.

## How the exam was scored

- The [browser harness](../tests/scout-assessment-browser.cjs) creates isolated Chrome profiles in UTC. It calls the shipping text submission and voice session transcript entry points. Each test starts a new chat. A multi-turn test stays in the same conversation. Public prompts have workspace access off. Page requests to other origins are blocked.
- Public cases use [GSM8K](https://github.com/openai/grade-school-math) test indices 200–399 and eight [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard) tasks. Five use 50–249, and deduction, time sequences and swaps use 0–199. [ARC-Challenge](https://huggingface.co/datasets/allenai/ai2_arc) and [OpenBookQA](https://huggingface.co/datasets/allenai/openbookqa) use validation 10–209. [MMLU](https://huggingface.co/datasets/cais/mmlu) uses test questions, world history 10–209 and 100 high-school plus 100 college computer science questions. Physics takes the first 200 unique questions across 100 high-school items, the college split up to 100 items and the next high-school block. [Source pins](../tests/scout-exam50-sources.json) and the [original loader](../tests/scout-public.cjs) check hashes. Some public items overlap earlier evaluations. The resulting scores apply only to these local subsets.
- Final text must match the reference after trimming, collapsing whitespace and lowercasing. GSM8K uses the final number with reference grouping commas removed. Multiple choice uses the parenthesized answer letter. A correct explanation with extra words can fail. The browser never receives the reference. Grading checks the saved answer hash against the normalized key a second time. No answer was dropped for latency or a failed request.
- Each [workspace batch](../tests/scout-exam50-cases.cjs) runs 36 distinct workflows in order in one profile, varying dates, names, owners, punctuation, context, content and dependencies. The 200 batches per mode use new profiles. Tests check nonempty responses, expected fields and counts in selected stores, prior record preservation, no unexpected guests and persistence after reload. Some require exact reply fragments. A no-write test can pass with a generic refusal. It does not grade writing quality, every possible side effect or end-to-end integrations. Template variants are correlated.
- One workspace reload timed out after 90 seconds, interrupting the run. The harness kept 87 completed batches and resumed unfinished work, including text batch 41. Three further reload timeouts used a fresh tab in the same profile to check persistence without resubmitting the inputs (text batches 45 and 90, voice batch 58). The first interrupted batch was re-run. The audio fixture generator also resumed after a synthesis timeout at clip 112. These interruptions are separate from the scored request errors. The public runner also verified saved prompt hashes. Negative grader tests rejected incomplete, truncated, duplicated, misgraded and wrong-input results. The experiment used concurrent processes. Recorded medians and 95th percentiles in the JSON measure local submission through final reply, including multi-turn cases. They exclude audio capture and speech output. Production latency remains unmeasured.

## Can we rank Scout against leading agents?

**No.** No competitor ran this exam with identical tools, data, time limits and budgets. No matching hosted model credentials were configured for this run. A credible comparison would use a fresh blind set and repeat each task several times, measuring completion, unauthorized actions, latency and cost under the same conditions. Use [τ-bench](https://github.com/sierra-research/tau2-bench) for multi-turn user and tool interaction, [SWE-bench](https://www.swebench.com/) for repository changes and [METR’s time horizon methodology](https://metr.org/time-horizons/) for long tasks. None of those evaluations ran here. Live web research, physical microphone quality, visual generation, real deliveries, unattended cloud operation and adversarial inputs remain outside these scores.

## Reproducing the local run

Node 26.4.0, Playwright 1.62.1, Chrome on macOS arm64 and the project dependencies including the office runtime. Use a new directory for each app or model revision. Rerunning a runner in the same directory resumes saved batches. Do not mix results across versions.

```sh
export SCOUT_EXAM_DIR="$(mktemp -d)"
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
unset SCOUT_MIX_SEED SCOUT_LOCAL_REASONING_KEY SCOUT_LOCAL_REASONING_PORT
SCOUT_EXAM_PREFLIGHT=1 node tests/scout-exam50-public.cjs
SCOUT_WORKERS=2 node tests/scout-exam50-work.cjs
```

First use fetches public data. For the public runs use the [loopback model setup and shutdown instructions](SCOUT-QUEUE-AND-REASONING.md) for llama.cpp b13810 and Qwen3-4B-Instruct-2507 Q4_K_M at temperature zero. Keep the generated key private. Start with `-np 6 -c 24576` for the first command. Restart with `-np 4 -c 16384 --kv-unified -b 512 -ub 256` for the second.

```sh
SCOUT_WORKERS=5 node tests/scout-exam50-public.cjs gsm8k date_understanding object_counting multistep_arithmetic_two word_sorting boolean_expressions
SCOUT_WORKERS=4 node tests/scout-exam50-public.cjs arc-challenge openbook mmlu-computer_science mmlu-physics mmlu-history logical_deduction_five_objects temporal_sequences tracking_shuffled_objects_three_objects
```

Stop the model server and unset both reasoning variables. The synthetic audio commands require `SCOUT_ASR_HOME` pointing to a local Node project with `@huggingface/transformers` and `whisper/` containing the tokenizer, configuration and quantized ONNX files. The capture test uses the hash-pinned Speech Commands test archive.

```sh
node tests/scout-exam50-audio.cjs
node tests/scout-exam50-replay.cjs
node tests/scout-speech.cjs --holdout
node tests/scout-control-benchmark.cjs --conversation
node tests/scout-control-benchmark.cjs --exam
node --test tests/scout-jobs.mjs tests/scout-specialists.mjs tests/agent-*.mjs
node tests/scout-run-continuity.cjs
node tests/scout-voice-conversation.cjs
node tests/scout-exam50-report.cjs > "$SCOUT_EXAM_DIR/summary.json"
```

Use `--partial` on the report for progress. Without it the report returns 0 only for a complete, perfect main exam, 1 for a complete exam with misses and 2 for failed integrity checks while grading. Supplemental results stay separate.
