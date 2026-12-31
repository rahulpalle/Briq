# Scout in Briq meetings

This preview runs in a separate checkout on loopback. No production, training or one-on-one call service is required. The normal entry point keeps the participant feature disabled.

## Start on macOS

Use an existing project install with the workspace dependencies available. Build the optional voice helper once to avoid compiling Swift on each launch.

```sh
mkdir -p .synchronous-data/voice
swiftc server/meetings/voice.swift -o .synchronous-data/voice/meeting-voice
MEETING_SCOUT=1 node meeting-scout-local.mjs
```

Open http://127.0.0.1:18476/meetings in Chrome. Use a second profile on the same machine with the guest link. Use headphones and sample content.

## Invite and talk

- Select Scout under Guests when scheduling. The invitation is stored on this server under the room reservation. The organizer link can restore it in a fresh browser profile. Keep that private link separate from the guest link.
- In the lobby choose Invite teammates → Scout. Mid-call choose Participants → Add participants → Invite Scout or type “@Scout could you join us?” Guest requests go to the host.
- Scout automatically transcribes unmuted participants for the meeting recap when recognition is available. An arrival notice and Participants → Pause sharing let each participant opt out. Muting cuts off new microphone input. Existing meeting recording and captions are separate.
- Say “Hey Scout, what did we decide?” or “Hey Scout stop”. Scout waits for a pause before responding and yields to detected speech. It stays silent during unaddressed conversation. Use @Scout for text-only replies. The host can type @Scout mute, @Scout unmute or @Scout leave. Select Scout under Participants for the recap.
- Ask @Scout to draft an email with next steps. The inline draft is shared with the room. For private work, type “@Scout privately” followed by your request. It uses extracted decisions and commitments or explicit wording after “saying”. Check the content and recipients before sending. Only Send writes to a connected mailbox. Cards are excluded from chat exports. The host’s workspace automatically saves the draft under Meetings → select the meeting → Artifacts. Closing a card leaves the saved copy in place.
- The file preview shows its title and status. Draft becomes Sent after successful delivery or Created after successful creation. An ambiguous mail response is marked Unconfirmed. Check your mailbox before trying again. Email, message, task and event cards use document snapshots. Editing a snapshot does not send, reschedule or update the original. Documents, notes, presentations, sheets and charts use their own editors. Scout’s chat reports also save as sheets and charts. A standalone call without a meeting entry saves files in the workspace until the room is associated with a meeting.
- Ask for a task, event, document, note, spreadsheet, presentation, chart or meeting message. Quoted names become titles. Review the inline card. A task can use a new or existing folder. An event uses local time and saves guests without emailing invitations. A chart counts decisions and actions by speaker. A spreadsheet lists the extracted entries. Presentations use one slide per line after the cover. Message sends to the current meeting as the host. Only the host gets the draft, but the original @Scout request is shared in chat.
- Use Recap → Continue in Scout and select a destination. Tasks, calendar and mail open editable forms. Mail requires a connected account. Create document saves local content when clicked. The Scout draft is unsent. Recap is tab session data with manual export.

## Review and permissions

Type `@Scout` or `@Briq` in meeting chat. For voice, invite Scout and say “Hey Scout” or “Hey Briq” with speech sharing enabled. Other participants can hear spoken requests. Captions and recordings can also contain them. Type sensitive requests privately.

| Example | What happens after review |
| --- | --- |
| Show the dashboard | The Home dashboard opens for you. A named dashboard must identify one chart or spreadsheet. |
| Open Calls and Meetings | Calls opens the CRM call list. Meetings opens the meeting hub. You can preview up to four views. |
| Search CRM for Noah | Scout uses the same navigation controls as fullscreen Call. Search results stay in the preview. |
| Present Home | Preview the page first. Choose **Present…** and select the surface the room should see. Check for sensitive information before sharing. |
| Privately create a folder then make a note | Your workspace opens the normal Scout composer with the request ready for review. You can include meeting context. Send to start, then use your normal approval settings. Minimize to keep the chat open. |
| Describe my camera | Scout attaches one still from your active camera to a private draft. “Describe my screen” opens the browser picker and releases the capture after one image. |
| Mute Maya, admit Nora, lock meeting, start transcription | Each command requires a host review. Names must match a single participant. Existing room rules still apply. |
| Call Marta | A host reviews a matching direct conversation and confirms a Briq invitation to the current meeting. This does not dial a phone number. |
| Create a new meeting | Reserve a new room and choose whether to open its lobby. Your existing call stays connected. |

The meeting service directs reviews to the requester. Each token can be used once, expires after a minute and is scoped to the participant and Scout session. The service rechecks host status and voice permissions. The client verifies the reviewed participant list again. The room server enforces host permissions on the actual controls.

## Present with Scout

Invite Scout, then open **People → Present with Scout** as the host. You can also say “Hey Scout, show us a dashboard of this quarter’s sales” or type “@Scout present slides to everyone”. Review the title, measure, rows or slide text, and the narration option. **Present to everyone** publishes that selection to the room, including later arrivals. A viewer can save or download a copy. Stopping the presentation does not delete copies.

