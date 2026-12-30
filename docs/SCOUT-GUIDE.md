# Scout in Briq

Scout can edit a file you have open, build a project from a brief, and prepare follow-up work across Briq. The tools it can use depend on your model, reading scope, edit permissions, and connected accounts. This guide covers the local build.

## Start with a real task

1. Open **Chat** for a new conversation, or open the **Scout** panel beside the file you want to edit.
2. Scout uses the current Briq page and accessible workspace files together by default. For this example, use a practice workspace. You can limit access under **Settings → Chat → Workspace context**.
3. Turn on **Allow workspace actions** in **Settings → Chat**. Scout creates new Briq items straight away. The shield beside the prompt controls changes to existing work. With **Ask for approval** (the default), check the summary under **Awaiting approval** and choose **Cancel** or **Approve**. When a chevron appears, expand the summary to inspect the full proposal. With **Approve for me**, Scout applies routine edits automatically. Chat and the sidebar remember your choice in this workspace until you change it. Sensitive actions such as sending, sharing, saving memories or canceling calendar events still need confirmation.
4. Try these prompts one at a time. Use a fresh project name if this one already exists.

- `Create project "Product launch" with tasks Review budget, Prepare slides and Confirm venue`
- `Add task "Send invitations" to "Product launch"`
- `Create note "Meeting brief": "Review the launch plan."`
- `Create a spreadsheet named "Forecast"`
- `Schedule meeting "Launch review" tomorrow at 9 am to 10 am`
- `Take meeting notes for "Launch review": "Avery will confirm the venue."`
- `Draft an email to team@example.test about "Launch follow-up": "Please review the plan."`

Open the **bell**. Choose the folder to see its task board, the checkbox to open one task, or the envelope to inspect the unsent draft. The meeting entry opens its saved details. Scheduling a local meeting alone sends no invitations.

## When Scout answers in chat

Scout chooses a format based on what you want to do next. Mentioning an attached file gives Scout a source. Ask to save, export, edit or send something when you want a workspace action.

| What you need | Example | What to expect |
|---|---|---|
| Understand or decide | `Should we move the launch?` | A recommendation with reasons, evidence and tradeoffs |
| Follow a process | `Walk me through onboarding` | Numbered steps, with headings for longer answers |
| Track a few steps as you read | `Give me a preflight checklist` | Checkboxes for this view only. Ticking one leaves Tasks unchanged. |
| Reuse wording or code | `Suggest a reply here` or `Show a SQL example` | Copyable draft or code block. Copying does not send or execute it. |
| Inspect a result | `Calculate the change` or `Compare costs by month` | A short calculation, sortable comparison or interactive plot when the data supports it |
| Keep a deliverable | `Save that plan in a Doc` | A saved file with a preview. Click the preview to inspect it, the filename to open it or the download button for a copy. |
| Get both | `Summarize the findings here and save the data in a Sheet` | A chat answer and a separate saved result |

Use **chat only** for a preview without workspace changes. For edits, name the file to update. A preview shows part of a file, such as the first slide or the top of a worksheet. Open the editor for the complete file. If a preview is unavailable, use the filename to open the original.

## Choose what Scout can see

| Context | What it supplies | When to use it |
| --- | --- | --- |
| Off | Your prompt, conversation, and items you explicitly attach | General questions or a single attachment |
| Office selection | A supported text selection or range of cells in the active editor | Replace just the highlighted text or cells |
| This page | The active file or the current Briq page context | Edit one file, including from the side panel |
| Open files | Files open in Briq editors across the current window | Compare a brief and a workbook, or edit a named background file |
| This folder | The selected folder and its contents, including subfolders | Keep a project together |
| Entire workspace and current page (default) | The active Briq page or file, plus access to workspace items. Trash and other Scout conversations are excluded. | Compare what’s on screen with files from any project |

A project sets a destination for new work. Scout checks the active page when you send a message. You can attach files to point Scout to specific sources. Use a fresh chat and narrow context for unrelated work.

