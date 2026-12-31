# Scout tuning lab

See the [10,000-case evaluation lab](../../docs/SCOUT-ARENA.md) for the application checks, comparison protocol and measured results.

This is an offline experiment for an Apple silicon Mac with Python 3.12. The app does not load any adapter from this directory. [MLX LM](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md) trains small low-rank updates to a quantized [Qwen3 4B Instruct 2507 model](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit/tree/50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b). Checkpoints and generated examples stay outside the repository. No provider key, personal messages, workspace exports, recordings, or eval prompts are training inputs.

See the [48-question audit](../../docs/SCOUT-SCREEN48.md) for measured model and app results.

## Reproduce

From the project root in a new shell, download the pinned snapshot once. The weights take about 2.3 GB. A run also needs a temporary virtual environment and space for adapters. Keep the lab folder for comparisons.

```sh
export LAB="$(mktemp -d)"
python3.12 -m venv "$LAB/venv"
. "$LAB/venv/bin/activate"
python -m pip install mlx-lm==0.32.2 mlx==0.33.0 transformers==5.27.1
export HF_HOME="$LAB/hf" HF_HUB_DISABLE_TELEMETRY=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1
python -c 'from huggingface_hub import snapshot_download; import os; snapshot_download(repo_id="mlx-community/Qwen3-4B-Instruct-2507-4bit", revision="50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b", local_dir=os.environ["LAB"]+"/qwen", allow_patterns=["*.json","*.txt","*.jinja","*.safetensors"], token=False)'
export HF_HUB_OFFLINE=1 PYTHONDONTWRITEBYTECODE=1
python tools/scout-lab/examples.py "$LAB/data"
python tools/scout-lab/prepare.py "$LAB/qwen" "$LAB/instruct"
python tools/scout-lab/challenge.py "$LAB/qwen" "$LAB/base.json"
```

The original template added an empty reasoning field to final assistant training targets. The staged copy aligns the targets with normal instruct replies. For the second experiment use the following settings.

```sh
python -m mlx_lm lora --model "$LAB/instruct" --data "$LAB/data" \
  --adapter-path "$LAB/adapter2" --train --mask-prompt --batch-size 4 \
  --num-layers 8 --iters 24 --learning-rate 0.000008 --steps-per-report 8 \
  --steps-per-eval 24 --val-batches 7 --save-every 24 --max-seq-length 256 --seed 91
python tools/scout-lab/challenge.py "$LAB/instruct" "$LAB/tuned2.json" --adapter "$LAB/adapter2"
python tools/scout-lab/compare.py "$LAB/base.json" "$LAB/tuned2.json"
```

For the first experiment use the original snapshot for training and evaluation, a separate output directory, 48 steps, a learning rate of 0.00005 and eight validation batches. Both adapters failed the screen. The 192 synthetic examples come from 16 patterns. A separate validation split uses the same patterns with changed parameters. Low loss on that split is weak evidence of transfer.

The model-only screen uses greedy generation in batches of eight with a 48-token limit. Each correction includes the previous exchanges. The runner stores the responses and exits with a failure unless all 48 trimmed strings match exactly, including case. Use a fresh filename for every attempt. The comparison still displays the historical case-folded score for continuity. Its exit status also requires every case to match with case preserved. Use `--case-sensitive` to display exact category scores. Never use a screening pass alone to select a release.

## Reproduce the third experiment

Use the same offline lab, Python environment and staged model as above. The script creates an independent training directory with 336 generated dialogues and 32 validation examples. Each validation family uses a different operation from training.

```sh
python tools/scout-lab/precision.py "$LAB/generated"
python -m mlx_lm lora --model "$LAB/instruct" --data "$LAB/generated" \
  --adapter-path "$LAB/adapter3" --train --mask-prompt --batch-size 4 \
  --num-layers 8 --iters 84 --learning-rate 0.000006 --steps-per-report 7 \
  --steps-per-eval 84 --val-batches 8 --save-every 84 --max-seq-length 256 --seed 175
python tools/scout-lab/challenge.py "$LAB/instruct" "$LAB/candidate3.json" --adapter "$LAB/adapter3"
python tools/scout-lab/compare.py "$LAB/base.json" "$LAB/candidate3.json"
```

