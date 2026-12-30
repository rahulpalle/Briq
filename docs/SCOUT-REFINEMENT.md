# Scout local benchmark audit

[Open the interactive chart](scout-refinement.html) · [Read the underlying counts](scout-refinement-results.json)

## Results

The broad sample moved from **205/300 to 226/300** in each mode. That is a 7.0 percentage point gain. On the 198 matched questions in the focus areas the score moved from 64 to 197. The larger focused replay scored 595/600. All 882 distinct prompts returned matching answers in chat and calls, with no request or turn errors. Both paths also made the same 79 mistakes.

| Browser view | Earlier, both correct | This replay, both correct | Median chat time | Median call transcript time |
|---|---:|---:|---:|---:|
| 100 subjects | 205/300 | 226/300 | 1.19 → 3.05 s | 1.22 → 3.00 s |
| Six subjects on shared inputs | 64/198 | 197/198 | 2.23 → 0.61 s | 2.25 → 0.63 s |
| Six full subjects | — | 595/600 | 0.68 s | 0.68 s |

Across the 100 subjects, 14 improved, 85 stayed level and abstract algebra fell from 2/3 to 1/3. Of the updated results, 54 subjects passed all three, 24 passed two, 16 passed one and six passed none. The six weakest were pronoun disambiguation, Persian QA, dialogue speaker identification, presuppositions, social support and ASCII-rendered kanji. With just three questions each, these are leads for further testing. Some prompts explicitly ask for explanations even though the scorer only accepts the option label. The scoring rule is unchanged.

The broad run was slower while sharing the machine with another inference server and speech tests. Its 95th percentile rose from 2.12 to 5.57 seconds in chat and from 2.33 to 5.69 seconds in calls. The cause of the slowdown needs isolated timing tests.

In the focus areas all four symbol groups passed 100/100 each, geometry passed 99/100 and tables passed 96/100. The geometry miss contains a straight segment split by a redundant vertex. The four table misses include two misspellings, a name association and a species count. A table listing names and measurements does not establish a person’s background or which species are present.

## What changed

Scout can compare groups of symbols using a supplied legend, calculate counts and rankings from simple numeric tables, and identify simple closed shapes from SVG coordinates. It treats markup as data. Equations can now have parentheses, fractions, decimals, a variable on both sides and spoken operators. The parser only solves a unique linear equation. Missing data, conflicting choices, tied ranks and unsafe expressions defer to the normal answer path.

The audio processor now examines changes between adjacent samples across loud frames. This helps distinguish a steady fan from a new syllable during playback. A short command can start after 40 milliseconds of sufficiently variable voiced input in a noisy room. This threshold is internal to the detector. It does not measure end-to-end response time.

## How to read the results

The earlier app used commit `0f67ef5`. The new run used a local worktree based on `5e17edd`. The 100-subject comparison includes improvements between those commits. The table, geometry, legend, algebra and capture changes are local application changes. No weights were trained or swapped.

The broad check takes the first three fixed examples in each of 33 MMLU and 67 BIG-bench subjects. The six focus areas were selected after inspecting failures. Their matched comparison uses the first 33 complete rounds common to all subjects in the original snapshot. The full focus test includes 100 items per subject. Those six subjects share 18 items with the broad check. The combined run therefore has 882 distinct prompts and 1,764 turns. The proportions of questions in this combined run heavily favor the focus areas. Use the 300-question balanced check for a broader picture.

Each prompt goes through the browser composer and the final-transcript call session. Both paths use the local tools and Qwen3-4B-Instruct-2507 Q4_K_M on llama.cpp b13810, with three workers. The harness starts a fresh conversation for each turn. It matches normalized answers against source targets and rejects changes to dataset hashes or duplicate answers. Errors count as misses. Time measurements include concurrent local work.

The browser run preceded the final algebra and spelling changes. Comparing all 10,000 direct tool outputs identified exactly eight changed cases in the final pass, six algebra prompts and two table prompts. All eight passed in both browser paths, including both missed algebra questions and the two misspelled table ranks. Both modes also passed all 96 generated variants. These follow-up results do not replace any failed attempts in the broad or focused replay. The 256 generated prompts and the prior 230 subject questions showed no change in direct tool output. The 230 were not replayed through the model here. These samples were available for inspection during development. They measure performance on known tasks, with no basis for claiming universal accuracy or a ranking against other products.

## Follow-up checks

The second pass added bounded calculations for small permutations and positive square-root extensions, and recovery of one omitted interior letter in an unambiguous rank. Names and measurements must still match. The full browser scores above were frozen before these changes.

The final tools directly solved 1,570/10,000 questions, up from 974 on commit `5e17edd`, with no incorrect direct answers in this dataset. They deferred 8,430 to the model. That is a coverage measurement. It does not show how many deferred questions the model would solve.

All 1,165 regression tests passed with no skips. The generated browser test passed 256/256 in both modes without a local reasoning server. Separate deterministic checks passed 172 interruption cases, 63 conversation cases and 38 control cases. The transfer and measurement checks also passed 1,024 and 512 cases respectively. These are software checks with simulated interactions. No mail was sent.

