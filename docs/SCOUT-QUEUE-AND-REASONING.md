# Scout queue and reasoning audit

Local branch `codex/scout-autonomy-benchmarks` · December 30, 2026 · Code `1d02290`

**On the 300-question comparison set, Scout scored 276/300 in chat and 273/300 on voice transcripts with local reasoning enabled**. See the [question-level misses and timings](scout-queue-results.json), [source manifest](../tests/scout-breadth-sources.json) and [earlier evaluation](SCOUT-ASSESSMENT.md).

See the [later chat and call audit](SCOUT-TRAINING-AUDIT.md) for updated local context handling, speech capture, cross-mode tests and model experiments. The following results describe the earlier checkpoint.

## Queue behavior

The previous idle button said **Send** whenever a chat had no active request or pending submission. After Stop or cancellation that made a saved follow-up look like a delivery confirmation. The voice overlay also cached its button without tracking a change in the active request.

- While Scout is working, **Steer** applies a direction. If a write is already in progress, selected follow-ups take priority once that write settles. The write runs once. A stale Steer click cannot start a new turn.
- Stop, cancellation, a partial write or a failed save pauses remaining items. **Run now** selects an individual prompt. **Resume queue** or the spoken “resume the queue” resumes the waiting group. Recovered items still require individual confirmation. Asking an unrelated question leaves paused work alone. Successful turns and recorded timeouts advance ordinary follow-ups.
- Drag the icon or text to reorder. Neighboring items move as the pointer crosses a row midpoint. Escape cancels. Alt + Up or Down moves a focused item. Click to edit still works. The order applies to actual queued entries, retaining their attachments, reading scope and chat. The reload cache only stores eligible text.
- Short, unaddressed, declarative microphone fragments during work can trigger a clarification. Short refinements such as “Shorter” can steer. This heuristic can still mistake background speech for a request or interrupt a valid short utterance. No recording was available to establish the cause of the unusual transcriptions in the screenshots.

In the final control run, 63/63 conversation checks and all browser control tests passed. A separate unit and provider run passed 1,033/1,033. The browser tests checked live priority during simulated delivery, steering on both inference paths, actual dispatch order, Escape, keyboard reordering, saved order, cancellation, paused work, chat switching, held reviews and repeated approvals. No real email or message was sent.

## Results

