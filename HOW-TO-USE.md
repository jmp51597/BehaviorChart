# Behavior Chart: How to Use the App

## 1. Add a student

Only a name is required; everything else can be filled in later.

1. On **My students**, tap **+ Add student**.
2. Fill in **Name**. Optional: **Student ID** (the school's ID), **Description** (notes shown above the chart), **Goal** and **Goal duration** (for example, "Stay in seat" for 4 weeks).
3. **Parents / guardians** (optional): type the parent's email. Leave **Email them a link to view the chart** checked to invite them now. Separate several emails with commas.
4. Tap **Save student**. If you invited a parent, tap **Open invite email** to send the link, or **Copy link** to text it instead.

## 2. Set up the chart

New students start with one **Subject** row and one **Behavior** column; rename and add to them before you start rating.

1. Open the student and tap **Edit student**.
2. Under **Subjects (down the left side)**, rename "Subject" to your first time block, like "Morning Work". Tap **+ Add subject** for each one after that, like Math, Reading and Recess.
3. Under **Behaviors (across the top)**, rename "Behavior" to what you're tracking, like "Stay in Seat". Tap **+ Add behavior** for more.
4. Reorder with the arrows, or remove with **×**.
5. Tap **Save changes**.

You can change these anytime. If you rename or remove one, its past ratings stay saved but are hidden from the chart.

## 3. Fill in the chart

Tap a box to rate it; every change saves right away.

1. Tap a student to open today's chart.
2. Tap a box to rate it. Each tap moves to the next rating: happy, then okay, then tough, then empty.
3. Type in a row's **note** box. It saves when you tap away.
4. Use **‹ / ›** to fill in or fix past days, and **Back to today** to return. Future days are locked.
5. **Skip this day** marks absences, no school, field trips or testing days. Skipped days don't count in progress. **Undo skip** brings back any ratings you'd already entered.

To change the goal, tap **Edit goal** on the chart page. Old goals are kept in the student's history.

## 4. Add another teacher

Every teacher on a student sees and edits the same chart.

1. Open the student, then tap **Edit student**.
2. Under **Teachers**, type their email and tap **✉ Invite**. Your email app opens with the link.
3. They open the link and tap **Create account** using that exact email. If they already have an account, they just log in. The student then shows up in their list.

Good to know:

- Each teacher link works **once**. **Cancel** takes back an invite that hasn't been used.
- **Remove** takes another teacher off a student, and **Remove me** takes yourself off. The last teacher can't be removed.

## 5. Give parents access

Parents get a read-only view of their own child, through an invite link.

1. Open the student, then tap **Edit student**.
2. Under **Parents / guardians**, add their email, then tap **✉ Email parents a link to view the chart**.
3. The parent opens the link and taps **Create account** using that exact email.

What parents see:

- **My child**, with their child's chart, goal, notes, skipped days and progress.
- Nothing they can change.
- More than one child on the same account, with a separate invite for each.

## 6. Progress and updates

The chart page tracks how the student is doing over time and helps you send updates to parents.

- **Progress** shows the share of happy ratings, days charted, the best day, and a chart over time. View **Goal period**, **Last 2 weeks** or **Last 30 days**. **Show as a table** gives the day-by-day numbers.
- **✉ Email this update** writes a summary you can edit and send from your email app.
- **Progress update reminders** (in **Edit student**): pick every week, 2 weeks or month. A "Parent update due" badge shows on your home page when it's time. **Send update** fills in the parents' emails for you.

## Things to tell people

- **Use the email the invite was sent to.** Otherwise the link won't work.
- **One account means one role.** A teacher who's also a parent needs a second email.
- **Save the app to your phone's home screen.** In Safari, tap Share, then Add to Home Screen. In Chrome, tap ⋮, then Add to Home screen. On an iPhone, log in once inside the home screen app.

## Setting up the first teacher (admin)

Roles only come from invites, so the very first teacher account is set up by hand in the [Firebase console](https://console.firebase.google.com/project/behaviorchart-de09c/firestore/data):

1. Create an account in the app. The "Your account isn't set up yet" screen shows its account ID.
2. In Firestore, open **users → + Add document**. Document ID = that account ID.
3. Add a field `role` (string) = `teacher`, with no spaces before or after.
4. Log out of the app and back in.
