# Scout evaluation on public inputs

The benchmark report separates retrieval, extractive summaries, factual answers, interactive exploration and generated product checks. No composite score is defined. No 19-suite or production certification is implied.

## Reproducible evaluation

Run from the repository root with Node 26, Python 3.12 and disposable local storage. No hosted calls are needed for public dataset scoring. Protect the working directory because raw transcripts, answers and predictions are stored there. Use a new directory for each run. Scripts use exclusive file creation for prediction sets. Only explicitly resumable files can be continued.

```sh
umask 077
D="$(mktemp -d)"
B=tools/scout-lab/standard
python3.12 -m venv "$D/venv"
P="$D/venv/bin/python"
"$P" -m pip install numpy==2.6.0 scipy==1.18.1 scikit-learn==1.10.0 nltk==3.10.4 rouge-score==0.1.2
"$P" "$B/fetch.py" "$D"
```

The fetcher verifies eight published files with SHA-256 and stops if an upstream version changes. The scoring code loads the pinned LongMemEval metric helper from revision 9e0b455f4ef0e2ab8f2e582289761153549043fc. Inspect the helper before running it in a fresh environment.

### Conversation retrieval

```sh
for version in before after; do
  node "$B/memory.cjs" "$D" "$version"
  "$P" "$B/score_memory.py" "$D" "$version"
done
```

