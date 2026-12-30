# Scout reliability audit

Local changes on `codex/scout-autonomy-benchmarks` · December 30, 2026 UTC · [Scores and missed cases](scout-reliability-results.json) · [Regrading script](../tests/scout-reliability-report.cjs)

**664 of 700 public questions passed in each mode, up from 597.** Scout completed every one of the 2,048 controlled prompts in each mode. Real speech recognition, multi-step word problems and unfamiliar Python code still caused errors. No release or training run took place.

![Results on seven repeated samples](scout-reliability.svg)

## What changed on the public questions

Each comparison matches the same 100 items per family by question hash and index against the [80-suite run](SCOUT-EXAM80.md). Scout used its local utilities and Qwen3-4B-Instruct-2507 Q4_K_M on llama.cpp b13810. The browser exercised the ordinary composer and final voice transcript independently. Counts on this set are identical across the two modes. The older 153/300 screenshot used a different sample and configuration.

| Task | Before | Current | Main finding |
|---|---:|---:|---|
| Python return values | 36 | 85 | A bounded interpreter handles a subset of literal expressions, loops and collection operations. It parses the input as data. Unsupported programs fall back to the model. A separate repeat preserving case and internal whitespace also scored 85. Plain questions such as “What does this function return?” with inline Python now reach the same path in both modes. |
| GSM8K | 79 | 91 | Quantity questions reach the model more consistently. Two 75-second timeouts per mode and seven incorrect results per mode remain in the denominator. |
| BBH date understanding | 82 | 88 | Scout accounts for ordinal weekdays, quarters, corrections and calendar offsets. Eleven misses became correct and five prior matches became misses. All five new misses have a conflict between the stated year and the benchmark key. |
| BBH object counting | 100 | 100 | Mixed categories stayed correct on this sample. |
| BBH multistep arithmetic | 100 | 100 | Order of operations held across the repeated questions. |
| BBH word sorting | 100 | 100 | All lists matched. |
| BBH Boolean expressions | 100 | 100 | All expressions matched. The separate constructed tests also check numeric comparisons. |

On the six original **task types**, the larger repeated sample scored 579/600 per mode. The extra Python sample brings that to 664/700. This is a regression measurement on known examples. Question families informed development, so these scores cannot establish general performance on unseen problems. Results count service errors as misses and use the earlier grader's case and whitespace normalization. [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard), [GSM8K](https://github.com/openai/grade-school-math) and [CRUXEval](https://github.com/facebookresearch/cruxeval) are the public sources.

The date keys warrant a separate audit. For example, date items 72, 80, 102 and 117 describe US Thanksgiving 2001 but use 2002 in the target. Items 122 and 145 describe a five-year anniversary after January 2, 1958 but use 1961. Scout flags a missing computed date when none of the choices matches. All of these still count as misses. No target was changed.

## What Scout heard

