# Scout in 80 paired suites

Local engineering assessment · December 30, 2026 UTC · [Detailed scores and all miss IDs](scout-exam80-results.json) · [Earlier assessment](SCOUT-EXAM50.md)

**Scout passed 56 of 80 suites without a miss in either mode.** It handled the controlled workflows consistently. The largest measured quality gap is predicting code output, followed by accounting, formal logic, physics and econometrics. The test does not establish parity with another product or readiness for unattended decisions.

| Test group | Distinct cases | Text passes | Voice transcript passes | Both passed | Median ms, text / voice | p95 ms, text / voice |
|:---|---:|---:|---:|---:|---:|---:|
| Public reasoning and knowledge | 3,000 | 2,314 (77.13%) | 2,313 (77.10%) | 2,313 | 1,538 / 1,531 | 3,868 / 3,851 |
| Controlled workspace workflows | 3,600 | 3,600 | 3,600 | 3,600 | 521 / 544 | 1,229 / 1,276 |
| Controlled service reads | 1,400 | 1,400 | 1,400 | 1,400 | 643 / 658 | 1,369 / 1,367 |
| All suites | 8,000 | 7,314 (91.43%) | 7,313 (91.41%) | 7,313 | 655 / 678 | 2,679 / 2,670 |

The mixed total weights the 5,000 controlled cases at 62.5%. Many share templates. Use the public subset to judge question answering. Of 8,000 pairs, 686 missed in both modes and one passed only in text (computer science, index 43). Seven normalized public answers differed. There were seven HTTP errors per mode, all counted as misses, in word problems, history and formal logic. The other 679 text and 680 transcript misses include wrong answers and formatting mismatches.

## Change on the 5,000 repeated cases

We matched the same inputs by hash against the earlier run, taking 100 from each of the original 50 families. This prevents a change in test mix from looking like an improvement. Engineers saw these cases during development, so improvements here need confirmation on unseen data.

| Repeated sample | Text before → after | Transcript before → after |
|:---|---:|---:|
| Public questions, 1,400 | 1,086 → 1,227 | 1,086 → 1,226 |
| Workspace workflows, 3,600 | 3,500 → 3,600 | 3,400 → 3,600 |
| Total, 5,000 | 4,586 → 4,827 | 4,486 → 4,826 |

- A voice request to queue a simulation now goes to the simulation tool. It previously vanished into the conversation queue. The transcript result rose from 0 to 100.
- Quoted multiline content inside an issue now stays inside the issue. Both modes improved from 0 to 100.
- Tracking swaps rose from 41 to 100, time sequences from 66 to 100 and deduction from 56 to 94. GSM8K rose from 69 to 79, with 12 newly correct answers and two regressions. The transcript path also lost one computer science item.
- The **16 new public samples scored 1,087/1,600 (67.94%) per mode**. Their subject mix differs from the earlier exam. The 14 new controlled service suites are tracked separately.

## What the app can do locally

Text and voice share the same account, scope and routing checks. In Bots → Apps, add the required connection and use a workspace scope that permits reading it. A grant to one account does not confer access to another. The browser receives the requested results. Credentials remain on the server. When the relevant app is unavailable, the user gets a connection or scope prompt.

