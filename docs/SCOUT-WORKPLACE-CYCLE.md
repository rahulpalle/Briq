# Scout workplace and training results

**The full accuracy goal remains open.** These local results measure specific abilities. They do not establish a top-three ranking, reliable live microphone performance, unattended work while the computer sleeps or perfect future answers.

## Where the broad assessment stands

The unchanged run on the original checkout had 1,020 attempts per mode at 21:19 UTC on December 30, 2026. Both modes scored 827 correct (81.08%). This is a snapshot of completed attempts, which can arrive out of order. Even getting every remaining question right would result in at most 1,507/1,700. The [previous review](SCOUT-ACCURACY-REPAIR.md) covers the earlier full assessment and two complete 300-question sets.

| Outcome | Chat | Call transcript |
| --- | ---: | ---: |
| Wrong choice | 173 | 174 |
| Other answer format | 12 | 12 |
| Blank | 3 | 2 |
| Other error | 5 | 5 |

Ten of the twelve extended answers started with the right choice in each mode. They still miss the exact reference. Neither formatting nor request recovery alone would close the gap. At this checkpoint public relations scored 35/60, professional accounting 38/60 and econometrics 42/60 in Chat. A separate replay of every changed accounting question improved both modes from 1/4 to 4/4. The follow-up does not replace any original result.

## WorkBench comparison

[WorkBench Revisited](https://arxiv.org/abs/2606.13715) measures workplace agent performance. The local evaluation uses the ten task-creation requests in project_management-010 through 019 from the [public, item-level results](https://github.com/olly-styles/WorkBench/blob/main/data/results/item_level_results.csv.gz). The original benchmark has 690 tasks. We selected a task family that could run inside an isolated Briq workspace without a real account. The same requests were used for diagnosis and retest, so these are known tasks.

| System | Correct on 10 tasks |
| --- | ---: |
| Scout Chat | 0 before, 10 after |
| Scout Call transcript | 0 before, 10 after |
| GPT-5.5, Claude Fable 5, Gemini 3.1 Pro and 20 other archived runs | 10 each |
| DeepSeek V4 Pro | 8 |

The comparison uses the v2 all-tools records, counting correct results without unwanted side effects. Scout used the built-in local action parser without a language model. It received only the original text. The isolated workspace used a December 2023 clock and three preexisting boards. The evaluator maps Backlog to To do and compares a first name to the first part of the archived address. Scout did not have to resolve a directory email. The published agents used the original tools and environments. The tasks are too easy to distinguish most models. Matching their count is not evidence of parity across the full benchmark.

The repair routes a complete assignment to the existing action review and validation path, handles either order of board and task, and resolves a missing year to the next occurrence of that month and day. It rejects invalid dates and ambiguous commands. The workflow checks compare board, title, due date, assignee, state, existing tasks, other workspace data and persistence across reload.

## Independent generated checks

The application has no reference answers or access to the test generator. The tests vary inputs and ordering within a small number of known structures. The call route starts with a final transcript. All browser tests block external traffic.

| Test | Chat | Call transcript | Seed |
| --- | ---: | ---: | ---: |
| 25 backlog assignments, 25 HTTP log counts, 25 gross-profit calculations, 25 list edits | 100/100 | 100/100 | 50314286 |
| 50 annual coupon bonds and 50 signed annual cash-flow calculations | 100/100 | 100/100 | 258724995 |
| 100 release notes from shuffled conventional commits | 100/100 | 100/100 | 2274299917 |

The release-note checks require a breaking-change section first, preserved scope and issue identifiers, and correct grouping of features, fixes and documentation. The regression run passed 1,105 JavaScript checks and five Python checks.

The financial calculator assumes end-of-year payments. The independent reference uses a closed-form annuity and backward cash-flow discounting. The synthetic list checks require literal wording preservation. These tests do not assess open-ended writing quality, complex software development or investment advice.

## Training decisions

No experimental weights are enabled in the application. Training used only local files, with no user chats or live audio.

- **Answer selection.** A six-round, error-weighted update trained four answer rows on 308 cached Qwen 4-bit training activations. The source manifest excludes 11,700 evaluation prompts. Two previously used validation splits went from 71/87 to 74/87 and 65/83 to 68/83. The update corrected ten answers but lost four. A second variant scaled the update using training data only to preserve previously correct training decisions. Validation then scored 72/87 and 64/83. Both failed the no-regression rule and neither was exported to the 6-bit runtime. This trains multiple-choice selection only.
- **Voice.** An experimental isolated-word classifier trained on 1,855 captured examples with a second fit weighted by leave-one-out mistakes. The local [Speech Commands v0.02](https://www.tensorflow.org/datasets/catalog/speech_commands) archive was split by speaker for this diagnostic. It is not the official train/test protocol. On the same 458 noisy clips previously evaluated with offline Whisper, the classifier scored 390 vs 377. It fixed 54 and broke 41. On the larger held-out capture set it incorrectly predicted stop 25 times among non-stop inputs. The classifier is offline only and has no command permissions. These results do not compare the production hosted transcription service.

## Reproduce

The private run directory is /private/tmp/scout-cycle-735da0c. Use a new destination for each run and preserve all prior logs. The original checkout is /private/tmp/briq-scout-autonomy. The repair branch starts at 735da0c. The workspace and speech tests do not require a second large inference server.

```sh
export WORK=/private/tmp/scout-progress-30cc1db
export SCOUT_AUDIT_BASE=/private/tmp/scout-audit100-0f67ef5/run
export SCOUT_PEER_BASE=/private/tmp/scout-exam80
export SCOUT_EXTRA_DATA=/private/tmp/scout-exam50/data
export SCOUT_EXAM_DIR="$WORK/final"
export SCOUT_PREVIOUS_MATCH=/private/tmp/scout-rematch-8ace8e9/candidate
export SCOUT_PREVIOUS_BALANCED="$WORK/exam"
export SCOUT_CHOICE_TRIALS="$WORK/trials.json"
export SCOUT_SPEECH_DATA=/private/tmp/bq-speech-test.tar.gz
export VECLIB_MAXIMUM_THREADS=1
PY=/private/tmp/scout-lab-env/bin/python
LAB=/private/tmp/scout-cycle-735da0c
OUT=$(mktemp -d)
node tools/scout-lab/choice-progress.cjs > "$OUT/progress.json"
python3 tools/scout-lab/workbench_slice.py "$LAB/workbench.csv.gz" > "$OUT/wb.json"
node tests/scout-workplace.cjs workbench "$OUT/wb.json" "$OUT/after.jsonl"
node tests/scout-workplace.cjs fresh random "$OUT/fresh.jsonl"
node tests/scout-workplace.cjs releases random "$OUT/writing.jsonl"
node tests/scout-cash-transfer.cjs
"$PY" -B tools/scout-lab/adaptive_choice.py "$WORK" "$OUT/replay" --unscaled
"$PY" -B tools/scout-lab/adaptive_choice.py "$WORK" "$OUT/protected"
"$PY" -B tools/scout-lab/speech_trial.py "$WORK/audio/words.jsonl" "$OUT/speech"
```

For the archived comparison, run `node tools/scout-lab/workplace-report.cjs "$LAB"` after both modes finish. The validator requires one row per task per mode, a consistent seed, no duplicates and verified persistence for successful rows. Run the full choice audit gate only after the original 1,700-question run finishes. Further development should prioritize new, disjoint training material and retest previous successes. Never train on the scored prompts.