- Choose a native chart, a sheet’s first visible tab, a native slide deck, the meeting recap or manual input. Quarterly grouping uses calendar quarters and dates in YYYY-MM-DD format. Check both columns before presenting. Source changes require a new review.
- A dashboard shows one series with up to 100 points. Ask “Which month had the highest sales?”, “Highlight May” or “Switch to a line chart”. Host selections and view changes update the shared stage. Guests can ask questions and inspect values independently.
- A deck supports up to 40 text slides. “Next slide”, “Previous slide” and “Show slide 3” change the room’s slide. Slide text is shared without embedded media, custom layouts or speaker notes. Use ordinary screen sharing when the exact visual layout matters. The combined presentation must fit within 32 KB.
- Each viewer controls full screen and minimize. Download CSV or PowerPoint, or save an editable copy to Artifacts in an available workspace. If the PowerPoint exporter is unavailable, download provides a text copy. Say “Stop presenting” or use the host button to clear the stage.

## Boundaries

The participant uses shared chat, notes and consented caption events. It synthesizes one clip per spoken turn. A persistent macOS worker warms up on server start. Slow synthesis falls back to the browser after 1.6 seconds for short replies or 3.5 seconds above 100 characters. The timeout excludes recognition, question answering, audio device startup and transport. Voice quality depends on the platform. The service does not provide full-duplex audio streaming.

Without a key, meeting answers use local calculations and extracts. The optional `MEETING_SCOUT_KEY` enables model answers and provider transcription in the preview. This sends shared data to the provider. The hosted meeting process uses its own provider credentials and `SYNCHRONOUS_MODELS` list. A configured `SYNCHRONOUS_MEETING_ASK_MODEL` overrides that list on the meeting server. Align provider access and model configuration with the workspace for comparable automatic routing.

Public answers use the shared Scout handler with tools disabled. Each speaker has a separate history of up to four exchanges. Removing Scout or leaving clears this follow-up history. Room chat, transcripts and archived materials have their own retention. Private tools need a signed-in, same-origin workspace. Private chat history follows normal Scout settings. Automated tests use simulated recognition, model responses and media devices. A real meeting is needed to evaluate microphone recognition, device prompts and audio quality.

## Tests

Run `node tests/meeting-scout-stage.cjs` for local host, guest and late-join coverage. Set `STAGE_VOICE=1` on macOS to require local speech synthesis and playback. The test injects captions and uses simulated media devices. It checks stage updates, controls, reports, downloads, artifacts and data separation.

Set CHROME_PATH to the Chrome executable and run each test separately with Node. For screenshot captures, set SHOTS to an existing directory. In capture mode the test holds one reply for the Thinking view. Run without SHOTS for timings.

- tests/meeting-scout-commands.mjs checks shared routing, speaker separation, overlapping captions, one-use approvals and revocation.
- tests/meeting-scout-parity.cjs opens separate host and guest profiles with synthetic media. It checks private previews, presentation, admission, moderation, private task completion, camera review, invitation handling, removal during capture and split-view Chat. Outbound invitations use a fixture.
- tests/participant-service.mjs covers room permissions, revocation, long discussions, interruptions and the model adapter.
- tests/participant-voice.mjs measures warm and cold synthesis on macOS.
- tests/participant-plan.mjs checks organizer authorization and persistence.
- tests/participant-schedule.cjs schedules a meeting, clears browser storage, and checks lobby and join behavior.
- tests/participant-actions.cjs creates disposable local records and tests missing mailbox handling.
- ARTIFACTS_ONLY=1 node tests/participant.cjs exercises the meeting reader in both themes with a simulated mailbox and local test data.
- tests/participant.cjs checks two browser clients, speaker states, permission checks, reports, inline drafts, simulated mail delivery, workspace reload, handoff, reconnect and recap.

Before release test real microphones, provider latency, overlapping speech, physical phones, noisy rooms, and extended disconnections.

## Invite reliability

Use @Scout join in meeting chat. Explicit requests such as “Could you hop on this call?” and “Invite @Scout to this meeting” also work. Guests request approval. Use Participants → Invite Scout if a phrase is ambiguous. A transient failure gets two retries in the same session and then a manual Retry button. Run node tests/participant-invites.mjs and INVITE_ONLY=1 node tests/participant.cjs to exercise these paths.

## Hosted release

Deploy the same Git revision to the workspace and the separate meeting service. The Vercel workspace checks the configured host’s /api/meeting-settings for participant support before loading the controls. The meeting service runs meeting-server.mjs with its existing proxy secret, HTTPS origin, archive directory, relay and model configuration. Keep the archive volume and environment intact. Drain ongoing calls before restarting this stateful service. Hosted replies use browser speech synthesis. No Swift runtime is required on the host.

Run node tests/participant-host.mjs to check the standalone server. Check the settings response for participant=true on both domains after rollout. Test a disposable host and guest with separate browsers before relying on live speech.
