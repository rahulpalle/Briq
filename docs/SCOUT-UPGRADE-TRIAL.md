# Scout Chat and Call evaluation

The [original local assessment](scout-choice-audit.html) is complete. Both modes missed the accuracy target on all three question sets. The hosted model configuration is unchanged. There is no matched Grok Bot result.

## Results from December 30, 2026

| Measurement | Chat | Call | Scope |
| --- | ---: | ---: | --- |
| New workplace tasks | 100/100 | 100/100 | Seed 2982778727, 25 each of assignments, HTTP error counts, gross profit and list edits. Both paths checked workspace persistence after reload. |
| Earlier 300-question repeat | 252/300 | 252/300 | Original assessment checkout |
| Earlier 300-question cross-check | 250/300 | 250/300 | Original assessment checkout |
| Broad multiple choice, original 9B run | 1,375/1,700 (80.88%) | 1,374/1,700 (80.82%) | Same 1,700 MMLU items in both modes, exact match. |

Call in this table starts at the final transcript. The workplace tasks exercise local routing and tools. The broad assessment used the original 9B checkout. Chat and Call each gained 15 answers relative to the previous 1,379/1,700 result, but lost 19 and 20 previously correct answers, respectively. The modes returned different normalized answers on two items.

| Miss type | Chat | Call |
| --- | ---: | ---: |
| Wrong choice | 291 | 292 |
| Other format | 19 | 19 |
| Blank | 3 | 2 |
| Other failed turn | 12 | 13 |
| Total | 325 | 326 |

In each mode, 17 of the 19 format misses began with the correct letter. They still failed the exact grader. See the [aggregate data](scout-choice-audit.json) for all 4,600 turns. Individual question text and answer keys stay outside the repository.

Several late HTTP 503 responses arrived roughly 76 seconds after submission under heavy system load. Those logs alone do not identify which model pass failed. The repair branch skips optional tie-breaking near the deadline and retains a complete, validated selection if the optional check times out. A cancellation still discards it. This change has a regression test and does not rescore past attempts.

All 1,170 JavaScript regression checks and six Python training tests passed. The suite includes the new paired comparison validator, timeout and cancellation behavior, live audio framing, invalid field edits and source checks. Isolated browser checks covered voice corrections, stopping and resuming, queued requests, stale approvals, readback in the Note editor and background work after closing a tab. Account and provider responses were simulated.

After integrating the production Mail, multiview and meeting changes, the combined release passed 1,223 Node checks and all 100 organization checks. Earlier runs timed out loading the workspace during two browser checks. The final run kept the original timeout limits. Separate browser checks exercised six report views and their subject filters. A queue test previously used “Discard this” as an ordinary sample prompt. Added Chat and Call checks distinguish a quoted phrase from a standalone cancellation. All 324 control checks passed again after the merge.

### Paired model comparison

The [matched run](scout-upgrade-comparison.json) completed 468 turns on the repair branch at 09504e8. Each model answered the same 117 questions in Chat and again through the final Call transcript handler. The two modes had identical scores and identical gains and losses. The table shows the results for one mode. The figures apply to the local models and these specific questions.

| Questions | 9B | 27B | Newly correct | Previously correct answers lost |
| --- | ---: | ---: | ---: | ---: |
| Archived replay | 14/17 | 14/17 | 1 | 1 |
| Business operations | 11/20 | 18/20 | 8 | 1 |
| Code reading | 11/20 | 14/20 | 7 | 4 |
| Editing | 20/20 | 20/20 | 0 | 0 |
| Cash flows | 20/20 | 20/20 | 0 | 0 |
| Evidence | 20/20 | 20/20 | 0 | 0 |
| All new questions | 82/100 | 92/100 | 15 | 5 |
| Overall | 96/117 | 106/117 | 16 | 6 |

The comparison validated the manifest and matching requests. All turns produced a reply. The 27B candidate missed 11 questions per mode and regressed on six previously correct answers. It failed the no-regression check and remains disabled by default. The 100 new questions use five generated formats. They do not establish performance on open-ended work, real microphone audio or a live Grok Bot comparison.

### What changed