## Repeat the screen in the app

Set the loopback port and private key described below. Use local Chrome with the project's browser dependencies. In a fresh local workspace the replay supplies the original prior turns and submits the same final question independently through chat and final voice transcripts. It calls the local application tools and model. It does not load an MLX adapter. The grader runs outside the browser and expects a complete set of 96 exact answers with no failed requests.

```sh
python tools/scout-lab/test_screen.py
python tools/scout-lab/app_screen.py "$LAB/app.jsonl"
python tools/scout-lab/app_screen.py "$LAB/app.jsonl" --report
```

A new run always uses a new destination. Keep unsuccessful attempts. Regrading reads the saved rows without calling Scout. The model-only and app scores answer different questions. Full application coverage on a known sample cannot establish general intelligence, live audio accuracy or provider parity.

## Measure chat and voice together

These are application tests on the optional loopback server. Follow the [local server instructions](../../docs/SCOUT-QUEUE-AND-REASONING.md) with a fresh key, three slots and 24,576 context tokens in total. Set the results folder to an empty location. The public suites use cached public data or retrieve their pinned datasets. Run the three suites sequentially. The conversation test returns a nonzero status if any expected answer is missed. No real connector or audio transcription is used.

```sh
export RESULTS="$(mktemp -d)" SCOUT_WORKERS=3
node tests/scout-local-transfer.cjs > "$RESULTS/transfer.json"
node tests/scout-breadth.cjs > "$RESULTS/breadth.json"
node tests/scout-public.cjs --start=100 --count=10 --workers=3 > "$RESULTS/beyond.json"
python3 tools/scout-lab/paired.py "$RESULTS" --reference docs/scout-queue-results.json
```

To isolate a difference, repeat just the relevant category with one worker, for example `SCOUT_WORKERS=1 node tests/scout-breadth.cjs --tasks=copa`. The script compares checksums of the app’s requests to the local reasoning endpoint across modes, excluding headers. It saves only counts and the IDs of differing requests. Subset results cannot replace a full run.

Stop the server as described in the local server instructions. The scorer rejects missing or duplicated rows and mismatched offsets. With a matching reference it also lists newly missed and recovered questions. Any missed item in either mode, incomplete conversation or execution error gives a nonzero exit code. Response times exclude speech recognition and playback.

## Reproduce the seven subject scores

Run from the repository root with the [opt-in loopback model](../../docs/SCOUT-QUEUE-AND-REASONING.md) already running, its private port and key in the environment, and Chrome available. For the [subject audit](../../docs/SCOUT-SUBJECT-AUDIT.md) the model was Qwen3 4B Instruct 2507 Q4_K_M with three slots and 18,432 total context tokens. Use a new directory on each attempt. The two browser runners verify the original dataset checksums. Point `SCOUT_BENCH_DATA` and `SCOUT_EXTRA_DATA` to their populated caches to work offline.

```sh
set -eu
out=$(mktemp -d)
echo "$out"
export SCOUT_WORKERS=3
node tests/scout-breadth.cjs > "$out/breadth.json"
node tests/scout-public.cjs --tasks=date_understanding,gsm8k --start=180 --count=20 --workers=3 > "$out/public.json"
python3 tools/scout-lab/subjects.py "$out/public.json" "$out/breadth.json" > "$out/report.json"
```

A nonzero exit from the last command means there is a miss or invalid input. Read the report even on failure. The two 20-question sets and 19 ten-question sets total 230 questions, each required in both chat and the final voice transcript path. The four individually highlighted breadth subjects are already in the 190. They receive no extra weight. Missing, repeated, malformed or partial runs are rejected. Passing requires all 460 outcomes. Run `python3 tools/scout-lab/test_screen.py` to check the grader itself.

## Next experiment

Collect distinct, reviewed examples across multiple problem families. Split by template and source before training. Include missing information, revised assumptions, code results, corrections, short spoken requests, and long-form writing. Keep private data out unless specifically authorized and sanitized. Keep a fresh final test set sealed until the recipe is frozen. Score natural free-form quality, exact results, refusals, time to first response, memory use, and repeated workflow outcomes individually. Test any candidate in a controlled chat and call environment before considering it for an opt-in release. Never grant a model permission to make a write based on a benchmark score.