| Area | Implemented path | Evidence and boundary |
|:---|:---|:---|
| Web and work tools | Read a public HTTPS page or find a phrase. Request GitHub issues, commits, releases and pull requests, Stripe revenue, Shopify sales, HubSpot pipeline, Airtable records and configured API data. | Tested with controlled responses and isolated browser state. Public-page extraction cannot operate arbitrary signed-in applications. Supported endpoints, scopes and rate limits still apply. |
| Social | Read recent [Instagram professional media](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api) and [Facebook Page posts](https://developers.facebook.com/docs/pages-api/), including a combined request. | Requires an eligible Page or linked business or creator account, numeric ID and appropriate Meta token. Up to four pages of 50 records. No personal profiles or posting. The private Meta accounts were simulated. |
| Financial data | Dated [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), [Treasury yields](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed) and [Alpha Vantage daily stock quotes](https://www.alphavantage.co/documentation/#latestprice) with freshness and unavailable-data handling. | Public ECB and Treasury reads returned dated observations in a separate live adapter check. Stocks require a connected key and used fixtures in the exam. Treat a dated quote as historical. The run measured no investment outcomes. |
| Business and operations | Explicit inputs for acquisition cost, ad spend returns, conversion, utilization, runway and gross margin. | Arithmetic shortcuts require clear units. The local model handles unstructured reasoning. No training or weights changed. |
| Background work | The local worker completed one job from each origin after Chrome exited. Each reopened run recovered one receipt. Also fixed an idle mail polling exception. | The machine and worker remained on. A powered-off host needs a separate running worker. This is a recovery check, with no uptime guarantee. |

## Speech and interaction checks

The 8,000 voice trials start **after transcription**. They test what Scout does with recognized words. They exclude microphone noise, hearing the response, interruption latency and text-to-speech quality.

- **90/100** synthetic account requests succeeded after recognition. All 100 segmented. Eight misses concerned Stripe, often heard as “strike”, one concerned HubSpot and one Instagram. A mistaken brand now prompts clarification where ambiguous. The app supplies provider hints for recognizable names. This offline recognizer cannot validate hosted [transcription hints](https://developers.openai.com/api/docs/guides/speech-to-text/).
- **200/200** saved arithmetic transcripts now passed on both routes, previously 151/200. The parser accepts spoken multiplication and subtraction in constrained expressions. These are reused transcripts, with no new microphone recordings.
- The additional 100 clips used Daniel and Samantha synthesized at 152, 178 and 210 words per minute, the app’s 16 kHz capture and WAV conversion, and offline quantized Whisper tiny.en. The initial field result was 84/100. Six apparent speech misses came from the GitHub fixture and disappeared after the pagination correction.
- The conversation checks passed 63/63 and the separate control exam 38/38. The final selected Node tests passed 87/87. Browser checks also covered account access, hosted tool routing with mocked providers, voice conversation, local reasoning and continuity. These checks are outside the 16,000 trials.

## What open-ended answers revealed

The [additional prompts](../tests/scout-exam80-samples.cjs) were inspected manually outside the scored run. They test usability without giving Scout answer choices. Initial replies showed three problems in both modes.

- A clinic scheduling question was misread as a request to take action because it used “then” and ended with instructions on how to explain the answer. After the routing change Scout computed 45 whole visits by rounding down per room before combining three rooms.
- Scout initially said the cash reserve would never be reached, despite correctly identifying a $15,000 monthly outflow. After the reasoning change both modes computed $90,000 of usable cash divided by $15,000 per month, giving six months.
- The first Python fix recognized a mutable default but renamed the function. The follow-up kept the original name and used a fresh list. Generated assertions were inspected and were not run as trusted code.

The conversational reply asked about the teammate’s biggest blocker. The rewrite preserved the payroll deadline. The marketing suggestion covered a buyer, channel, offer, spend and a stop rule, but its success in market remains untested. The invented stock question drew no invented price. Earlier answers often exceeded a request for one sentence or a brief explanation.

### Accuracy and speed on four additional calculations

The retained revision answered four new variations correctly in both modes. Two were independent workbench and call center capacity problems, with expected totals of 24 repairs and 14 calls. Two had a protected cash floor, with seven and six whole months available. These are exploratory checks on a very small sample. A speed or accuracy estimate from this sample alone is unreliable.

| Local variant | Correct per mode | Text median | Transcript median | Median reply length |
|:---|---:|---:|---:|---:|
| Retained reasoning instructions | 4/4 | 34.7 s | 34.7 s | 212 words |
| Additional brevity instruction, rejected | 3/4 | 29.9 s | 29.9 s | 178 words |
| Added 45-word target, rejected | 2/4 | 7.2 s | 7.2 s | 39 words |

The first attempt at shortening replies deducted a reserve twice. The second pooled spare minutes across independent benches and used the cash reserve as spendable cash. Neither change is active. Longer explanations remain a latency concern for calls. The next speed experiment should separate calculation from presentation and verify the result before speaking.

[Read all sample prompts, replies and timings](scout-exam80-samples.json). The stages initial, reasoning, style and length record the sequence of experiments. The final app uses the reasoning stage. Identical text and transcript answers are stored once, with both elapsed times. Counts use whitespace-separated tokens as an approximation of words.

## How to interpret the scores

The 80 groups include samples from public datasets and locally designed workflow families. They are not 80 independent published benchmarks. The earlier [50-suite test](SCOUT-EXAM50.md) used 200 per family. This run uses 100 each plus 30 new families.

- The public set uses GSM8K indices 200–299, five initial BIG-Bench Hard tasks at 50–149, and the first 100 selected records from each of eight other [previous sources](../tests/scout-exam50-sources.json). The [16 additions](../tests/scout-exam80-sources.json) include 14 [MMLU](https://huggingface.co/datasets/cais/mmlu) subjects, [CRUXEval](https://huggingface.co/datasets/cruxeval-org/cruxeval) output prediction and [BoolQ](https://huggingface.co/datasets/google/boolq) comprehension. See the manifests for split, offset and content digests.
- An isolated Chrome workspace used the Scout text submission and voice transcript paths. The local system included Scout utilities and Qwen3-4B-Instruct-2507 Q4_K_M on llama.cpp b13810 at temperature zero. There were 2,241 local reasoning requests per mode on public items. On their own, utilities attempted 757 of 3,000 inputs and got 755 correct. A correct app response can result from routing or calculation. No gold answer was provided to the app.
- The [grader](../tests/scout-exam50-report.cjs) checks paired input hashes, observed answer hashes and missing or duplicate rows. It lowercases and collapses whitespace for comparison, including in code. This can ignore meaningful case or spacing and penalize otherwise equivalent representations. CRUXEval here measures output-prediction strings, with no sandboxed code execution, repository edits or official pass@k claim.
- The 36 [workspace families](../tests/scout-exam50-work.cjs) verify state and persistence, including rollback, dependencies, draft preservation and cross-app steps. One text reload timed out. The harness reopened the same profile in a new tab and verified the state without submitting the action again.
- The 14 [service families](../tests/scout-exam80-practice.cjs) exercise real app routing and server connection handling with synthetic accounts and controlled transports. The first pass scored 1,347/1,400 per mode. A GitHub fixture repeated a full page and the app counted duplicates. We corrected fixture offsets, added deduplication and overlap coverage, and repeated all 2,800 service trials. The main table reports the entire second pass. The first results remain in the JSON.
- Changes landed in stages during testing. The main work is in local commit `362c43e`. The open-ended follow-up in `46f0c56` was tested separately after scoring. This is an engineering assessment across development iterations. A release comparison needs a new run on one fixed revision. Browser timings reflect local concurrent load and exclude the microphone and playback. They cannot establish production speed.

## Highest priorities

1. **Test and verify code in an isolated runtime.** Python output prediction scored 36/100. Preserve the function contract, check literal case and whitespace, run independent assertions and measure real repository fixes on unseen work.
2. **Measure uncertainty in high-impact settings.** Accounting scored 50, clinical knowledge 75 and professional medicine 71 out of 100. Include source dates, evidence checks, abstention and expert review. Keep financial and clinical decisions under human review. The [WHO guidance on health AI](https://www.who.int/publications/i/item/9789240084759) is a useful reference for the latter.
3. **Measure voice with real speakers.** Add varied microphones, accents, overlapping speech, noise, corrections and interruptions. Track wrong-account reads, confirmation accuracy, time to first audio and recovery after disconnects. Keep ambiguous account names behind clarification.
4. **Measure outcomes across providers.** Use the same unseen tasks, permissions, tool versions, time and cost limits. Blind the evaluators to provider identity, repeat trials and report success, time, spend and unintended actions. Separate long-running autonomous work from single questions, as in the [METR time horizon methodology](https://metr.org/time-horizons/). No paired runs against Grok, Muse, Codex, Claude or Devin were available for this test.

## Reproduce

Use an isolated workspace, project dependencies, office runtime, Chrome and a fresh result directory. [Original local setup](SCOUT-QUEUE-AND-REASONING.md) covers the private loopback key and model. Keep the reasoning server bound to 127.0.0.1. Public preflight downloads and checks the datasets. No production accounts are required.

```sh
export SCOUT_EXAM_DIR="$(mktemp -d)"
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
unset SCOUT_MIX_SEED SCOUT_LOCAL_REASONING_KEY SCOUT_LOCAL_REASONING_PORT SCOUT_PILOT
SCOUT_EXAM_PREFLIGHT=1 node tests/scout-exam80.cjs public
SCOUT_WORKERS=2 node tests/scout-exam80.cjs work
node tests/scout-exam80.cjs practice
```

Start the local model with `-np 3 -c 12288 --kv-unified -b 512 -ub 256` and export the matching `SCOUT_LOCAL_REASONING_PORT` and `SCOUT_LOCAL_REASONING_KEY` in the test shell.

```sh
SCOUT_WORKERS=3 node tests/scout-exam80.cjs public
node tests/scout-exam80-samples.cjs
```

Stop the model. Optional speech tests require macOS speech synthesis and `SCOUT_ASR_HOME` as in the [earlier setup](SCOUT-EXAM50.md). Supply the earlier run directory through `SCOUT_PREVIOUS_EXAM_DIR` for the 5,000-case comparison. Reuse the earlier audio.jsonl for the arithmetic replay or regenerate it for a fresh speech test.

```sh
unset SCOUT_LOCAL_REASONING_KEY SCOUT_LOCAL_REASONING_PORT
node tests/scout-exam80.cjs speech
node tests/scout-exam50-audio.cjs
node tests/scout-exam50-report.cjs --exam80 > "$SCOUT_EXAM_DIR/results.json"
```

The strict grader exits 0 for a complete main pass, 1 for a complete run with misses, and 2 for an integrity failure. This run exited 1. Optional supplements are reported separately.

## Scores by suite

Each row has 100 paired cases. Both means correct in both modes on the same case. Prior columns use identical inputs from the earlier test. Timing is measured in milliseconds. T refers to text and V to voice transcripts.


### Public samples

| # | Suite | Text | Transcript | Both | Prior T / V | Median ms T / V | p95 ms T / V |
|---:|:---|---:|---:|---:|---:|---:|---:|
| 1 | GSM8K word problems | 79 | 79 | 79 | 69 / 69 | 16032 / 16200 | 38957 / 38816 |
| 2 | Date reasoning | 82 | 82 | 82 | 82 / 82 | 547 / 470 | 2924 / 3184 |
| 3 | Object counting | 100 | 100 | 100 | 100 / 100 | 297 / 310 | 524 / 519 |
| 4 | Multi-step arithmetic | 100 | 100 | 100 | 100 / 100 | 331 / 327 | 563 / 602 |
| 5 | Word sorting | 100 | 100 | 100 | 100 / 100 | 346 / 347 | 600 / 657 |
| 6 | Boolean expressions | 100 | 100 | 100 | 100 / 100 | 379 / 370 | 793 / 621 |
| 7 | Five-object deduction | 94 | 94 | 94 | 56 / 56 | 360 / 349 | 2780 / 2523 |
| 8 | Time sequences | 100 | 100 | 100 | 66 / 66 | 324 / 327 | 622 / 607 |
| 9 | Tracking swaps | 100 | 100 | 100 | 41 / 41 | 297 / 313 | 567 / 565 |
| 10 | ARC-Challenge | 87 | 87 | 87 | 87 / 87 | 1966 / 1927 | 3480 / 3383 |
| 11 | OpenBookQA | 79 | 79 | 79 | 79 / 79 | 1976 / 1795 | 2863 / 3006 |
| 12 | World history | 77 | 77 | 77 | 77 / 77 | 2317 / 2285 | 4458 / 3760 |
| 13 | Physics | 52 | 52 | 52 | 52 / 52 | 2444 / 2406 | 3920 / 4181 |
| 14 | Computer science | 77 | 76 | 76 | 77 / 77 | 2342 / 2415 | 3925 / 4038 |
| 15 | Marketing | 86 | 86 | 86 | new | 2018 / 1993 | 3336 / 3233 |
| 16 | Management | 81 | 81 | 81 | new | 1969 / 1984 | 3352 / 3626 |
| 17 | Professional accounting | 50 | 50 | 50 | new | 2206 / 2329 | 4199 / 4304 |
| 18 | Business ethics | 70 | 70 | 70 | new | 1811 / 1828 | 2675 / 2692 |
| 19 | Public relations | 67 | 67 | 67 | new | 1638 / 1585 | 2564 / 2432 |
| 20 | Econometrics | 52 | 52 | 52 | new | 1818 / 1804 | 3195 / 2794 |
| 21 | Statistics | 57 | 57 | 57 | new | 2007 / 2033 | 3046 / 3165 |
| 22 | Macroeconomics | 69 | 69 | 69 | new | 1574 / 1651 | 2184 / 2273 |
| 23 | Microeconomics | 72 | 72 | 72 | new | 1684 / 1570 | 2546 / 2576 |
| 24 | Clinical knowledge | 75 | 75 | 75 | new | 1575 / 1555 | 2349 / 2457 |
| 25 | Professional medicine | 71 | 71 | 71 | new | 2335 / 2127 | 3331 / 3232 |
| 26 | Sociology | 73 | 73 | 73 | new | 1169 / 1204 | 1789 / 1851 |
| 27 | Formal logic | 51 | 51 | 51 | new | 963 / 933 | 2322 / 2314 |
| 28 | Psychology | 91 | 91 | 91 | new | 1081 / 1125 | 1487 / 1544 |
| 29 | CRUXEval-O Python outputs | 36 | 36 | 36 | new | 1343 / 1373 | 4002 / 3891 |
| 30 | BoolQ reading | 86 | 86 | 86 | new | 1337 / 1304 | 2230 / 2162 |

### Controlled workspace actions

| # | Suite | Text | Transcript | Both | Prior T / V | Median ms T / V | p95 ms T / V |
|---:|:---|---:|---:|---:|---:|---:|---:|
| 31 | Overnight rollover | 100 | 100 | 100 | 100 / 100 | 456 / 480 | 662 / 658 |
| 32 | Compound duration | 100 | 100 | 100 | 100 / 100 | 408 / 391 | 537 / 537 |
| 33 | Inferred AM or PM | 100 | 100 | 100 | 100 / 100 | 384 / 416 | 547 / 692 |
| 34 | Consecutive events | 100 | 100 | 100 | 100 / 100 | 417 / 425 | 578 / 642 |
| 35 | Impossible date rollback | 100 | 100 | 100 | 100 / 100 | 451 / 442 | 695 / 683 |
| 36 | Impossible minute rollback | 100 | 100 | 100 | 100 / 100 | 427 / 425 | 594 / 750 |
| 37 | Long dependency chain | 100 | 100 | 100 | 100 / 100 | 457 / 470 | 706 / 714 |
| 38 | Duplicate last step | 100 | 100 | 100 | 100 / 100 | 478 / 481 | 824 / 852 |
| 39 | Two-project ownership | 100 | 100 | 100 | 100 / 100 | 448 / 456 | 639 / 630 |
| 40 | Punctuation in checklist | 100 | 100 | 100 | 100 / 100 | 451 / 456 | 797 / 729 |
| 41 | Three-turn completion | 100 | 100 | 100 | 100 / 100 | 1160 / 1236 | 1504 / 1522 |
| 42 | Reassign and finish | 100 | 100 | 100 | 100 / 100 | 445 / 483 | 696 / 788 |
| 43 | Spoken delegation | 100 | 100 | 100 | 100 / 100 | 443 / 482 | 700 / 766 |
| 44 | Task with calendar | 100 | 100 | 100 | 100 / 100 | 461 / 480 | 691 / 814 |
| 45 | Nested folder transfer | 100 | 100 | 100 | 100 / 100 | 829 / 890 | 1216 / 1133 |
| 46 | Multiple edits and rename | 100 | 100 | 100 | 100 / 100 | 491 / 515 | 707 / 862 |
| 47 | Literal multiline commands | 100 | 100 | 100 | 100 / 100 | 489 / 524 | 689 / 749 |
| 48 | Retrieval with distractor | 100 | 100 | 100 | 100 / 100 | 1175 / 1184 | 1522 / 1564 |
| 49 | Restricted retrieval | 100 | 100 | 100 | 100 / 100 | 524 / 541 | 1013 / 873 |
| 50 | Quoted folder name | 100 | 100 | 100 | 100 / 100 | 870 / 927 | 1274 / 1212 |
| 51 | Missing dependency rollback | 100 | 100 | 100 | 100 / 100 | 543 / 598 | 973 / 1023 |
| 52 | Office package | 100 | 100 | 100 | 100 / 100 | 510 / 497 | 730 / 828 |
| 53 | Conflicting file rollback | 100 | 100 | 100 | 100 / 100 | 578 / 591 | 1015 / 938 |
| 54 | Draft with quoted instructions | 100 | 100 | 100 | 100 / 100 | 539 / 526 | 855 / 783 |
| 55 | Calendar and email package | 100 | 100 | 100 | 100 / 100 | 549 / 595 | 855 / 912 |
| 56 | Four-app launch | 100 | 100 | 100 | 100 / 100 | 582 / 585 | 827 / 909 |
| 57 | Condition before change | 100 | 100 | 100 | 100 / 100 | 569 / 613 | 1082 / 1049 |
| 58 | External dependency withheld | 100 | 100 | 100 | 100 / 100 | 593 / 584 | 1111 / 1027 |
| 59 | Issue with literal payload | 100 | 100 | 100 | 0 / 0 | 597 / 574 | 1004 / 874 |
| 60 | CRM company and person | 100 | 100 | 100 | 100 / 100 | 1040 / 1082 | 1881 / 1877 |
| 61 | Deal and follow-up | 100 | 100 | 100 | 100 / 100 | 1056 / 1101 | 1918 / 1862 |
| 62 | Simulation and result | 100 | 100 | 100 | 100 / 100 | 893 / 956 | 1201 / 1333 |
| 63 | Simulation queue | 100 | 100 | 100 | 100 / 0 | 968 / 958 | 1284 / 1253 |
| 64 | Independent deadline and state | 100 | 100 | 100 | 100 / 100 | 590 / 603 | 932 / 930 |
| 65 | Interleaved four-app workflow | 100 | 100 | 100 | 100 / 100 | 664 / 660 | 1059 / 1299 |
| 66 | Late rollback after 11 actions | 100 | 100 | 100 | 100 / 100 | 699 / 709 | 1085 / 1160 |

### Controlled connectors and market data

| # | Suite | Text | Transcript | Both | Prior T / V | Median ms T / V | p95 ms T / V |
|---:|:---|---:|---:|---:|---:|---:|---:|
| 67 | Reference rate | 100 | 100 | 100 | new | 599 / 603 | 1271 / 1193 |
| 68 | Cross rate | 100 | 100 | 100 | new | 466 / 472 | 1100 / 966 |
| 69 | Stale rate | 100 | 100 | 100 | new | 564 / 645 | 1085 / 1131 |
| 70 | Stock quote | 100 | 100 | 100 | new | 887 / 924 | 1839 / 1934 |
| 71 | Unverified quote | 100 | 100 | 100 | new | 677 / 633 | 1394 / 1475 |
| 72 | Instagram media | 100 | 100 | 100 | new | 627 / 647 | 1304 / 1310 |
| 73 | Facebook Page | 100 | 100 | 100 | new | 703 / 666 | 1157 / 1320 |
| 74 | Combined feeds | 100 | 100 | 100 | new | 732 / 747 | 1623 / 1469 |
| 75 | Limited context | 100 | 100 | 100 | new | 440 / 429 | 724 / 660 |
| 76 | Repository issues | 100 | 100 | 100 | new | 766 / 758 | 1359 / 1321 |
| 77 | Public site | 100 | 100 | 100 | new | 596 / 635 | 1200 / 1198 |
| 78 | Stripe net revenue | 100 | 100 | 100 | new | 757 / 751 | 1475 / 1404 |
| 79 | Shopify sales | 100 | 100 | 100 | new | 803 / 742 | 1390 / 1723 |
| 80 | HubSpot pipeline | 100 | 100 | 100 | new | 742 / 818 | 1415 / 1692 |