1. The local launcher recognizes two exact model files by SHA-256. The candidate is [Qwen3.6-27B Q3_K_M](https://huggingface.co/unsloth/Qwen3.6-27B-GGUF/tree/82d411acf4a06cfb8d9b073a5211bf410bfc29bf). Its single inference slot and 8,192-token context limit memory use. The existing 9B adapter is rejected on this model. More parameters do not guarantee better accuracy, especially at lower precision.
2. Approved Briq controls validate field constraints and read back state after dispatch. A confirmed visible change does not establish durable storage. External computer control remains outside the scope of this test.
3. A hosted read-only scheduled job can recover once after an expired worker lease and a five-minute delay. The assignment must still match and be within its six-hour window. Actions, external app access, events and pending delivery attempts are excluded. A fixture exercised restart, editing, repeated expiry and duplicate dispatch. This test used a simulated worker and storage.
4. A frozen 9B training experiment projected its mistake update away from previously correct examples. It gained one answer on 308 training cases, with zero gains or losses on two validation sets (71/87 and 65/83). It did not qualify. The 4-bit training experiment is separate from the 6-bit runtime. The training manifest excludes 11,700 evaluation inputs. No chats or live microphone recordings entered training.
5. Local answers and reviewed background drafts check simple decimal equations and syntax in supported JavaScript and JSON blocks without executing code. A reviewed draft can also check explicitly named sources and short quotations against a supplied snapshot. The checks do not establish that a claim follows from a quotation. A detected issue gets one bounded repair and a repeated failure is withheld.
6. Short audio clips can start transcribing after 480 ms of silence. The original 960 ms end boundary remains. A separate, opt-in local [Realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription/) path sends voiced frames through the local server. Only the matching final transcript can enter the same Scout turn handler. The app keeps existing speech playback and action approvals. Opting in requires SCOUT_LOCAL_VOICE=realtime, a server-side OPENAI_API_KEY and in-call confirmation. This sends detected audio and spoken replies to OpenAI and may incur charges. No live provider calls were used here. The browser test first timed out loading the app. Later an isolated steady test tone failed to trigger capture. With time for the track to connect and an amplitude-varying test signal, the browser streamed eight frames, committed once, ignored partial text and passed the final transcript to the shared assistant. The real microphone, provider accuracy and end-to-end latency are unmeasured.
7. Local general answers use focused instructions for relevant tasks. Reviewed team jobs can assign finance and business roles alongside research, development, analysis, writing, design and operations. The existing jobs limit of three roles and two concurrent calls remains.

The offline speech experiment used 1,855 training captures and disjoint speakers. A rejection threshold learned from training examples reduced false stops from 25 to 4, with 198/242 genuine stops detected versus 223/242 before. On the 458 clips shared with the offline recognizer, it got 365 right versus 377, gaining 48 and losing 60. Rejections count as misses. The classifier stays disabled. It cannot stop a live call or approve a task.

### Follow-up on the local application

The [count and code replay](SCOUT-COUNT-TRANSFER.md) reached 114/117 per mode with the existing 9B model and new calculator support. It changed how 40 questions were handled. The original model comparison remains unchanged.

## Reproducing the comparison

The work directory is /private/tmp/scout-upgrade-1b46c00 on this Mac. Full outputs and model weights are outside Git. The saved matched manifest uses seed 1891158101. It contains 17 randomly selected replay questions, one per subject, and 100 generated multiple-choice cases across business operations, code reading, editing, cash flows and evidence. These generated cases test known structures and are separate from the workplace tests and the full public evaluation. The older trial manifest was superseded during generator validation before inference.

Wait for the old inference worker to finish and for normal system load before starting either new process. Never run the models together. Check for an existing trial directory before running. The runner rejects overwrites, missing pairs and mismatched questions. It rejects promotion after regressions, unmatched model requests, errors or disagreement between modes. Passing this screen only qualifies a model for a full evaluation.

```sh
export WORK=/private/tmp/scout-progress-30cc1db
export SCOUT_AUDIT_BASE=/private/tmp/scout-audit100-0f67ef5/run
export SCOUT_PEER_BASE=/private/tmp/scout-exam80
export SCOUT_EXTRA_DATA=/private/tmp/scout-exam50/data
export SCOUT_EXAM_DIR="$WORK/final"
export SCOUT_PREVIOUS_MATCH=/private/tmp/scout-rematch-8ace8e9/candidate
export SCOUT_PREVIOUS_BALANCED="$WORK/exam"
export SCOUT_CHOICE_TRIALS="$WORK/trials.json"
export CHROME_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
export LLAMA_SERVER=/private/tmp/bq-reasoning/llama-b13810/llama-server
export LAB=/private/tmp/scout-upgrade-1b46c00
node tools/scout-lab/choice-progress.cjs
wc -l "$SCOUT_EXAM_DIR/rematch.jsonl"
# After 3,400 records and worker exit, check the original assessment.
node tools/scout-lab/choice-audit.cjs gate
# A nonzero accuracy gate records a miss. Keep the original results.
# Use the existing matched manifest. For a new folder use model-trial.cjs prepare.
SCOUT_GGUF=/private/tmp/scout-rematch-8ace8e9/qwen35-q6.gguf node tools/scout-local.mjs tools/scout-lab/model-trial.cjs run "$LAB/matched"
SCOUT_GGUF="$LAB/Qwen3.6-27B-Q3_K_M.gguf" node tools/scout-local.mjs tools/scout-lab/model-trial.cjs run "$LAB/matched"
node tools/scout-lab/model-trial.cjs compare "$LAB/matched"
```

Use the setup from [the previous evaluation](SCOUT-WORKPLACE-CYCLE.md) for the independent training scripts. Run adaptive_choice.py with --project in a new destination. The streaming tests use node --test tests/scout-live.mjs and node tests/scout-voice-chat.cjs --realtime with a simulated transcription provider.
