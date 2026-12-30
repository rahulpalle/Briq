# Scout runtime and delivery audit

December 30, 2026 UTC · local branch `codex/scout-autonomy-benchmarks` · [Measured results](scout-runtime-results.json)

**What the measurements establish.** The two input paths performed equally on 218 controlled workspace workflows per mode. A background job finished with Chrome closed in both cases. The server stayed awake. The biggest unverified capability is finishing long, open-ended assignments through a worker restart or a prolonged disconnection. Production was unchanged. No messages went to real recipients.

## Where to see work

- Chat shows elapsed time on an active plan. Bots → Logs includes planned foreground runs, background assignments and agent runs. Open a run to see the input mode, where it runs, progress, elapsed time, step count, retries, start delay and provider usage when available.
- Visible clocks tick each second. Background jobs poll about every 3.5 seconds. Scheduled worker status refreshes about every 4 seconds on the agents page. These are polling targets plus network time. A stale check becomes “Checking status…” after 20 seconds. Time spent waiting to reopen a browser is excluded from completed worker duration.
- A step can mean a completed plan item, a model pass in a draft and review job, or a tool operation in a scheduled agent. Compare within a workflow. Token counts depend on what the provider reports. The log distinguishes partial and unavailable usage. This is operational data, not an evaluation of answer accuracy.

## Continuity checks

| Scenario | Result | What was measured |
| --- | --- | --- |
| Chat → background | 1 result, 1.409 s after relaunch began | 2.112 s total on the test worker |
| Call Scout → background | 1 result, 1.280 s after relaunch began | 2.044 s total on the test worker |
| Seven simulated days without a client | 7 distinct results for 7 due runs | 14 triggers with injected delays from 0 to 14 minutes |
| Server checks | 54/54 passed | Schedules, expiry, cancellation, retries, tool use, isolation and reporting |

The [browser test](../tests/scout-run-continuity.cjs) launches Chrome with a persistent profile. It holds a scripted provider response until the browser exits. A second process restores the same account, verifies the server finish timestamp precedes reopening, and polls again to check for duplicates. Both jobs reported two responses and 76 fixture tokens. One observation per mode cannot establish typical latency or a speed advantage. The [scheduler test](../tests/agent-schedules.mjs) starts a fresh scheduler for every invocation with a shared filesystem store and simulated clock. After the client acknowledges the results, seven history entries remain.

**Which work survives closing the computer?**

| Execution location | Boundary |
| --- | --- |
| This tab | Foreground plans require the page. Closing it does not move work to a server. |
| Local server | Closing the browser can leave the worker running. Laptop sleep suspends local processing. Restarting the server loses in-memory one-off jobs. |
| Cloud | An accepted server job can run independently of the client. The local tests did not verify a deployed scheduler, sleeping laptop or live providers. A one-off background job uses an authorized snapshot. Proposals still require review. |

In this version [one-off jobs](../server/scout/scout-jobs.mjs) time out after 150 seconds. Hosted results request seven days of retention. The [deployment configuration](../deploy/vercel-preview.mjs) defaults to a 15-minute schedule and a daily backup with a 300-second scheduled function budget. [Scheduled agents](../deploy/agent-schedules.mjs) have a 330-second lease and retain 30 history summaries and at most 10 pending results per agent. Extended absences can exceed that window. A stopped or expired worker cannot publish a late success. A destination with an uncertain delivery must be checked before trying again.

## Messages

The [two-client test](../tests/message-receipts.cjs) dropped an acknowledgment and broke inbox refresh. Before the fix the sender still had no Delivered indicator at the 15-second timeout. On the final run it appeared after **2.824 seconds** without a reload. This is one injected failure scenario, not a delivery guarantee.

Conversation updates now continue independently of the inbox. Recipient acknowledgments have bounded retries. Bootstrap recovers a missing acknowledgment on the latest eligible direct message even when the private unread cursor has advanced. The client refreshes on reconnection and page restoration. The [account test](../tests/collab-session.cjs) used the hosted handler locally with UUID identities.

