# Scout chat and calling audit

## Release status

On December 29, 2026, the 27 public Scout and Bots scripts, the voice stylesheet and the workspace shell served by [briq.sh](https://www.briq.sh/) matched the corresponding bytes in [GitHub main at 8e88333](https://github.com/rahulpalle/synchronous-office-suite/commit/8e88333f386b6e613bf364fb70ba73276564902e). The signed-in live chat displayed the composer, split-view control and Call Scout. Fifteen of the 29 public assets differ on the local branch. No release was published during this audit.

The public comparison covers browser files only. The available Vercel project could not be tied to this domain and repository, so the exact deployed server revision, credentials and worker configuration remain unverified.

## Where the behavior differs

| Area | Live evidence | Local branch |
| --- | --- | --- |
| Split view | The current release includes the opposite-pane fix for text. The call launcher checks the focused frame and drawer. | The launcher finds the visible conversation even when the app has focus. The same pane supplies context, editor access and eligible controls. Two chats stay separate. |
| Long pages | Several app views provide an excerpt capped at 14,000 characters. | A compatible connected model can search the rendered snapshot or request later passages. Off and narrower scopes do not gain the page tool. |
| Web | Standard chat can request search. The client enables direct page reading for custom agents. | Chat and calls can read supplied or cited public pages with the existing URL restrictions. Calls display source links. |
| Results | Voice offers a route back to chat for several result types. | Calls also display saved agent, delivery and calendar previews. Opening a workspace result in split view preserves the conversation. |
| Longer work | The public client already has interruption, queue and approval controls. | The branch adds interruption handling, follow-up scheduling and recovery from the [autonomy work](SCOUT-AUTONOMY-BENCHMARK.md). A failed registration cannot be reported as a running monitor. |

## Local evidence

| Check | Observed result |
| --- | --- |
| Page and conversation | Compared Tasks, Calendar, Mail, Messages, Meetings, Home and Space Recent through the text composer and Call Scout. Checked page names, available tools and previous typed turn. |
| Reading scope | Found a synthetic row beyond 18,000 characters from both entry points. Hidden, editable and private markers stayed out of the model request. With access off the page and its reading tool were absent. |
| Web | Both entry points returned clickable citations for a search and a direct page. An unrelated model-supplied URL caused no fetch. The local reader separately retrieved the real public Example Domain over HTTPS. |
| Connected services | Both routes passed the same simulated mail, calendar, storage, notes, quota and restricted access scenarios. Included 68 unread emails across Gmail and Outlook, 166-message pagination, partial outages and cancellation. |
| Complex workflows | 36 of 36 quick complex scenarios passed and persisted in each mode. A separate 13-step board package reopened successfully in both modes with a workbook, deck, summary, assignment and unsent invitation. |
| Controls and reliability | 51 of 51 control probes and 1,063 automated checks passed. The voice harness exercised interruption, queue order, revised approval, long speech and hanging up. |
| Editor and reload | Split chat stayed visible when opening a spreadsheet. Calendar refresh and event approval passed in both light and dark themes. |

The browser tests run the application against controlled models and provider responses. Voice comparisons use the call interface or completed transcripts. Audio tests use a simulated input track. The results measure the cases listed here. They do not establish general model accuracy, microphone quality in real rooms, uptime or unrestricted autonomy.

## Remaining production checks

- Use a dedicated test account to confirm the same conversation across a live microphone interruption, a page switch and a follow-up. Verify transcription and playback latency separately.
- Verify real connected accounts, provider permissions, citation quality and current data. Test incomplete access and expired connections. Confirm a reviewed action happens exactly once.
- With the browser closed, verify a scheduled run starts, produces a durable receipt and recovers from failure without repeating an external action.
- Check additional app-specific controls, authenticated sites, large documents and virtualized records independently. A rendered page only contains the rows loaded by Briq. Scout cannot assume it has seen an entire account from that excerpt.

## Reproduction

Run from the repository root with dependencies, the Office runtime and Chrome available. Set the CHROME_PATH environment variable if needed.

    git fetch origin main
    npm run check:scout:live
    npm run test:scout:parity
    npm run test:scout:voice
    node tests/scout-first-turn.cjs
    node tests/scout-calendar-refresh.cjs
    node tests/scout-control-benchmark.cjs
    node tests/scout-workflows.cjs --complex --quick
    node tests/scout-workflows.cjs --complex --quick --voice
    node tests/scout-boardroom.cjs
    node tests/scout-boardroom.cjs --voice

The live check only downloads public assets. Exit code 1 reports differences and 2 reports an incomplete comparison. The other commands use isolated local data. The historical full benchmark and its limitations are recorded separately in the [workflow scorecard](SCOUT-AUTONOMY-BENCHMARK.md).
