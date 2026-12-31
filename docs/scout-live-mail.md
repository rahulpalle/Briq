# Scout call views and Mail

Window, Fullscreen and Miniplayer share one set of native Briq screens. Users can start on a blank chat tab and ask for Mail, Calendar or another supported app. No existing file or open app is required. A green dot marks the tab with the active call. Ending the call restores the page icon. Meetings keep their red indicator.

## Try the offline preview

Run `node tests/scout-live-mail-preview.mjs` from the repository with dependencies installed. Open the loopback address it prints, click **Preview fullscreen Mail**, then use the text field in the call. Sample messages and provider changes stay on this machine. This server has no authentication, live microphone, spoken audio, real AI or email delivery. Do not enter real information. Stop it with Ctrl+C.

| Request | Expected behavior |
| --- | --- |
| Hey, can you show me my emails? | Open the native inbox and speak a confirmation. |
| Show me the screen for my emails. | Display Mail in the current call. |
| Search my inbox for Priya and check my calendar | Search only for Priya and bring up Calendar alongside Mail when space permits. |
| Go over my recent emails | Move through five recent threads with captions. Say “Continue” for the next set or ask for a number. |
| Open the second email | Open that thread without automatically marking it read. |
| Open the email from Priya | Use the current Mail list first. If several messages match, choose one by number. |
| Open the email titled Quarterly planning | Open the matching message in the native reader. A provider search is needed only when no loaded row matches. |
| Reply saying Friday at five works | Populate the native inline reply. |
| Change the subject to New time | Update the existing draft. |
| Send it | Review the account, recipients and subject. Confirm send or cancel. |
| Search my inbox for Priya | Show results in Mail. |
| Star the first email | Highlight the target and wait for confirmation. |
| Open sent mail | Show the Sent folder. |
| Show four views | In a fresh call, open Mail and Calendar above Bots and Tasks. |
| Show Mail, Calendar, Bots and Tasks in a two-by-two grid | Request those four apps in that order, even after viewing other apps. |
| Show Mail and Calendar | Show the two pages side by side on a wide screen. |
| Add CRM | Keep the first page large and stack the other two. |
| Also show Tasks | Arrange four pages in a grid. |
| Make Calendar primary | Put Calendar first while keeping the remaining views open. |
| Swap the first and last views | Exchange the two pages without reloading either. |
| Keep only CRM and Mail | Show two pages in the requested order. |
| Show only Calendar | Focus on one page. |
| Go back to four views | Reuse recent pages, filling any empty slots from Mail, Calendar, Bots and Tasks. |
| Restore the previous layout | Return to the last ordered set of pages. |
| Replace CRM with Tasks | Change just that slot, or swap if Tasks is already shown. |
| Close Mail | Remove Mail. An open draft stays available in the current call. |
| Back to the call | Center the orb and dismiss the workspace. |

## Layout and limits

Open the arrow next to the fullscreen control at the bottom and choose **Manage views**. Select an open page to move it first, use plus to add another page, or remove a page with its close control. A fifth view prompts for a replacement. Each destination has at most one frame. The 32 destinations are Mail, CRM, Calendar, Tasks, Meetings, Notes, Messages, Docs, Sheets, Slides, Files, Bots, Skills, Automations, Triggers, Code, Simulations, Organizations, Plugins, Forms, Drawings, Charts, Databases, Activity, Snippets, PDFs, Space, Shared, Starred, Chats, Home and Trash.

The two-by-two grid needs 760 by 420 CSS pixels inside the call’s workspace. A narrow window stacks two pages when at least 460 pixels of content height are available. A smaller screen retains all selected pages in the picker. The picker highlights the visible pages. Returning to a larger window restores the grid. Captions, typing, and confirmation controls use the footer.

An explicitly closed page may need to reload when reopened. Focusing or rearranging pages keeps the original documents. A protected editor can occupy a hidden slot until it is closed. A layout change invalidates a pending Mail confirmation. Leaving the conversation, revoking workspace access or ending the call releases the frames.

A request for a comparison can show the named pages and pass the question to the existing agent. The local preview has no reasoning model. Page layout alone neither reads every open page into the model nor adds permission to edit it. Mail keeps its existing voice controls. Other pages use their own controls and the existing agent capabilities.

## Conversations across screens

In a call, ask for the information you need. For example, “Catch me up on my inbox and deadlines” brings up Mail and Tasks. “When am I free tomorrow?” opens Calendar on tomorrow’s date. “What about next week?” keeps the current layout and shows next week relative to today, even if you ask twice. A question with multiple dates leaves the date selection to the result of the lookup. “And my inbox?” adds Mail if there is room.

For overdue questions in a call, Scout gets a fresh total across accessible Briq projects. The total includes unfinished tasks due before today in your local time. It excludes archived and trashed tasks. Browsing a different week in Calendar does not shift that cutoff. The total covers the full list even when only a few rows are visible.

Scout can carry out a sequence of supported navigation steps such as “Show Mail and Calendar, then open the second email” or “Show Calendar and search Bots for research and open the first result.” If a record is ambiguous, choose a result before continuing. Moving to another tab, taking over a pane, or speaking again during a lookup interrupts navigation.