The [cleaned LongMemEval-S release](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned) contains 500 questions. Compare the earlier keyword ranker with the shared lexical ranker on user turns only. Targets, IDs and assistant messages never enter the scoring function that orders sessions. The [authors’ code](https://github.com/xiaowu0162/LongMemEval/tree/9e0b455f4ef0e2ab8f2e582289761153549043fc/src/retrieval) excludes abstention questions and instances without a positive session in that index. In the product, memory must be enabled, account scope and expiry still apply and project and goal priorities can change the final ordering. This experiment isolates ranking.

### Meeting selection model

```sh
node "$B/meetings.cjs" "$D" train
"$P" "$B/fit.py" "$D"
for variant in baseline trained; do
  node "$B/meetings.cjs" "$D" val "$variant"
done
"$P" "$B/score_meetings.py" "$D" val baseline trained
"$P" "$B/export.py" "$D"
for variant in baseline trained; do
  node "$B/meetings.cjs" "$D" test "$variant"
done
"$P" "$B/score_meetings.py" "$D" test baseline trained
"$P" "$B/paired.py" "$D"
```

[QMSum ALL](https://github.com/Yale-LILY/QMSum) uses distinct training, validation and test meetings. Training labels reflect overlap with the training summaries. The gradient boosting regressor uses features for relevance, context, speaker, amount, position and repetition. The release gate requires validation improvement in all three mean ROUGE F1 measures. Export replaces the numeric model in `src/features/scout/scout-passage-model.js`. It never includes transcript strings. Test prediction uses the complete transcript and query without gold evidence spans or reference answers. The trained test output must exactly equal the production selector. Three test excerpts appeared in earlier exploratory checks, so the overall run should not be described as fully unseen.

The 5,000 paired bootstrap draws use a single fixed seed. Sample question indices for retrieval and whole meetings for summarization. The methods are descriptive and do not correct for multiple comparisons.

### Closed-book facts

```sh
"$P" "$B/facts.py" "$D" prepare
node tools/scout-local.mjs "$B/facts.mjs" "$D"
"$P" "$B/facts.py" "$D" score
```

These commands require the local Qwen3.5 9B Q6 profile described in [the earlier evaluation](SCOUT-FRONTIER.md). The [public AA-Omniscience v1.1 instructions](https://huggingface.co/datasets/ArtificialAnalysis/AA-Omniscience-Public-v1.1) and prompt bytes are pinned. CSV embedded newlines are preserved. The initial capture used the shared local handler before the short factual reply changes with 40 tokens per generation. It is one reasoning run, not three independent client runs. The diagnostic ignores case, terminal periods, Unicode presentation and surrounding whitespace. Other text can be correct, partially correct or wrong. Do not present a local key match as the publisher’s independently judged index.

For the transfer experiment, place the hash-verified earlier public.json from the frontier lab in the scratch directory before preparing the v1.0 sample. The sampler checks for overlap with that earlier run and the 300 v1.1 prompts. The recovery set consists of every incomplete initial item. Retesting uses normal generation limits with the updated answer instructions. Do not pool these repeats with first-pass results.

```sh
"$P" "$B/facts.py" "$D" transfer
node tools/scout-local.mjs "$B/recheck.mjs" "$D"
"$P" "$B/facts.py" "$D" recheck
```

### ARC-AGI-3 public practice

Use arc-agi 0.9.10 and arcengine 0.9.3 in a separate disposable offline environment. Cache public packages with `download_games.py` in a dedicated directory. Run `arc_practice.py` there without credentials or network access. Only the SDK renders the puzzles. The solver sees observations, status and available actions. It tracks screen changes and visits inside a single game, resets across games and never reads the implementation. This experimental solver is separate from the Scout clients. Never interpret its SDK score as official leaderboard performance.

```sh
for policy in random adaptive; do
  python -I -B "$B/arc_practice.py" "$policy" 0 160
  python -I -B "$B/arc_practice.py" "$policy" 6817 160
  python -I -B "$B/arc_practice.py" "$policy" 45361 512
done
```

Set B to the absolute standard tools directory when running from the isolated game directory.

## Product checks

```sh
node --test tests/scout-standard.mjs tests/scout-reasoning-regressions.mjs
node tests/scout-evidence-browser.cjs
node tests/meeting-scout-parity.cjs
node tests/scout-voice-conversation.cjs
node tests/scout-parity.cjs
node tools/scout-lab/arena/local.cjs "$D/coverage.jsonl" 2228361002
```

The frontier generator produced 19 new prompts with seed 1239481118 and 19 alternate templates with seed 1377686988. Both had zero exact prompt overlaps with the five preceding sets. Run `rematch.cjs` using the local launcher and the set names after the directory argument. The Chat composer and Call transcript session run in clean browser contexts. Meetings use the server question path. The source IDs and transcript hashes are kept separately. Any missing or malformed result remains a failure.

The synthetic voice run uses the actual capture worklet and local Whisper Base, followed by the product text paths. English is the original control. The language detection probe uses the highest scoring Whisper language token from audio without using prompt text or speaker names. The probe uses one recording per distinct synthetic speaker. A second capture repeats the original settings on all prompts. The same capture worklet and voice adapter process both. The answer logic changed as well, so these paired results cannot isolate the effect of recognition alone. Production audio providers, packet loss, room noise and live telephone use were outside that experiment.

Use the following after creating the initial frontier files and setting the same local profile. These runs are deliberately split to preserve the initial failures. The byline check uses fresh browser profiles and the meeting calculator.

```sh
node "$B/variations.cjs" "$D" 2230596178
node tools/scout-local.mjs "$B/rematch.cjs" "$D" fixes transferchecks
node "$B/attribution.cjs" "$D" 4121541766
SCOUT_ASR_LANGUAGE=detect node "$B/audio-check.cjs" "$D"
SCOUT_ASR_LANGUAGE=detect node tools/scout-lab/frontier/voice.cjs "$D/fresh.json" "$D/auto-clips.jsonl" "$D/automatic.json"
node tools/scout-local.mjs "$B/rematch.cjs" "$D" automatic
```

The local speech commands require the macOS voices used by the existing capture suite, SCOUT_EXAM_DIR, SCOUT_ASR_HOME and SCOUT_ASR_MODEL=base. The run used an offline copy of Whisper Base. Generated replays verify behaviors that motivated the fixes. New synthetic items share topic families and do not estimate general intelligence.

The hosted direct comparison sends only deterministic synthetic questions. It has no automatic retry and checks the remaining budget before each call. It is never invoked by the default scripts. Paid runs consume the available budget and must preserve the agreed reserve. Hosted provider scores here apply only to the small short-answer set.

The report builder consumes a full experiment directory with the original attempts, paired results, follow-ups and test logs. It exports only aggregate results and references. The private scratch directory and raw model answers are excluded from the release artifact.