Scout works with excerpts and can request more information. A large workbook, PDF, or workspace can exceed its reading budget. Name the exact file, worksheet, range, page, or date. **Open files** covers Briq editors. It cannot see arbitrary browser tabs or desktop windows.

## Built-in and connected models

**Built-in** handles recognized commands, limited summaries, file counts, structured creation and edits, and several specialized workflows. It works without a model key. Try `List files in this folder` or `Summarize this page`. Its summaries can be extracts of the source.

On a single-device server, an optional local model can continue up to three recent pairs of local questions and answers in the same chat and reading scope. It receives up to 4,000 characters of this history. A change of scope, intervening workspace work, or an incomplete pair ends the exchange. You can switch between typing and speaking. After a numerical answer to a built-in calculation, try “double that” or “subtract three from it.”

**Connected models** add conversational reasoning, rewrites, multi-step plans, compatible app tools, visual review, research, and background assignments. In **Settings → Chat**, check the model list and connection state. **Auto** uses the configured choices. Availability varies by provider and deployment. A local Briq page can still send the prompt and selected context to a connected provider.

Click the brain beside the microphone to choose how Scout works. **Auto** uses a personal connection first. Otherwise it starts with the first enabled model’s provider and can favor a faster model for short requests or a higher-capacity one for complex assignments. On longer runs or after a failed edit, Auto can increase reasoning effort. If the provider reports a busy model on the first request, Auto can retry once with another enabled model from the same provider. A manual selection stays fixed. Without a connection it uses **Built-in**. In Auto the slider is gray. Scout estimates effort from the prompt and attachments. Open the model name to see the list. Disconnected models are dimmed.

With a connected model selected, move the slider to **Light**, **Medium** or **High**. Scout uses a native effort setting where available. Otherwise it adjusts its instructions and response budget. Changing models or levels applies to the next request. Tool follow-ups, background drafts and linked meeting summaries keep the choice they started with.

**Personalization** holds saved instructions and memory. Personal skills are reusable instructions that you can attach to a chat, a background task, or an agent with a connected model. Open **Skills** in More or Bots to create one, start from a template, or see which agents use it. Attach up to 8 skills in a chat from the Skill picker. Skills do not grant new account access.

## Find and check evidence

With **This page** or **Entire workspace and current page**, open Scout next to a Briq app. Try “What needs attention here?” Then start a call and ask “Which of those is due first?” The visible chat supplies the conversation and the app beside it supplies the page. A second conversation stays separate.

Scout can request more of a long rendered app page by phrase or position. Each request uses the page as it appeared when the turn began. After changing a filter, ask again. Records outside the loaded view need a connected lookup or workspace search with suitable permission.

With a compatible connected model, paste a public page address and ask for a passage, or request a web search. Open the linked sources in the reply or the call panel. Scout can read supported public pages supplied by you or cited by search. A site requiring a login may need a connected account or an attachment.

- Try `Find files mentioning customer retention` in a folder or workspace. Built-in search returns up to eight matches with excerpts. It uses names, task fields and locally available text. Large files and native Office previews can be incomplete. Scanned images require a compatible model or extracted text.
- Try `Show overdue tasks`, `Show tasks due today` or `Open tasks assigned to Ana` for active tasks ordered by date.
- With a connected model, try `Compare the renewal terms in the signed agreement and the draft. Quote the amounts and flag contradictions.` Scout can search beyond the first list of names and read successive passages. Open linked files to verify the answer.
- With the default workspace access, Built-in also supports `List open code issues`, `Show simulation runs` and `Show scheduled agents`.
- Try `Show deal totals by stage and currency. Flag missing amounts.` Other available summaries include Code issues, simulation runs and agent schedules. The lookup omits CRM notes, agent instructions and credentials. The default setting allows a connected model to request summaries across the workspace.

## Edit the original or create a copy

For an in-place change, open the original, select **This page**, and say exactly what to change. For a second file, ask for a **new** item, name it, and say to preserve the source.

