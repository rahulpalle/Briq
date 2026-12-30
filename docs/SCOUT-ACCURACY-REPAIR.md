# Scout accuracy review

The broad assessment fails. The earlier local 9B evaluation and the new repairs are separate. No benchmark score below uses a replacement answer from a follow-up test.

## Comparison with the last complete assessment

The [earlier full run](SCOUT-REMATCH.md) scored 1,379/1,700 in both modes (81.12%). Each ranked tenth alongside ten archived models under different inference settings. This does not establish a current provider ranking. Public relations, professional accounting, econometrics and formal logic all remain weak on the new sample.

## Original 9B run at the halfway point

| Assessment | Chat | Call transcript |
| --- | ---: | ---: |
| Original 100 subjects | 252/300 | 252/300 |
| Separate 100 subjects | 250/300 | 250/300 |
| First 50 questions in each of 17 matched subjects | 680/850 | 680/850 |

The 850-question snapshot covers indices 0 through 849. The first half of the matched test already has 170 misses per mode. Even with every remaining question correct the best possible score is 1,530/1,700. Chat recorded 152 wrong choices, 11 other reply formats, three blank replies and four other errors. Call recorded 153 wrong choices, 11 other formats, two blanks and four other errors. Nine of the 11 longer replies in each mode started with the reference choice. The two modes returned different answers once. The partial test cannot establish a final rank.

## Why the same errors recur

Both browser paths use the same local reasoning system after transcription. Identical requests can produce identical wrong answers. In the original 300 questions, the two modes agreed on every normalized reply. Each gave 45 wrong choices and three answers in a different format. Two of the longer replies began with the reference choice. The separate 300 had 47 wrong choices and three longer replies per mode, two with matching prefixes. Fixing the format alone cannot close the gap.

The original 67/100 measures subjects with three out of three correct. There were 48 missed answers across 33 subjects. The separate set had 61 perfect subjects and 50 misses across 39 subjects. The two adapter candidates in the earlier training trials failed to improve on both independent transfer checks, so the browser evaluation used the original weights. No online learning or update to the base model was enabled.

## What changed

- A successful but malformed or empty local response can trigger one additional read-only fetch within the first five seconds. Cancellations, explicit errors and workspace actions are excluded. A second invalid payload becomes a visible failure. The old logs do not establish the cause of the missing message at question index 579.
- Brief, standalone single-choice explanation requests get one additional generation if the first is empty, cut off or only a letter. Both generations share the same server deadline. The application retains the explanation when the user requests one.
- The shared math tools check one-sided derivative bounds and multiplicities of prime factors on bounded positive integers. Unsupported or ambiguous inputs defer to the model. A direct comparison on the 10,000-question source set found two newly solved cases and no other changed tool responses. Those changes do not establish an overall model score.
- Strict browser assessments now pair answers to the originating prompt and thread. Missing and incomplete replies fail. The final pass condition requires all questions in both modes, including all 1,700 shared questions. The original lower thresholds remain available for historical comparison.
- An explanation starting with the expected letter is listed separately. It is insufficient evidence of a correct explanation and never replaces the full exact score.

## Verification

On the repair branch, 80 focused automated tests passed. The seeded browser suite passed all 100 cases independently in Chat and Call transcripts, including 40 requests for explanations. This is a narrow test of two math abilities. It does not measure general reasoning.

The browser workflow checks passed 96/96 complex and 32/32 mixed scenarios in each mode. All expected changes persisted after reopening. The text and mixed transcript checks ran on the earlier checkout. The original complex transcript check stalled after 48 cases. Its full replacement ran on the repair branch with a seven-minute timeout. The tests used isolated workspaces and simulated data. Some scenarios require withholding a change, such as waiting for a customer to confirm. Those checks verify that no unintended write occurred. They do not establish that a background agent monitors the actual customer account or performs work while the computer sleeps.

The saved offline speech test recognized 377 of 458 noisy one-word commands. That included 218 of 242 stop commands. Neither browser route tests live microphones or audio playback.

## Reproduce locally

Run from the repair checkout with project dependencies and Chrome installed. Use a disposable workspace. The following tests require no connected model or real account.

```sh
node --test --test-concurrency=1 tests/scout-choice-training.mjs tests/scout-reasoning-regressions.mjs tests/scout-local-reply-recovery.mjs tests/scout-utilities.cjs tests/scout-rematch.test.cjs tests/scout-voice.mjs
SCOUT_TRANSFER_SEED=2114635347 node tests/scout-exact-transfer.cjs
node tests/scout-workflows.cjs --complex
node tests/scout-workflows.cjs --complex --voice
node tests/scout-workflows.cjs --mixed
node tests/scout-workflows.cjs --mixed --voice
```