## Speech

During noisy playback, correct captures rose from 2,573 to 2,575 out of 2,586 and stop captures rose from 238 to 240 out of 242. False starts on background clips fell from 26 to 5 out of 200. In the clean playback test, all 242 stop clips were captured by both versions. One additional clean quiet clip triggered the new detector. During listening with noise, correct captures rose from 2,574 to 2,576 and false starts fell from 27 to 6.

The [audio test](../tests/scout-speech.cjs) replays the same Speech Commands v0.02 recordings into the capture processor before and after the change. The test adds synthetic fan noise and uses the playback flag to model interruptions. No speaker audio is mixed back through a real microphone. Capture requires one start followed by one end. For quiet clips, success requires no events. The 242 stop clips are included in the speech total. Several candidate detectors were compared during development, so the replay is a regression check.

Exact word recognition went from **369/458 (80.6%) to 376/458 (82.1%)**. Eleven clips became correct and four regressed. For stop, the recognizer said the right word on 217/242 clips, up from 213. It sometimes confused stop with a different word, including one instance of start. The weakest command was off at 4/24. The detector captured 23 such clips, but the recognizer returned oh on 13. These errors call for work on recognition itself. Automatically substituting one word for another could trigger unintended actions.

The separate word test sends captured audio through the app’s audio conversion and a local quantized Whisper recognizer. It includes every stop clip and the first 24 examples of each of nine additional commands. A missed capture earns zero. The recognizer receives no expected words. Exact matching counts a synonymous response as wrong. The distribution overrepresents stop and cannot estimate conversational transcription quality.

## Reproduction

Use a local checkout with the [audit prerequisites](SCOUT-AUDIT100.md), the original manifest and the earlier application’s complete first 33 rounds in `SCOUT_AUDIT_BASE/audit100.jsonl`. Point `SCOUT_AUDIT_BASE` to the directory containing that log and `next/`. Use a fresh `SCOUT_EXAM_DIR` for the replay. A fresh run on the final code includes the follow-up changes, so its scores can differ from the original replay. The historical JSON preserves the pre-follow-up scores. Keep the three-worker loopback model on the local machine and provider keys unset.

```sh
export SCOUT_WORKERS=3
node tests/scout-refine.cjs
node tests/scout-refine.cjs --report > "$out/summary.json"
```

With the loopback model environment unset, run the generated tests and audio replay. The local audio archive goes in `SCOUT_SPEECH_DATA`. Set `SCOUT_ASR_HOME` to the existing local Whisper installation with Transformers.js. The report folder `$out` must be separate from the source trees.

```sh
mkdir -p "$out/voice"
node tests/scout-structured-transfer.cjs > "$out/transfer.json"
node tests/scout-refinement-recheck.cjs > "$out/recheck.json"
node tests/scout-control-benchmark.cjs --interruptions > "$out/interruptions.txt"
node tests/scout-control-benchmark.cjs --conversation > "$out/conversation.txt"
node tests/scout-control-benchmark.cjs --exam > "$out/exam.txt"
node tests/scout-reliability.cjs --transfer --unit
node tests/scout-reliability.cjs --measures --unit
node tests/scout-speech.cjs --revision=5e17edd --holdout > "$out/voice/before-clean.json"
node tests/scout-speech.cjs --revision=5e17edd --holdout --room > "$out/voice/before-eval.json"
node tests/scout-speech.cjs --holdout > "$out/voice/final-clean.json"
node tests/scout-speech.cjs --holdout --room > "$out/voice/final-noisy.json"
node tests/scout-speech.cjs --revision=5e17edd --holdout --room --words > "$out/voice/before-words.jsonl"
node tests/scout-speech.cjs --holdout --room --words > "$out/voice/after-words.jsonl"
```

Run `SCOUT_EXAM_DIR="$SCOUT_AUDIT_BASE" node tests/scout-audit100.cjs --utilities` in the earlier `5e17edd` and updated trees. Save the outputs as `pre.json` and `post-final.json` under `$out`. Save the regression test log in the same directory.

```sh
node --test --test-concurrency=1 tests/scout-audit100.test.cjs tests/scout-utilities.cjs tests/scout-data-reads.cjs tests/scout-boundaries.cjs tests/scout-voice.mjs tests/scout-jobs.mjs tests/scout-specialists.mjs tests/agent-*.mjs tests/mail-pagination.mjs tests/scout-send-recovery.mjs tests/scout-providers.mjs tests/scout-python.mjs tests/scout-local-history.mjs tests/scout-capture.cjs tests/scout-quality.cjs tests/scout-integrity.cjs tests/scout-snippet-results.cjs > "$out/regression-final.log" 2>&1
node tools/scout-lab/refinement.cjs "$out" --write
```

The last command refreshes the report data and embeds it in the standalone chart. The [earlier 230-question assessment](SCOUT-SUBJECT-AUDIT.md) is historical context. Its scores do not contribute to the new totals.