- **Built-in text edit** — `Replace "Draft deadline" with "Final deadline" in this document`
- **Built-in note edit** — `Append "Avery owns the venue." to this note`
- **Built-in cell edit** — `Set cell B2 to "42"` in a single-sheet workbook.
- **Office selection** — Select text, choose **Office selection**, then try `Replace selection with Ready for review`. For cells, try `Set selected cells to 42`. Keep the selection active.
- **With a connected model** — `In Forecast, on Cash Flow, put =SUM(B2:B13) in B14. Format B14 as a number. Tell me which cells changed.`
- **With a connected model** — `Read the open launch brief. Create a new five-slide presentation named Launch review. Keep all dates and names unchanged. Leave the brief intact.`

Scout can save pending work before editing. With autosave off, it can ask you to save first. If you type during the request, change the scope, or open two copies of the target, Scout may stop. Save, close duplicate copies, and retry with one current version.

## What each app supports

This is the set of operations available across the built-in workflows and compatible connected tools. For free-form instructions or combinations of steps, use a connected model.

| Area | Scout can do | Limits to plan for |
| --- | --- | --- |
| Space and folders | Find, count, create, open, rename, move, star and unstar supported items. Create folders and task boards. | Ambiguous names need a clearer target. There is no general-purpose bulk deletion tool. |
| Docs | Create text, append, replace a unique passage, insert a table or paragraph, and format a matching paragraph. | Use a unique passage within a paragraph. Complex layout, tracked changes and every ribbon command are outside the direct editor. |
| Sheets | Create tables, append rows, set ranges and local formulas, apply supported styles, build pivot charts and turn workbook charts into a deck. | Name the worksheet in a multi-sheet file. A direct range edit supports up to 500 rows by 64 columns. Merged cells, grouped formulas and linked form-response sheets can block writes. |
| Slides | Build a deck, edit selected or unique text, move a slide and reposition a text-identified shape. | Give a slide number and unique text. Position and size use centimeters. Check complex visual layouts manually. |
| Drawings | Create a drawing, replace unique text, reposition a supported shape and add rectangles or ellipses. | No arbitrary freehand drawing, complete vector editor or general image retouching. |
| Notes and snippets | Create content, append text, replace unique text, and save meeting notes. | A connected model can test a named JavaScript function from a saved snippet with up to 12 input cases and primitive expected values. Each case runs in a fresh QuickJS environment with time and memory limits. No host APIs, package imports or repository access are provided. |
| Charts | Build reports from tabular data, append rows, edit a value by row and column and review supported rendered visuals. | Change the source for linked reports. Tables, KPIs and faceted charts require data-based review. |
| Databases | Create a basic database, append compatible records and update a field by record ID. | Values must fit the existing schema. Arbitrary schema redesign is outside the direct tools. |
| Forms | Create a form, add a text question or rename a uniquely identified question. | Advanced branching, field settings and form publication may require manual work. |
| PDFs | Read available text, review a rendered page and add a page note. | Scout cannot rewrite the underlying PDF text. Scans may require visual review. |
| Projects and Tasks | Add tasks, set assignees and deadlines, and move tasks between To do, In progress and Done. | A task assignment alone does not email anyone. Use a unique task title within a project. |
| Calendar and Meetings | Create events and meeting rooms, find availability, reschedule or cancel a single event, and attach notes. | Local changes and external invitations are separate. Repeating series and guest management need manual review. |
| Mail and Messages | Save a local draft, use connected mailbox tools, and work in supported Briq conversations. | Reading a provider account and sending require the relevant connection and permissions. |
| CRM | Look up a deal and propose a stage change using a connected model. | The deal must match the inspected version. Closing a deal requires approval. |
| Simulations | Create and run supported scenarios, inspect results and compare assumptions. | Check source units and projections. The results depend on the assumptions. |
| Agents | Inspect a run or request a manual, one-time, daily, weekday or event-triggered automation. | Review its sources, timing and instructions. A local schedule requires Briq to be open. |
| Browser, plugins and other pages | Use available search tools, find plugins, manage shortcuts, and interact with eligible visible Briq controls after approval. | No unrestricted web browser, operating system control, arbitrary scripts, or dedicated tool for every manual action. |

For direct Office edits use **DOCX, XLSX, PPTX or ODG**. Reading an imported file does not guarantee in-place editing for that format. View-only, stale shared versions and some shared or linked file types are protected. Where supported, Scout verifies the current role and file version before writing.

