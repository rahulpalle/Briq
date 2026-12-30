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
- Ask @Scout to draft an email with next steps. The host gets a private inline card in meeting chat. It uses extracted decisions and commitments or explicit wording after “saying”. Check the content and recipients before sending. Only Send writes to a connected mailbox. Cards are excluded from chat exports. The host’s workspace automatically saves the draft under Meetings → select the meeting → Artifacts. Closing a card leaves the saved copy in place.
- The file preview shows its title and status. Draft becomes Sent after successful delivery or Created after successful creation. An ambiguous mail response is marked Unconfirmed. Check your mailbox before trying again. Email, message, task and event cards use document snapshots. Editing a snapshot does not send, reschedule or update the original. Documents, notes, presentations, sheets and charts use their own editors. Scout’s chat reports also save as sheets and charts. A standalone call without a meeting entry saves files in the workspace until the room is associated with a meeting.
- Ask for a task, event, document, note, spreadsheet, presentation, chart or meeting message. Quoted names become titles. Review the inline card. A task can use a new or existing folder. An event uses local time and saves guests without emailing invitations. A chart counts decisions and actions by speaker. A spreadsheet lists the extracted entries. Presentations use one slide per line after the cover. Message sends to the current meeting as the host. Only the host gets the draft, but the original @Scout request is shared in chat.
- Use Recap → Continue in Scout and select a destination. Tasks, calendar and mail open editable forms. Mail requires a connected account. Create document saves local content when clicked. The Scout draft is unsent. Recap is tab session data with manual export.

## Boundaries

The participant uses shared chat, notes and consented caption events. It synthesizes one clip per spoken turn. A persistent macOS worker warms up on server start. Slow synthesis falls back to the browser after 1.6 seconds for short replies or 3.5 seconds above 100 characters. The timeout excludes recognition, question answering, audio device startup and transport. Voice quality depends on the platform. The service does not provide full-duplex audio streaming.

The preview uses local extraction without a model key. An optional MEETING_SCOUT_KEY enables the existing meeting Q&A provider for active Scout and provider transcription where supported. That sends meeting data to the provider. Tests use fixtures and never require a key. This is separate from full workspace intelligence. Automated tests use fake media devices and simulated recognition results. They establish software playback, not physical audibility or live recognition accuracy.

## Tests

Set CHROME_PATH to the Chrome executable and run each test separately with Node. For screenshot captures, set SHOTS to an existing directory. In capture mode the test holds one reply for the Thinking view. Run without SHOTS for timings.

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