For the original six tasks, each mode received the same 50 questions per task, indices 50–99. The [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard) and [GSM8K](https://github.com/openai/grade-school-math) files are hash-pinned in the harness. The full reply must match the reference after case and whitespace normalization. GSM8K uses the final number. A correct number in a paragraph scores zero. The tools-only column directly calls the built-in utilities. Unsupported inputs score zero.

| Task | Previous per mode | Tools alone | Local text | Local voice transcript |
| --- | ---: | ---: | ---: | ---: |
| Boolean expressions | 50 | 50 | 50 | 50 |
| Multistep arithmetic | 50 | 50 | 50 | 50 |
| Word sorting | 50 | 50 | 50 | 50 |
| Object counting | 0 | 50 | 50 | 50 |
| Date understanding | 3 | 30 | 43 | 43 |
| GSM8K | 0 | 0 | 33 | 30 |
| **Total out of 300** | **153** | **230** | **276** | **273** |

The earlier 153/300 came from the offline assistant. New utility rules handle quantities, inventories, planning dates and elapsed intervals. An optional local language model handles unanswered standalone questions, including word problems. The model has no connectors or action tools. The browser sends only the question and any new steering direction to this fallback. Local text and voice use the same chat path. The introduction of a model changes the test configuration, so the full improvement cannot be attributed to routing.

The component runs took place during development. The code ID above marks the final local checkpoint, which also includes subsequent queue and rate-tool refinements. The 50–99 sample is now a regression set. The first model trial got 31/50 per mode on word problems. I reviewed missed question wording, expanded the quantity router and reran both modes. The second pass is reported above. The two runs overlapped other local tests. Slow responses and timeouts count as misses. Timing is under load and varies across the runs. In the raw file, “calls” counts remote provider calls and excludes local inference.

**Mode differences.** Text passed GSM8K items 92, 94 and 95 while voice missed them. Local model logs recorded a 206-second gap followed by three canceled inferences. The voice 95th percentile was 206.965 seconds. On an isolated repeat of items 92–95, both paths passed the same three and missed 93. This points to a timing problem. The full-run scores above retain all original misses. Repeat with `node tests/scout-public.cjs --tasks=gsm8k --start=92 --count=4`.

**Independent utility check.** On indices 100–149 the same utilities solved 232/300. Logic, arithmetic, sorting and counting each scored 50/50. Date reasoning scored 32/50. None of the 50 GSM8K questions matched a deterministic rule. This check excludes both browser routing and the local language model.

### Broader assessment

Each additional row uses ten public questions. Text and voice each scored **149/190 (78.4%)** and missed the same items. Single-choice items were reformatted with lettered options. The model is constrained to one of those letters unless asked for analysis or multiple answers. This corrects output formatting errors observed on an initial interrupted run. Code output predictions use strict text comparison against Python representations. Dataset code never runs.

| Task | Text | Voice transcript |
| --- | ---: | ---: |
| ARC Easy | 8/10 | 8/10 |
| ARC Challenge | 10/10 | 10/10 |
| OpenBookQA | 6/10 | 6/10 |
| SciQ | 10/10 | 10/10 |
| QASC | 9/10 | 9/10 |
| QuaRTz | 10/10 | 10/10 |
| CommonsenseQA | 9/10 | 9/10 |
| HellaSwag | 7/10 | 7/10 |
| COPA | 9/10 | 9/10 |
| WinoGrande | 8/10 | 8/10 |
| BoolQ | 10/10 | 10/10 |
| StrategyQA | 6/10 | 6/10 |
| RACE Middle | 10/10 | 10/10 |
| MMLU · world history | 9/10 | 9/10 |
| MMLU · physics | 5/10 | 5/10 |
| MMLU · elementary math | 8/10 | 8/10 |
| MMLU · computer science | 8/10 | 8/10 |
| AQuA-RAT algebra | 4/10 | 4/10 |
| CRUXEval · Python output | 3/10 | 3/10 |

These 25 task samples include several subjects from one suite. They are small, nonrandom samples and use custom scoring. No competing product was tested. These numbers establish neither a leaderboard rank nor parity with any commercial agent. Voice scores begin at a final transcript and do not measure microphone accuracy. The separate conversation tests use simulated audio and provider responses.

## Highest-priority remaining gaps

1. **Code and multistep reasoning.** CRUXEval was 3/10 and AQuA-RAT was 4/10. Add independent checks of arithmetic units, test a stronger model on a fresh split and distinguish formatting errors from reasoning errors. Evaluate code-writing ability separately in isolated test environments.
2. **Ambiguous dates and physical reasoning.** Seven date items still failed. Physics scored 5/10. Add coverage of ambiguous reference dates, conflicting calendars, units and multi-step transformations.
3. **Real calls.** Measure false activations and missed requests with consented noisy, interrupted and multilingual speech. The queue clarification rule cannot determine user intent from audio alone.
4. **Reliability under load.** The local model can hit a 75-second deadline. Keep model benchmarks separate from real-time playback checks. A video playback test stalled under concurrent inference. An isolated repeat later stalled downloading a file immediately after reload. A subsequent repeat passed. The follow-up cache change waits for the IndexedDB commit or warns after three seconds. The final media and attachment suites passed, including an immediate reload after a deliberate 250 ms delay before saving generated video.
5. **Scope and availability.** The optional fallback is for standalone text up to 4,000 characters. Connected models still handle general long scripts, workspace reasoning and provider actions. Neither the benchmark model nor these local changes were deployed.

## Reproduce

The public tests open disposable browser sessions and block external calls from the page. Node fetches public datasets on first use. The expected answers stay in the test process. The local model is optional and disabled by default. The runner used [llama.cpp b13810](https://github.com/ggml-org/llama.cpp/releases/tag/b13810) with the [Qwen3-4B-Instruct-2507 Q4_K_M GGUF](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/tree/a06e946bb6b655725eafa393f4a9745d460374c9) at temperature zero. The model SHA-256 is `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`.

With project dependencies installed and Chrome available, run these without any model connection.

```sh
node tests/scout-steering.cjs
npm run test:scout:voice
npm run test:scout:assessment
node tests/scout-intelligence.cjs
node tests/scout-public.cjs --utilities --holdout
node tests/scout-public.cjs --utilities --start=100
```

To enable the model, set LLAMA_SERVER and SCOUT_GGUF to the local executable and weights. Run the following from the project root in a private shell. The key stays on this machine. Wait for the model to finish loading before running tests or starting Briq. Use a separate profile without real providers for benchmarks.

```sh
export SCOUT_LOCAL_REASONING_PORT=18746
export SCOUT_LOCAL_REASONING_KEY="$(openssl rand -hex 32)"
key_file="$(mktemp)"
printf '%s\n' "$SCOUT_LOCAL_REASONING_KEY" > "$key_file"
"$LLAMA_SERVER" -m "$SCOUT_GGUF" --host 127.0.0.1 --port "$SCOUT_LOCAL_REASONING_PORT" \
  --api-key-file "$key_file" --no-webui -np 6 -c 24576 &
model_pid=$!
```

In that shell, use `npm start` for the app or run these tests separately. For the original comparison the first five subjects and word problems were executed in separate batches. Worker counts were one for the five tasks, three for the revised word problems and two for the broader test.

```sh
node tests/scout-public.cjs --holdout --tasks=boolean_expressions,multistep_arithmetic_two,word_sorting,object_counting,date_understanding
node tests/scout-public.cjs --holdout --tasks=gsm8k --workers=3
npm run benchmark:scout:breadth
kill "$model_pid"
rm -f "$key_file"
unset SCOUT_LOCAL_REASONING_KEY SCOUT_LOCAL_REASONING_PORT
```
