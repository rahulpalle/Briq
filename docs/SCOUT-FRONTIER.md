# Scout evaluation and meeting presentations

## What this measures

The 19-area diagnostic is a set of small generated checks. Each area has one
question per draw. A pass says nothing about a full third-party suite, a model
ranking or the probability of a future mistake. The published tasks, simulator,
transcript tests, browser workflows and model training each have separate results.
Never count generated prompts toward an official score.

### Run a new local diagnostic

Use the local model setup in `tools/scout-local.mjs` with a supported GGUF,
the matching llama-server binary, Chrome, Node and the project dependencies.
Run from the repository root. The output path for a fresh round must be new.

```sh
export SCOUT_GGUF=/path/to/supported.gguf
export LLAMA_SERVER=/path/to/llama-server
R=$(mktemp -d)
A=tools/scout-lab/frontier
npm run benchmark:scout:frontier:fresh -- "$R/first"
npm run benchmark:scout:frontier:fresh -- "$R/second" "$R/first/prompts.json"
```

A fresh round has 19 randomized short questions and 19 reworded questions.
Each one is sent to all three local routes. Additional prior JSON banks can be
passed to exclude those prompt hashes. Exit 2 means at least one pair failed
the all-correct criterion. Read `summary.json` for failed skills by route.
The runner uses no remote model, real account, connected tool or real microphone.
Keep outputs outside the checkout. Use a new output file after any model or code change.

### Reproduce a question set

```sh
node "$A/bank.cjs" "$R/dev.json" 4000453856
node "$A/bank.cjs" "$R/blind.json" 1445918790 "$R/dev.json"
node "$A/bank.cjs" "$R/transfer.json" 3051929323 "$R/dev.json,$R/blind.json"
node "$A/challenge.cjs" "$R/varied.json" 1208963018
node "$A/bank.cjs" "$R/validation.json" 2228361002 "$R/dev.json,$R/blind.json,$R/transfer.json,$R/varied.json"
npm run benchmark:scout:frontier -- "$R/validation.json" "$R/validation.jsonl"
```

A bank is private input. Only its question goes to Scout. Keys stay with the
scorer. Exact comparisons normalize Unicode, case, whitespace and final sentence
punctuation. Integer keys allow a trailing decimal zero. A missing, failed or
partial response never passes. Setting `SCOUT_REVIEW_FILE` writes a separate
private response log for authorized error review. Do not publish those files.
Resume a partial run only with the same model, code, bank and output. Use
`regression.cjs` on the recorded experiment directory to extract the union of
previously missed questions. Replay counts remain separate from new draws.

Chat and call transcripts use the application's real browser entry points.
Meeting reasoning uses the local room answer handler with a 30-second deadline.
The separate hosted runs exercise the real server answer handlers with a single
Claude Opus 5.6 upstream, no workspace session and no tools. The direct model
baselines get the same user content with no Scout system instructions.
No attempt here establishes production routing or real-time audio parity.

### Public sample and interactive tasks

```sh
python3 "$A/public.py" "$R"
node "$A/science.cjs" "$R"
npm run benchmark:scout:frontier -- "$R/public.json" "$R/public.jsonl"
npm run benchmark:scout:frontier -- "$R/physics.json" "$R/physics.jsonl"
npm run benchmark:scout:frontier -- "$R/excerpts.json" "$R/excerpts.jsonl"
```

The Python preparer requires public network access and verifies snapshot hashes.
It stops on upstream changes. Respect each dataset's terms. No public prompts or
answers are committed. All sources are listed in `public.py` and `bank.cjs`.

