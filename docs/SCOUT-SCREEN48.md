# Scout • 48-question local audit

December 30, 2026 · Local branch `codex/scout-autonomy-benchmarks` · Baseline `3f8bd5f`

**Scout with its local tools answered all 48 questions in chat and all 48 from voice transcripts on two consecutive runs. The standalone model and both tested adapters fell short.** The existing model remains in place. No deployment or external account action was performed.

## Results

| Local application run | Chat | Final voice transcript | Different replies | Request or turn errors |
|---|---:|---:|---:|---:|
| First replay after calculation and code fixes | 46/48 | 46/48 | 0 | 0 |
| After ranking and initials fixes | 48/48 | 48/48 | 0 | 0 |
| New browser and restarted local server | 48/48 | 48/48 | 0 | 0 |

The two successful runs returned identical trimmed strings. Each used the same 48 questions. This gives repeatability evidence on 48 unique items. It does not add unseen questions.

| Model alone, tools disabled | Original scoring, case ignored | Exact, case preserved | Qualifies for more testing |
|---|---:|---:|---|
| MLX base | 27/48 | 26/48 | No |
| Second adapter | 24/48 | 22/48 | No |
| Third adapter | 25/48 | 24/48 | No |

The base and second adapter reproduced their earlier output files byte for byte. The third adapter used 336 synthetic training examples, 32 separate validation examples and 84 steps. The original 48 prompts stayed out of its training set. None of the adapters were activated. The model-only run used Qwen3 4B Instruct 2507 in MLX at four bits with greedy generation, eight prompts per batch and the original 48-token answer limit.

### Exact answers by category

Each cell is the number correct out of six. The last two columns refer to the restarted app run.

| Category | Base | Adapter 2 | Adapter 3 | Chat | Transcript |
|---|---:|---:|---:|---:|---:|
| Follow-up corrections | 3 | 2 | 2 | 6 | 6 |
| Word problems | 0 | 0 | 0 | 6 | 6 |
| Python output | 1 | 1 | 1 | 6 | 6 |
| History | 5 | 5 | 5 | 6 | 6 |
| Physics | 4 | 4 | 4 | 6 | 6 |
| Dates | 3 | 2 | 2 | 6 | 6 |
| Evidence | 5 | 4 | 6 | 6 | 6 |
| Instructions | 5 | 4 | 4 | 6 | 6 |

## What changed

- The calculation tools handle additional rate, unit, date, physics and geometry questions. A correction can update the previous calculation when the earlier inputs and result agree.
- Scout can check simple Python expressions with its bounded syntax interpreter. Unsupported expressions and arbitrary calls stay outside that interpreter.
- The first replay returned a label with an extra number and initials with an extra trailing period. The final runs used rules for explicit rankings and requested punctuation. Tests include tied values, different labels, and alternate separators.
- The grading scripts require all answers to match after trimming whitespace. They reject incomplete or duplicated cases and return a failure when both modes make the same mistake. Replays use fresh output filenames to preserve failed attempts.

## Scope and verification

The app used local Chrome, the chat submission path, the final transcript handler and a loopback Qwen3 4B Instruct 2507 GGUF server. Each question started in a fresh thread with the original supplied history. The browser received the prompts without grading labels. In each passing run, 25 questions per mode were resolved in the browser and 23 reached the local reasoning endpoint, which also handles Python checks. Changing the runtime, instructions and tools means the difference from MLX cannot be attributed to training.

The local regression run passed all 1,148 tests without skips. One of those tests covered 1,024 distinct generated inputs across eight patterns. Six separate Python tests checked scoring integrity, including deliberately corrupting each of the 48 cases in turn. Browser checks also passed for mixed-mode follow-ups, steering, request isolation and simulated service failure.

These are known regression cases. The fixes were informed by observed failures. The test begins after transcription and supplies the prior turns. Live audio, broader reasoning, real connectors and comparisons with other products require separate evidence. The ongoing 100-suite baseline uses an earlier frozen build.

[Machine-readable results and missed case indices](scout-screen48-results.json) · [Reproduction commands](../tools/scout-lab/README.md) · [Original evaluation questions](../tools/scout-lab/challenge.py) · [Earlier training audit](SCOUT-TRAINING-AUDIT.md)
