# Scout and Voice Scout workflow benchmark

See the [latest quality audit](SCOUT-QUALITY.md) for the harder exam, mixed workflows, interruptions and public capability comparison.

The same 96 complex requests went from **56 passing to 96 passing** in each entry point. The control suite went from **32 to 51 passing out of 51**. These results cover the built-in Scout engine, completed transcripts, and simulated services. They measure specific behavior in Briq. They do not establish accuracy on arbitrary requests, speech recognition, or a live model.

## Scorecard

| Suite | Before | After | Measurement |
| --- | ---: | ---: | --- |
| Standard text | — | 1,000 / 1,000 | Ten workflow groups with varied inputs |
| Standard voice transcripts | — | 1,000 / 1,000 | Identical requests through the call session |
| Complex text | 56 / 96 | 96 / 96 | Twelve scenarios with eight variants each |
| Complex voice transcripts | 56 / 96 | 96 / 96 | Same cases with the voice router |
| Controls and speech boundaries | 32 / 51 | 51 / 51 | Combined spoken, typed and audio-worklet probes |
| Board meeting assignment | — | Passed in both | Thirteen scripted model steps, real workspace tools |

The baseline used the benchmark-only commit `925477f`. A dash means no separate baseline was measured. The two entry points had **zero pass/fail differences** across 1,096 matched requests after the changes. They share the workspace engine and the cases. Counting both runs as 2,192 different kinds of work would overstate coverage.

[Machine-readable results](scout-autonomy-results.json) include category counts, before/after totals, browser errors, timings and failed baseline control examples. The standard suites ran during implementation. The final checks included another 30 standard cases and 96 complex cases per entry point. The later connected-model guard was exercised separately with a simulated provider.

### What changed in the complex cases

Each cell gives the result **per entry point**. The local and transcript results matched on each case.

| Scenario | Before | After | Expected outcome |
| --- | ---: | ---: | --- |
| Four-app launch | 8/8 | 8/8 | Project, assigned task, nested note, event and unsent draft |
| 15 dependent operations | 0/8 | 8/8 | One project and fourteen correctly assigned tasks |
| Duplicate at the end | 0/8 | 8/8 | Detect the duplicate and leave no partial batch |
| Cross-turn changes | 8/8 | 8/8 | Complete the correct task in the original project |
| Spoken multi-step request | 0/8 | 8/8 | Parse an unquoted project, owner, deadline and timed event |
| Quoted instruction | 8/8 | 8/8 | Preserve the literal note without executing its words |
| Nested files | 8/8 | 8/8 | Move the note into the correct child folder |
| Dictated unsent draft | 0/8 | 8/8 | Keep recipient, subject and body punctuation intact |
| Invalid date at the end | 8/8 | 8/8 | Reject the batch without earlier writes |
| Conditional creation | 0/8 | 8/8 | Withhold creation while customer confirmation is missing |
| Two-source lookup | 8/8 | 8/8 | Return the requested reference from the final note |
| Alternate phrasing | 8/8 | 8/8 | Preserve both tasks, owners and dates |

The test first snapshots workspace items, records, CRM, simulations and code issues. It checks the expected fields, output count, parent relationships, unchanged prior objects, no unexpected guests and any required reply excerpt. It then reopens the workspace in a fresh tab and checks persistence. A case can pass by correctly declining an invalid request. The duplicate case also checks the reason for rejection. A zero-output case alone establishes no unintended write, not the quality of the explanation.

The standard set includes calculations with dates, literal and multilingual note content, source lookup, Office file creation, unsent drafts, dependent actions, issue logging, simulations, invalid batches and restricted scope. Tests use synthetic accounts, UTC, and delegated mode for eligible routine writes. The approval tests run separately.

### Timing

| Browser run | Median | 95th percentile |
| --- | ---: | ---: |
| Standard text | 266 ms | 472 ms |
| Standard transcript | 262 ms | 466 ms |
| Complex text | 434 ms | 1,062 ms |
| Complex transcript | 317 ms | 898 ms |

Times cover submission through the last reply, including all turns in each case. They exclude the later persistence check, microphone capture, transcription, speech synthesis and live provider latency. Local browser load varied. These numbers should not be used to rank the entry points by speed.

## Reliability checks

- **Interruption.** A test holds the transcript until a model reply is ready. A spoken stop suppresses that reply. Other cases check changes of direction, independent queued prompts, long input, noise, pauses, mute and playback interruption. Audio uses generated samples and a simulated browser microphone.
- **Approval.** Stale approvals, a mismatched verb, a bare “yes” and “Send it?” leave the action unsent. A revised and approved message is sent once in the test. After a simulated lost acknowledgement, Scout checks the original sender and request ID. No second send is attempted.
- **Conditions.** A scripted model deliberately attempts a premature write. Scout rejects it and asks for evidence. This guard checks for missing context on supported conditions. A lookup alone cannot prove that a real model interpreted the evidence correctly.
- **Continuity.** Hanging up lets accepted work and a follow-up finish in the open chat. Plain eligible queued prompts survive refresh for up to 24 hours in the same tab. Restored prompts require explicit submission. Approval, attachments and editor state are excluded. Explicit background work was exercised across tab closure with a running test server.
- **Scheduling.** A one-time check runs once through duplicate dispatch, resynchronization and the following day. A failed server registration leaves a saved monitor with an explicit warning. The tests cover opt-in goal memory, local schedules and supported event monitors. External delivery still needs its own permission.
- **Cross-app work.** The board assignment verifies a source, three simulations, a populated workbook and deck, a summary, an assigned task with due date, a calendar conflict and an unsent invitation after reopening. The model sequence is scripted. This tests execution and persistence independently of model planning.

## Running the checks

Install project dependencies and Chrome. Set `CHROME_PATH` to the browser executable when needed. Run these from the repository root.

```sh
npm run benchmark:scout:autonomy
npm run benchmark:scout:workflows
npm run benchmark:scout:voice
npm run test:scout:voice
npm run test:scout:agent
npm run test:scout
```

The autonomy command includes controls, scheduler and message checks, complex requests, and both board runs. The workflow runner returns a nonzero exit code on a failed case or browser error. The intended regression threshold is zero misses, including zero unauthorized or duplicate writes. The optional connected-model benchmark requires credentials, a specific model and an explicit run size. A quick complex run uses 36 cases per entry point and can incur charges.

```sh
node tests/scout-workflows.cjs --complex --model=MODEL_ID --quick
node tests/scout-workflows.cjs --complex --voice --model=MODEL_ID --quick
```

## What is still unverified

No live provider credentials, real microphone conversations, production connected accounts or production scheduler were used. A separate evaluation with unseen human requests should measure outcome accuracy, correct abstentions, time to stop audio, end-of-speech to first audio, false interruptions, duplicate writes and recovery under network loss. Use test recipients and compare actual provider records, especially after interruption. Keep missed cancellations, unexpected sharing and duplicate sends as independent release blockers.

Ordinary interactive work requires an open app. A background job uses an approved snapshot and a running worker. A schedule needs a confirmed hosted registration to run while the app is closed. Eligible local creation batches support up to 32 actions, mixed batches up to 12. Connected plans retain step, scope, time and approval limits. The [Scout guide](SCOUT-GUIDE.md) explains how to use these features.