## Bring in source material

Attach up to four items per message. The upload picker accepts text, Markdown, CSV, TSV, JSON and logs up to 256 KB each. Supported Office uploads include DOCX, ODT, XLSX, ODS, PPTX and ODP. Office and single-file Briq exports have a 16 MB limit. Image and video uploads have a 64 MB limit and are processed as previews. For video, Scout sees a preview frame. For PDF work, open or attach the saved workspace PDF.

For visual review, save the file, then ask a compatible model to inspect a specific rendered page or chart. Try `Review slide 3 for text that overlaps the chart. Describe any problems before editing.` Scout can check the rendered file without inspecting your whole desktop.

**Conversions** use source material to build a new editable output. Check tables, formulas, formatting and page breaks. For a text-heavy Doc, ask for a new Note, a slide deck, or a structured Sheet. For a workbook with a clean header row, try `Build pivot charts in this workbook. Group by Period and sum High, Low and Close.` Then try `Build a PowerPoint from the charts in this workbook and export the deck.`

Specialized planning workflows can build a financial project with a model, report, presentations and tasks. The board update workflow expects a compatible planning folder, its original linked model and dashboard, and at most one additional actuals table. Review the proposed changes and reconciliation checks before saving.


## Meetings, calendar and communication

**Calendar.** For a Briq event, try `Schedule event "Budget review" tomorrow at 11 am to 12 pm`. To move a single existing item, use `Reschedule meeting "Launch review" to tomorrow at 2 pm to 3 pm`. To remove one, use `Cancel meeting "Launch review"` and review the confirmation. For duplicate titles, identify the correct entry by date. Give explicit times in your local time zone.

**Connected calendars.** A compatible model can inspect availability in Briq, Google Calendar and Microsoft Calendar, generally for up to 31 days at a time. Ask it to check first, then create an event with guests and an optional video link. Review the account, guests, date and time before approving. Moving or cancelling an existing provider event requires an editable, current event. Moving it keeps the guests. Provider changes may notify guests.

**Meeting notes.** You can supply text directly, or ask Scout to read available meeting materials and extract decisions and owners. Live notes require an organizer-owned Briq meeting with archive access, the meeting service and explicit approval. Participants must opt in to sharing captions. Ask a connected model to start or stop notes for the named meeting. Scout can save shared captions to a linked Note and use a connected model to summarize them and suggest follow-up tasks. Gaps in shared captions remain gaps in the notes. Scout cannot silently listen, join arbitrary external meetings, or reconstruct missing audio.

**Mail.** A local draft stays in Briq until you act on it. To work in Gmail or Outlook, connect the account and attach the mailbox plugin. A compatible model can search mail, prepare a provider draft, send, star or unstar, archive or unarchive, move to trash, and mark read or unread. Search can follow pages of results across connected accounts and discard duplicates. Review the sender, recipient, subject, body and files. A connected model can attach up to eight files totaling 2 MiB. Ask for just the files to leave the email body empty. If delivery is uncertain, check Sent and Drafts before asking again.

**Messages.** In hosted Briq Messages, Scout can search conversations by name or member, page through 40 at a time and read up to 25 recent messages in a selected conversation. Review the recipient and any files before sending. In a pending message preview, you can type a revision, `attach the launch deck`, `remove the attachments`, `cancel` or `send it`. The last command approves the visible message. A queued message cannot approve a draft.

**Files in Mail and Messages.** Try `Create a three-slide pilot update from the selected brief, then message Sam just the deck.` A connected model can use the saved deck directly. Scout sends an exported copy. The original file’s sharing permissions stay the same. You can also name a saved file or use a supported upload. Check the filenames in the preview. If a name is ambiguous, select the exact file. If a file changes during review, check the new version before trying again.

**Drive and plugins.** Attach a connected Google Drive, OneDrive or Microsoft OneNote account to search it. Scout can read supported content, import an Office copy into Briq, copy OneNote text into a Note, or create a OneNote page after review. Editing an imported copy leaves the provider original alone. A catalog shortcut can be added or removed without connecting the provider. A logo in the catalog alone gives Scout no access to the service.