The playback test replays the 16 kHz [Speech Commands v0.02 test archive](https://storage.googleapis.com/download.tensorflow.org/data/speech_commands_test_set_v0.02.tar.gz) from Pete Warden, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The browser audio processor runs with its playback flag set. The test supplies a single audio stream and does not reproduce real speaker echo.

| Check | Before | Current |
|---|---:|---:|
| Evaluation speech segmented during playback | 2,544/2,586 | 2,565/2,586 |
| Evaluation “stop” clips segmented during playback | 232/242 | 242/242 |
| Evaluation quiet clips rejected during playback | 200/200 | 200/200 |
| Evaluation “stop” clips segmented while listening | 238/242 | 242/242 |
| Evaluation quiet clips rejected while listening | 198/200 | 198/200 |
| Development speech segmented during playback | 1,827/1,896 | 1,858/1,896 |
| Development “stop” clips segmented during playback | 162/169 | 165/169 |
| Development quiet clips rejected during playback | 208/208 | 208/208 |

The two speaker partitions were evaluated separately. Both have been examined during development. “Stop” is a subset of speech. Clips replayed in two modes are counted separately within each mode only.

**Detection and command recognition differ.** Speech onset interrupts playback immediately. Stopping work depends on recognizing the words and matching the active request. In an additional local recognition pass using quantized Whisper tiny.en through Scout's WAV conversion, 222/242 “stop” clips produced exactly that word after punctuation cleanup. The remaining 20 included “step”, “so” and “stuff”. Among 216 other recorded commands, 167 were correct and none produced “stop”. Overall, 389/458 words matched. This sample includes 24 clips from each other command and every evaluation “stop” clip. Eight missing captures remain in the denominator. It does not measure the hosted transcription service.

On 200 synthesized arithmetic prompts, typed inputs scored 200/200 and transcribed audio scored 200/200. In a second set of 100 synthesized account commands, 90 completed in one turn. Eight confused “Stripe” with “strike” and two garbled the app or metric. The final replay requested clarification or gave a retry phrase in all ten cases with zero account calls on misses. Separate follow-ups completed 16/16 explicit corrections and rejected six ambiguous or out-of-scope replies. These used macOS speech synthesis and local Whisper with isolated service responses. Follow-ups do not increase the one-turn score.

## Workflow checks

- **Controlled browser prompts** passed 4,096/4,096 turns. There were eight templates with 256 parameter sets each, through both modes. They covered date offsets, ordinal weekdays, quarter boundaries, inventory changes, object categories, unit rates, arithmetic and Boolean comparisons. This measures repeated behavior within those templates.
- **Conversation** passed 38/38 control and 63/63 conversational checks. A separate browser test dropped the second speech segment. “Keep reading” resumed on the missed sentence without submitting the work again. Unclear single words during active work now prompt clarification. One “stop” clip transcribed as “start” and two produced blank-audio markers. A browser replay verified that a bare “start” asks for clarification and a blank segment invalidates even a partial approval, without queuing or sending. The suite also covered deliberate queues, spoken edits, duplicate confirmations, mute and hangup.
- **Sending and delivery** used isolated fixtures. For a lost acknowledgement, Scout checks for a matching sent copy without resending. Gmail uses a generated message ID with [Sent-folder filtering](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list). Outlook checks the matching [immutable ID](https://learn.microsoft.com/en-us/graph/outlook-immutable-id) in Sent Items because [submission can return 202](https://learn.microsoft.com/en-us/graph/api/message-send?view=graph-rest-1.0). A sent copy confirms submission to that mailbox, with no claim of recipient delivery. The Messages test also verified recipient acknowledgements, read privacy, opt-in, retries, group status and offscreen items. No external email or message was sent.
- **Background work** now saves a request ID before submission. A dropped response led to one job and one recovered result in each mode. Isolated Chrome sessions closed during work and recovered the result after reopening. A separate test restarted the local HTTP server after completion. An interrupted draft checkpoint required an explicit resume with the same assignment. These tests used simulated provider replies. A separate actual local model run answered one standalone background question per mode. Each reported 111 tokens. The local worker rejected workspace context, team requests, attached account sources and automated jobs.
- **Images and video** passed approval, cancellation, validation and download checks in both modes. The optional [Gemini image](https://aistudio.google.com/docs/image-generation) and [video](https://aistudio.google.com/docs/omni) adapter used fixture responses. The built-in renderer produced real PNGs and playable WebM clips with distinct frames. Live photorealism, film quality, provider latency and billing remain unverified.
- **Regression checks** passed 1,133/1,133 Node tests with zero skipped. An earlier overloaded concurrent run missed the transient “Sending…” label and stalled a playback test. The retry test now holds the failing connection open until it observes the pending indicator. The video check passed on an isolated rerun with its original playback threshold. High-load playback remains a risk.

## Local use and limits

Run `npm run test:scout:recovery` for the focused regression tests. The following command runs the full Node regression set.

```sh
node --test --test-concurrency=1 tests/scout-utilities.cjs tests/scout-data-reads.cjs tests/scout-boundaries.cjs tests/scout-voice.mjs tests/scout-jobs.mjs tests/scout-specialists.mjs tests/agent-*.mjs tests/mail-pagination.mjs tests/scout-send-recovery.mjs tests/scout-providers.mjs tests/scout-python.mjs tests/scout-local-history.mjs tests/scout-capture.cjs tests/scout-quality.cjs tests/scout-integrity.cjs tests/scout-snippet-results.cjs
```

Use a separate empty `SCOUT_EXAM_DIR` and run `npm run test:scout:reliability` with the local model port unset for the 4,096 browser turns. The [80-suite protocol](SCOUT-EXAM80.md) describes dataset paths, the private loopback model and offline speech setup. For the seven public samples run `node tests/scout-exam80.cjs public gsm8k cruxeval date_understanding object_counting multistep_arithmetic_two word_sorting boolean_expressions`. The recognition pass is `node tests/scout-speech.cjs --holdout --words` with the offline recognizer configured.

Standalone local background answers require the existing private loopback model settings. Start a prompt with “Background task” and review the local-only scope. Local history is optional. Set `SCOUT_LOCAL_JOB_HISTORY=1` on a single local server with `node:sqlite` to retain encrypted output snapshots for up to seven days, with expiry enforced on access. A local server and its model must stay running to compute. A closed browser is supported. Sleeping or powering off the host pauses or stops local work. Do not run two servers against the same local history directory.

Realistic media needs a dedicated server-side `SCOUT_MEDIA_GEMINI_KEY`. The app shows the prompt for approval before submitting a render. No key was installed. The built-in renderer remains available without the provider.

**Next priorities** are recognition on noisy live calls, local model timeouts, out-of-sample reasoning, authorized sandbox mailbox tests and a hosted worker test across devices. The prior [peer comparison](SCOUT-PEER-COMPARISON.md) uses different questions. This run provides no new ranking against other agents. The earlier 80-suite pass requirement remains unmet, so the 100-suite expansion is still gated.
