# Scout workspace and plugin checks

## What to try

- In Chat or a call, ask “Search my workspace for Northwind.” The reply can include file text, project tasks, ordinary chat messages and matching local record titles. Use “Search my PDFs for Northwind” or “Search my sheets for Northwind” to narrow a local search.
- Ask “What plugins are available?”, “Find plugin Stripe” or “List plugins page 2” to browse the public directory. “List my added plugins” shows shortcuts. “Which plugins are connected?” checks signed-in accounts and separates delivery destinations. These two personal queries need workspace access.
- In Meetings, address Scout with “Search my workspace for Northwind.” Review the proposed question in your private Scout window and submit it there. Private results stay out of shared meeting chat. Other participants can still hear spoken questions, and meeting transcription or recording may capture speech. Type sensitive requests directly in private Chat.

## Coverage and limits

The directory snapshot has 757 entries across 38 pages. It includes 670 self-hosted endpoint profiles, 60 connected account readers, 16 file provider entries, two mail entries, one Google Calendar entry, two notes entries and six import or playback tools. Six of the file provider entries only browse and open originals. Adding a shortcut never authorizes a provider. The agent connection catalog overlaps the directory and includes additional services. It offers nine data sources and six delivery destinations.

Search checks the selected context. It skips deleted files, other Scout threads, form submissions embedded in form definitions and hidden worksheets. Local whole-workspace title results cover CRM records, calendar events and meetings, draft subjects, code issues, bots, simulations and added plugins. These titles do not authorize reading message history, meeting transcripts, mailboxes, draft bodies or agent instructions. Use the relevant reviewed tools for those sources where supported.

Native sheets can match beyond row 1,000 and beyond worksheet 24. Drawings provide stroke metadata. Saved binary search uses available excerpts and flags incomplete coverage. On-demand extraction is limited to files up to 12 MiB. PDF search checks up to 200 pages or one million characters and can include annotations. It does not perform OCR. Saved workbooks use the existing preview reader for up to 12 visible sheets, 120 rows and 40 columns with an excerpt budget. Document and slide previews are limited to the stored or extracted text. Provider search, import and editing support varies by format.

## Reproduce locally

Run from the repository root with the workspace dependencies installed. Set `CHROME_PATH` to the local Chrome executable for the browser suites.

```sh
node --test tests/scout-workspace-coverage.mjs tests/meeting-scout-commands.mjs tests/agent-connections.mjs
node tests/scout-workspace-browser.cjs
node tests/scout-workspace-providers.cjs
node tests/meeting-scout-parity.cjs
node tests/scout-connected-apps.cjs
node tests/scout-connected-apps.cjs --voice
node tests/scout-data-modes.cjs
node tests/scout-parity.cjs
```

The directory test compares the actual directory, account mappings and server service registry. The shortcut test runs exact lookup, details, add and remove for every entry using isolated storage and simulated approvals. It also exercises cancellation and permission revocation. The workspace test generates new search text, a PDF and an Excel file. The provider test exercises the real browser and app server with simulated provider responses. The call tests use the transcript session. The meeting suite uses separate browser profiles and simulated media. These tests do not measure acoustic recognition, live third-party availability, production permissions or general AI benchmark performance.
