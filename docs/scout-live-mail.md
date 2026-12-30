# Fullscreen Scout views and Mail

The workspace belongs to one fullscreen Scout call. It uses Briq’s Mail route, existing theme propagation, reader, draft editor, account selection and animated voice glow. Normal chat, windowed calls, compact calls and meetings do not mount this stage.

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
| Show Mail and Calendar | Show the two pages side by side on a wide screen. |
| Add CRM | Keep the first page large and stack the other two. |
| Also show Tasks | Arrange four pages in a grid. |
| Make Calendar primary | Put Calendar first while keeping the remaining views open. |
| Swap the first and last views | Exchange the two pages without reloading either. |
| Keep only CRM and Mail | Show two pages in the requested order. |
| Show only Calendar | Focus on one page. |
| Go back to four views | Reuse recent pages, filling any empty slots from Mail, CRM, Calendar and Tasks. |
| Restore the previous layout | Return to the last ordered set of pages. |
| Replace CRM with Tasks | Change just that slot, or swap if Tasks is already shown. |
| Close Mail | Remove Mail. An open draft stays available in the current call. |
| Back to the call | Center the orb and dismiss the workspace. |

## Layout and limits

Open the arrow next to the fullscreen control at the bottom and choose **Manage views**. Select an open page to move it first, use plus to add another page, or remove a page with its close control. A fifth view prompts for a replacement. Each destination has at most one frame. The additional destinations are Meetings, Notes, Messages, Docs, Sheets, Slides and Files.

The workspace shows two columns when at least 760 CSS pixels are available and two rows when at least 460 pixels of content height are available. A smaller screen retains all selected pages in the picker. The picker highlights the visible pages. Returning to a larger window restores the grid. Captions, typing, and confirmation controls use the footer.

An explicitly closed page may need to reload when reopened. Focusing or rearranging pages keeps the original documents. A protected editor can occupy a hidden slot until it is closed. A layout change invalidates a pending Mail confirmation. Leaving the conversation, revoking workspace access or ending the call releases the frames.

A request for a comparison can show the named pages and pass the question to the existing agent. The local preview has no reasoning model. Page layout alone neither reads every open page into the model nor adds permission to edit it. Mail keeps its existing voice controls. Other pages use their own controls and the existing agent capabilities.

## Connected environment

Scout needs full workspace reading access for live Mail, and workspace actions enabled for edits. Existing Mail accounts, connection IDs and provider limitations apply. Additional requests such as “Summarize this email”, “Draft an email about the release” and “Make it shorter” use the configured Scout model. New messages with multiple possible sending accounts retain the dictated fields while the user chooses a sender in Mail. Sorting preserves the current query and read filter. The user can also operate the native interface directly. Manual clicks, typing and scrolling stop automated navigation. Actions the user performs directly in Mail use its normal controls.

Each pane uses a same-origin workspace document. Navigation replaces the frame location without adding a page to the parent history. User navigation and model search/receipt events are separate. There is no arbitrary model-driven DOM execution. Only the selected message is passed as transient page context for explicit questions about it. Delivery and mailbox changes from the live controls require a current, single-use confirmation. Changes to the draft, selection, conversation or permission invalidate pending approval. Leaving fullscreen hides open drafts for the rest of the call. Normal Mail recovery applies after hangup. Time-delayed sending has the existing Mail requirement that its page must stay open and online.

## Local verification

- `node tests/scout-live-layout.cjs` checks named and numbered requests, all ordered layouts of the four core pages, additional destinations and non-layout utterances.
- `node tests/scout-live-views.cjs` uses local sample records, simulated audio turns, and typed commands in Chrome. It checks transitions, menu navigation, small screens, retained state, the layout cap and permission cleanup. Set `SCOUT_PROOF` to an existing folder for screenshots.
- `node tests/scout-live-mail.cjs` exercises a real browser, the Scout audio capture event path, simulated transcription and speech output, a fixture model, and simulated Mail endpoints. Set `SCOUT_PROOF` to an existing directory to save screenshots.
- `npm run test:scout:voice`, `node tests/scout-drafts.cjs` and `node tests/mail-draft-rows.cjs` cover existing flows. Set `CHROME_PATH` when using installed Chrome in place of Playwright Chromium.
- `node tests/mail-reader-actions.cjs` checks the reader at six widths in both themes. The alignment assertion uses the trailing navigation button because the Scout button now follows the menu. This test change does not alter the toolbar.

The local implementation is based on 8e88333. Before combining with other Scout work, reconcile the session, review, playback and fullscreen hooks in scout-voice.js and assistant.js, then run the browser tests on the combined tree. Real microphones, provider credentials and production infrastructure were not used for verification.
