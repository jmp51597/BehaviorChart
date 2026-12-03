# Behavior Chart App — Notes & Requirements

Raw idea + reference material, captured in one place.

## Core concept
- A digital behavior chart for a student, shared between multiple teachers who work with that student (so they're all logging to the same record, not separate ones).
- Parents get view-only access — they can look throughout the day but not edit.
- Built for kids who need behavior support (e.g. behavior intervention plans).

## Home experience
- A teacher's home page lists all of her students.
- Click into a specific child to view/edit their chart.
- Parents only ever get the viewer version — no edit controls.

## Chart structure (informed by paper/TPT reference charts — see reference/ folder)
Reference charts (paper behavior charts from Teachers Pay Teachers, incl. "Student's Daily Behavior Chart" by Kelly Marini) use a grid:
- Rows = time blocks / subjects across the day (e.g. Morning Work, Morning Meeting, Math, Reading, Writing, Science/Social Studies, Recess, Lunch).
- Columns = behavior/skill categories being tracked (e.g. Listen to Teacher, Quiet Worker, Raise Hand, Stay in Seat, Finish Work).
- One rating per row x column cell.
- Categories should be customizable per kid — some kids might track "work completion" vs. "behavior" as the two categories, others might want a finer breakdown. This matches the "customizable per kid" note below.
- Some reference versions use a color-coded clip-chart style (green/yellow/blue/red zones) as a weekly view instead of a period-by-period grid — worth deciding whether to support one interaction model or both.
- A notes column per period/row for free-text teacher comments shows up in some reference charts too.

## Rating scale
- Three-point rating system: sad / neutral / happy face (or thumbs down / neutral / thumbs up) per the reference charts and original idea.

## Recording behavior
- Pings/reminders to prompt the teacher to record behavior for specific time blocks throughout the day (matches the period-based grid — a ping per row/period).

## Reports & goals
- Monthly reports generated from tracked data (trends over time).
- Set goals for kids — reference charts define reward thresholds (e.g. 20-24 smileys in a day = sticker/coloring sheet, 25-30 = 10 minutes free time). Goals should likely be customizable per kid, similar to categories.

## Parent engagement
- Daily notification to parents encouraging them to check the chart, to keep them involved.
- Possible chat feature between teacher and parent (nice-to-have, not core).

## Inspiration
- Look at the Class Dojo app for UX ideas (points/rewards, parent communication, etc.).

## Open questions to resolve before building
- Grid-per-period vs. clip-chart-per-day as the core interaction model (or support both, configurable per kid).
- Exact set of default categories, and how a teacher customizes them per kid.
- Whether goals/rewards are a fixed threshold system (like the paper chart) or teacher-defined per kid.
- Whether the "ping" for recording behavior is a push notification, an in-app banner, or something else.

## Data model (Firestore)

### `users/{uid}`
One doc per account. The doc ID is the Firebase Auth UID.
- `name` (string): display name, e.g. "Ms. Test"
- `role` (string): `"teacher"` or `"parent"`

### `students/{studentId}`
One doc per child.
- `name` (string): the student's name
- `studentId` (string): the school's ID for the student, entered by the teacher (doc ID is auto-generated; this is just a field)
- `description` (string): free-text notes about the student, shown above the chart
- `goal` (string): the student's current goal, shown above the chart
- `goalDuration` (map, optional): `{ amount: 4, unit: "weeks" }`; unit is `"days"`, `"weeks"` or `"months"`
- `goalStart` / `goalEnd` (`YYYY-MM-DD` strings, optional): first and last day of the goal. Start is the day the student was added; end is computed from the duration (a 1-week goal from Monday ends Sunday). Only present when a duration was given. Teachers can change the goal, duration and start date from the chart page ("Edit goal").
- `goalUpdatedBy` (UID) and `goalUpdatedAt` (timestamp): who last edited the goal from the chart page, and when
- `goalHistory` (array of maps, optional): past goals, added when the goal text is changed, or when a new round of the same goal starts after the old one ended. Each entry has `goal`, `replacedOn` (`YYYY-MM-DD`), `replacedBy` (UID) and, if it had one, `goalDuration` / `goalStart` / `goalEnd`. Shown in **Goal history** at the bottom of Progress (oldest entry last), where each past goal can be viewed again and downloaded as a PDF. A past goal without dates runs from the previous goal's `replacedOn` to the day before its own `replacedOn`.
- `createdBy` (UID) and `createdAt` (timestamp): which teacher added the student, and when
- `teacherIds` (array of UIDs): teachers who can view and edit this chart
- `teacherInvites` (map, optional): teacher invites not used yet, keyed by invite code: `{ email, invitedBy, invitedOn }`. Removed when the invite is used or cancelled.
- `parentIds` (array of UIDs): parents who can view (read-only)
- `periods` (array of strings): rows of the grid, e.g. `["Morning Work", "Math", "Recess"]`
- `categories` (array of strings): columns of the grid, e.g. `["Listen to Teacher", "Stay in Seat"]`
- `updatedBy` (UID) and `updatedAt` (timestamp): who last saved the student from the Edit student screen, and when
- Teachers can change the name, student ID, description, rows (`periods`) and columns (`categories`) from the chart page ("Edit student"). Rows and columns can be added, renamed, reordered and removed; names must be non-blank, unique (ignoring case) and can't contain `__`. Ratings are keyed by name, so renaming or removing a row/column leaves past ratings in the day docs but hides them from the chart.
- Students added from the teacher home start with one placeholder row "Subject" and one column "Behavior" for the teacher to rename and add to (see `DEFAULT_PERIODS` / `DEFAULT_CATEGORIES` in `src/main.js`), and the adding teacher as the only teacher.

### `students/{studentId}/days/{YYYY-MM-DD}`
One doc per student per day (one read loads the whole day's grid).
- `ratings` (map): key is `"<period>__<category>"`, value is `0` (sad), `1` (neutral) or `2` (happy)
- `notes` (map): key is the period, value is the teacher's note for that row
- `updatedBy` (UID) and `updatedAt` (timestamp): who saved last, and when

### Sharing a student with other teachers
- **Edit student → Teachers** lists everyone in `teacherIds` (name/email from `users/{uid}`; the app now saves `email` on the user doc at log-in so it can show it), plus invites that haven't been used yet. Changes here save right away (not on "Save changes").
- **Invite:** type one email → creates `invites/{code}` with `kind: "teacher"` and adds `teacherInvites[code]` on the student, then opens the teacher's email app with the link. Inviting the same email again reuses the same link ("Resend"). "Cancel" deletes the invite and the entry.
- **Accepting:** same link and email check as parent invites. A teacher invite adds the UID to `teacherIds`, removes the `teacherInvites` entry, and creates `users/{uid}` with `role: "teacher"` if the account is new. Parent accounts are refused. Teacher links work once (an old link can't undo a removal).
- **Remove** takes another teacher off; **Remove me** takes yourself off and goes home. The last teacher can't be removed. Ratings stay either way.
- Invite links have no expiry yet.

### Skipped days
- "Skip this day" on the chart page marks a day as not counting, with a reason: student absent/sick, teacher absent/sick, no school, field trip/special event, testing day, or other (other needs a note). Optional note for the rest.
- Saved on the day doc as `skipped: { reason, note, by, at }` (`reason` is one of `student-absent`, `teacher-absent`, `no-school`, `special-event`, `testing`, `other`). "Undo skip" deletes the field.
- A skipped day hides the grid behind a banner. Ratings already entered stay saved and come back on undo.
- Progress leaves skipped days out of every number (happy share, days charted, best day). They show as a hatched column in the chart and "Skipped: reason" in the table, and the Days charted tile says how many were skipped.

### Parents: invites, viewing, update reminders
- **Add student** has an optional Parents / guardians section: parent email(s), "Email them a link to view the chart online" (on by default), and "Remind me to send them progress updates" (every week / 2 weeks / month).
- Saving with an invite creates `invites/{code}` (random 32-character code): `studentDocId`, `studentName`, `emails` (lowercase), `createdBy`, `createdAt`, later `acceptedBy` (UIDs) and `lastAcceptedAt`. The teacher then gets an "Open invite email" step (their own email app, via `mailto:`) or "Copy link". The link is `<app address>?invite=<code>`.
- **Edit student** can change parent emails and reminder frequency, shows how many parent accounts are linked, and can send a fresh invite.
- **Accepting:** opening the link remembers the code (sessionStorage) through sign-up/log-in. After sign-in the app checks the invite exists and that the account's email is one it was sent to, creates `users/{uid}` with `role: "parent"` if missing (a teacher account is refused), adds the UID to the student's `parentIds`, and records it on the invite.
- **Parent view:** lists students whose `parentIds` include them; opens the same chart page read-only. Teacher-only controls carry the `teacher-only` class and are hidden by `body.parent-mode`; the grid and notes are disabled. Parents see goal, days, skipped days and Progress.
- **Update reminders:** stored on the student as `parentEmails` (array) and `parentUpdates: { frequency, startedOn, lastSentOn }`. An update is due one interval after `lastSentOn` (or `startedOn` if none sent). Due students get a "Parent update due" badge on the teacher home and a banner in Progress; "Send update" opens the email panel (2-week range, or 30 days for monthly) with the parent emails filled in, and opening it in the email app sets `lastSentOn` to today. The email panel always pre-fills the parent emails.
- **Still needed:** the hosting and security rules are ready (see "Putting the app online") but have to be deployed once. Automatic emails (no teacher click) would need the Firebase Blaze plan plus the Trigger Email extension or a scheduled Cloud Function.

### Emailing a progress update
- "✉ Email this update" in the Progress section builds a plain-text summary of the range on screen: goal and its dates, happy share, days charted/skipped, best day, a trend line (first half vs second half of charted days, ±5 points), every school day, and teacher notes (newest first).
- The teacher adds recipients, can edit the subject and text, then "Open in email app" opens their own email program through a `mailto:` link. Nothing is sent by the app itself, and no email addresses are saved.
- `mailto:` links get cut off in many email apps past ~2,000 characters, so long updates are copied to the clipboard and the email opens with a "paste here" line. "Copy text" works for pasting anywhere (Gmail, a parent app, etc.).
- Possible upgrade: send directly from the app (HTML email with the chart) using the Firebase "Trigger Email" extension or a Cloud Function. Needs the Blaze plan and an email provider.

### Past days and progress (chart page)
- ‹ / › buttons move the chart one day at a time; "Back to today" jumps back. Teachers can fill in or fix past days; future days are blocked.
- The Progress section loads `students/{id}/days` for a range (Goal period, Last 2 weeks, Last 30 days) with one query on the doc ID (`YYYY-MM-DD`), so dates sort correctly as strings. Goal period runs from `goalStart` to `goalEnd` (or today, whichever is first) and is the default when the student has goal dates.
- Shows three stat tiles (share of rated boxes that were happy, days charted out of school days, best day), a column chart of happy share per school day (Mon–Fri, plus weekend days only if they have ratings; uncharted days get a gray dash), and a table view. Clicking a column or table row opens that day.
- "Happy share" = happy ratings ÷ all ratings saved that day (unrated boxes don't count against the student). Ratings left over from renamed/removed rows or columns still count here, but not in the daily tally at the top of the chart.

### Test data
- Teacher test user: `teacher@test.com`
- Parent test user: `parent@test.com`
- Test student: `students/test-student`

## Putting the app online (Firebase Hosting + security rules)
- **To publish:** double-click `Put app online.cmd` in this folder (or run `npm run deploy` after `npx firebase login`). The first time it opens a browser to sign in with the Google account that owns the Firebase project. It builds the app and uploads it plus `firestore.rules`. Run it again after any change.
- **Address:** https://behaviorchart-de09c.web.app (also behaviorchart-de09c.firebaseapp.com). Invite links made from there use that address, so they work for anyone.
- Files: `firebase.json` (hosting serves `dist/`; rules file), `.firebaserc` (project `behaviorchart-de09c`), `firestore.rules`. `firebase-tools` is a dev dependency.
- **What the rules allow** (`firestore.rules`):
  - Students and their days: teachers in `teacherIds` read and write; parents in `parentIds` read only; nobody else.
  - A teacher can add a student only with themselves as the sole teacher. A change by teachers must leave at least one teacher. Nobody can delete a student.
  - `users/{uid}`: you can read your own; teachers can read others (for names on shared students). You can change your own doc but never your `role`.
  - **Roles only come from invites:** a new `users` doc must carry `viaInvite` = an invite sent to that account's email, and its role must match the invite kind. Teacher accounts with no invite still have to be made by hand in the Firebase console (as before).
  - **Joining a student:** a parent can add only themselves to `parentIds` and a teacher only themselves to `teacherIds`, and only with `joinInvite` set to an invite for that student, that email and that kind. Teacher invites must not have been used yet.
  - `invites/{code}`: anyone signed in can read one invite by its code (the code is the secret), nobody can list them. Only a teacher on the student can create or delete one. Only an invited email can mark it accepted.
- **Tested:** `tests/rules.test.js` checks the rules against the Firestore emulator (a fake local database). Double-click `Run tests.command` to run it; results go to `test-results.txt`. If something that used to work says "Missing or insufficient permissions" after deploying, the old rules can be restored in the Firebase console → Firestore → Rules (it keeps a history).
- Known gap: Firebase doesn't verify email addresses on sign-up, so someone who gets hold of an invite link could create an account with the invited email before the real person does. Turning on email verification would close this.
