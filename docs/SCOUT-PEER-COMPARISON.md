# Scout benchmark comparison

[Interactive graphs](scout-comparison.html) · [All 80 suites](scout-comparison.csv) · [687 missed cases](scout-misses.csv) · [Original exam](SCOUT-EXAM80.md)

## What was verified

The 80-suite grader reproduced the saved results byte for byte on December 30, 2026 UTC. Both modes passed 7,313 of the same 8,000 questions or scenarios. One more case passed in text. Of 687 inputs missed by at least one mode, 686 failed in both. The script recorded seven HTTP errors in each mode. An independent repeat on local revision `440edc9` returned 36 out of 100 in each mode for CRUXEval output prediction, with no HTTP failures. All 200 repeat outcomes agreed with the original scoring. The original scores stand.

All 50 controlled workflow and service suites passed after the service rerun. Of 30 public suites, six passed completely. The peer comparison covers 17 public subjects representing 1,700 of the 8,000 cases. The CSV leaves unavailable peer scores blank. The first 157 rows of the miss file are shared misses that every comparison model answered correctly. Row IDs are the original exam indices. Use the corresponding source manifest and prompt hash to reproduce the question. The miss list includes no answers or private workspace data.

## Matched model comparison

We chose the strongest entry for each provider by mean exact match across the 57 subjects in [Stanford HELM MMLU v1.13.0](https://storage.googleapis.com/crfm-helm-public/mmlu/benchmark_output/releases/v1.13.0/groups/mmlu.json), then kept the ten highest-ranked providers. This is a historical selection. The [published benchmark](https://crfm.stanford.edu/helm/mmlu/latest/) and [archive documentation](https://crfm-helm.readthedocs.io/en/v0.5.13/downloading_raw_results/) describe the underlying runs.

For each subject we joined question text, four ordered options and the correct option index, collapsing whitespace. We verified Scout's original prompt and target hashes, checked the saved pass/miss decisions, and used the exact-match results from Stanford's corresponding prediction records. Ambiguous labels outside the overlap were excluded. Duplicate archive items had to agree. All 1,700 selected Scout items matched for every provider. The [paired correctness data](scout-helm-matched.json) stores 100 binary decisions per subject per system in case order. A 1 denotes a pass.

Stanford provided five examples per prompt. Scout's standalone local questions received none. The two systems used different prompts, answer formatting, inference setups and evaluation dates. The comparison measures results on identical content. It cannot isolate model strength, estimate the benefit of examples or rank today's products. Do not compare response times or costs across these systems.

- Scout text answered 1,171 of 1,700 correctly (68.88%), voice transcripts 1,170 (68.82%). The median of ten matched model scores was 85.97%. The largest subject gaps were statistics (24.5 points), microeconomics and professional medicine (22.5 each), then econometrics (21.5).
- On these questions Claude 3.5 Sonnet (20241022) led with 1,510 correct. Compared with Scout text, both answered 1,125 correctly, Claude alone got 385, Scout alone got 46 and both missed 144.
- Every model and both Scout modes got 932 items right. All got 39 wrong. Review the 157 cases on which only Scout's two modes failed first. The largest groups are professional medicine (16), microeconomics (15) and statistics (14). Validate labels and test improvements on new material. The 63 remaining suites cannot inherit these peer scores.

## Agent references

The [snapshot](scout-agent-snapshot.json) includes two distinct reference sets retrieved December 30, 2026 UTC. The [Terminal-Bench 4.1 results](https://snorkel.ai/leaderboard/terminal-bench/) use the first ranked entry for each distinct model provider, taking the first ten. These model and agent pairings include Codex, Claude Code, Grok Build and Muse Code. Margins are the ones published with each entry. The [SWE-bench Verified data](https://github.com/SWE-bench/swe-bench.github.io/blob/master/data/leaderboards.json) use the ten best reported entries after de-duplicating both the named agent and its organization. Verified refers to the task set. We retained submission dates and the source's review flags.

Scout has no equivalent result on those two agent benchmarks. Its controlled workspace cases test local application state and persistence. Paid providers, private accounts, independent agents and human voice conversations were not run. A direct contest needs a common sandbox, identical tools and permissions, a fixed time and cost budget, and repeated independent trials with ground-truth checks.

## Reproducing the comparison

Use the raw exam directory and pinned sources described in the original exam. The first comparison command downloads public HELM predictions into a dedicated cache. Use `--offline` with a populated cache to repeat the join.

```sh
python3 tests/scout-peer-comparison.py "$CACHE" > "$CACHE/paired.json"
python3 tests/scout-peer-comparison.py "$CACHE" --offline > "$CACHE/check.json"
cmp "$CACHE/paired.json" "$CACHE/check.json"
```

Create the cache directory before redirecting shell output into it. The comparison uses `SCOUT_EXAM_DIR` for the original raw run and `SCOUT_EXTRA_DATA` for cached prior public data.

## Next exam is staged

The [question manifest](../tests/scout-exam100-sources.json) pins source files and selected examples for 33 other MMLU subjects and 67 [BIG-bench task groups](https://github.com/google/BIG-bench/tree/092b196c1f8f14a54bbc62f24759d43bde46dd3b/bigbench/benchmark_tasks). They are 100 multiple-choice suites from two public collections. Each has 100 distinct, single-correct-answer prompts. We checked for duplicate rendered prompts and exact overlap with prior recorded prompts. Related task types and paraphrases may still overlap. Options are in a stable order determined independently of the correct label. These samples will measure recognition and reasoning, with no claims about autonomous tool completion or speech recognition. No dataset programs are executed.

```sh
export SCOUT_GATE_DIR="$SCOUT_EXAM_DIR"
export SCOUT_EXAM_DIR="$(mktemp -d)"
node tests/scout-exam100.cjs --preflight
node tests/scout-exam100.cjs
```

The first command checks the datasets without calling a model. The second runs the original strict grader from the raw records before opening a browser. With the present scores it exits 1 and starts zero trials. Once the original grade is perfect, use the original local model setup for the paired exam. The runner writes a summary only after checking 20,000 records. Keep prompt sets isolated from training and per-case fixes.
