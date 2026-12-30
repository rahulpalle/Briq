# Scout local assessment

This is the earlier baseline. See the [queue and reasoning audit](SCOUT-QUEUE-AND-REASONING.md) for updated scores with and without the optional local model.

December 30, 2026 UTC · Branch `codex/scout-autonomy-benchmarks` · App revision `d6a51b3`

**Scout still needs a connected model for general reasoning.** The built-in assistant reliably handled the tested workspace actions. It missed almost half the sampled public questions. No public release, paid inference, live account writes or external deliveries were made. The [results file](scout-assessment-results.json) includes the test counts, missed question indices and per-label speech results.

## Public questions

The [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard) sample uses five of the 23 tasks. The [GSM8K](https://github.com/openai/grade-school-math) sample uses the test split. The harness was saved at `b20c055` before application changes. It gives Scout the input alone, compares the entire final answer after folding case and whitespace and keeps the answer key outside the page. For GSM8K the target is the final numeric answer without thousands separators. A refusal, explanation with the right number or no answer all score zero. This is a strict custom score on public data. It is sensitive to response format.

Each column is the score **per mode**. Chat and final voice transcripts matched on the individual question outcomes. Each paired input counts once per mode. The 50 cases in each column are a contiguous sample, without randomization. Questions 0–49 informed the changes. Questions 50–99 were reserved for the separate check. These results are unsuitable for an official leaderboard, overall intelligence estimate or vendor rank.

| Task | Original, 0–49 | First pass, 0–49 | Revised, 0–49 | Held out, 50–99 |
| --- | ---: | ---: | ---: | ---: |
| BBH Boolean expressions | 0 | 50 | 50 | 50 |
| BBH multistep arithmetic | 0 | 50 | 50 | 50 |
| BBH word sorting | 0 | 50 | 50 | 50 |
| BBH date understanding | 0 | 0 | 3 | 3 |
| BBH object counting | 0 | 0 | 0 | 0 |
| GSM8K word problems | 0 | 0 | 0 | 0 |
| **Total per mode** | **0/300** | **150/300** | **153/300** | **153/300** |

The improvements come from deterministic tools for arithmetic, logic, sorting and explicit calendar offsets. They do not teach Scout general reasoning. Relative dates with implicit anchors, category knowledge and word problems remain the largest gaps. The local mode had no language-model keys. The primary results use fresh threads, isolated browser profiles, external requests blocked and reading context off. The harness can also test a separately configured model with explicit opt-in.

## Recorded speech

The [Speech Commands](https://www.tensorflow.org/datasets/catalog/speech_commands) v0.02 test archive by Pete Warden is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The local harness passes 16 kHz mono PCM through the shipping worklet in 128-sample blocks, then adds silence for end detection. It splits voices by hashed speaker ID and background clips by hashed pathname. A spoken clip passes with exactly one start and one end. Background passes when it triggers no event. Unknown words count as speech. Playback mode sets the actual playback flag with no speaker audio mixed in. These are custom **detection** rates. There is no word transcription, command classification or microphone latency score here.

I used 1,896 spoken and 208 background clips to tune the detector. The comparison below uses separate clips and speakers. Both detector revisions received the same samples.

| Held-out check | Original | Revised |
| --- | ---: | ---: |
| Speech caught when listening | 2,519/2,586 | 2,570/2,586 |
| Speech caught during simulated playback | 2,095/2,586 | 2,521/2,586 |
| “Stop” captured during playback | 184/242 | 225/242 |
| “No” captured during playback | 211/236 | 232/236 |
| Background correctly ignored while listening | 87/200 | 165/200 |
| Background correctly ignored during playback | 119/200 | 167/200 |

The capture gate now checks for repeating vocal frequencies before interrupting a reply. **35 of 200** held-out background clips still started a turn while listening. **17 of 242** held-out “stop” clips were missed during simulated playback. Keep explicit approval checks. Real echo, accents, quiet speech, a hot microphone and noisy full-duplex calls need an end-to-end speech evaluation.

## Workspace, long scripts and media

- The workflow rerun passed 60 challenge, 30 transfer and 32 mixed workflows in each mode, including validation after reopening. The [earlier 1,250-case run](SCOUT-QUALITY.md) includes repeated templates and is separate. The two control suites passed 38/38 and 51/51. Eight boundary tests, four new utility tests, 1,026 existing unit checks and the chat, split-pane, voice and simulated connector suites passed during this cycle. A split-pane undo test timed out while other benchmarks ran and passed in isolation.
- Each mode delivered the exact request at 4,001, 12,001, 24,000, 48,000 and 64,000 UTF-16 code units to a simulated provider. A typed follow-up preserved the preceding 64,000-unit script from either mode. A 64,001-unit request was rejected before inference. The 512,000-byte total request limit, provider context size and individual tool limits still apply. Reading a file as an attachment and running a background job have separate limits.
- Built-in Scout found the last matching line in a 2,001-line script without executing embedded commands. It also supports basic text counts. Long, open-ended analysis needs a configured model. Input integrity alone gives no guarantee about comprehension.
- Each mode produced a 1280 × 720 PNG and a two-second silent WebM title animation locally. Both reopened, downloaded and decoded. Video checks compared two presented frames. The same tests passed with a simulated model describing a custom scene. Invalid scenes and cancellation returned no successful export. The renderer accepts a bounded set of drawing primitives. It runs no generated code. Local presets cover title graphics and mountain scenes. The browser can export clips of 1–15 seconds when its capture and codec support permit.
- Graphics appear as downloadable chat attachments using the existing device cache, which retains originals for up to 30 days and shares a 256 MB cap. Download important exports. Live prompt fidelity, photorealism, audio tracks, cross-device media storage and arbitrary video production are unverified or unsupported.

## Comparisons still needed

[Grok Bot](https://docs.grok.com/grok-bot/how-grok-bot-works) documents a persistent cloud computer, [Meta Muse](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/) describes proactive work on a dedicated VM, and [Devin](https://docs.devin.ai/work-with-devin/devin-session-tools) documents terminal and development tools. These are capability references. No competing product was run on these inputs. The local tests establish neither equivalent execution environments nor relative rankings.

Priority next tests are real model tool decisions against [τ-bench](https://github.com/sierra-research/tau2-bench), speech understanding against [VoiceBench](https://github.com/MatthewCYM/VoiceBench), image prompt alignment against [GenEval](https://github.com/djghosh13/geneval) and video generation quality against [VBench](https://github.com/Vchitect/VBench). None was scored. Real provider access and the appropriate runners are needed for that evidence.

## Reproduce locally

Use the project's installed dependencies and Chrome. Set `CHROME_PATH` when Chrome is installed outside the default channel. The public and speech scripts download checksum-verified data to the OS temp directory on first use. Set `SCOUT_BENCH_DATA` to an existing question cache directory and `SCOUT_SPEECH_DATA` to the speech archive to avoid downloads. Browser time varies with parallel load. The saved timing fields measure local test turns only.

```sh
npm run test:scout:assessment
npm run benchmark:scout:public
npm run benchmark:scout:public -- --holdout
npm run benchmark:scout:speech
npm run benchmark:scout:speech -- --holdout
npm run benchmark:scout:speech -- --baseline --holdout
npm run benchmark:scout:exam
node tests/scout-control-benchmark.cjs
npm run test:scout
npm run test:scout:agent
npm run test:scout:voice
npm run test:scout:parity
```

The optional speech baseline uses local Git revision `9e32582`. The public question baseline used the same application code plus the frozen harness at `b20c055`. The captured public data and speech recordings are excluded from the repository.