For requests like “Open the first email and summarize it” or “Find the email from Noah and look up his details in CRM,” Scout opens the requested source before passing the original question to the workspace agent. The current message is available for that request. A failed or interrupted selection stops that handoff. Workspace changes and delivery still use their existing tools and confirmation checks. Say “chat only” or “without opening any screens” to skip automatic navigation for a question.

## Working across panes

| Request | Expected behavior |
| --- | --- |
| Search CRM for Noah, then open the first result | Use the native search, move the pointer to the result and open its record. |
| Show next week in Calendar | Move the current Calendar forward a week. Dates such as 2027-01-08 also work. |
| Show completed tasks | Choose Completed in the Tasks filter. |
| Search Bots for research | Filter the native list. “Open that one” opens the highlighted result. |
| Open the second email | Open the native reader while keeping the other panes in place. |
| Open the first event on my calendar | Open the event in Calendar. |
| Open the Research analyst bot | Open the matching bot without running it. |
| Open the first item in the bottom right | In a four-pane grid, use the app currently in that position. |
| Put this on the left | Move the last active pane to the first position. |
| Read the visible results | Read up to five visible rows in the focused list. |
| Plan my day | Open Calendar and Tasks together and pass the entire request to Scout. |
| Turn this email into a task | Keep Mail visible with Tasks and use the selected email as temporary context. |
| Stop moving | Interrupt the current navigation. You can also click, type or scroll in a pane to take over. |
| Try again | Retry the most recent failed single navigation step if safe. A retry never repeats an open, save or send. |

The controls available depend on the page, account and current selection. A page without a visible search field can still locate a matching row in a supported list. Scout can request the labels of visible controls and use Briq’s existing review flow for an action. Each approval is bound to the original pane, page, control and value. If the target changes, Scout stops. A successful control change only verifies the visible state. Saved work is tracked using the native tools’ receipts.

Miniplayer displays one native page at a time. Use **Manage views** to switch pages, or restore the window for the full grid. Minimize keeps the 40-pixel bar and accepts voice requests. Restore the call to see the requested screens or review a Mail change.

Selecting another Briq tab hides the call, stops its spoken playback and suspends microphone input. An in-flight transcript from a previous tab visit cannot issue a command in the new tab. Select the green dot to return to the same session. Closing the call tab ends the call and releases the screens.

## Connected environment

Scout needs full workspace reading access for live Mail, and workspace actions enabled for edits. Existing Mail accounts, connection IDs and provider limitations apply. Additional requests such as “Summarize this email”, “Draft an email about the release” and “Make it shorter” use the configured Scout model. New messages with multiple possible sending accounts retain the dictated fields while the user chooses a sender in Mail. Sorting preserves the current query and read filter. The user can also operate the native interface directly. Manual clicks, typing and scrolling stop automated navigation. Actions the user performs directly in Mail use its normal controls.

Each pane uses a same-origin workspace document. Navigation replaces the frame location without adding a page to the parent history. User navigation and model search/receipt events are separate. There is no arbitrary model-driven DOM execution. Visible pane names and the selected row title can provide temporary context for follow-up questions. Explicit references to an open email can include the selected message. Delivery and mailbox changes from the live controls require a current, single-use confirmation. Changes to the draft, selection, conversation or permission invalidate pending approval. Changing call size preserves any mounted draft. Normal Mail recovery applies after hangup. Time-delayed sending has the existing Mail requirement that its page must stay open and online.

## Local verification

- `node tests/scout-call-modes.cjs` checks Mail on a blank tab, the four call sizes, tab isolation, the active indicator and cleanup in both themes.
- `node tests/scout-live-workflow-plan.cjs` checks contextual requests, multi-step navigation, negative cases and all destination names.
- `node tests/scout-live-workflows.cjs` exercises the 32 destinations, search, selection, dates, manual scrolling, mobile layouts, resuming and interruption in Chrome.
- `node tests/scout-live-controls.cjs` drives Scout’s control and workspace tools with a fixture model. It checks approval, changed targets, contextual follow-ups, minimized calls and a saved task and event.

- `node tests/scout-live-layout.cjs` checks named and numbered requests, all ordered layouts of the four core pages, additional destinations and non-layout utterances.
- `node tests/scout-live-views.cjs` uses local sample records, simulated audio turns, and typed commands in Chrome. It checks transitions, menu navigation, small screens, retained state, the layout cap and permission cleanup. Set `SCOUT_PROOF` to an existing folder for screenshots.
- `node tests/scout-live-mail.cjs` exercises a real browser, the Scout audio capture event path, simulated transcription and speech output, a fixture model, and simulated Mail endpoints. Set `SCOUT_PROOF` to an existing directory to save screenshots.
- `npm run test:scout:voice`, `node tests/scout-drafts.cjs` and `node tests/mail-draft-rows.cjs` cover existing flows. Set `CHROME_PATH` when using installed Chrome in place of Playwright Chromium.
- `node tests/mail-reader-actions.cjs` checks the reader at six widths in both themes. The alignment assertion uses the trailing navigation button because the Scout button now follows the menu. This test change does not alter the toolbar.

Browser tests run with sample data on loopback. Provider availability, microphone quality and the interpretation of free-form requests depend on the connected environment.
