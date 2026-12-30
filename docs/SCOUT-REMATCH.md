# Scout matched model comparison

[Interactive comparison](scout-rematch.html) · [Scored outcomes](scout-rematch.json) · [Earlier 100-suite audit](scout-audit100.html)

## What cleared the target

On December 30, 2026 UTC, local Scout scored **81.12% in each mode** on 1,700 shared MMLU questions. Each mode ranked tenth in a group with ten archived models. Fifth place scored 1,469. Scout would need 90 more correct answers for a tie, or 91 to move ahead. The 100% goal remains open.

| Mode | Earlier 4B | Local 9B | Newly correct | Newly missed | Net gain |
|---|---:|---:|---:|---:|---:|
| Chat | 1,171 (68.88%) | 1,379 (81.12%) | 296 | 88 | 208 |
| Call transcript | 1,170 (68.82%) | 1,379 (81.12%) | 296 | 87 | 209 |

Each mode made 321 mistakes, including two request errors. The two paths made identical model requests and produced identical normalized answers for every pair. Seven questions in each mode used no model request. The median browser turn took 5.09 seconds in chat and 5.11 seconds by transcript. The corresponding 95th percentiles were 10.31 and 10.45 seconds. This machine ran other tests concurrently.

The largest gains in chat were statistics (+23 points), physics (+22) and microeconomics (+20). The lowest exact scores were formal logic (62%), professional accounting (63%), public relations (67%) and econometrics (68%). Public relations and psychology had no net gain. All subjects had 100 questions per mode. The chart shows all 17 and the historical scores for any one subject.

## What changed and how we scored it

