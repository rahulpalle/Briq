# Scout evaluation lab

This lab separates application checks, speech quality, local training and paid model comparisons. The dashboard shows coverage and misses for each. The release gate requires all 10,000 local checks, zero misses and agreement between the two workspace paths. A pass on that gate alone cannot establish general accuracy or a competitive ranking.

## Local run

Use the project Node version, installed dependencies and Chrome. The first speech replay downloads Pete Warden’s Speech Commands v0.02 test archive (CC BY 4.0) and verifies its checksum. To use a previously verified archive offline, set `SCOUT_SPEECH_DATA` to its path. Use a new private output directory per run. The default run never submits a model request to a paid endpoint.

```sh
RUN="$(mktemp -d)"
export SCOUT_WORKERS=2
npm run benchmark:scout:arena -- "$RUN" 271828
```

Omit the seed to generate a different bank. This varies inputs within a set of templates. It reuses the same pinned audio recordings for comparability. The seed is saved in `run.json`. Set `CHROME_PATH` if the browser is installed elsewhere. Monitor from another shell with the same directory and seed.

```sh
npm run benchmark:scout:monitor -- "$RUN" 271828 v1 capture
node tools/scout-lab/arena/report.cjs "$RUN" 271828 v1 capture
node tools/scout-lab/arena/compare.cjs "$OLDER/v1-capture-checks.jsonl" "$RUN/v1-capture-checks.jsonl"
```

The monitor binds only to loopback. Open the standalone `index.html` to review results after the run. A nonzero runner exit after a complete report means the release threshold failed. The comparison rejects duplicate, incomplete or mismatched inputs. It also fails on an unchanged miss. A run interrupted during the browser stage can be continued using `node tools/scout-lab/arena/workspace.cjs "$RUN/work" 271828 2`, then regenerating the report. Preserve the original code and seed for that recovery. Use a separate run for a new build.

| Local cases | Test method | Boundary |
| --- | --- | --- |
| 5,250 | Shared calculator and meeting calculation checked against generated answers | Numeric reasoning, science, JavaScript tracing, business, CSV and structured writing |
| 1,000 | Retrieval and citation checks | Authorized source fixtures and quoted passages |
| 500 | Saved memory | Approval, update, scope and removal in isolated storage |
| 750 | Meeting stage and permissions | 500 stage operations and 250 denied actions |
| 1,500 | 30 workflow templates across 50 generated workspaces | Both Chat and Call transcripts must pass with isolated browser state. No external sends |
| 1,000 | Audio worklet during playback with synthetic room noise | 200 background clips and 800 speech clips. An exact start and end pair is required for speech |

The optional word test needs a local Whisper package with the layout in `tests/scout-exam50-audio.cjs`. With `SCOUT_ASR_HOME` and `SCOUT_EXAM_DIR` set, run `node tools/scout-lab/arena/audio.cjs "$RUN/decoded.jsonl" --decode`. To establish a baseline, use `SCOUT_REVISION` with an earlier Git commit and write `audio-base.jsonl`. This grades the 700 clips with known command labels. The remaining 300 clips still count toward false activation and false “stop” checks. No microphone or live transcription service is involved.

## Matched comparisons

The public bank comes from the pinned subjects in `tests/scout-exam80.cjs`. The two rounds cover accounting, logic, physics, computer science, marketing, public relations, econometrics and statistics. Questions are sampled from the first 100 items per subject with an A–D key and at most 500 characters. The second draw excludes the first round. Preserve the public caches or use the exam runner’s download mechanism.

```sh
A=tools/scout-lab/arena
export SCOUT_EXAM_DIR="$RUN"
node "$A/pilot.cjs" prepare "$RUN/p1" 712859 4
node "$A/pilot.cjs" prepare "$RUN/p2" 739501 2 "$RUN/p1"
node "$A/transfer.cjs" "$RUN/transfer.jsonl" 681745
node "$A/pilot.cjs" bank "$RUN/p3" 681745 2
```

The transfer run uses 100 new prompts from the same six template families and excludes the seed 271828 bank. It checks the browser Chat and Call transcript paths and the shared meeting calculator. The last command selects two per category for a short workplace comparison. Use `node "$A/pilot.cjs" bank "$RUN/full-text" 271828 all` to prepare all 5,250 portable text tasks. Browser state, audio and permission fixtures require their own application environments. Those checks cannot be scored fairly by sending the prompt alone to a model.

For local Qwen, configure the pinned 9B GGUF profile and llama-server per the [local guide](SCOUT-QUEUE-AND-REASONING.md). Run `node tools/scout-local.mjs "$A/pilot.cjs" scout "$RUN/p1"`. The other comparisons are paid and separate. Use a team-scoped Vercel token or AI Gateway key only in the process environment. Keep each invocation within its own allocation and reconcile the team balance between runs.

```sh
node "$A/pilot.cjs" live "$ROUND" "$CAP" "$FLOOR"
node "$A/candidate.cjs" "$ROUND" "$FLOOR" "$COUNT"
```

Use `live` for raw models. The candidate command is for multiple-choice rounds only. It invokes the hosted Claude configuration once per question per Scout mode. COUNT limits questions, FLOOR is the balance to preserve in dollars and CAP limits estimated raw-model spend within one round. The candidate uses the floor and request count. There is no shared billing lock. Use sequential execution, allow headroom for hidden reasoning, delayed billing and other team usage, and stop if costs cannot be reconciled. Do not rely on these estimates as an account-level spending cap.

