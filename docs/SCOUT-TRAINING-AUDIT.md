# Scout chat and call audit

Local branch `codex/scout-autonomy-benchmarks` · Starting point `1fb181b` · December 30, 2026

**Decision.** Keep the base model. Both fine-tuning experiments regressed. The application changes work independently of those checkpoints. Production, provider weights, and connected accounts were left alone.

## What changed

- The optional local reasoning path now carries up to three consecutive local question and answer pairs across typed messages and final voice transcripts. It caps history at 4,000 characters and stops at the first incompatible pair. It omits workspace results, uploads, incomplete turns, other chats, and mismatched reading modes or projects. The loopback endpoint accepts alternating user and assistant pairs only. Inline questions still run independently.
- Auto gives more effort to spoken quantities, code tracing, evidence comparisons, and a correction to a complex question. It uses the attachments captured for the submission. Manual model choice and provider boundaries stay in place. This can increase inference cost when a higher-capacity model is chosen.
- Built-in arithmetic can apply “double that”, “what is 15% of that”, and “use twelve instead of eight” when the previous operand is unambiguous. Calendar follow-ups accept explicit relative offsets from an ISO date. The calculator does not rerun workspace commands.
- The isolated QuickJS worker tests small nested arrays and plain objects, including field values, array order, and missing keys. It rejects unsupported or oversized values, nonfinite numbers, cycles, sparse arrays, and accessors. Comparison runs outside the guest. The worker retains the previous runtime, memory, and time limits. This is limited to synchronous JavaScript snippets.
- The call capture processor now considers recent sound level changes alongside periodicity. Speech starting in a quiet room can interrupt at lower levels. A steady low hum ending in silence is less likely to be treated as a spoken request.

## Switching between chat and a call

[Machine-readable results](scout-training-results.json) accompany the [test cases](../tests/scout-local-transfer.cjs). The browser used the real Scout composer, final transcript handler and an authenticated local Qwen3 4B Instruct 2507 GGUF server. Each pair started in a fresh thread. The second question switched modes and used the first answer that Scout actually saved. Eight two-turn scenarios ran in both directions. Answers were compared exactly after trimming and ignoring case. There were no external provider calls.

| Two-turn test | First run | Final run |
|---|---:|---:|
| Typed question followed by a voice transcript | 12/16 turns | 16/16 turns |
| Voice transcript followed by a typed question | 12/16 turns | 16/16 turns |
| Both turns correct | 10/16 conversations | 16/16 conversations |

The first run already included local history. The parser was splitting answer-format requests into extra commands, such as “Just the name” after a question. It now checks that the first clause can start a workplace action before enforcing dependencies. Incomplete actions still stop. An explicit request for a bare number now triggers the numeric answer path on quantity problems. The tests cover short recall, corrections, date offsets, arithmetic, physics, Python output, history and passage retrieval. This is a regression set used for debugging. It cannot establish broad intelligence or speech recognition quality.

## Application checks

- 1,052 unit, provider and boundary checks passed. The 63 conversation-control checks passed alongside browser scenarios for interruptions, mute, cancellation, spoken edits, switching threads, pausing, steering and repeated approvals. No live deliveries were attempted.
- The two quick complex-workflow runs passed 36/36 each across 12 templates. Each checked the resulting workspace after a fresh tab opened. Cases included fifteen dependent steps, an invalid last step, cross-app creation and an unsent draft.
- Split-pane and connected-account checks passed when run separately. During concurrent tests Chrome reported a suspended loopback connection and a page-load timeout. The isolated rerun retained the original time limits. The tests use fixtures for external model, web, audio and mailbox services. Provider availability and real delivery remain unverified.
- Both modes preserved provider-bound test scripts from 4,001 to 64,000 characters and rejected 64,001. A fixture echoed request details. This checks transport and history retention. The optional loopback language model still has a 4,000-character prompt limit. The built-in script inspector can handle certain longer tasks independently.
- Both modes generated PNG illustrations and silent 1280 × 720 WebM animations. The tests checked nonempty images, changing frames, persistence through reload, cancellation and invalid scene rejection with built-in graphics and a simulated scene provider. Media quality was not judged.
- All five configured model options and Auto passed picker and routing checks with simulated providers. The test targets the visible split-pane controls. Browser tests also ran structured JavaScript output checks in QuickJS.

