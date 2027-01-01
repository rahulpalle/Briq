# Local Scout 9B and 27B trials

Use a private empty directory for each run. Keep generated data, reply logs and weights outside the repository. Only synthetic or approved public prompts belong here. Both pinned GGUF files and a compatible llama-server are required for the model comparison. Set LLAMA_SERVER, CHROME_PATH and the model paths locally. The runs use loopback and isolated browser storage.

## Compare application responses

Generate both sets before grading. The optional second argument to sample.cjs is the original 117-row trial array in its original order. Omit it for a new diagnostic without the six historical replays. Save the emitted seeds and hashes.

```sh
lab=tools/scout-lab/transfer
node "$lab/sample.cjs" "$run"
node "$lab/holdout.cjs" "$run/holdout" "$run/trial.json"
SCOUT_GGUF="$base" node tools/scout-local.mjs "$lab/paired.cjs" "$run"
SCOUT_GGUF="$candidate" node tools/scout-local.mjs "$lab/paired.cjs" "$run"
```

If collecting a before-fix snapshot, run the following on the original app first. Use the same diagnostic file. The before-fix data are used for a separate engineering comparison only.

```sh
SCOUT_REVIEW_FILE="$run/9b-review.jsonl" SCOUT_GGUF="$base" node tools/scout-local.mjs tools/scout-lab/frontier/run.cjs "$run/trial.json" "$run/9b.jsonl"
node "$lab/compare.cjs" "$run" "$run"
```

Chat uses the browser composer. Call uses an injected transcript in a voice session. Meeting uses the local room answer function and shared calculation path. These runs measure the local product with each model, including shortcuts that avoid inference. They exclude microphone recognition, playback, production networks and live room participants.

A category has two distinct prompts per set, each exercised through three routes. Treat rates as descriptive, with repeated observations of the same prompt. A pass requires over 10% relative accuracy gain, over 10% relative error reduction, and no lost correct responses. With the same denominator, the metrics are (candidate correct − baseline correct) divided by baseline correct and by baseline errors, respectively. A zero denominator is undefined. Perfect-baseline ties are reported separately. Keep test families out of training. Once inspected for repairs, retire them from future blind comparisons.

## Shared application checks

```sh
node "$lab/stress.cjs" "$run/stress"
node "$lab/variants.cjs" "$run/variants.json"
node --test tests/scout-transfer.mjs tests/scout-reasoning-regressions.mjs
```

The stress runner de-duplicates prompt and fixture pairs from sixteen randomized batches. The variant suite checks exact answers across wording, values and correction history. Controls expect the deterministic parser to defer incomplete or inconsistent information. The language model may still respond to deferred inputs. Neither suite measures model accuracy.

## Check application repairs and workplace transfer

Use the local browser with no model for the shared calculation replay. The second generator adds sixteen new workplace questions and keeps five reviewed prompts as a separate replay group. Each local model receives exactly the same inputs.

```sh
node "$lab/repairs.cjs" "$run"
node "$lab/workplace.cjs" "$run"
for profile in 9b 27b; do
  file="$base"
  if [ "$profile" = 27b ]; then file="$candidate"; fi
  dest="$run/workplace/$profile"
  SCOUT_GGUF="$file" SCOUT_SERIAL_MODES=paired SCOUT_REVIEW_FILE="$dest-review.jsonl" node tools/scout-local.mjs tools/scout-lab/frontier/run.cjs "$run/workplace/trial.json" "$dest.jsonl"
done
node "$lab/compare.cjs" "$run" "$run"
```

## Experimental output training

Set SCOUT_GGUF to the pinned candidate. Use Python 3.11 or newer with NumPy and gguf installed. Keep the same model and template when resuming an interrupted feature extraction. Start a new directory after any change to model, tokenizer or inference settings.

```sh
python3 "$lab/projection.py" "$SCOUT_GGUF" "$run/weights.npy"
python3 "$lab/features.py" "$run"
python3 "$lab/fit.py" "$run"
python3 "$lab/refit.py" "$run"
```

These scripts use the final token features from 27B with a frozen trunk. The residual update changes four columns of the output projection for A–D decisions only. The first experiment chooses a checkpoint on validation before opening the test split. The second uses six training folds grouped by task family, then checks validation. It does not reopen the test split. A candidate with no validation gain, a lost answer or worse log loss fails. Any future trial requires a fresh blind check. Neither script installs a weight update or changes the running model.

## Paired 300-prompt transfer round

Use a new, private output directory with the two pinned GGUF files and Chrome.
Include any previous prompt banks after the output path to exclude their prompts.

~~~sh
lab=tools/scout-lab/transfer
mkdir -m 700 "$run"
node "$lab/round.cjs" "$run/trial.json" "$prior/trial.json"
export SCOUT_BASE_GGUF="$model9" SCOUT_NEXT_GGUF="$model27"
node "$lab/compare-round.cjs" "$run" --pilot
node "$lab/compare-round.cjs" "$run"
node "$lab/compare-round.cjs" "$run" --report
~~~

Each block includes all 12 categories. The first block checks the pipeline.
The full round uses synthesized variations of task families. It measures Scout
with its shared tools and local models, including deterministic answers. It
does not measure raw model quality, live speech recognition or public rankings.
The report compares paired results and never promotes a model. Repeating the
run command resumes the same bank. Keep each run on a fixed code revision.
After changing the app, create a new directory and exclude previous prompts.
The optional margin.py experiment takes a cached training directory and a
fresh output directory. It never loads the transfer round or alters the model.