| Source | Local check | Excluded from the claim |
| --- | --- | --- |
| [AA-Omniscience Public](https://huggingface.co/datasets/ArtificialAnalysis/AA-Omniscience-Public) | Eight history questions with exact short answers | Semantic aliases, official abstention and penalty scoring |
| [FrontierScience](https://huggingface.co/datasets/openai/frontierscience) | Four physics questions and a separate labeled-number retry | Full solutions and expert grading |
| [LongMemEval](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned) | Six answers from supplied relevant conversations | Retrieval over full histories |
| [QMSum](https://github.com/Yale-LILY/QMSum) | Three selected excerpts and a separate retry | Whole meeting retrieval and official scoring |
| [τ-Bench](https://github.com/sierra-research/tau2-bench) | Two first lookup choices | Executing the full support trajectory |
| [GDPval](https://openai.com/index/gdpval/) | One text-only brief | Office file creation and expert assessment |
| [ARC-AGI-3](https://docs.arcprize.org/tools/ARC-AGI-Toolkit/overview) | One LS20 practice environment | Full frames, multiple games and leaderboard scoring |

The ARC harness expects an isolated `arcenv` virtual environment with
`arc-agi==0.9.10` and the public LS20 environment `ls20-9607627b` already
installed under the run directory. The offline game process receives no
provider credentials. All players start on the same screen and receive a
downsampled 21 by 21 grid. Each gets at most six turns of three directional
actions. Invalid actions end an attempt. A separate two-turn pilot used a
smaller output budget and does not count toward the comparison.

The remaining suites require separate access, runtimes or protocols. The
[HLE-Diamond corpus](https://huggingface.co/datasets/cais/hle-diamond) required
authenticated access. [AA-Briefcase](https://artificialanalysis.ai/evaluations/aa-briefcase),
[AutomationBench-AA](https://artificialanalysis.ai/evaluations/automationbench-aa)
and [AA-AnalystAgent](https://artificialanalysis.ai/evaluations/aa-analyst-agent)
use private tasks. Full repository and terminal runs need isolated execution
environments. [WorkArena](https://github.com/ServiceNow/WorkArena) needs an
appropriate ServiceNow instance. [Sierra's voice protocols](https://github.com/sierra-research/tau2-bench/blob/main/docs/running-the-benchmark.md)
require their own audio simulator. None of the local speech replays substitutes
for those protocols.

### Speech, hosted runs and cost controls

On macOS `voice.cjs BANK AUDIO_LOG SPOKEN_BANK` uses system speech synthesis,
Scout's actual capture code and a local Transformers.js speech pipeline. Set
`SCOUT_EXAM_DIR` to a private directory and `SCOUT_ASR_HOME` to the local
installation with Whisper Tiny English under `whisper/`. The second run uses
`SCOUT_ASR_MODEL=base` with Xenova/whisper-base at revision
`64da57285918e20ea79ea5c88eed7197933abaa8` under `base/whisper/`.
Use new paths for each recognizer. Feed each spoken bank into the local runner.
Only call-mode answers count in the audio comparison. These experiments leave
the production transcription provider unchanged.

Paid comparison runners are opt-in. None is called by the local scripts.
They require Gateway credentials, a per-invocation dollar limit and a minimum
remaining balance. Check the shared balance before and after each batch.
Never reuse the initial allowance for a second batch. Per-call headroom and
balance checks do not impose an account-wide billing limit. Do not run other
paid batches concurrently. Only use synthetic or approved public input.
`peers.cjs` accepts a generated bank, new output path, limit and reserve.
`hosted.cjs`, `public-peer.cjs` and `arc.cjs` accept the experiment directory,
limit and reserve. The speech-only second pass uses `hosted.cjs --base` with
the flag after the numeric arguments. It validates this experiment's speech
snapshot. Review any changed inputs locally. The short history comparison
resumes only unattempted pairs, including timeouts in its failure count.
A 384-token limit can consume a reasoning model's entire response.

### Training and reporting

`practice.py --practice RUN/final.jsonl DESTINATION` uses only counts of errors
on the development set to weight generated practice topics. It writes 52
synthetic practice examples and a disjoint validation split. A separate MLX
Qwen3 4B model was used for isolated LoRA experiments. The original local
Scout profile is Qwen3.5 9B. The adapters have no production role.

The experiments used four trainable layers, batch size 2, masked prompts,
seed 3728 and a maximum training sequence length of 192. The first adapter
used 26 steps at 0.000003, the second 52 steps at 0.00006. Evaluate each arm
with `practice.py OUTPUT --model MODEL`, adding `--adapter DIRECTORY` to
the adapted arm. Use the same flags for both arms. The first pair also ran
with `--numeric`. The second used `--fresh` to exclude the first evaluation's
questions. Each arm gets 16 generated tokens. Scores are exact numeric outputs.
An equation containing the number does not pass. These development results
are insufficient for promotion.

`npm run benchmark:scout:frontier:report -- RUN OUT` rebuilds the full
experiment notebook from its private logs. It expects the named historical
banks and replay inputs. It marks missing attempts and rejects duplicate
records, mixed questions and invalid passes. The notebook preserves historical
scores from earlier code revisions. Running today's code against an earlier
bank measures a new attempt. The self-contained HTML, CSV and JSON omit
transcripts, reference answers, credentials and raw model outputs.

### Meeting deck checks

Run `node --test tests/scout-frontier.mjs` and
`node tests/meeting-scout-stage.cjs`. The browser test uses isolated host and
guest sessions and temporary data. Set `SHOTS` to a local test directory to
inspect screenshots and the two test exports. The meeting editor projects
reviewed text, columns and selected styling from native Briq slides. Presenter
notes, embedded media, logos, custom compositions, animation and arbitrary
PowerPoint imports are outside the supported projection. The text fallback
is explicitly labeled when workspace export is unavailable. Actual PowerPoint
editing was also checked on disposable copies of the browser downloads.