## Public question samples

The [source manifest](../tests/scout-breadth-sources.json) pins 19 sets of ten questions. Each runs through the app once in each mode, with separate chats, identical prompts, three inference slots and temperature zero. Single-choice questions require the correct option letter in parentheses. Python predictions require the exact output representation. The reference answers stay in the evaluator. Ten items per subject offer a small regression check and cannot determine a leaderboard rank.

| Sample | Chat | Final voice transcripts |
|---|---:|---:|
| Earlier app version | 149/190 | 149/190 |
| This app version | 149/190 | 150/190 |

During development, applying a conversation prompt to standalone questions and looking for answer-format cues inside passages and options reduced chat to 137/190. I stopped that exploratory run before finishing voice. Restoring the standalone prompt and narrowing directions recovered the earlier chat score. The completed rerun had zero harness exceptions. All previously correct items passed again. The one difference was COPA item 8, which voice passed and chat missed. A one-question difference is insufficient to favor either mode.

A separate [six-task run](../tests/scout-public.cjs) on indices 100–109 scored **52/60 per mode**, with identical pass and miss IDs. Boolean logic, arithmetic, word sorting and object counts each scored 10/10. Dates scored 8/10. [GSM8K](https://github.com/openai/grade-school-math) scored 4/10. The other five tasks come from [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard). The earlier tools-only test included these indices, so the six-task sample is a regression check. It uses a different slice from the earlier 300-question comparison. On these ten GSM8K prompts the local end-to-end median was 22.5 seconds for text and 22.3 seconds for transcripts. That delay is a practical obstacle for calls. A longer answer that includes the correct number can still fail the required final-answer format.

Across both sets, chat passed 201/250 and transcripts 202/250. Both passed the same 201 questions and missed the same 48. The automated parity check therefore **failed** on the remaining one. This is a simple pooled count across small samples, without competitor runs, full benchmark coverage or a fresh held-out test. The single-item difference and the shared misses make it important to measure accuracy separately from mode parity.

I repeated the ten COPA questions with one browser worker and one local inference slot. Both modes scored 10/10 and the app sent byte-identical local reasoning request bodies on all ten pairs. The repeat does not establish what caused the original difference. It shows that the difference did not reproduce under serial execution. The original scores remain in the report. Before release, repeat under varying concurrency, inspect failures and measure response-time tails separately from correctness.

The weakest short samples were Python output (3/10), mathematical word problems with options (4/10), and high-school physics (5/10) in both modes. The MMLU computer science sample scored 8/10. Neither test evaluated building or maintaining a repository. The [training lab instructions](../tools/scout-lab/README.md) explain how to reproduce the paired runs, check for execution errors, and flag disagreements and regressions even if the total rises.

## Voice capture

Replay of the same speaker-split [Speech Commands v0.02](https://www.tensorflow.org/datasets/catalog/speech_commands) sample, using 16 kHz audio and a simulated playback flag. A speech pass needs one start and one end. A quiet pass needs zero events. “Stop” is a subset of speech. This measures capture, not transcription, speaker identity, intent, or successful cancellation.

| Measure | Before | Selected version |
|---|---:|---:|
| Listening, speech captured | 2,570 / 2,586 | 2,556 / 2,586 |
| Playback, speech captured | 2,521 / 2,586 | 2,544 / 2,586 |
| Listening, stop captured | 234 / 242 | 238 / 242 |
| Playback, stop captured | 225 / 242 | 232 / 242 |
| Listening, false starts | 35 / 200 | 2 / 200 |
| Playback, false starts | 33 / 200 | 0 / 200 |

Repeat with `node tests/scout-speech.cjs --holdout --revision=1fb181b` and `node tests/scout-speech.cjs --holdout` on the same archive.

The selected threshold reduces unintended interruptions. It lost 14 general speech captures while listening. The less conservative 2.5× setting recovered three of those 14 but produced eight false starts while listening and six during playback. Both settings were inspected on this split, so it is now regression data. Validate on fresh consented recordings with background speakers, speaker echo, accents, music, compressed microphones and actual permission changes before treating these rates as representative. An audio trigger alone cannot approve any action.

## What training established

The [local lab](../tools/scout-lab/README.md) used [MLX LM](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md) and a pinned [4-bit Qwen3 4B Instruct checkpoint](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit/tree/50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b). The 192 synthetic examples used 16 families. The 31 validation examples varied parameters within those families. No private messages, recordings, or benchmark answers were used for training. The optimizer updated 3.67 million parameters, about 0.091% of the model, in eight layers. Each adapter is about 14 MiB.

| Raw model screen | Exact answers out of 48 | Decision |
|---|---:|---|
| Base | 27 | Keep |
| First adapter, 48 steps | 0 | Reject. The training template taught extra output markers and several answers were wrong. |
| Second adapter, 24 steps | 24 | Reject. Correcting the template and lowering the learning rate recovered formatting but lost three correct answers. |

The main comparison ignored letter case. A second pass preserving case scored 26/48 for the base, 0/48 for the first adapter and 22/48 for the second. Both comparisons favored the base.

The second adapter lost one item each in dates, evidence extraction, and instruction following. It gained none. A validation loss decrease from 3.808 to 0.564 on related examples did not predict transfer. Both base and second adapter scored 0/6 for strict word-problem answers and 1/6 for Python output. Answers with a valid calculation but extra text were counted as misses. This small screen uses a fixed short-answer format, supplied conversation prefixes and no tools. It tests a different backend and protocol from the [previous 300-question application sample](SCOUT-QUEUE-AND-REASONING.md). Do not combine their scores.

## Remaining work, ordered by risk

These are engineering priorities. No competitor ran Scout's test suite. Product documentation identifies capabilities to evaluate, not comparative results.

| Priority | Gap | Next acceptance test |
|---|---|---|
| 1 | Real speech and interruption. [Grok's voice API](https://docs.grok.com/developers/model-capabilities/audio/speech-to-speech) describes bidirectional audio streaming. Scout still transcribes clips and speaks the answer in chunks. | Measure end-of-speech to first audio, barge-in to silence, false capture, missed words, lost corrections and false approvals on fresh devices. Keep all send authorizations bound to the current card. |
| 2 | Reliable long-running work. [Muse](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/) describes long-term goals and ongoing projects. | Exercise browser closure, interrupted multi-day runs, changed permissions, offline recovery and concurrent devices. Verify one committed result per action and show unresolved delivery explicitly. |
| 3 | Repository work. [Codex](https://openai.com/index/introducing-codex/), [Claude Code](https://code.claude.com/docs/en/overview) and [Devin](https://docs.devin.ai/get-started/devin-intro) describe broader software engineering workflows. | Provision isolated repository environments with restricted credentials. Measure patch correctness against independent tests, reviewable diffs, reproducible builds and rollback. Scout’s snippet results cannot establish repository-level coding ability. |
| 4 | Cross-app reasoning and factual support | Evaluate on dedicated connected test accounts with quoted source evidence, changed files, incomplete records and provider outages. Compare the final state and permission boundaries after every run. |
| 5 | Model improvement and economics | Use diverse, independently reviewed data. Hold out complete problem families. Compare multiple base models, routing policies and adapters with matched costs. Record exact outcomes, latency percentiles, tool retries, and repeated-run consistency. |
| 6 | Media, long context and multilingual behavior | Test original visual quality and edits separately from file persistence. Assess page and document coverage beyond rendered rows, spoken accents, language switching and long scripts. |

For repeated trials, record final state separately from the transcript, following the distinction in [Anthropic's agent evaluation guide](https://www.anthropic.com/research/demystifying-evals-for-ai-agents). A release needs independent review of both fresh outcomes and regressions. New models should remain opt-in until they pass broader quality, privacy, action and latency checks.
