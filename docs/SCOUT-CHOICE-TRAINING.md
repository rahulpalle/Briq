# Building and training Scout for answer accuracy

[Interactive results](scout-choice-audit.html) · [Machine-readable results](scout-choice-audit.json) · [Earlier matched comparison](SCOUT-REMATCH.md)

## 1. Freeze the acceptance criteria

Evaluate each mode independently. Keep the original prompts, choice order and reference normalization. Each original prompt runs through the chat composer and through the final transcript handler in separate turns. A turn must produce an assistant message. A timeout, blank, extra explanation or failed request cannot earn an exact match. The report lists correct leading letters on longer answers separately. It never counts those letters toward the score.

| Exam | Per mode | Historical threshold | Additional check |
| --- | ---: | ---: | --- |
| Matched MMLU | 1,700 | 1,650 (97.06%) | Distinguish the two Scout modes and historical peer scores |
| Original 100 subjects | 300 | 286 (over 95%) | Track each subject out of three |
| Different questions in the same 100 subjects | 300 | 271 (over 90%) | Track each subject out of three |

The current gate requires every question correct in both modes across all three sets, with no failed requests or missing replies. The chart retains the earlier thresholds for comparison. A passing software test suite cannot waive a benchmark failure. Keep both exam sets separate and never add the modes together to inflate sample size.

## 2. Prepare the local environment

