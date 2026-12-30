# Fullscreen Scout Mail

The Mail stage belongs to a single Scout call. It uses Briq’s Mail route, existing theme propagation, reader, draft editor, account selection and animated voice glow. Normal chat, windowed calls, compact calls and meetings do not mount this stage.

## Try the offline preview

Run `node tests/scout-live-mail-preview.mjs` from the repository with dependencies installed. Open the loopback address it prints, click **Preview fullscreen Mail**, then use the text field in the call. Sample messages and provider changes stay on this machine. This server has no authentication, live microphone, spoken audio, real AI or email delivery. Do not enter real information. Stop it with Ctrl+C.

| Request | Expected behavior |
| --- | --- |
| Go over my recent emails | Move through five recent threads with captions. Say “Continue” for the next set or ask for a number. |
| Open the second email | Open the highlighted thread without automatically marking it read. |
| Reply saying Friday at five works | Populate the native inline reply. |
| Change the subject to New time | Update the existing draft. |
| Send it | Review the account, recipients and subject. Confirm send or cancel. |
| Search my inbox for Priya | Show results in Mail. |
| Star the first email | Highlight the target and wait for confirmation. |
| Open sent mail | Show the Sent folder. |
| Close Mail | Return the orb to the center. |

## Connected environment

Scout needs full workspace reading access for live Mail, and workspace actions enabled for edits. Existing Mail accounts, connection IDs and provider limitations apply. Additional requests such as “Summarize this email”, “Draft an email about the release” and “Make it shorter” use the configured Scout model. New messages with multiple possible sending accounts retain the dictated fields while the user chooses a sender in Mail. Sorting preserves the current query and read filter. The user can also operate the native interface directly. Manual clicks, typing and scrolling stop automated navigation. Actions the user performs directly in Mail use its normal controls.

The visual surface has its own same-origin document and route history. User navigation and model search/receipt events are separate. There is no arbitrary model-driven DOM execution. Only the selected message is passed as transient page context for explicit questions about it. Delivery and mailbox changes from the live controls require a current, single-use confirmation. Changes to the draft, selection, conversation or permission invalidate pending approval. Leaving fullscreen hides open drafts for the rest of the call. Normal Mail recovery applies after hangup. Time-delayed sending has the existing Mail requirement that its page must stay open and online.

## Local verification

- `node tests/scout-live-mail.cjs` exercises a real browser, the Scout audio capture event path, simulated transcription and speech output, a fixture model, and simulated Mail endpoints. Set `SCOUT_PROOF` to an existing directory to save screenshots.
- `npm run test:scout:voice`, `node tests/scout-drafts.cjs` and `node tests/mail-draft-rows.cjs` cover existing flows. Set `CHROME_PATH` when using installed Chrome in place of Playwright Chromium.
- `node tests/mail-reader-actions.cjs` checks the reader at six widths in both themes. The alignment assertion uses the trailing navigation button because the Scout button now follows the menu. This test change does not alter the toolbar.

The local implementation is based on 8e88333. Before combining with other Scout work, reconcile the session, review, playback and fullscreen hooks in scout-voice.js and assistant.js, then run the browser tests on the combined tree. Real microphones, provider credentials and production infrastructure were not used for verification.