Only public or generated questions enter this comparison. Tool calls are disabled and each request asks for at most 768 output tokens. An incomplete reply, blank, timeout or invalid multiple-choice answer is a miss. The app has additional system instructions. The workplace check accepts a minimal business value from raw models while the app has its own expected display format. Compare rates within the documented conditions. The public rounds measure short answers, with transcript input for calls and meetings. They do not establish performance on long-running agents, open-ended writing, live search or spoken conversations.

## Changes and release safeguards

1. Shared calculations handle median, range, means, changes, break-even points, power, distance and additional safe code expressions. Corrections route to higher reasoning effort when prior context exists.
2. Live audio packets after pre-roll target 80 ms with a byte-limited queue. Only completed instructions can trigger an action.
3. Background workers can retry a transient read-only draft failure once. User approvals, writes, cancellations and job deadlines retain their boundaries.
4. Source comparisons search up to four authorized queries. Source names and quotations are checked against the supplied snapshot.
5. Named preferences support approved, scoped corrections, persistence and removal. Private memories remain outside shared meetings.
6. Verification includes explicit percent arithmetic and targeted checks for logic, accounting and multiple-choice questions. Meeting charts can answer median and range questions.
7. The offline training workflow varies practice volume using error counts. Candidate weights stay outside the app. A trial with any lost answers or no net gain fails qualification.

For the local 4B trials use the pinned MLX environment in the [tuning guide](../tools/scout-lab/README.md). Generate synthetic practice with `curriculum.py` using the development score file, or `retry.py` using a previous 100-row result. The latter accepts only complete groups. Use `--reproduce-round-two` only to reproduce the earlier category fallback. The default uses separate exercises per category and limits how much a weak category can dominate. Each trial starts at the original weights, with mask-prompt training, four LoRA layers, batch size two, rank eight and a 192-token sequence limit. Evaluate base and adapter separately with `transfer.py MODEL OUTPUT --seed SEED` and add `--adapter PATH` for the candidate. No evaluation answers, personal data or voice recordings are used in training.


## Recorded run on the branch based on 2c0302b

The 10,000-case release gate failed with eight audio misses. Across the 7,500 shared checks, the original revision passed 4,800 and the updated version passed all 7,500 using the same grader. Another draw at seed 913682 passed all 7,500. The browser workflow set passed 1,500 times in Chat and 1,500 times in Call with no disagreements. The additional 100 prompts passed in both browser paths and in the meeting calculator. Repeated template success measures implemented operations. It cannot answer how well the model writes original prose or solves unfamiliar tasks.

The playback capture check passed 992/1,000. Five background clips started capture and three speech clips failed, including a “stop.” Local Whisper recognized 547/700 labeled words, including 217/240 stop clips, and reported zero false stops among 760 other clips. The longer pre-roll trial scored 535/700 and a change to peak tracking alone scored 546/700. Both changes were discarded. All 2,786 final capture recordings matched the original PCM byte for byte, so their original recognition results apply. The new streaming frame size is exercised separately with continuity and end-of-turn tests. Live calls need their own evaluation.

There were 1,290 passing Node tests, 27 voice browser checks, 16 meeting browser checks and an approved memory save, correction, reload and removal check. Browser tests used isolated profiles, simulated services and controlled media. Production was unchanged.

| Configuration | First round | Independent follow-up |
| --- | --- | --- |
| Scout local Qwen3.5 9B Chat | 25/32 | Unrun |
| Scout local Qwen3.5 9B Call transcript | 25/32 | Unrun |
| Scout hosted Chat | 29/32 | 15/16 |
| Scout hosted Call transcript | 31/32 | 15/16 |
| Scout hosted Meeting transcript | 31/32 | 16/16 |
| GPT-6.3 Astra | 31/32 | 15/16 |
| Claude Opus 5.6 | 27/32 | 13/16 |
| Gemini 4 Neon | 27/32 | 11/16 |
| Grok 4.7 | 29/32 | 14/16 |

The hosted candidate used Claude Opus 5.6 behind Scout’s handlers. Specialist instructions changed before the second round. Follow-up Chat missed a formal logic question and Call missed a public relations question. Keep the rounds separate. The direct-model results include four Gemini errors or incomplete outputs in round one, five in round two, and two for Grok in each round.

On 12 additional synthetic workplace prompts, both local browser paths, the meeting calculator and Claude passed 12, Grok passed 11, Gemini passed 9 and GPT passed 8. Formatting and incomplete outputs affected the results. All four direct models completed a scored attempt on each of 60 prompts across these three samples. No full text bank was purchased. The team’s Gateway balance was $5.00 at the start, $2.70258 immediately after the trial and $2.564664 at the later balance check. The $2.435336 decrease is team-wide and may include delayed metering or other traffic. No billing settings changed.

| Offline 4B training | Steps | Learning rate | Training seed | Evaluation seed | Base → trial | Gains / losses |
| --- | --- | --- | --- | --- | --- | --- |
| Development-weighted | 76 | 0.000004 | 681 | 870251 | 48 → 48 | 1 / 1 |
| Previous misses, original fallback | 72 | 0.000008 | 1759 | 522907 with `--alternate` | 60 → 53 | 3 / 10 |
| Balanced practice and replay | 53 | 0.000002 | 9781 | 930581 with `--independent` | 48 → 48 | 0 / 0 |

The first model improved on the development screen from 26/48 to 27/48. Each later qualification used 100 unseen items. The second curriculum reused the evidence generator for three other categories. The third gave each category its own exercise and reduced the learning rate. None of the three qualified. The local 4B experiment is separate from Qwen3.5 9B and the hosted configuration. No adapter or model default was activated.
