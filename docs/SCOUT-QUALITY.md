# Scout quality audit

**Local branch · December 30, 2026 UTC · No production changes**

The fixes are saved on `codex/scout-autonomy-benchmarks` at `95bf7fd`. The results combine runs during the repair cycle. I reran the assembled challenge, transfer, control, boundary and first-seed mixed exam on the final code.

The new exam initially exposed incorrect work in both modes. Scout treated “2 to 3 pm” as a 13-hour event, saved a folder before a condition was met and sometimes queued a spoken interruption. The same 60 cases now pass in each mode. The strongest result is matching saved outcomes across chat and completed voice transcripts. The largest unanswered question is how often a live model chooses the right actions without guidance.

## Results

The baseline used application revision `2aa1e04`. Commit `297136e` recorded the new challenge, transfer and control cases before application fixes. The first exploratory run had a missing period in one test's expected note. I corrected the fixture and reran both baselines before changing Scout. [Detailed results](scout-quality-results.json) include case groups, failures and timings.

| Local test | Chat | Call transcript | What it checks |
| --- | ---: | ---: | --- |
| New challenge before fixes | 21/60 | 21/60 | Twenty scenarios with three input sets |
| Same challenge after fixes | 60/60 | 60/60 | Same prompts and scoring |
| Transfer set on first run after fixes | 30/30 | 30/30 | Ten additional scenarios written up front and run separately |
| Randomly interleaved workflows | 64/64 | 64/64 | Two seeds across four apps, 10 actions or a duplicate at action 12 |
| Prior complex suite | 96/96 | 96/96 | Twelve scenarios including a 15-operation batch |
| Prior standard suite | 1,000/1,000 | 1,000/1,000 | Ten repeating patterns with varied inputs |
| Quarterly board package | Passed | Passed | Thirteen scripted model steps using real workspace tools |

Both entry points passed **1,250 of 1,250** scored workflows each, counting each row after fixes once and excluding the board package. The paired runs used the same prompts. The case count includes input variations and expected refusals. It does not represent 1,250 distinct user goals. The transfer set was withheld from the first run, but its authors also worked on the fixes.

The browser harness checks expected field values, object counts, preservation of prior data, no unexpected guests, selected answers and persistence of added records after reopening. A rollback passes only if the earlier workspace stays intact. These checks do not grade every sentence of the answer. Routine writes use delegated mode in disposable local profiles.

### Additional checks and exceptions

- New interruption and approval probes improved from **19/38 to 38/38**. The original **51/51** controls also passed. Some probes check exact wording or routing, so a miss did not necessarily mean Scout took an unsafe action.
- The seven-page comparison covered Tasks, Calendar, Mail, Messages, Meetings, Home and Space Recent. All **14** parity checks passed, including sources through follow-up calculations, restricted context and approval gates.
- A simulated call passed **17** conversation checks, including 53 seconds of speech, interruptions during playback and inference, drafting, queue order and closing the call. The separate steering suite also passed after fixing a regression where “Discard this” interrupted active work. The attachment suite initially timed out on Escape. The preview now handles Escape directly and the rerun passed.
- **1,071** automated checks passed. Eight boundary tests include a single test that compares 512 scheduled blocks with an independent UTC clock. The 512 inputs count as one test.
- The original command suite passed **16/16**. A separate legacy variations suite scored **11/12** because it required no writes for a valid seven-minute block starting at 11:58 pm. Both the requested folder and the event ending at 12:05 am were saved. The revised suite keeps the original prompt, checks both records and tests a separate invalid minute for rollback. The revised suite scored **14/14**. The original miss is preserved in the results file.

## What changed

1. **Planning and execution.** Scout now recognizes numbered steps, bullet checklists, a task owner before a project, notes in existing folders, and chained edits. Quoted multiline instructions stay literal. Unsupported continuations and conditions stop the local plan before a partial write.
2. **Calendar.** Compound durations and blocks shorter than a day can cross midnight. Shared AM or PM is resolved for clear ranges. Invalid dates and unrepresentable local times are rejected. A first-pass regression on blocks of 24 hours or more was corrected.
3. **Calling.** More stop, wait and correction phrases route to the current work. Explicit follow-ups stay queued. The send permission vocabulary was not expanded.
4. **Evidence.** Four new checks initially failed across chat and calls. A URL verified by the page reader now survives a later calculation. Listing connections no longer counts as a client's reply. For recognized third-party conditions, Scout requests supporting material and asks the user to confirm the condition before proceeding. It cannot independently authenticate what a person intended.
5. **Quality controls.** The local release test command now runs the new exam. The mixed set combines independent task, note, calendar and unsent-email steps in different orders using seeds 63481 and 89017. Sixteen of 64 cases per mode deliberately fail late and require rollback.

## Comparison with public products

These are capability comparisons from the vendors' documentation. No matching accounts or independent results for the other products were available for a numerical ranking.

| Reference | Local Scout evidence | Remaining gap |
| --- | --- | --- |
| [Grok Bot](https://docs.grok.com/grok-bot/how-grok-bot-works) uses connected apps and a persistent cloud computer with a browser and command line. | Connected mailbox and file fixtures, scoped Briq controls, public-page reads and cited search. | Reading a page does not establish the ability to navigate arbitrary authenticated sites, complete forms or verify a purchase. |
| [Meta Muse](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/) describes proactive work that can continue after the app closes and return for approval. | Scheduled checks, monitor registration failure, recovery after reload and saved receipts. | No multi-day live worker trial, expired-credential recovery trial or independent test of proactive goal selection. |
| [Devin](https://docs.devin.ai/work-with-devin/devin-session-tools) offers an IDE, shell, browser, side chat and takeover during development. | Local code issues, isolated snippet checks, saved file verification and steering. | No end-to-end repository checkout, patch, build, browser review and pull request evaluation. |

## Next quality gates

1. Run the same unseen assignments through a configured model in isolated test accounts. Grade factual support, choosing the right source, completion, number of interventions and unauthorized actions separately. Any unapproved send, duplicate write or cross-account disclosure blocks release.
2. Replay recorded speech with noise, pauses, accents and corrections halfway through a sentence. Measure transcription errors, interruption latency, time to first audible response and false stops. The local workflow times exclude speech recognition, synthesis and production inference.
3. Test long-running jobs with a closed browser, network loss and token expiration. Verify a single durable result and a usable receipt after recovery.
4. Benchmark general browser and repository work separately if those execution environments become available. Do not infer either capability from a workspace score.

## Reproduction

Use the checked-out branch with its Playwright, Chrome and Office dependencies. No live provider is required. The [previous deployment audit](SCOUT-PARITY.md) is historical. This iteration did not republish or retest production.

```sh
npm run benchmark:scout:exam
SCOUT_MIX_SEED=89017 node tests/scout-workflows.cjs --mixed
SCOUT_MIX_SEED=89017 node tests/scout-workflows.cjs --mixed --voice
npm run test:scout:parity
npm run test:scout:voice
npm run test:scout:release
```

The final command includes the full standard and complex runs and repeats several of the narrower suites. The audit used component runs and targeted reruns during repairs. The machine-readable summary retains the original variations miss. The [earlier benchmark](SCOUT-AUTONOMY-BENCHMARK.md) describes other workloads and how to configure a separately authorized model evaluation.