**Sharing.** In a signed-in workspace with file roles, name a single file, recipient and role. For example, `Share this file with teammate@example.test as viewer`. Review the grant before accepting. Viewer and editor are distinct. Sharing requires adequate rights, and a previously shared version may need refreshing.

## Voice and follow-ups

Try these directions in a call with Scout.

| What you want | What to say |
| --- | --- |
| Change the work in progress | “Actually, use the signed forecast.” |
| Ask a separate question next | “After that, check my calendar.” |
| Inspect pending work | “What's in my queue?” or “What are you doing?” |
| Hear a draft again | “Who is this going to?” or “Read it back.” |
| Stop the voice or the task | “Stop talking” silences playback. “Stop working” stops an interruptible request. A change already being committed may finish. |
| Resume interrupted playback | “Continue where you left off.” Scout repeats the interrupted audio segment. |

Check the destination and content of the current review card. Say the exact action, such as “Send message”, or say “Cancel”. A bare “yes” leaves the review pending. Editing the draft invalidates an earlier spoken approval.

Hanging up ends audio. An accepted request can finish in the open chat. Return to the same chat for pending reviews and queued work. After a refresh in the same browser tab, eligible plain-text prompts are available for up to 24 hours. Select **Send** to run a recovered prompt. Add attachments or editor selections again if needed.

Try “Remember my goal is to launch in May” and review the memory request. “What are my goals?” lists goals available in the current scope. A goal on its own schedules no work.

## Longer assignments and review

**Steer a request.** Send a follow-up while Scout is working to queue it in this chat. Choose **Steer** to change the current request while Scout is thinking. A follow-up that needs different context waits for its own turn. Review any steps already saved. Steering does not undo earlier changes. Keep the chat open for queued items.

**Interactive work.** A connected model can plan, read sources, create or edit multiple items, check results and ask for corrections. In **Ask for approval**, Scout asks before each additional block of 14 model steps. **Approve for me** allows up to 28 steps, or up to 42 when Scout has saved progress and has remaining planned work. Keep the originating Briq tab open during ordinary work. You can switch to another Briq tab and check the bell.

**Calculations.** Ask a connected model to check totals, averages, percentage changes or forecasts. Include units, period and source values. The calculation tool verifies arithmetic on the supplied numbers. Check that the source and assumptions fit the question.

**Follow-ups.** With a connected model, try “On February 12, 2032 at 9 am, check my inbox for a reply from Sam and draft a follow-up if needed.” Verify the date, local time and accounts before approving. For ongoing work, try “Monitor completed tasks matching Launch and summarize each change.” A local check requires Briq to be open. A confirmed background schedule can run on the server while the app is closed. If registration is unconfirmed, check Bots. One-time checks expire 24 hours after their scheduled time. Review drafts before sending.

**Monitoring.** With the default workspace access, try `Show workspace exceptions` to check for problems now. Try `Prepare a daily exception report at 9 AM on workdays.` to set up a recurring local report. Review the schedule before saving. Keep the workspace open for scheduled checks.

**Background work.** Try “Please review the attached proposal in the background” and “Show my background tasks” in the same chat. With a connected model, try `Background task: Read the attached meeting brief. Draft a one-page launch checklist and propose three tasks with owners. Flag missing dates.` Approve the snapshot. The worker drafts and reviews the assignment, then returns it to the chat. Use `Cancel background task` in that chat to stop the latest pending assignment.

