# Scout conversation audit

The [follow-up audit](SCOUT-QUEUE-AND-REASONING.md) covers queue reordering, paused work, steering and the expanded reasoning tests.

Local worktree on `codex/scout-autonomy-benchmarks` · Baseline `4b25134`

## Why the call stalled

The voice router treated “Yes, send that” as a new request. The queue waited for the email draft to finish, and the draft waited for the confirmation sitting in that queue. Repeating the phrase added more work. The text composer also limited send approval to message drafts.

Before the fix, the browser test observed one queued confirmation immediately after “Yes, send that.” The same test now reaches the simulated provider with the edited subject, records exactly one send and leaves the queue empty after nine repeats. No email or message was delivered to another person. This is a local result and does not establish the state of briq.sh.

## Behavior checked in Chrome

- **Confirm or correct.** “Send that,” “yes, send it” and “send the email” go through the live card. “Sent it,” “send it?” and a mismatched action cannot authorize delivery. An utterance that started before a recipient change cannot approve the revised card.
- **Ask something else.** The original draft stays available. Scout answers the side question, then the user can revise, send or cancel. The call restores the card without reading over the answer. A task explicitly queued after the send waited through a question and another edit, then ran once.
- **Handle errors.** An unrecognized recipient blocks conversational approval until corrected. A missing acknowledgement produced no automatic retry or success claim. “Did it send?” checks the most recently completed response, including a receipt placed next to an older prompt.
- **Keep actions separate.** With multiple reviews open, typed confirmation directs the user to the intended card. A spoken confirmation is bound to the action displayed at speech onset. The plan test rejected “send that” and “run the plan?” before accepting “run the plan.”
- **Recover after reload.** Nine stale send confirmations were removed from the restored test queue. The unrelated task survived in a paused state.

## What the scores measure

| Test | Result | Scope |
| --- | ---: | --- |
| New conversation checks | 27/63 before → 63/63 after | 60 command cases and three pause checks |
| Existing control suites | 51/51 and 38/38 | Routing, stops, steering and review boundaries. Three pause checks overlap the new suite |
| Unit and boundary tests | 1,034/1,034 | Quality, integrity, specialists, simulated providers, jobs and action scope |
| Complex workflows | 96/96 in each mode | Local workspace |
| Challenge workflows | 60/60 in each mode | Local workspace |
| Transfer workflows | 30/30 in each mode | Local workspace |
| Mixed workflows | 32/32 in each mode | Local workspace |
| Public question sample | 153/300 in each mode | Built-in assistant, strict final answer matching |

All 218 workflow cases per mode passed the expected-state and persistence checks. The harness reopens the workspace, checks added records and verifies that existing records were preserved. Each mode used the same cases. The workflow runner uses delegated local actions and final transcripts. The browser conversation tests exercise the actual review buttons and composer with simulated speech recognition, model responses and connectors. Split-pane context, connected app fixtures, web citations, 64,000-character inputs and media export checks also passed during this audit.

The [public sample and audio methodology](SCOUT-ASSESSMENT.md) explains the evaluation design. Each mode scored 50/50 for Boolean expressions, multistep arithmetic and sorting, 3/50 for date understanding, and 0/50 for object counting and GSM8K. Both modes missed the same items. No model API was called in these tests. These are custom samples. No competing agent ran this protocol.

## Largest remaining gaps

1. **Real speech and interruption reliability.** The recorded speech test missed 17 of 242 “stop” clips with the playback flag set and 8 of 242 while listening. Background clips triggered capture in 33/200 and 35/200 cases respectively. This measures capture only. Next, replay overlapping turns on actual devices with speaker echo, accents and noise. Measure missed cancellations, false approvals, time to silence and time to first spoken answer. Require zero unintended sends.
2. **Delivery under network loss.** Scout can report an uncertain mailbox outcome. The local checks cannot tell whether a real provider committed a send whose acknowledgement was lost. Validate Gmail and Outlook against a controlled recipient, including disconnections after acceptance, duplicate confirmations, refresh and expired authentication. Reconcile with the provider’s sent record before any retry.
3. **Open-ended reasoning and follow-ups.** The built-in assistant scored 51% on the public sample. The routing checks do not predict recognition of novel phrasing, planning quality or tool selection by a connected model. Compare the same unseen multi-turn tasks using a configured model and score the final account state, recovery, time and cost.
4. **Long-running and background work.** This change covers live conversation reviews. Separate background proposals still use their own review controls. Test durable handoff between voice, chat and the background worker across browser closure, multiple devices and competing drafts before extending spoken approvals to those surfaces.

## Reproduce

Run with the repository dependencies, Office runtime and local Chrome available. The public and speech runners use checksummed datasets and can reuse the local cache. No provider keys are needed.

```sh
npm run test:scout:voice
npm run test:scout:agent
npm run test:scout:parity
npm run test:scout:assessment
node --test tests/scout-quality.cjs tests/scout-integrity.cjs tests/scout-specialists.mjs tests/scout-providers.mjs tests/scout-jobs.mjs tests/scout-boundaries.cjs
node tests/scout-control-benchmark.cjs
node tests/scout-control-benchmark.cjs --exam
for suite in complex exam holdout mixed
do
  node tests/scout-workflows.cjs --"$suite"
  node tests/scout-workflows.cjs --"$suite" --voice
done
node tests/scout-speech.cjs --holdout
node tests/scout-public.cjs --holdout
```
