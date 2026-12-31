# Local Scout interruption handling

On December 30, 2026, accidental cancellations in both Chat and Call fell from **7 to 0 per 20 incomplete commands** in a paired offline test. Before the change, each mode aborted the pending request seven times and queued a fragment 13 times. Afterward both asked for clarification on all 20, keeping the current work and its queued follow-up intact. [Aggregate results](scout-interruption-results.json) include every attempt, the baseline outcomes and the disjoint second draw.

## How control decisions changed

- A complete instruction to stop the current task now targets that task. A request already committing its changes is allowed to finish. A question about the wording of a stop command remains a separate turn.
- A fragment such as “cancel the” no longer cancels a task or dismisses a draft. The typed composer retains the fragment for correction.
- During a call, a request to pause playback leaves the running task alone. If a delayed pause or cancellation arrives after the task changes, the session asks for a new instruction. Previously a late pause could claim it had stopped the work.
- The rules for authorizing an action are unchanged. No speech classifier was enabled.

## Measurements

| Offline evaluation | Baseline 3011dba | Repaired | Second draw |
| --- | ---: | ---: | ---: |
| Chat controls | 20/100 | 100/100 | 100/100 |
| Call controls shared with Chat | 20/100 | 100/100 | 100/100 |
| Call playback only | 1/20 | 20/20 | 20/20 |
| Call with changed request | 0/20 | 20/20 | 20/20 |
| All Call controls | 21/140 | 140/140 | 140/140 |

The browser used the real composer and final-transcript handler with a simulated request that records aborts. Each trial retained a separate follow-up. The shared cases include 40 complete stop requests, 20 attempts during a commit, 20 unfinished commands and 20 harmless mentions. The second draw varies language within those same categories. The evaluator rejects duplicated cases, missing attempts, mismatched scores and overlap with previous control inputs or the archived materials it checks. The paired seed was 3850518682 and the second seed was 3539409299.

Both modes passed 100/100 new local workplace tasks on seed 1017153235 and 100/100 structured release notes on seed 1154745616, with persistence checks. All four existing control suites passed before and after, including 51 base, 38 exam, 63 conversation and 172 interruption checks. A temporary three-way merge of the changed files with 74f2118 also passed those four suites. The reference tree stayed read-only.

All 1,232 regressions and 26 simulated conversation checks passed. The conversation suite exercised waiting for a pending request, preserving a pending draft, and clarifying a partial typed instruction before cancellation. Separate simulated audio and streaming fixtures passed. None of these checks measured real microphone recognition or hosted calls.

The review and approval functions returned identical classifications on all 11,700 archived inputs, 1,500 previous generated inputs and the [earlier 117-question replay](SCOUT-COUNT-TRANSFER.md), including correct and missed groups. No model ran or trained. The earlier application score remains 114/117 per mode. World history, public relations and econometrics remain unresolved. The [experimental word classifier](SCOUT-UPGRADE-TRIAL.md) is separate from these transcript controls. Its previous audio results, including 25 raw false stops, were not retested or corrected here.

## Reproduction

Use the local data variables from [the comparison](SCOUT-UPGRADE-TRIAL.md). Original fixture logs are in /private/tmp/scout-controls-3011dba.ufYMlGlT. Use a new directory for a repeat. Run the baseline with the test harness available and the unmodified 3011dba application. Retain the full log when the baseline fails its all-correct assertion.

```sh
export PRIOR=/private/tmp/scout-transfer-a09ed26.BuqNLjoo/app
export OUT=$(mktemp -d)
mkdir "$OUT/before" "$OUT/after" "$OUT/holdout"
echo '{"paired":3850518682,"workflow":1017153235,"writing":1154745616}' > "$OUT/seeds.json"
check_scout_controls() {
  node tests/scout-control-benchmark.cjs > "$OUT/$1/base.json"
  for suite in exam conversation interruptions; do
    node tests/scout-control-benchmark.cjs "--$suite" > "$OUT/$1/$suite.json"
  done
}
check_scout_controls before
node tests/scout-interruption-transfer.cjs "$OUT/before" 3850518682
# Use the repaired application for the rest.
check_scout_controls after
git hash-object src/features/scout/scout-agent.js src/features/scout/assistant.js > "$OUT/source.hash"
node tests/scout-interruption-transfer.cjs "$OUT/after" 3850518682
node tests/scout-interruption-transfer.cjs "$OUT/holdout" 3539409299 3850518682
node tests/scout-workplace.cjs fresh 1017153235 "$OUT/workflows.jsonl"
node tests/scout-workplace.cjs releases 1154745616 "$OUT/writing.jsonl"
node tools/scout-lab/interruption-report.cjs "$OUT" "$PRIOR"
```