Use a local checkout with the locked Node dependencies, recent Node with ESM support, macOS Chrome, llama.cpp b13810 and a Python environment with NumPy and MLX-LM. This experiment used MLX-LM 0.32.2. [MLX-LM](https://github.com/ml-explore/mlx-lm) supports local inference and fine-tuning on Apple silicon. Use a private results directory outside the project. Keep adapters, prompts and unredacted logs out of source control. The [local launcher](../tools/scout-local.mjs) verifies the GGUF digest before opening a loopback-only model server. Never run two large model jobs simultaneously on a memory-constrained machine.

Use the original caches described in the [earlier comparison](SCOUT-REMATCH.md) and the [100-subject audit](SCOUT-BALANCED.md). The 4-bit training copy and the 6-bit browser model are different quantizations of Qwen3.5-9B. Evaluate improvements within each format before testing any transfer.

```sh
export LLAMA_SERVER=/path/to/llama-server
export SCOUT_GGUF=/path/to/Qwen3.5-9B-Q6_K.gguf
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
export SCOUT_WORKERS=4
export SCOUT_PEER_BASE=/path/to/exam80
export SCOUT_EXTRA_DATA=/path/to/exam50/data
export SCOUT_AUDIT_BASE=/path/to/audit100/run
export SCOUT_PREVIOUS_MATCH=/path/to/earlier-9B-matched-results
export SCOUT_PREVIOUS_BALANCED=/path/to/earlier-9B-balanced-results
export WORK=/path/to/new-private-run
export SCOUT_EXAM_DIR="$WORK/final"
mkdir -p "$SCOUT_EXAM_DIR"
cp -R "$SCOUT_PEER_BASE/data" "$SCOUT_EXAM_DIR/"
```

The matched reference used revision `2b48a89`. To regenerate the two 9B reference sets run `node tools/scout-local.mjs tests/scout-balanced.cjs` in a separate checkout of `30cc1db` with `SCOUT_EXAM_DIR` temporarily set to a new `SCOUT_PREVIOUS_BALANCED` directory. Keep all previous attempt logs. Each file must contain every question and mode exactly once.

## 3. Train on disjoint material

Use [MMLU](https://huggingface.co/datasets/cais/mmlu) validation and development splits. For each of the 17 subject names in `docs/scout-helm-matched.json`, save the Hugging Face rows API response as `<subject>.json` under separate validation and dev directories. Retrieve all validation rows and all five dev rows per subject. Use [MLX Qwen3.5-9B 4-bit](https://huggingface.co/mlx-community/Qwen3.5-9B-4bit/tree/8b2b98c00a6b4d291155e4890773ca8f769aee53) at the linked revision. Verify model shard SHA-256 digests against that revision's LFS metadata. Load locally with remote code disabled.

```sh
export HF_HUB_OFFLINE=1
node tools/scout-lab/choice-data.cjs "$WORK/validation" "$WORK/dev" "$WORK/sets"
python tools/scout-lab/fit_choice_head.py "$WORK/mlx" "$WORK/sets" "$WORK/head"
python tools/scout-lab/fit_choice_head.py "$WORK/mlx" "$WORK/sets" "$WORK/rotated" --rotate
```

The split builder excludes repeated normalized question stems across the whole 10,000-item [MMLU and BIG-bench](https://github.com/google/BIG-bench) audit, the 1,700 shared questions and the training sources. This also catches shuffled choices. It does not establish absence of paraphrases or pretraining exposure. Each subject's validation items are sorted by input digest. Every fifth example is reserved for a check. The dev set stays separate. The local manifest records source checksums, exclusions and split checksums.

The trainer freezes the transformer, gathers the final non-padding activation for each item and optimizes a regularized cross-entropy correction to the four answer-token rows. It uses the unmodified base logits as an offset. This trains 16,384 coefficients. It leaves all free-form token weights and the original files untouched. Training accuracy measures fit. For promotion to a trial, both held-out groups must improve on exact accuracy and log loss. Lower log loss means the model assigned more probability to the correct answers on average. The dev split has been used before for prompt design. Its role is a regression check.

The second attempt checks for [sensitivity to the order of choices](https://arxiv.org/abs/2309.03882). It adds three rotations per eligible training question and moves the label with the correct answer. A conservative filter skips questions that appear to name alternatives by letter or refer to their order. Spot-check these transformations before relying on a new corpus. In this run, 308 training items became 1,103 examples, including 795 variants of 265 items. The two reserved groups remained at 87 and 83. The variants are not new independent questions.

A candidate that clears both checks goes through a second comparison on the 6-bit runtime. Install the Python package gguf 0.19.0 in a private environment. Export only after checking the base architecture, output dimensions and letter token IDs. The exporter represents the change as a rank-four adapter and verifies both written tensors. The launcher starts the adapter at scale zero and checks the server's state. The runner compares both settings on every reserved example, with the same grammar and prompt. Use the [llama.cpp per-request adapter setting](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md#post-v1chatcompletions) only for standalone four-choice responses.

```sh
set -e
evaluate_projection() (
  model_dir="$WORK/$1"
  if node -e 'process.exit(require(process.argv[1]).eligible_for_trial ? 0 : 1)' "$model_dir/metrics.json"
  then
    export SCOUT_CHOICE_GGUF="$model_dir/choice.gguf"
    digest=$(python tools/scout-lab/export_choice_head.py "$SCOUT_GGUF" "$model_dir" "$SCOUT_CHOICE_GGUF")
    export SCOUT_CHOICE_SHA256="$digest"
    node tools/scout-local.mjs tools/scout-lab/choice-transfer.cjs "$WORK/sets" > "$WORK/$2.log"
  fi
)
evaluate_projection head transfer
evaluate_projection rotated rot-transfer
export SCOUT_CHOICE_TRIALS="$WORK/trials.json"
node tools/scout-lab/choice-trials.cjs "$WORK" > "$SCOUT_CHOICE_TRIALS"
unset SCOUT_CHOICE_GGUF SCOUT_CHOICE_SHA256
```

Require a strict gain on both 6-bit splits before testing the update in the browser. If either split fails, unset both adapter variables and keep the unmodified model. Keep the base and training files separate. The default launch path uses the original weights. To evaluate a successful candidate, export its path and digest again before running the browser test.

| Training variant | 4-bit validation | 4-bit dev | 6-bit validation | 6-bit dev |
| --- | ---: | ---: | ---: | ---: |
| Original order | 71 → 73 | 65 → 69 | 74 → 75 | 69 → 69 |
| Rotated options | 71 → 72 | 65 → 66 | 74 → 74 | 69 → 70 |

Both variants improved accuracy and log loss on the 4-bit model. On the 6-bit model, the first fixed six and broke five previously correct answers across the two checks. The second also fixed six and broke five. Each tied on one check. Neither qualified. The browser run uses the original 6-bit weights. No general generation weights were retrained.

## 4. Verify the application independently

The model and the application make different kinds of errors. Check the local model handler on the development questions. Then use the isolated browser suite on all three complete sets. It rejects a mismatched source, duplicate answer, truncated file or incomplete mode. `check` and `run` require fresh result files. `report` regrades existing attempts and regenerates the local chart. `gate` exits nonzero for missed targets.

```sh
node tools/scout-local.mjs tools/scout-lab/choice-screen.cjs /path/to/30cc1db "$WORK/sets"
node tools/scout-lab/choice-audit.cjs check
node tools/scout-local.mjs tools/scout-lab/choice-audit.cjs run
node tools/scout-lab/choice-audit.cjs report docs
node tools/scout-lab/choice-audit.cjs review "$SCOUT_EXAM_DIR"
node tools/scout-lab/choice-audit.cjs gate
```

To reproduce the chart from the original private logs alone, set all reference and exam directories to the archived paths. Recover the trial summary if needed with `node -e 'process.stdout.write(JSON.stringify(require("./docs/scout-choice-audit.json").trials,null,2))' > "$WORK/trials.json"` and set `SCOUT_CHOICE_TRIALS` to that file. Run only the last three commands above. Use the original summary only with the corresponding run.

The private review shows chosen and expected letters for misses when the response format permits identification. It belongs in the local run directory only. The browser runs score only final answers, with no exam labels in the model requests. Exact scores preserve punctuation and normalize case and whitespace. The 1,700 historical comparison uses the [Stanford HELM MMLU archive](https://crfm.stanford.edu/helm/mmlu/v1.13.0/). Peer scores came from archived predictions with different prompt settings. Repeated questions measure progress on known examples. Establish generalization on a newly frozen independent test before claiming a wider accuracy level.

## 5. Inspect failures and iterate

* Start with missing messages, timeouts and failed requests. Inspect the response type and request status before changing prompts. Keep retries limited to read-only local reasoning. Never replay an account action.
* For wrong selections, compare gains and losses on every affected question, including earlier successes. Check independent numeric equations and ambiguous referents. Keep explicit explanations, multi-select prompts and follow-ups outside the forced single-letter path.
* For real calls, rerun recorded speech checks separately using the [audio instructions](SCOUT-REMATCH.md). A final transcript test bypasses the microphone, transcription and playback.
* Add independently sourced training material for persistent errors. Separate by source and normalized question stem, retain an untouched validation split, version each checkpoint and compare against the same base precision and latency budget. Confirm that choice-order changes preserve meaning before using them for augmentation.
* If the frozen base lacks domain knowledge, compare a stronger local base on independent development data before spending time on a larger adapter. Revert experimental routing if it loses accuracy without a compensating improvement. Never route by benchmark ID, add reference answers to the application or drop failures.