- For an independent check, try `Background: Independent review: Compare these two proposals, check the totals and identify missing evidence.` This requests three model calls. Two analyses run separately before a final review reconciles them. Normal background tasks use two calls. Both modes use the selected model and can consume credits.
- For a larger assignment, try `Background: Team: Compare the revenue scenarios and draft a board presentation.` Research and up to two relevant specialists work from the approved snapshot, two at a time. Each can request one search or calculation. A reviewer reconciles the reports. This can use up to seven model calls before retries. If final review fails, retrying the same unchanged assignment can reuse saved analysis.
- Explicit attachments take priority. With a folder or workspace selected and no attachments, Scout can automatically include up to five matching files alongside current page context. Check which sources are in scope before delegating.
- Use saved text or files. Live selections, images and plugin attachments are excluded. The prompt limit is 4,000 characters and the background context limit is 40,000 characters.
- The worker cannot send messages, change a provider account, or edit arbitrary live files. Review any proposed new files, tasks and local email drafts before saving. Drafts stay unsent. A proposal supports up to ten combined items. Supported files include Notes, Docs, Snippets, Sheets, Slides, Charts and Forms. Use interactive editing for formulas.
- A proposal can go into a private project. Without a selected project, tasks can go into a new follow-up board. Meeting summaries can save a linked Note automatically when actions are enabled.
- On the local server, the worker runs in memory. Keep the server running. Return to the same workspace and browser to receive results. The worker times out after about 150 seconds. Job records can expire after seven days. This is unsuitable for unattended recurring operations.

**Visible controls.** With permission, Scout can inspect eligible visible controls in the current Briq content area, then request approval to click a button, choose an option, or fill a field. It checks the target again before acting. Settings, hidden controls, passwords, payment fields, arbitrary links, destructive actions and many dialogs are excluded. A click alone does not confirm a save. Check the resulting item.

## Notifications and recovery

When Scout says it saved progress after an interruption, return to the same chat and say `Continue` with a connected model. Keep the original workspace or folder scope. Scout checks saved file versions before continuing and stops if outputs changed or are unavailable. This covers eligible private file work. Review external actions, invitations and other changes individually before retrying.

Choose **Settings → Notifications → Scout responses**. Use **In app** for bell history, **Both** for bell history and desktop alerts when supported, or **Off** to mute Scout updates. **Desktop** alone can skip the in-app history when permission is granted. Browser notification permissions still apply. Mail, Messages, Meetings and Calendar have separate switches.

| What you see | Where a click goes |
| --- | --- |
| Colored file, note or sheet | The saved item, reusing its open editor when available |
| Folder | The folder, or its Tasks view when Scout created a project with tasks |
| Checkbox | The individual task in its project |
| Envelope | The saved local draft. Connected actions can open the affected mail or the appropriate provider folder. |
| Calendar or video camera | The local event or meeting details. A provider calendar change opens the affected day. |
| Taking notes or Working | The original Scout conversation |
| Waiting for approval or Ready for review | The related request or review step. Opening the alert grants no permission. |
| Task failed, Needs attention or Task stopped | The relevant chat entry. Check what already succeeded before retrying. |
| Reply ready | The response in the original chat |

A grouped result opens the first available linked item. The original chat keeps the other links. If every linked item is unavailable, Scout returns to the message. Renaming a file keeps its link. Creating another file with the same name cannot redirect an old alert.

The bell retains up to 30 Scout history entries per account in this browser. It uses saved chat IDs to reconstruct the details. The badge tracks unseen Scout results. **Mark all read** clears the unread count. **Clear notifications** removes alert history and leaves chats, files and pending work in place.

## Memory, undo and troubleshooting

**Memory.** Try `Remember that I prefer short meeting summaries` or `Remember for this project: Use Friday as the reporting cutoff`. For company terminology or repeatable steps, try `Remember company: ARR excludes setup fees` or `Remember procedure: Reconcile the ledger before closing`. These stay private to your account. Review the confirmation. Use `Show my memories`, `Edit memory 1: Use Monday as the cutoff`, `Forget memory 1`, or `Forget all memories`. Memory supports up to 100 entries of 500 characters each. Up to eight are selected for a request. Turn memory off in **Settings → Personalization** to stop including it in future prompts. Delete entries separately if you want them removed.

**View changes.** Scout groups the work from one prompt under a single reply. Open **View changes** to see the items Scout changed, along with text previews where available. For more than three items, expand the list to see the rest.

**Undo.** Choose **Undo** on the summary to reverse the eligible changes together. Newly created files go to Trash. If an item has since changed, Scout stops to protect newer work. The current tab keeps up to 12 recent undo steps in memory. Reloading clears them, but the summary stays in the chat. Sent mail, invitations, sharing and provider changes have no general rollback.