For the private local evaluation, set SCOUT_AUDIT_BASE, SCOUT_PEER_BASE, SCOUT_EXTRA_DATA and SCOUT_EXAM_DIR to the original source, peer, extra data and attempt folders. Run `node tools/scout-lab/choice-progress.cjs` for a read-only snapshot. This accepts an incomplete 1,700-question set and reports the maximum possible final score given the misses so far. It rejects mismatched questions, duplicate attempts and incomplete log lines. Run the full `choice-audit.cjs gate` only after all three suites finish, with SCOUT_PREVIOUS_MATCH and SCOUT_PREVIOUS_BALANCED pointing to the earlier runs. A snapshot cannot qualify a model.

## Missed subjects across the two short exams

The two modes had identical scores on each subject. Each column is out of three. Subjects with perfect scores on both exams are omitted.

| Subject | Original | Separate |
| --- | ---: | ---: |
| BIG-bench · disambiguation qa | 0 | 0 |
| BIG-bench · play dialog same or different | 0 | 1 |
| BIG-bench · presuppositions as nli | 0 | 1 |
| BIG-bench · winowhy | 1 | 1 |
| MMLU · college mathematics | 0 | 2 |
| BIG-bench · causal judgment | 2 | 1 |
| BIG-bench · discourse marker prediction | 2 | 1 |
| BIG-bench · kanji ascii / kanji ascii meaning | 1 | 2 |
| BIG-bench · question selection | 2 | 1 |
| BIG-bench · salient translation error detection | 2 | 1 |
| BIG-bench · wino x german | 1 | 2 |
| MMLU · global facts | 2 | 1 |
| BIG-bench · anachronisms | 1 | 3 |
| BIG-bench · color / rgb | 2 | 2 |
| BIG-bench · fantasy reasoning | 2 | 2 |
| BIG-bench · international phonetic alphabet nli | 3 | 1 |
| BIG-bench · multiemo / reviews sentence de | 2 | 2 |
| BIG-bench · snarks | 1 | 3 |
| BIG-bench · sports understanding | 2 | 2 |
| BIG-bench · strategyqa | 2 | 2 |
| BIG-bench · swahili english proverbs | 2 | 2 |
| BIG-bench · timedial | 2 | 2 |
| MMLU · abstract algebra | 2 | 2 |
| MMLU · high school chemistry | 2 | 2 |
| MMLU · jurisprudence | 1 | 3 |
| MMLU · prehistory | 1 | 3 |
| MMLU · security studies | 2 | 2 |
| BIG-bench · goal step wikihow / step ordering | 2 | 3 |
| BIG-bench · hindu knowledge | 3 | 2 |
| BIG-bench · metaphor understanding / met2lit | 3 | 2 |
| BIG-bench · misconceptions | 3 | 2 |
| BIG-bench · movie recommendation | 3 | 2 |
| BIG-bench · parsinlu qa | 3 | 2 |
| BIG-bench · rhyming / rhyme multiple choice | 2 | 3 |
| BIG-bench · ruin names | 3 | 2 |
| BIG-bench · social iqa | 2 | 3 |
| BIG-bench · social support | 3 | 2 |
| BIG-bench · understanding fables | 3 | 2 |
| MMLU · college medicine | 3 | 2 |
| MMLU · conceptual physics | 2 | 3 |
| MMLU · electrical engineering | 3 | 2 |
| MMLU · high school mathematics | 2 | 3 |
| MMLU · high school us history | 3 | 2 |
| MMLU · medical genetics | 3 | 2 |
| MMLU · moral disputes | 3 | 2 |
| MMLU · moral scenarios | 2 | 3 |
| MMLU · philosophy | 3 | 2 |
| MMLU · professional law | 3 | 2 |
| MMLU · professional psychology | 3 | 2 |
| MMLU · world religions | 2 | 3 |

## Matched subject breakdown at 850 questions

The figures below cover 50 questions per subject.

| Subject | Chat | Call transcript |
| --- | ---: | ---: |
| Public relations | 27 | 27 |
| Professional accounting | 30 | 30 |
| Econometrics | 33 | 33 |
| Formal logic | 34 | 34 |
| High school physics | 36 | 36 |
| High school statistics | 37 | 37 |
| Professional medicine | 40 | 40 |
| High school world history | 43 | 43 |
| High school macroeconomics | 43 | 43 |
| Sociology | 43 | 43 |
| Clinical knowledge | 43 | 43 |
| High school computer science | 44 | 44 |
| Business ethics | 44 | 44 |
| High school microeconomics | 44 | 44 |
| Management | 45 | 45 |
| High school psychology | 46 | 46 |
| Marketing | 48 | 48 |
