# Scout verification and comparisons

Chat, call transcripts and shared meeting answers use the same request checks. A meeting uses only the shared evidence. Model selection in Auto stays inside the enabled provider family and excludes busy choices. A manual model choice remains fixed. The scores used for routing are heuristics based on declared reasoning support and model families. Auto requests extra reasoning for research, selected factual questions, code, workspace work and visual inputs. It cannot add new knowledge to a local model.

## What the checks establish

- Scout checks supported decimal expressions, percentages, sums and means against the original request. It also checks explicit numeric equalities in a reply. Some answer-only requests with fully specified constraints can be calculated directly. The checks do not certify arbitrary explanations.
- A named quotation is matched to supplied evidence. Opened web pages are restricted to the existing guarded reader. Repeated URLs on the same host do not count as independent readings. The conflict detector compares explicit dates, metrics, units and values in the form `2026-04-01 Revenue: $150`. ISO and English dates, digit grouping and thousand, million and billion multipliers are supported. A matching draft line can trigger a revision if two distinct origins agree and the answer contradicts them. Forecasts and selected hypothetical requests are excluded. Differing figures in the sources are reported separately. A citation count alone says nothing about the truth of a claim. A web result can contain dates without establishing its publication date.
- File creation reads the stored record back before reporting success. Independent binary reads use at most two concurrent operations, recheck the read scope and retain source order. Writes, consent requirements and reviewed workflows keep their existing sequencing.
- With a JavaScript request, supply examples on separate lines such as `add(2, 4) => 6`. Only literal JSON arguments and expected results for one synchronous entry point qualify. The isolated QuickJS worker accepts up to six plain script blocks in order or a small set of modules. For modules use a filename on every fence, for example `js main.js` and `js costs.js`. Write each named import on its own line, such as `import { price as cost } from "./costs.js"`. Use named declarations such as `export function price`. Missing files, cycles, package imports and dynamic imports are unsupported. Each of up to twelve examples gets a fresh VM, an 8 MiB guest memory limit and a shared one-second execution deadline. The guest has no access to external modules, network, shell or storage. The worker has its own startup timeout. Passing examples only verifies those inputs.
- A supported failed check can trigger one tool-free revision. An action, workflow or provider error is never replayed by the verifier. Some errors require the user to clarify the request. A confirmed correction can select a fixed follow-up hint for the same account or room, model and task class. The bounded in-memory hints expire after an hour. They contain no prompts or replies and do not change the underlying weights.
- A private correction such as `Remember a correction for Acme billing: We invoice quarterly` requires confirmation. Include `project` before `correction` for a project-specific note. Recall requires enabled memory, the right scope and every subject word in the question. Use `Show my memories` to manage notes. For a matching subject, project-specific notes override account-wide defaults and agent-specific notes take precedence within a project. Shared meeting questions exclude private notes.
- When Scout replies with a bare completion claim for an unfinished plan, the workflow can ask for one continuation before any write, receipt or external attempt. Otherwise Scout can identify unverified steps. This check covers a limited set of completion phrases.
- In a meeting, ask `Compare changes on my screen` or `Compare changes in my camera`. The capture requires approval. Scout takes two snapshots about two seconds apart, stops its display capture and opens a private draft. Review the attachments before sending them. Image analysis requires an enabled vision model. Run `npm run test:scout:frames` to exercise capture and privacy with a simulated screen and separate host and guest browsers.
- Connected chat and calls accept live check events. Local inference sends recorded outcomes with the completed answer. Public meeting activity contains only progress labels and public search details. The existing workflow card remains responsible for complex work.

## Reproduce a diagnostic

Use a new private directory outside the checkout. The scripts under `tools/scout-lab/frontier` produce synthetic prompts. All three local modes use the installed profile configured for `tools/scout-local.mjs`. Call mode starts with a transcript. A meeting runs the shared question handler. Neither measures the microphone, speech recognition, playback or network quality.

```sh
lab=tools/scout-lab/frontier
node "$lab/matched.cjs" prepare "$new_set" "$prior/prompts.json"
node tools/scout-local.mjs "$lab/run.cjs" "$new_set/prompts.json" "$new_set/attempts.jsonl"
node "$lab/depth.cjs" "$hard_set" "$new_set/prompts.json"
node tools/scout-local.mjs "$lab/run.cjs" "$hard_set/prompts.json" "$hard_set/attempts.jsonl"
```

The optional paid comparison uses the configured Gateway. It checks the model catalog and live balance before each direct request, regenerates the bank from its seeds and sends only synthetic inputs. It sets a 384-token completion limit and records the finish status, charge, grade and answer digest. Never commit the private run directory. A resumed run takes an additional limit, so subtract spending already incurred and reconcile the live balance first.

```sh
node "$lab/matched.cjs" compare "$new_set" "$approved_dollars" "$reserve_dollars"
node "$lab/score-matched.cjs" "$new_set"
```

The report includes only matched IDs, lists incomplete attempts separately and also scores the subset completed by everyone. A new seed changes the examples, while templates may repeat. Keep first attempts, correction replays and new examples separate. Use external evaluation environments and much larger independently selected samples before claiming a ranking on a standardized suite.

## Compare installed local models on a public question set

Use a frozen AA-Omniscience Public manifest from `tools/scout-lab/standard/sample_public.py` and the pinned source files. Keep the public keys outside the run directory. Each inference process reads only the selected manifest. The 27B profile requires a separate log and a single channel per invocation. Use the same mode for both runs. Replace `chat` with `call` or `meeting` to test those paths individually.

```sh
lab=tools/scout-lab/standard
SCOUT_GGUF="$weights9" node tools/scout-local.mjs "$lab/public_modes.cjs" "$run" holdout holdout chat
SCOUT_GGUF="$weights27" node tools/scout-local.mjs "$lab/public_modes.cjs" "$run" holdout holdout-27b chat
python3 -B "$lab/compare_profiles.py" "$public_data" "$run" holdout chat
```

The scorer checks each prompt against the pinned dataset and directions, requires one attempt per question per profile, and counts failures in the denominator. It reports normalized exact matches, gains and losses. Correct variants may miss the key. Use the official judge for an official score. Evaluate any proposed switch on independent tasks and on all target modes first.