* The optional local launcher checks the weights of [Qwen3.5-9B Q6_K](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/tree/3885219b6810b007914f3a7950a8d1b469d598a5), runs llama.cpp b13810 on an authenticated loopback port and shuts it down with the app. Scout can request a single letter for suitable standalone questions, validate it and restore the label formatting. Explicit explanations, multiple selections and follow-ups have independent handling. No weights were trained.
* The two 9B prompt formats scored 67 and 70 on 85 separate development questions, with one error in each run. We chose the second format before the full evaluation. None of these 85 prompts appeared in the 1,700. The full comparison used revision `2b48a89`. There was no per-item model selection or retry to improve a score. The earlier 4B app differed in its model and routing, so we cannot assign the entire gain to model size.
* Each subject uses the original 100 inputs in the same option order. We verified the hashes, prior scores and keys and replayed each item independently in the real chat composer and final-transcript call path. The grader checks the complete normalized reply. Errors stay in the denominator. These are known questions from earlier Scout audits. The scores measure repeat performance on this sample.
* The historical comparison uses the [Stanford HELM MMLU v1.13.0 archive](https://crfm.stanford.edu/helm/mmlu/v1.13.0/) and the [original ten-provider selection procedure](SCOUT-PEER-COMPARISON.md). Stanford supplied five examples per prompt. Scout received none. The systems used different inference setups. This is a local comparison to archived predictions, with no official ranking of current products. Each Scout mode competes separately against the same ten entries.

## Follow-up repairs

Revision `349b916` checks nested propositional expressions, validity and complete counterexamples, and handles plural superlatives without forcing a single answer. We compared the request routing on all 1,700 prompts without using their scores to select cases. All 25 changed routes ran again in each mode, including prior successes.

| Per mode | Before | Repaired |
|---|---:|---:|
| Exact matches | 8 / 25 | 12 / 25 |
| Request failures | 2 | 0 |

On the 13 remaining misses per mode, the prompts explicitly asked for a complete truth table. The returned answer started with the correct choice and included a table. We verified each normalized response hash against the locally computed response. The scorer requires only the label. Those misses remain in the score. The follow-up is a separate check and has no effect on the 1,700-question comparison.

## Voice and regression checks

* During simulated playback, clean speech capture rose from 2,564 to 2,565 of 2,586 clips. Noisy speech capture rose from 2,575 to 2,577. Noisy “stop” detection rose from 240 to 241 of 242, and clean detection stayed at 242. The detector ignored 195/200 noisy background samples and 199/200 clean samples.
* The offline recognizer scored 377/458 on noisy, recorded one-word commands, up from 376. It transcribed 218/242 “stop” clips correctly, up from 217. Capture does not guarantee recognition. The replay uses [Speech Commands v0.02](https://www.tensorflow.org/datasets/catalog/speech_commands) and a local quantized Whisper recognizer. It bypasses live microphones, hosted recognition, natural conversation and actual speaker echo.
* The interruption, conversation and control checks passed 172/172, 63/63 and 38/38. Separately, the browser passed 3,584 generated reasoning prompts, 256 structured prompts and 96 logic prompts per mode. The final Node regression run passed 1,192 tests with no skips. We keep these results separate from model accuracy.
* The [earlier frozen 4B diagnostic](SCOUT-AUDIT100.md) had 6,320 of 10,000 correct in both modes. A standalone check of the repaired tools on that manifest returned 1,676 correct, zero wrong and 8,324 deferred. The full 9B application has not been scored on all 10,000.

## Broader checks and follow-up runs

The smaller 230-question audit improved from 200 to 209 correct per mode (90.87%). Its 190-question knowledge subset improved from 165 to 173 (91.05%). In the ten-question subject samples, world history rose to 10/10 and physics fell to 6/10. The 20-question date score stayed at 17/20. Math improved from 18 to 19. Samples of 10 or 20 are too small to estimate broad proficiency.

The initial 9B replay scored 660/700 in both modes, down from 664/700 on the earlier 4B configuration. The two follow-ups below replayed every item in the relevant family. We keep individual follow-up results distinct from the full run.

| Test, 100 each | Earlier 4B | Initial 9B | Later chat | Later call transcript |
|---|---:|---:|---:|---:|
| Python output | 85 | 92 | 100 | 100 |
| GSM8K math | 91 | 80 | 90 | 90 |
| Date reasoning | 88 | 88 | — | — |
| Object counting | 100 | 100 | — | — |
| Arithmetic | 100 | 100 | — | — |
| Alphabetical sorting | 100 | 100 | — | — |
| Boolean expressions | 100 | 100 | — | — |

The Python repair at `4f12e1b` adds bounded handling of immutable module constants, nested string operations, list aliases, dictionary updates, selected lookups and simple string interpolation. Scout converts parsed syntax into allowlisted operations. It does not execute submitted Python. Of the 100 items, 92 were solved by the standalone reducer and eight were deferred. Both paths passed all 100 when the model was available.

The 9B math instruction now asks for short plain-text equations, units and a final numeric line. It recovered ten answers net in each mode on the 100-question sample. The smaller sample held at 19/20. Two requests per mode still failed on the larger sample, down from three. The earlier 4B configuration remains one answer ahead on this specific set. The ordinary local profile keeps its existing math instruction.

Some date keys are disputed in the [earlier audit](SCOUT-RELIABILITY.md). Every disagreement remains a miss. The main comparison was frozen before the follow-up repairs. A new full comparison is needed to rank the combined revision on fresh questions.

## Reproducing the comparison

Run from an isolated local checkout with the locked Node dependencies and Chrome installed. Keep this profile local. No hosted provider key is required.

```sh
export LLAMA_SERVER=/path/to/llama-server
export SCOUT_GGUF=/path/to/Qwen3.5-9B-Q6_K.gguf
npm run start:scout:local
```

Use revision `2b48a89` to reproduce the frozen run. Use a new output directory, an untouched copy of the [earlier exam](SCOUT-EXAM80.md) including its subject logs, and the same pinned source caches. The model must match SHA-256 `91898433cf5ce0a8f45516a4cc3e9343b6e01d052d01f684309098c66a326c59`.

```sh
export SCOUT_PEER_BASE=/path/to/earlier-exam80
export SCOUT_EXAM_DIR=/path/to/new-comparison
export SCOUT_EXTRA_DATA=/path/to/exam50/data
export SCOUT_BENCH_DATA=/path/to/public-data
export SCOUT_WORKERS=4
mkdir -p "$SCOUT_EXAM_DIR"
cp -R "$SCOUT_PEER_BASE/data" "$SCOUT_EXAM_DIR/"
node tests/scout-rematch.cjs --preflight
node tools/scout-local.mjs tests/scout-rematch.cjs --run
node tests/scout-rematch.cjs --report
```

Use the latest checkout to build reports. While an evaluation runs, `node tools/scout-lab/rematch-progress.cjs --watch` writes an automatically refreshing progress page to the comparison directory. It compares complete pairs only. To measure the repairs, point `SCOUT_REFERENCE_APP` at the frozen checkout. The repair script uses the same candidate logs and writes a separate result file.

```sh
export SCOUT_REFERENCE_APP=/path/to/2b48a89
node tools/scout-local.mjs tests/scout-rematch-repair.cjs --run
export SCOUT_FOCUSED="$SCOUT_EXAM_DIR/focused.json"
node tests/scout-rematch-repair.cjs --report > "$SCOUT_FOCUSED"
```

For audio, set `SCOUT_SPEECH_DATA` to the Speech Commands test archive and `SCOUT_ASR_HOME` to the offline recognizer directory from the [earlier tests](SCOUT-RELIABILITY.md). Run these commands without a connected model.

```sh
export SCOUT_AUDIO_RESULTS=/path/to/audio-results
mkdir -p "$SCOUT_AUDIO_RESULTS"
for check in interruptions conversation exam
do
  node tests/scout-control-benchmark.cjs "--$check" > "$SCOUT_AUDIO_RESULTS/$check.txt"
done
node tests/scout-speech.cjs --holdout > "$SCOUT_AUDIO_RESULTS/clean.json"
node tests/scout-speech.cjs --holdout --room > "$SCOUT_AUDIO_RESULTS/noisy.json"
node tests/scout-speech.cjs --holdout --room --words > "$SCOUT_AUDIO_RESULTS/words.jsonl"
```

To add the independent 230- and 700-question suites, use the frozen checkout and supply a fresh directory as `SCOUT_RETEST_DIR`. Set `SCOUT_BREADTH_DATA` to the cache from the [subject audit](SCOUT-SUBJECT-AUDIT.md). The subject grader returns status 1 on any misses. Inspect its output before rendering the report.

```sh
mkdir -p "$SCOUT_RETEST_DIR/reliable"
cp -R "$SCOUT_PEER_BASE/data" "$SCOUT_RETEST_DIR/reliable/"
SCOUT_EXTRA_DATA="$SCOUT_BREADTH_DATA" node tools/scout-local.mjs tests/scout-breadth.cjs > "$SCOUT_RETEST_DIR/breadth.json"
node tools/scout-local.mjs tests/scout-public.cjs --tasks=date_understanding,gsm8k --start=180 --count=20 --workers=4 > "$SCOUT_RETEST_DIR/public.json"
SCOUT_EXAM_DIR="$SCOUT_RETEST_DIR/reliable" node tools/scout-local.mjs tests/scout-exam80.cjs public date_understanding object_counting multistep_arithmetic_two word_sorting boolean_expressions cruxeval gsm8k
python3 tools/scout-lab/subjects.py "$SCOUT_RETEST_DIR/public.json" "$SCOUT_RETEST_DIR/breadth.json" > "$SCOUT_RETEST_DIR/subjects.json"
```

For the separate Python and math follow-ups, use the updated checkout. Create fresh `SCOUT_PYTHON_REPLAY` and `SCOUT_MATH_REPLAY` directories.

```sh
mkdir -p "$SCOUT_PYTHON_REPLAY" "$SCOUT_MATH_REPLAY"
SCOUT_EXAM_DIR="$SCOUT_PYTHON_REPLAY" node tools/scout-local.mjs tests/scout-exam80.cjs public cruxeval
SCOUT_EXAM_DIR="$SCOUT_MATH_REPLAY" node tools/scout-local.mjs tests/scout-public.cjs --tasks=date_understanding,gsm8k --start=180 --count=20 --workers=4 > "$SCOUT_MATH_REPLAY/public.json"
SCOUT_EXAM_DIR="$SCOUT_MATH_REPLAY" node tools/scout-local.mjs tests/scout-exam80.cjs public gsm8k
```

From the latest checkout, render and check. Both strict checks below deliberately return a nonzero status on these measured results. Report generation has a separate command.

```sh
node tools/scout-lab/rematch.cjs --write
node tests/scout-rematch.cjs --check
node tools/scout-lab/rematch.cjs --check
```