Sent means the service accepted the message. Delivered requires a recipient client acknowledgment. Reading history on the server or advancing unread counters alone cannot produce it. Read additionally requires visibility and the recipient’s opt-in. The tests checked an absent recipient, opt-in and revocation, files, offscreen messages, reply behavior, retries and group membership.

## Chat and Call Scout

All four local suites also checked saved state after reopening. Times are median / 95th percentile in milliseconds. The voice path begins with the final transcript. Neither microphone capture nor speech synthesis contributes to these timings.

| Workflow set | Chat passed | Chat ms | Call passed | Call ms |
| --- | ---: | ---: | ---: | ---: |
| Complex | 96/96 | 233 / 601 | 96/96 | 230 / 593 |
| Challenge | 60/60 | 209 / 323 | 60/60 | 203 / 336 |
| Transfer | 30/30 | 137 / 164 | 30/30 | 137 / 182 |
| Mixed | 32/32 | 154 / 188 | 32/32 | 157 / 192 |

The 63 conversation controls, 51 autonomy controls and 38 exam controls passed. Keep these separate because coverage overlaps. Chrome scenarios covered a 53-second input, interruption, steering, approvals, nine repeat confirmations, queue handling, hangup, page context and connected app fixtures. The Scout regression suite passed on an isolated rerun after a navigation timeout during concurrent browser testing. The local preview packaged successfully.

[Speech Commands v0.02](https://www.tensorflow.org/datasets/catalog/speech_commands) clips replayed through the [capture processor test](../tests/scout-speech.cjs) at 16 kHz with a simulated playback flag. A pass requires one speech start and end. This measures segmentation only. A captured clip can still be transcribed incorrectly or lead to a failed command.

| Capture condition | Speech | “Stop” subset | False starts on quiet clips |
| --- | ---: | ---: | ---: |
| Listening | 2,556/2,586 | 238/242 | 2/200 |
| Playback flag on | 2,544/2,586 | 232/242 | 0/200 |

Two experimental thresholds each gained one speech clip out of 1,896 on the separate development split and gained zero “stop” clips. The thresholds remain unchanged. The prior [local model evaluation](SCOUT-TRAINING-AUDIT.md) found 201/250 correct answers in chat and 202/250 on transcripts with 48 shared misses. That separate evaluation was not rerun here. Workflow success cannot establish equivalent spoken performance or general reasoning.

## Largest remaining gaps

1. **Reliable work across worker shutdowns.** [Codex Cloud](https://help.openai.com/en/articles/20001545-using-codex-cloud) describes execution while a computer sleeps. [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) documents remote sessions. Scout needs durable step checkpoints and safe resumption beyond one worker lifetime. A release test should power down the client and terminate a worker between steps, during review and after an uncertain external response. Require one saved outcome, zero duplicate actions, no automatic replay of an uncertain send and visible recovery or failure for each run.
2. **End-to-end voice reliability.** Compare the same spoken and typed tasks on real devices, including noise, echo, corrections and interruption. Track missed stops, false interruptions, transcription errors, time to first audio and actual completed actions. The transcript benchmark cannot capture this gap.
3. **Long-task quality and diagnosis.** [Devin Session Insights](https://docs.devin.ai/product-guides/session-insights) documents a timeline for examining progress and recovery. Keep a durable sequence of task events, including retries, stalls and recovery, with a retention policy. Test independently graded outcomes by task length and repeat count. [METR’s time horizon](https://metr.org/time-horizons/) relates success to human task duration. The local millisecond measurements answer a different question.

These are capability comparisons. No competing agent ran the same tasks in this audit, so no vendor ranking or percentage gap is justified.

## Reproduce

Run in the project checkout with its test dependencies and Chrome available. Run the browser suites serially. The speech test accepts a local archive in `SCOUT_SPEECH_DATA` or downloads the public test set.

```sh
npm run benchmark:scout:runtime
npm run benchmark:scout:autonomy
npm run benchmark:scout:exam
npm run test:scout:voice
npm run test:scout:parity
npm run test:scout
node tests/scout-speech.cjs --holdout
node deploy/vercel-preview.mjs
```

The preview command builds a local bundle. No deployment is part of the benchmark.
