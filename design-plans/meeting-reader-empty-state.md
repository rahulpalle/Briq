# Make the meeting reader show only real materials

Written against: `09b92376c6eae34eb7bddb269fbfe04e023e9e7e` plus the current uncommitted Meetings reader changes in `meetings.js`, `agenda-preview.css`, and `tests/meeting-attendance.cjs`.

## Evidence chain

- Surface: Meetings reader at `/meetings`, `.call-hub.reading-meeting`, especially a meeting with no recording player.
- Problem: The no-recording reader shows six material headings with `0` counts, floats that block in the vertical center of the pane, and pushes people / duration / time to the far edge of a full-width header. The result reads as an unfinished dashboard.
- Design evidence:
  - `meetingSections()` already treats a zero count as empty by hiding the section body (`meetings.js` lines 109–110; `.meeting-section-body[hidden]` in `agenda-preview.css`).
  - The meetings list keeps title, people, duration, and time in one row. The reader clones those same stats into `.meeting-reader-header`.
  - The recording reader starts content under the sticky header. The no-recording reader currently centers leftover content with `margin-top:auto` / `margin-bottom:auto`.
  - Rendered empty reader: Untitled meeting, six zero rows, large empty bands above and below, stats detached from the title.
- Owner: `meetingSections()` and `inspect()` in `meetings.js`; `.reading-meeting` and `.meeting-reader-header` rules in `agenda-preview.css`.
- Scope and affected surfaces: Meetings reader with and without a recording; `tests/meeting-access.cjs`; `tests/meeting-attendance.cjs`.
- Uncertainty: After empty sections are hidden, a meeting with no materials will show the header and the action row only. Do not invent empty-state copy in this change.

## Design decision

Repair the existing reader. Show a material section only when it has content. Start the inspector under the header in both recording and no-recording states. Keep the cloned attendance, duration, and time beside the title. Leave the recording player, rename field, roster popover, and Call again / Share meeting / Add tag actions unchanged.

## Reuse

- Count hiding already in `meetingSections()` `updateCounts`.
- Existing `[hidden]{display:none!important}` in `style.css`.
- Existing reader header composition: back button, title, cloned `.meeting-count`, `.meeting-length`, and `time`.
- Exemplar: Meetings list row grouping in `meetingSummary()`; recording reader top alignment under `.meeting-reader-header`.

No new primitive.

## Changes

1. `meetings.js` — `meetingSections()`
   - Change: In `updateCounts`, set `hidden` on the section (`slots[key].closest('section')`), not only on `.meeting-section-body`. Keep writing the numeric count for sections that remain visible.
   - Preserve: Count math, archive loading, and showing a section as soon as its count becomes greater than 0.
   - Verify: A section with count 0 is absent. A section with count greater than 0 still shows its heading, count, and body.

2. `agenda-preview.css` — `.meeting-sections`
   - Change: Hide a column that has no visible `section`. Replace `.reading-meeting .meeting-sections>div{display:grid;grid-template-rows:subgrid;grid-row:span 3}` with a simple column stack so hidden sections do not leave empty tracks. If only one column still has visible sections, let that column use the available width.
   - Preserve: Two-column layout when both columns have visible sections. Narrow-container single-column rule at `max-width:440px`.
   - Verify: Remaining sections stack without blank rows or a vacant second column.

3. `agenda-preview.css` — no-recording inspector
   - Change: Delete:
     - `.reading-meeting .call-inspector:not(:has(.meeting-player))>:first-child{margin-top:auto}`
     - `.reading-meeting .call-inspector:not(:has(.meeting-player))>:last-child{margin-bottom:auto}`
   - Preserve: Inspector `min-height`, recording preview width, and action-row styling.
   - Verify: With no `.meeting-player`, the first inspector child starts just below `.meeting-reader-header`.

4. `agenda-preview.css` — `.meeting-reader-header h2`
   - Change: Stop `h2` from growing across the header. Use `flex:0 1 auto` and keep `min-width:0` so the title field stays beside the cloned people, duration, and time.
   - Preserve: Title input width, rename behavior, roster toggle, tag chips, and truncation of long provider titles.
   - Verify: People count, duration, and time sit immediately after the title control, including on a wide desktop viewport.

5. `tests/meeting-access.cjs` and `tests/meeting-attendance.cjs`
   - Change: Assert only visible section headings. In the attendance empty-reader check, replace the vertical-centering assertion with a top-alignment assertion: the first inspector child starts near the header, and the action row follows the remaining content.
   - Preserve: Player, roster, rename, share, and no-empty-player assertions.
   - Verify: Both test files pass.

## Scope

- Inherit: Meetings reader opened from Directory and other meeting periods.
- Verify: Reader with a recording; reader with only artifacts; reader with no materials; light and dark theme; widths 1280, 860, and 480.
- Exclude: Meetings list, call stage, Scout, tab bar, new empty-state copy, and recording-player redesign.

## Validation

- Product: Open a finished meeting with no recording. The page shows the title and stats together, only materials that exist, and the action row under the header.
- Interface: Repeat with a recorded meeting and confirm the player still leads. Confirm rename, roster, Call again, Share meeting, and Add tag still work. Check 1280, 860, and 480 widths.
- System: Empty sections stay hidden through the existing count updater. No second materials layout.
- Repository:
  - `node tests/meeting-attendance.cjs`
  - `node tests/meeting-access.cjs`
  Expected: both exit 0.

## Stop conditions

- Stop if hiding empty sections would also hide a section whose body is still loading and later receives content, unless `updateCounts` reveals it when the count changes.
- Stop if header grouping breaks the roster popover anchor or tag-chip insertion.
- Stop if the recording player no longer appears above the sections.

## Design documentation

- After acceptance and validation: none. No current design documentation governs this surface.