**If something goes wrong**

- **Scout only replies in text.** Check the chosen model, **Allow workspace actions**, context and provider connection. Try one exact built-in command before a multi-step request.
- **The file cannot be found.** Open the correct file, close duplicate copies, choose **This page** and try again. For several files choose **Open files**, attach them, or use the relevant folder.
- **An edit stops.** Wait for the editor to finish loading, save changes, verify permissions and reselect the text. For Sheets, include the worksheet name and use a small unmerged range.
- **Only part of a task finished.** Open the original chat. Check each saved item and the provider’s current state. Retry only the missing steps. A later failure can leave earlier saves intact.
- **No bell entry appears.** Check notification delivery, the signed-in account and whether the original chat still exists. A result you are already watching can be marked read immediately.

## Reproduce the checks

Run these from the Briq checkout with Node, dependencies and Chrome installed. For Playwright outside its bundled browser, set `CHROME_PATH` to the Chrome executable.

| Command | What it tests |
| --- | --- |
| `npm run test:scout` | 1,000 generated component cases plus simulated provider, job and browser integration tests |
| `npm run test:scout:agent` | Browser checks for multi-step work, steering, draft approval, attachments, delivery, previews and undo |
| `npm run benchmark:scout` | 16 requests in clean workspaces, graded against the saved items after reopening |
| `npm run benchmark:scout -- --variations` | 12 additional requests, including invalid and negated commands |
| `npm run benchmark:scout:workflows` | 1,000 generated browser workflows across ten groups, including saved results, recovery and scope checks |
| `npm run benchmark:scout:voice` | Run the standard 1,000 cases through the call router using completed transcripts |
| `npm run benchmark:scout:autonomy` | Test 51 controls, 96 complex cases per entry point and a scripted board meeting assignment through each entry point |
| `npm run test:scout:voice` | Simulate microphone input, interruption, playback, steering, approvals, failure and recovery |
| `npm run test:scout:parity` | Compare split chat, calls, public page tools, citations and simulated connected accounts |
| `npm run check:scout:live` | Compare public Scout assets against the local files and the fetched origin/main revision |
| `npm run test:scout:release` | Run the local checks and workflow benchmarks in sequence |

[Benchmark results, scoring and limits](SCOUT-AUTONOMY-BENCHMARK.md)
| `npm run benchmark:scout -- --model=MODEL_ID` | Optional paid run with the matching provider key. For Auto use `--model=auto` and set `SYNCHRONOUS_MODELS` to the comma-separated model IDs. |

For the larger suite, start with `npm run benchmark:scout:workflows -- --model=MODEL_ID --quick` for 30 generated cases. Choose `--full` explicitly for all 1,000 with a connected model. Both can incur charges. These generated cases are separate from the 30 manually scored company assignments. Results include exact output checks, elapsed time, provider calls and available token counts. Some requests run entirely through built-in tools. Check provider calls when comparing models. A correct paraphrase can fail a strict text match.

To estimate token cost, set `SCOUT_TOKEN_RATES` to a JSON object keyed by model ID, with numeric `input`, `cached` and `output` rates in USD per million tokens for each model. The estimate excludes tool fees and special pricing. Missing rates or unmeasured usage leave the estimate blank.

Run `npm run build:scout-worker` after changing the snippet worker or its QuickJS dependencies. The app serves the bundled worker from `vendor/scout/worker.js`.

The component cases vary inputs to a limited number of rules. They measure regressions in parsing, lookup, scheduling, simulation arithmetic and access checks. They cannot establish how well a model reasons about unfamiliar work. Run a separate, unseen set of company assignments with reviewed expected outcomes before comparing model quality. Keep the same starting files, permissions, budget and scoring rules for each model.

## Local verification scope

The local browser checks exercise saved work and navigation in an isolated workspace. The connected-model and account tests use controlled responses. They verify how Briq handles requests and confirmations without contacting real recipients. Live provider access, actual delivery, model quality and every manual control remain outside that verification.
