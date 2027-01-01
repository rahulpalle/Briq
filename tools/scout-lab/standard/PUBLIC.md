# Paired public diagnostic

Use a new private run directory. Never put prompts, answers, dataset downloads, provider logs or credentials in Git. The lab records outputs append-only. The offline scorer alone reads the answer column after inference.

## Inputs and sampling

Use the published files from the pinned sources in `fetch.py` and `../frontier/public.py`. Use the corresponding historical `transfer-facts.json` and `public.json` for prior-item exclusion. The sampler checks the public source digests and excludes the earlier v1.1 questions, historical transfers and public pilots using normalized text. It also removes selected sensitive topics. This cannot exclude unknown overlap in foundation model pretraining. The resulting sample is stratified and unsuitable for a claim about the full benchmark distribution.

```sh
B=tools/scout-lab/standard
python3 "$B/sample_public.py" "$SOURCE" "$RUN" 1284765216 20
```

One six-domain block contributes one item per domain. Each of the two disjoint sets contains 120 prompts. The attached subject and directions are constant across systems. Use the lab's pinned offline Qwen 3.5 9B Q6 weights, llama-server, Node dependencies and local Chrome. The browser runs use synthetic accounts. Chat and call use the assistant UI harness, with a transcript injected for call. Meetings use the local answer handler with no meeting context. Disable external services for these assessments.

```sh
node tools/scout-local.mjs "$B/public_modes.cjs" "$RUN" first first chat,call,meeting
```

The first run used the application at `1aad66f`. Switch to the candidate for the next command. It uses the untouched second set, retries the first set's failed questions across all local modes, optionally checks pre-captured speech, and replays prompts selected for version, financial scope, attribution and eligibility. An interruption can be resumed using the same directory and arguments. Never replace the initial outcomes with retries.

```sh
node tools/scout-local.mjs "$B/public_retest.cjs" "$RUN"
```

The optional macOS speech path uses local `say`, the capture worklet, installed offline Whisper weights and the app's audio handler. For capture, use `public_audio.cjs "$RUN" first` with the corresponding voice dependencies and offline model location. Only the question is spoken. The fixed directions remain in text. No live call, room, microphone, video or speech playback is assessed by this procedure.

## Live comparisons

`public_peers.cjs` requires explicit budget and reserve arguments in dollars and an authenticated Gateway session. It requests only anonymous public questions. Run one writer at a time. A resumed run uses the **original cumulative cap**, accounts for previously reserved failures and checks the current team credit before each group. It does not retry failed paid questions. Provider-reported costs can include additional reasoning. The balances and estimates are safeguards, not a billing control. Never assume a budget carries over to another experiment.

The first six matched items in this study used the older default effort and 384-token cap. Use the current low-effort 1,024-token setting for new groups. The order alternates a six-domain block from each set, so any partial block is kept. Do not treat results from different limits as one uniform model configuration. Calling each provider directly measures single-turn text completion. The paid models did not receive a speech signal or access to Scout's tools.

## Scoring

```sh
python3 "$B/test_public.py"
python3 "$B/score_public.py" "$SOURCE" "$RUN" --final
```

Omit `--final` for an interim count. The final scorer rejects missing attempts, duplicate IDs, cross-split replies, mismatched prompt hashes and unexpected replay sets. It writes categories and a question-level CSV. Unattempted cells are distinct from failed attempts. Hits use Unicode NFKC, case folding, trimmed whitespace and removal of trailing periods. A different rendering of a correct answer can miss. The abstention column detects common English cues. Incomplete replies are never hits. There is no independent judge or official AA-Omniscience Index here.

## Meeting selector

Generate features with `meetings.cjs "$CANDIDATE" train` from QMSum ALL training data. Train via `fit.py "$CANDIDATE" candidate`. Predict validation via `meetings.cjs "$CANDIDATE" val candidate` and score with `score_meetings.py "$CANDIDATE" val candidate`. Compare with the release's validation predictions in `rouge-val-trained.json`. The optional `export.py "$CANDIDATE" candidate` writes only numeric trees after checking validation scores. Test once using the separate test split and compare deployed predictions with the frozen candidate output. Use `paired.py` for paired intervals clustered by meeting. Test labels never enter training.
