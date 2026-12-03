import { auth, db } from "./firebase.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  collection,
  query,
  where,
  getDocs,
  addDoc,
  arrayUnion,
  arrayRemove,
  deleteDoc,
  deleteField,
  documentId,
  serverTimestamp
} from "firebase/firestore";

// ----- Elements -----
const header = document.querySelector("#app-header");
const whoamiEl = document.querySelector("#whoami");
const emailInput = document.querySelector("#email");
const passwordInput = document.querySelector("#password");
const statusEl = document.querySelector("#status");
const studentListEl = document.querySelector("#student-list");
const chartTitleEl = document.querySelector("#chart-title");
const chartDateEl = document.querySelector("#chart-date");
const chartGridEl = document.querySelector("#chart-grid");
const chartTotalEl = document.querySelector("#chart-total");
const chartErrorEl = document.querySelector("#chart-error");
const chartBarEl = document.querySelector("#chart-bar");
const addStudentBtn = document.querySelector("#add-student-btn");
const addStudentForm = document.querySelector("#add-student-form");
const addStudentErrorEl = document.querySelector("#add-student-error");
const saveStudentBtn = document.querySelector("#save-student-btn");
const newNameInput = document.querySelector("#new-name");
const newStudentIdInput = document.querySelector("#new-student-id");
const newDescriptionInput = document.querySelector("#new-description");
const newGoalInput = document.querySelector("#new-goal");
const newGoalAmountInput = document.querySelector("#new-goal-amount");
const newGoalUnitSelect = document.querySelector("#new-goal-unit");
const newGoalEndsEl = document.querySelector("#new-goal-ends");
const newParentEmailsInput = document.querySelector("#new-parent-emails");
const newInviteCheck = document.querySelector("#new-invite");
const newUpdatesCheck = document.querySelector("#new-updates");
const newUpdateFrequency = document.querySelector("#new-update-frequency");
const editGoalBtn = document.querySelector("#edit-goal-btn");
const goalForm = document.querySelector("#goal-form");
const goalTextInput = document.querySelector("#goal-text");
const goalAmountInput = document.querySelector("#goal-amount");
const goalUnitSelect = document.querySelector("#goal-unit");
const goalStartInput = document.querySelector("#goal-start");
const goalEndsEl = document.querySelector("#goal-ends");
const goalErrorEl = document.querySelector("#goal-error");
const saveGoalBtn = document.querySelector("#save-goal-btn");

// Starting rows and columns for a new student's chart (from the paper
// reference charts). Teachers will be able to customize these per kid later.
// New students start with placeholders; teachers rename them in Edit student
const DEFAULT_PERIODS = ["Subject"];
const DEFAULT_CATEGORIES = ["Behavior"];

// Parent progress updates (reminders, "Parent update due", "Email this update").
// Turned off for now: the code stays, everything with class "parent-updates" is hidden.
// Set to true to bring it all back.
const SHOW_PARENT_UPDATES = false;
document.body.classList.toggle("show-parent-updates", SHOW_PARENT_UPDATES);

// Rating values stored in Firestore: 0 = sad, 1 = neutral, 2 = happy
const FACES = { 0: "😞", 1: "😐", 2: "😊" };
const FACE_NAMES = { 0: "tough", 1: "okay", 2: "happy" };
// Clicking a cell cycles: empty -> happy -> neutral -> sad -> empty
const NEXT_RATING = { none: 2, 2: 1, 1: 0, 0: "none" };

let currentUser = null;
let currentRole = null; // "teacher" or "parent"
// Student IDs already on this teacher's list, to catch duplicates
let myStudentIds = new Set();
// The student whose chart is open
let currentStudentId = null;
let currentStudent = null;
let currentDateKey = null; // YYYY-MM-DD of the day on screen
let currentDayRef = null;     // Firestore ref for the day on screen
let currentDayRatings = {};   // that day's ratings (shared with the grid)
let currentDaySkipped = null; // { reason, note, by, at } when the day is skipped
let chartToken = 0;        // ignores slow loads after the teacher moves on

// ===== Phase 4: view switching =====

function showView(name) {
  document.querySelectorAll(".view").forEach((section) => {
    section.hidden = section.id !== `view-${name}`;
  });
}

// A date as YYYY-MM-DD in the user's own time zone
function dateKeyOf(d) {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

function todayKey() {
  return dateKeyOf(new Date());
}

// Turns "YYYY-MM-DD" back into a local Date (midnight)
function dateFromKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// Adds months without spilling into the next month (Jan 31 + 1 month = Feb 28/29)
function addMonths(date, months) {
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date;
}

// The last day of a goal that starts on `start` and runs `amount` `unit`s.
// A 1-week goal starting Monday ends the following Sunday.
function goalEndDate(start, amount, unit) {
  const end = new Date(start);
  if (unit === "days") end.setDate(end.getDate() + amount);
  else if (unit === "weeks") end.setDate(end.getDate() + amount * 7);
  else addMonths(end, amount);
  end.setDate(end.getDate() - 1);
  return end;
}

function formatShortDate(d) {
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

// "4 weeks" / "1 day"
function formatDuration(amount, unit) {
  return `${amount} ${amount === 1 ? unit.replace(/s$/, "") : unit}`;
}

// Reads the duration inputs; null when left blank
function readGoalDuration(amountInput = newGoalAmountInput, unitSelect = newGoalUnitSelect) {
  const raw = amountInput.value.trim();
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isInteger(amount) || amount < 1 || amount > 365) return "invalid";
  return { amount, unit: unitSelect.value };
}

// ----- Auth buttons -----
// Phones often add a space after an autofilled email, which Firebase rejects
function typedEmail() {
  const email = emailInput.value.trim().toLowerCase();
  emailInput.value = email;
  return email;
}

// Turn Firebase's error codes into plain words
function authErrorText(err) {
  switch (err.code) {
    case "auth/invalid-email":
    case "auth/missing-email":
      return "That doesn't look like an email address. Check for typos, like a missing @ or .com.";
    case "auth/missing-password":
      return "Type a password.";
    case "auth/weak-password":
      return "Pick a password with at least 6 characters.";
    case "auth/email-already-in-use":
      return "There's already an account with this email. Tap Log in instead.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "The email or password is wrong. If you're new, tap Create account.";
    case "auth/too-many-requests":
      return "Too many tries. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "Couldn't reach the internet. Check your connection and try again.";
    default:
      return err.message;
  }
}

document.querySelector("#signup-btn").addEventListener("click", async () => {
  statusEl.textContent = "";
  try {
    await createUserWithEmailAndPassword(auth, typedEmail(), passwordInput.value);
  } catch (err) {
    statusEl.textContent = authErrorText(err);
  }
});

document.querySelector("#login-btn").addEventListener("click", async () => {
  statusEl.textContent = "";
  try {
    await signInWithEmailAndPassword(auth, typedEmail(), passwordInput.value);
  } catch (err) {
    statusEl.textContent = authErrorText(err);
  }
});

document.querySelector("#logout-btn").addEventListener("click", () => signOut(auth));
document.querySelector("#back-btn").addEventListener("click", () => goHome());

// Teachers go back to their student list, parents to their children
function goHome() {
  if (currentRole === "parent") loadParentHome();
  else loadTeacherHome();
}

// An invite link looks like ...?invite=CODE. Keep the code through sign-up
// or log-in (which can take a few screens), then tidy it out of the address bar.
(function rememberInviteFromLink() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("invite");
  if (!code) return;
  sessionStorage.setItem("pendingInvite", code);
  params.delete("invite");
  const rest = params.toString();
  history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
})();

// Runs on page load and every time the user logs in or out
onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  header.hidden = !user;

  if (!user) {
    currentRole = null;
    document.body.classList.remove("parent-mode");
    passwordInput.value = "";
    statusEl.textContent = "";
    document.querySelector("#invite-banner").hidden = !sessionStorage.getItem("pendingInvite");
    showView("login");
    return;
  }

  whoamiEl.textContent = `Logged in as ${user.email}`;

  // Look up this user's role in users/{uid}
  try {
    const inviteResult = await acceptPendingInvite(user);
    const userSnap = await getDoc(doc(db, "users", user.uid));
    const role = userSnap.exists() ? userSnap.data().role : null;
    currentRole = role;
    document.body.classList.toggle("parent-mode", role === "parent");

    // Keep the email on the account so other teachers can see who is on a student
    if (userSnap.exists() && user.email && !userSnap.data().email) {
      setDoc(doc(db, "users", user.uid), { email: user.email.toLowerCase() }, { merge: true }).catch(() => {});
    }

    if (role === "teacher") {
      await loadTeacherHome(inviteResult);
    } else if (role === "parent") {
      await loadParentHome(inviteResult);
    } else {
      showView("norole");
      // Show which account this is, so it can be matched up in the Firebase console
      const roleNote = userSnap.exists() ? ` Role on file: "${role ?? ""}".` : " No role on file yet.";
      document.querySelector("#norole-account").textContent =
        `Logged in as ${user.email} (account ID ${user.uid}).${roleNote}`;
      if (inviteResult?.error) {
        document.querySelector("#view-norole .lede").textContent = inviteResult.error;
      }
    }
  } catch (err) {
    statusEl.textContent = `Couldn't load your account: ${err.message}`;
    showView("login");
  }
});

// ===== Phase 5: teacher home =====

async function loadTeacherHome(message = null) {
  showView("teacher");
  const messageEl = document.querySelector("#teacher-home-message");
  messageEl.hidden = !message;
  messageEl.classList.toggle("is-error", Boolean(message?.error));
  messageEl.textContent = message ? (message.ok || message.error) : "";
  progressLoaded = false;
  hideAddStudentForm();
  document.querySelector("#invite-step").hidden = true;
  studentListEl.textContent = "Loading…";

  const q = query(
    collection(db, "students"),
    where("teacherIds", "array-contains", currentUser.uid)
  );
  const snap = await getDocs(q);

  studentListEl.textContent = "";
  myStudentIds = new Set();
  if (snap.empty) {
    studentListEl.textContent = "You don't have any students yet. Use \"Add student\" to make your first chart.";
    return;
  }

  snap.forEach((studentDoc) => {
    const card = document.createElement("button");
    card.className = "student-card";
    const { name, studentId, parentUpdates } = studentDoc.data();
    if (studentId) myStudentIds.add(studentId.toLowerCase());
    const initials = document.createElement("span");
    initials.className = "initials";
    initials.textContent = name
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    const label = document.createElement("span");
    label.textContent = name;
    if (studentId) {
      const meta = document.createElement("span");
      meta.className = "student-meta";
      meta.textContent = `ID ${studentId}`;
      label.appendChild(meta);
    }
    if (updateIsDue(parentUpdates)) {
      const badge = document.createElement("span");
      badge.className = "due-badge parent-updates";
      badge.textContent = "Parent update due";
      label.appendChild(badge);
    }
    card.append(initials, label);
    card.addEventListener("click", () => openChart(studentDoc.id));
    studentListEl.appendChild(card);
  });
}

// ----- Add a student -----

function hideAddStudentForm() {
  addStudentForm.hidden = true;
  addStudentBtn.hidden = false;
  addStudentForm.reset();
  addStudentErrorEl.textContent = "";
  newGoalEndsEl.textContent = "";
  newUpdateFrequency.disabled = true;
}

newUpdatesCheck.addEventListener("change", () => {
  newUpdateFrequency.disabled = !newUpdatesCheck.checked;
});

// Live preview of when the goal would end, starting today
function updateGoalEndsPreview() {
  const duration = readGoalDuration();
  if (!duration || duration === "invalid") {
    newGoalEndsEl.textContent = "";
    return;
  }
  const end = goalEndDate(dateFromKey(todayKey()), duration.amount, duration.unit);
  newGoalEndsEl.textContent = `Starts today, ends ${formatShortDate(end)}`;
}
newGoalAmountInput.addEventListener("input", updateGoalEndsPreview);
newGoalUnitSelect.addEventListener("change", updateGoalEndsPreview);

addStudentBtn.addEventListener("click", () => {
  addStudentForm.hidden = false;
  addStudentBtn.hidden = true;
  newNameInput.focus();
});

document.querySelector("#cancel-student-btn").addEventListener("click", hideAddStudentForm);

addStudentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = newNameInput.value.trim();
  const studentId = newStudentIdInput.value.trim();

  if (!name || !studentId) {
    addStudentErrorEl.textContent = "Please fill in both the name and the student ID.";
    return;
  }
  if (myStudentIds.has(studentId.toLowerCase())) {
    addStudentErrorEl.textContent = `You already have a student with ID ${studentId}.`;
    return;
  }
  const duration = readGoalDuration();
  if (duration === "invalid") {
    addStudentErrorEl.textContent = "Goal duration should be a whole number from 1 to 365.";
    return;
  }
  if (!newParentEmailsInput.checkValidity()) {
    addStudentErrorEl.textContent = "One of the parent email addresses doesn't look right. Separate several with commas.";
    return;
  }
  const parentEmails = parseEmails(newParentEmailsInput.value);
  if (newUpdatesCheck.checked && !parentEmails.length) {
    addStudentErrorEl.textContent = "Add a parent email to get progress update reminders.";
    return;
  }
  const parentFields = {};
  if (parentEmails.length) parentFields.parentEmails = parentEmails;
  if (newUpdatesCheck.checked) {
    parentFields.parentUpdates = { frequency: newUpdateFrequency.value, startedOn: todayKey(), lastSentOn: null };
  }
  const sendInvite = parentEmails.length > 0 && newInviteCheck.checked;

  // Duration fields are only saved when there's one; otherwise left off
  const goalFields = {};
  if (duration) {
    const start = todayKey();
    goalFields.goalDuration = duration;
    goalFields.goalStart = start;
    goalFields.goalEnd = dateKeyOf(goalEndDate(dateFromKey(start), duration.amount, duration.unit));
  }

  saveStudentBtn.disabled = true;
  saveStudentBtn.textContent = "Saving…";
  try {
    const studentRef = await addDoc(collection(db, "students"), {
      name,
      studentId,
      description: newDescriptionInput.value.trim(),
      goal: newGoalInput.value.trim(),
      ...goalFields,
      ...parentFields,
      teacherIds: [currentUser.uid],
      parentIds: [],
      periods: DEFAULT_PERIODS,
      categories: DEFAULT_CATEGORIES,
      createdBy: currentUser.uid,
      createdAt: serverTimestamp()
    });
    let invite = null;
    if (sendInvite) invite = await createInvite(studentRef.id, name, parentEmails);
    await loadTeacherHome();
    if (invite) showInviteStep(name, parentEmails, invite.link);
  } catch (err) {
    addStudentErrorEl.textContent = `Couldn't save the student: ${err.message}`;
  } finally {
    saveStudentBtn.disabled = false;
    saveStudentBtn.textContent = "Save student";
  }
});

// ===== Phase 6: the chart grid =====

// Opens a student's chart on one day (today unless a YYYY-MM-DD is given).
// Reloads the student, and the progress chart when the student changes.
async function openChart(studentId, dateKey = todayKey()) {
  showView("chart");
  chartErrorEl.textContent = "";
  chartGridEl.textContent = "Loading…";
  const switchingStudent = studentId !== currentStudentId || !progressLoaded;
  const token = ++chartToken;

  const studentSnap = await getDoc(doc(db, "students", studentId));
  const student = studentSnap.data();

  const dayRef = doc(db, "students", studentId, "days", dateKey);
  const daySnap = await getDoc(dayRef);
  const day = daySnap.exists() ? daySnap.data() : {};
  if (token !== chartToken) return;

  chartTitleEl.textContent = student.name;
  currentStudentId = studentId;
  currentStudent = student;
  currentDateKey = dateKey;
  hideGoalForm();
  showAbout(student);
  showDay(dateKey);
  if (switchingStudent) {
    progressRange = student.goalStart && student.goalEnd ? "goal" : "14";
    loadProgress();
  }

  currentDayRef = dayRef;
  currentDayRatings = { ...(day.ratings || {}) };
  currentDaySkipped = day.skipped || null;
  hideSkipForm();
  renderGrid({
    student,
    ratings: currentDayRatings,
    notes: { ...(day.notes || {}) },
    dayRef,
    editable: currentRole === "teacher"
  });
  showSkipState();
  showUpdateDue();
}

// Description and goal boxes above the grid. The description hides when
// empty; the goal box always shows so a teacher can set or edit the goal.
function showAbout(student) {
  const description = (student.description || "").trim();
  const goal = (student.goal || "").trim();
  const durationText = goalDurationText(student);
  document.querySelector("#chart-description").textContent = description;
  document.querySelector("#chart-goal").textContent = goal;
  document.querySelector("#chart-goal").hidden = !goal;
  document.querySelector("#chart-goal-duration").textContent = durationText;
  document.querySelector("#chart-goal-empty").hidden = Boolean(goal || durationText);
  document.querySelector("#chart-description-wrap").hidden = !description;
  editGoalBtn.textContent = goal || durationText ? "Edit goal" : "Set a goal";
}

// ----- Update the goal -----

function hideGoalForm() {
  goalForm.hidden = true;
  editGoalBtn.hidden = false;
  goalErrorEl.textContent = "";
}

// Shows when the goal will end, from the start date and duration fields
function updateGoalFormPreview() {
  const duration = readGoalDuration(goalAmountInput, goalUnitSelect);
  const start = goalStartInput.value;
  if (!duration || duration === "invalid" || !start) {
    goalEndsEl.textContent = "";
    return;
  }
  const end = goalEndDate(dateFromKey(start), duration.amount, duration.unit);
  goalEndsEl.textContent = `Runs ${formatShortDate(dateFromKey(start))} – ${formatShortDate(end)}`;
}

editGoalBtn.addEventListener("click", () => {
  const s = currentStudent;
  goalTextInput.value = s.goal || "";
  goalAmountInput.value = s.goalDuration ? s.goalDuration.amount : "";
  goalUnitSelect.value = s.goalDuration ? s.goalDuration.unit : "weeks";
  goalStartInput.value = s.goalStart || todayKey();
  updateGoalFormPreview();
  goalErrorEl.textContent = "";
  goalForm.hidden = false;
  editGoalBtn.hidden = true;
  goalTextInput.focus();
});

goalAmountInput.addEventListener("input", updateGoalFormPreview);
goalUnitSelect.addEventListener("change", updateGoalFormPreview);
goalStartInput.addEventListener("change", updateGoalFormPreview);
document.querySelector("#goal-start-today").addEventListener("click", () => {
  goalStartInput.value = todayKey();
  updateGoalFormPreview();
});
document.querySelector("#cancel-goal-btn").addEventListener("click", hideGoalForm);

goalForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const goal = goalTextInput.value.trim();
  const duration = readGoalDuration(goalAmountInput, goalUnitSelect);
  const start = goalStartInput.value;

  if (duration === "invalid") {
    goalErrorEl.textContent = "Goal duration should be a whole number from 1 to 365.";
    return;
  }
  if (duration && !start) {
    goalErrorEl.textContent = "Pick a start date for the goal.";
    return;
  }

  const s = currentStudent;
  const changes = { goal };
  if (duration) {
    changes.goalDuration = duration;
    changes.goalStart = start;
    changes.goalEnd = dateKeyOf(goalEndDate(dateFromKey(start), duration.amount, duration.unit));
  } else {
    changes.goalDuration = deleteField();
    changes.goalStart = deleteField();
    changes.goalEnd = deleteField();
  }

  // Keep the old goal on record when the goal text changes, for later reports
  const update = { ...changes, goalUpdatedBy: currentUser.uid, goalUpdatedAt: serverTimestamp() };
  // A new round of the same goal (started after the old one ended) is kept too
  const newRound = Boolean(duration && s.goalEnd && start > s.goalEnd);
  let previous = null;
  if ((s.goal || "") && ((s.goal || "") !== goal || newRound)) {
    previous = { goal: s.goal, replacedOn: todayKey(), replacedBy: currentUser.uid };
    if (s.goalDuration) {
      previous.goalDuration = s.goalDuration;
      previous.goalStart = s.goalStart;
      previous.goalEnd = s.goalEnd;
    }
    update.goalHistory = arrayUnion(previous);
  }

  saveGoalBtn.disabled = true;
  saveGoalBtn.textContent = "Saving…";
  try {
    await setDoc(doc(db, "students", currentStudentId), update, { merge: true });
    // Mirror the change locally so the boxes update without a reload
    currentStudent = { ...s, goal };
    if (previous) currentStudent.goalHistory = [...(s.goalHistory || []), previous];
    if (duration) Object.assign(currentStudent, {
      goalDuration: changes.goalDuration, goalStart: changes.goalStart, goalEnd: changes.goalEnd
    });
    else {
      delete currentStudent.goalDuration;
      delete currentStudent.goalStart;
      delete currentStudent.goalEnd;
    }
    hideGoalForm();
    showAbout(currentStudent);
    loadProgress(); // the goal period may have changed
  } catch (err) {
    goalErrorEl.textContent = `Couldn't save the goal: ${err.message}`;
  } finally {
    saveGoalBtn.disabled = false;
    saveGoalBtn.textContent = "Save goal";
  }
});

// e.g. "4 weeks · Thu, Nov 26 – Wed, Dec 23 · 27 days left"
function goalDurationText(student) {
  const { goalDuration, goalStart, goalEnd } = student;
  if (!goalDuration || !goalStart || !goalEnd) return "";
  const start = dateFromKey(goalStart);
  const end = dateFromKey(goalEnd);
  const today = dateFromKey(todayKey());
  const daysLeft = Math.round((end - today) / 86400000);

  let status;
  if (today < start) status = `starts ${formatShortDate(start)}`;
  else if (daysLeft > 1) status = `${daysLeft} days left`;
  else if (daysLeft === 1) status = "ends tomorrow";
  else if (daysLeft === 0) status = "ends today";
  else status = "goal period is over";

  return `${formatDuration(goalDuration.amount, goalDuration.unit)} · ${formatShortDate(start)} – ${formatShortDate(end)} · ${status}`;
}

function renderGrid({ student, ratings, notes, dayRef, editable }) {
  const table = document.createElement("table");
  table.className = "chart";

  // Header row: blank corner, one column per category, then Notes
  const headRow = table.createTHead().insertRow();
  headRow.appendChild(document.createElement("th"));
  student.categories.forEach((category) => {
    const th = document.createElement("th");
    th.textContent = category;
    headRow.appendChild(th);
  });
  const notesTh = document.createElement("th");
  notesTh.textContent = "Notes";
  notesTh.className = "notes-col";
  headRow.appendChild(notesTh);

  // One row per period
  const body = table.createTBody();
  student.periods.forEach((period) => {
    const row = body.insertRow();
    const periodTh = document.createElement("th");
    periodTh.textContent = period;
    row.appendChild(periodTh);

    student.categories.forEach((category) => {
      const key = `${period}__${category}`;
      const cell = row.insertCell();
      const btn = document.createElement("button");
      btn.className = "cell";
      const paint = () => {
        const rating = ratings[key];
        btn.textContent = FACES[rating] ?? "";
        if (rating === undefined) delete btn.dataset.rating;
        else btn.dataset.rating = rating;
        btn.setAttribute(
          "aria-label",
          `${period}, ${category}: ${FACE_NAMES[rating] ?? "not rated"}`
        );
      };
      paint();
      btn.disabled = !editable;

      btn.addEventListener("click", async () => {
        const current = key in ratings ? ratings[key] : "none";
        const next = NEXT_RATING[current];

        // Update the screen right away, then save
        if (next === "none") delete ratings[key];
        else ratings[key] = next;
        paint();
        btn.classList.remove("stamp");
        void btn.offsetWidth; // restart the animation
        if (next !== "none") btn.classList.add("stamp");
        updateTotal(ratings, student);
        progressDayChanged(dayRef.id, ratings);

        try {
          await setDoc(dayRef, {
            ratings: { [key]: next === "none" ? deleteField() : next },
            updatedBy: currentUser.uid,
            updatedAt: serverTimestamp()
          }, { merge: true });
          chartErrorEl.textContent = "";
        } catch (err) {
          chartErrorEl.textContent = `Couldn't save: ${err.message}`;
        }
      });

      cell.appendChild(btn);
    });

    // Notes for this period, saved when the input loses focus
    const notesCell = row.insertCell();
    notesCell.className = "notes-col";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "notes";
    input.placeholder = editable ? "Add a note" : "";
    input.setAttribute("aria-label", `Notes for ${period}`);
    input.value = notes[period] || "";
    input.disabled = !editable;
    input.addEventListener("blur", async () => {
      if (input.value === (notes[period] || "")) return; // nothing changed
      notes[period] = input.value;
      progressNoteChanged(dayRef.id, period, input.value);
      try {
        await setDoc(dayRef, {
          notes: { [period]: input.value },
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp()
        }, { merge: true });
        chartErrorEl.textContent = "";
      } catch (err) {
        chartErrorEl.textContent = `Couldn't save note: ${err.message}`;
      }
    });
    notesCell.appendChild(input);
  });

  chartGridEl.textContent = "";
  chartGridEl.appendChild(table);
  updateTotal(ratings, student);
}

// Counts only boxes on the current grid, so ratings left over from a
// renamed or removed row/column don't inflate the total
function updateTotal(ratings, student) {
  let happy = 0;
  student.periods.forEach((period) => {
    student.categories.forEach((category) => {
      if (ratings[`${period}__${category}`] === 2) happy++;
    });
  });
  const possible = student.periods.length * student.categories.length;
  const when = currentDateKey === todayKey() ? "today" : "this day";
  chartTotalEl.textContent = `${happy} of ${possible} happy ${when}`;
  chartBarEl.style.width = `${possible ? (happy / possible) * 100 : 0}%`;
}

// ===== Moving between days =====

const prevDayBtn = document.querySelector("#prev-day-btn");
const nextDayBtn = document.querySelector("#next-day-btn");
const todayBtn = document.querySelector("#today-btn");

function shiftDateKey(key, days) {
  const d = dateFromKey(key);
  d.setDate(d.getDate() + days);
  return dateKeyOf(d);
}

// Fills in the date label and the prev/next/today buttons. Future days are off limits.
function showDay(dateKey) {
  const isToday = dateKey === todayKey();
  chartDateEl.textContent = dateFromKey(dateKey).toLocaleDateString(undefined, {
    weekday: "long", month: "long", day: "numeric",
    year: dateKey.slice(0, 4) === todayKey().slice(0, 4) ? undefined : "numeric"
  }) + (isToday ? " · Today" : "");
  nextDayBtn.disabled = dateKey >= todayKey();
  todayBtn.hidden = isToday;
}

prevDayBtn.addEventListener("click", () => openChart(currentStudentId, shiftDateKey(currentDateKey, -1)));
nextDayBtn.addEventListener("click", () => {
  if (currentDateKey < todayKey()) openChart(currentStudentId, shiftDateKey(currentDateKey, 1));
});
todayBtn.addEventListener("click", () => openChart(currentStudentId, todayKey()));

// ===== Progress over a range of days =====

const progressChartEl = document.querySelector("#progress-chart");
const progressTooltipEl = document.querySelector("#progress-tooltip");
const progressTilesEl = document.querySelector("#progress-tiles");
const progressTableEl = document.querySelector("#progress-table");
const progressRangeLabelEl = document.querySelector("#progress-range-label");
const progressErrorEl = document.querySelector("#progress-error");
const goalRangeBtn = document.querySelector('.range-btn[data-range="goal"]');

let progressRange = "14";     // "goal", "14" or "30"
let progressDays = new Map(); // dateKey -> { ratings, skipped }, for the loaded range
let progressLoaded = false;
let progressToken = 0;        // ignores slow responses from an older request

// First and last day of the chosen range. The goal range stops at today.
function progressBounds() {
  const today = todayKey();
  const s = currentStudent;
  const past = pastGoalInView();
  if (past) {
    const end = past.end < today ? past.end : today;
    return { start: past.start, end: past.start > end ? past.start : end };
  }
  if (progressRange === "goal" && s.goalStart && s.goalEnd) {
    const end = s.goalEnd < today ? s.goalEnd : today;
    return { start: s.goalStart, end: s.goalStart > today ? s.goalStart : end };
  }
  const days = Number(progressRange) || 14;
  return { start: shiftDateKey(today, -(days - 1)), end: today };
}

async function loadProgress() {
  const token = ++progressToken;
  hideEmailForm(); // its text was written for the old range
  const hasGoal = Boolean(currentStudent.goalStart && currentStudent.goalEnd);
  goalRangeBtn.hidden = !hasGoal;
  if (progressRange === "goal" && !hasGoal) progressRange = "14";
  if (progressRange.startsWith("past:") && !pastGoalInView()) progressRange = "14";
  document.querySelectorAll(".range-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.range === progressRange));
  });
  progressErrorEl.textContent = "";
  progressChartEl.textContent = "Loading…";

  const { start, end } = progressBounds();
  try {
    const q = query(
      collection(db, "students", currentStudentId, "days"),
      where(documentId(), ">=", start),
      where(documentId(), "<=", end)
    );
    const snap = await getDocs(q);
    if (token !== progressToken) return;
    progressDays = new Map();
    snap.forEach((d) => {
      const data = d.data();
      progressDays.set(d.id, { ratings: data.ratings || {}, skipped: data.skipped || null, notes: data.notes || {} });
    });
    progressLoaded = true;
    renderProgress();
  } catch (err) {
    if (token !== progressToken) return;
    progressChartEl.textContent = "";
    progressErrorEl.textContent = `Couldn't load progress: ${err.message}`;
  }
}

document.querySelectorAll(".range-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    progressRange = btn.dataset.range;
    loadProgress();
  });
});

// ----- Goal history -----
// Past goals come from students/{id}.goalHistory (oldest first), saved when a goal is replaced.
// Each one gets the dates it ran, so its progress can be shown again.
function pastGoals(student) {
  const history = student.goalHistory || [];
  return history.map((g, i) => {
    let start = g.goalStart || history[i - 1]?.replacedOn || null;
    let end = g.goalEnd || null;
    const lastDay = g.replacedOn ? shiftDateKey(g.replacedOn, -1) : null;
    if (!end || (lastDay && end > lastDay)) end = lastDay;
    if (start && end && start > end) end = start;
    const line = start && end
      ? `${g.goalDuration ? `${formatDuration(g.goalDuration.amount, g.goalDuration.unit)} · ` : ""}${formatShortDate(dateFromKey(start))} – ${formatShortDate(dateFromKey(end))}`
      : `Replaced ${g.replacedOn ? formatShortDate(dateFromKey(g.replacedOn)) : ""}`;
    return { index: i, goal: g.goal || "(no goal text)", start, end, line };
  });
}

// The past goal whose progress is on screen, or null
function pastGoalInView() {
  if (!currentStudent || !progressRange.startsWith("past:")) return null;
  const past = pastGoals(currentStudent)[Number(progressRange.slice(5))];
  return past && past.start && past.end ? past : null;
}

function showPastGoal(index) {
  progressRange = `past:${index}`;
  loadProgress();
  document.querySelector("#progress-title").scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderGoalHistory() {
  const box = document.querySelector("#goal-history");
  const list = document.querySelector("#goal-history-list");
  const s = currentStudent;
  const past = pastGoals(s);
  list.textContent = "";
  box.hidden = !past.length;
  if (!past.length) return;

  const item = ({ goal, line, current, index, viewable }) => {
    const li = document.createElement("li");
    li.className = "goal-history-item" + (current ? " is-current" : "");
    const isOnScreen = current ? progressRange === "goal" : progressRange === `past:${index}`;
    if (isOnScreen) li.classList.add("is-showing");
    const text = document.createElement("div");
    const title = document.createElement("p");
    title.className = "goal-history-goal";
    title.textContent = goal;
    if (current) {
      const tag = document.createElement("span");
      tag.className = "goal-history-tag";
      tag.textContent = "Current";
      title.append(" ", tag);
    }
    const sub = document.createElement("p");
    sub.className = "goal-history-dates";
    sub.textContent = line;
    text.append(title, sub);
    li.appendChild(text);
    if (viewable) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-quiet btn-small";
      btn.textContent = isOnScreen ? "Showing" : "View progress";
      btn.disabled = isOnScreen;
      btn.addEventListener("click", () => {
        if (current) { progressRange = "goal"; loadProgress(); }
        else showPastGoal(index);
      });
      li.appendChild(btn);
    }
    return li;
  };

  if (s.goal || s.goalStart) {
    list.appendChild(item({
      goal: s.goal || "(no goal text)", line: goalDurationText(s) || "No dates set",
      current: true, viewable: Boolean(s.goalStart && s.goalEnd)
    }));
  }
  [...past].reverse().forEach((g) => {
    list.appendChild(item({ ...g, current: false, viewable: Boolean(g.start && g.end) }));
  });
}

// ----- Download PDF (teachers) -----
// Builds a report of the range on screen. The PDF code loads only on the first tap.
const downloadPdfBtn = document.querySelector("#download-pdf-btn");
const RANGE_NAMES = { goal: "Goal period", "14": "Last 2 weeks", "30": "Last 30 days" };

downloadPdfBtn.addEventListener("click", async () => {
  if (!progressLoaded || !currentStudent) return;
  const label = downloadPdfBtn.textContent;
  downloadPdfBtn.disabled = true;
  downloadPdfBtn.textContent = "Making PDF…";
  progressErrorEl.textContent = "";
  try {
    const { downloadProgressReport } = await import("./progressReport.js");
    const { start, end } = progressBounds();
    const s = currentStudent;
    const rows = progressRows().map((r) => ({
      ...r,
      skipReason: r.skipped ? skipReasonText(r.skipped) : "",
      skipNote: r.skipped?.note || ""
    }));
    const ratingsByDay = new Map();
    const notes = [];
    rows.forEach((r) => {
      const day = progressDays.get(r.key);
      if (!day || r.skipped) return;
      ratingsByDay.set(r.key, day.ratings || {});
      Object.entries(day.notes || {}).forEach(([period, text]) => {
        if (text && text.trim()) notes.push({ key: r.key, period, text: text.trim() });
      });
    });
    const past = pastGoalInView();
    const shortDate = (key) => dateFromKey(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    downloadProgressReport({
      studentName: s.name,
      schoolId: s.studentId || "",
      goal: past ? past.goal : s.goal || "",
      goalLine: past ? past.line : goalDurationText(s),
      rangeName: past ? "Past goal" : RANGE_NAMES[progressRange] || "Custom range",
      rangeLabel: `${shortDate(start)} – ${shortDate(end)}`,
      start,
      end,
      rows,
      ratingsByDay,
      periods: s.periods || [],
      categories: s.categories || [],
      notes,
      generatedBy: currentUser?.email || ""
    });
  } catch (err) {
    progressErrorEl.textContent = `Couldn't make the PDF: ${err.message}`;
  } finally {
    downloadPdfBtn.disabled = false;
    downloadPdfBtn.textContent = label;
  }
});

// Keeps the chart in step when a teacher taps a box or skips a day
function progressDayChanged(dateKey, ratings, skipped = currentDaySkipped) {
  if (!progressLoaded) return;
  const { start, end } = progressBounds();
  if (dateKey < start || dateKey > end) return;
  const before = progressDays.get(dateKey) || {};
  progressDays.set(dateKey, { ...before, ratings: { ...ratings }, skipped: skipped || null });
  renderProgress();
}

// Keeps teacher notes in step for the email summary
function progressNoteChanged(dateKey, period, text) {
  if (!progressLoaded || !progressDays.has(dateKey) && !text) return;
  const { start, end } = progressBounds();
  if (dateKey < start || dateKey > end) return;
  const before = progressDays.get(dateKey) || { ratings: {}, skipped: null };
  progressDays.set(dateKey, { ...before, notes: { ...(before.notes || {}), [period]: text } });
}

// Happy/okay/tough counts for one day, across every rating saved that day
function summarizeDay(ratings) {
  const values = Object.values(ratings || {});
  const happy = values.filter((r) => r === 2).length;
  const okay = values.filter((r) => r === 1).length;
  const tough = values.filter((r) => r === 0).length;
  const rated = happy + okay + tough;
  return { happy, okay, tough, rated, pct: rated ? happy / rated : null };
}

// School days in the range (Mon–Fri), plus any weekend day that has ratings.
// A skipped day keeps its row but counts as nothing.
function progressRows() {
  const { start, end } = progressBounds();
  const rows = [];
  for (let key = start; key <= end; key = shiftDateKey(key, 1)) {
    const weekday = dateFromKey(key).getDay();
    const day = progressDays.get(key) || {};
    const skipped = day.skipped || null;
    const summary = skipped ? summarizeDay({}) : summarizeDay(day.ratings);
    if ((weekday === 0 || weekday === 6) && !summary.rated && !skipped) continue;
    rows.push({ key, skipped, ...summary });
  }
  return rows;
}

const pctText = (p) => `${Math.round(p * 100)}%`;

function renderProgress() {
  const rows = progressRows();
  const { start, end } = progressBounds();
  const shortDate = (key) => dateFromKey(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const past = pastGoalInView();
  progressRangeLabelEl.textContent = past
    ? `Past goal: "${past.goal}" · ${shortDate(start)} – ${shortDate(end)}`
    : `${shortDate(start)} – ${shortDate(end)}`;
  renderGoalHistory();

  // ----- Stat tiles -----
  const charted = rows.filter((r) => r.rated);
  const totals = charted.reduce((t, r) => ({ happy: t.happy + r.happy, rated: t.rated + r.rated }), { happy: 0, rated: 0 });
  const best = charted.reduce((b, r) => (!b || r.pct > b.pct ? r : b), null);
  const skippedCount = rows.filter((r) => r.skipped).length;
  const countable = rows.length - skippedCount;
  const tiles = [
    { label: "Happy faces", value: totals.rated ? pctText(totals.happy / totals.rated) : "–", note: totals.rated ? `${totals.happy} of ${totals.rated} rated boxes` : "No ratings yet" },
    { label: "Days charted", value: `${charted.length}`, note: `of ${countable} school day${countable === 1 ? "" : "s"}${skippedCount ? ` · ${skippedCount} skipped` : ""}` },
    { label: "Best day", value: best ? pctText(best.pct) : "–", note: best ? dateFromKey(best.key).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "No ratings yet" }
  ];
  progressTilesEl.textContent = "";
  tiles.forEach((t) => {
    const tile = document.createElement("div");
    tile.className = "tile";
    const label = document.createElement("p");
    label.className = "tile-label";
    label.textContent = t.label;
    const value = document.createElement("p");
    value.className = "tile-value";
    value.textContent = t.value;
    const note = document.createElement("p");
    note.className = "tile-note";
    note.textContent = t.note;
    tile.append(label, value, note);
    progressTilesEl.appendChild(tile);
  });

  renderProgressChart(rows);
  renderProgressTable(rows);
}

const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

// One column per school day, height = share of rated boxes that were happy.
// Days with no ratings get a small dash on the baseline instead of a bar.
function renderProgressChart(rows) {
  progressChartEl.textContent = "";
  progressTooltipEl.hidden = true;
  if (!rows.length) {
    progressChartEl.textContent = "No school days in this range yet.";
    return;
  }

  const width = Math.max(progressChartEl.clientWidth, 280);
  const height = 220;
  const pad = { top: 12, right: 8, bottom: 30, left: 40 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const slot = plotW / rows.length;
  const barW = Math.max(4, Math.min(36, slot - 2)); // 2px surface gap between bars
  const y = (p) => pad.top + plotH * (1 - p);

  const svg = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img",
    "aria-label": "Column chart of the share of happy ratings per school day. The table below has the same numbers." });
  const defs = svgEl("defs");
  const pattern = svgEl("pattern", { id: "skip-hatch", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
  pattern.appendChild(svgEl("rect", { width: 6, height: 6, class: "skip-hatch-bg" }));
  pattern.appendChild(svgEl("line", { x1: 0, y1: 0, x2: 0, y2: 6, class: "skip-hatch-line" }));
  defs.appendChild(pattern);
  svg.appendChild(defs);

  // Recessive gridlines and y-axis labels
  [0, 0.25, 0.5, 0.75, 1].forEach((p) => {
    svg.appendChild(svgEl("line", { x1: pad.left, x2: width - pad.right, y1: y(p), y2: y(p), class: p === 0 ? "axis-base" : "grid" }));
    const label = svgEl("text", { x: pad.left - 8, y: y(p), class: "axis-text", "text-anchor": "end", "dominant-baseline": "middle" });
    label.textContent = `${p * 100}%`;
    svg.appendChild(label);
  });

  // X labels: thin them out so they never collide (~44px each), counting
  // back from the last day so the most recent day is always labeled
  const every = Math.max(1, Math.ceil(44 / slot));

  rows.forEach((row, i) => {
    const cx = pad.left + slot * i + slot / 2;
    const g = svgEl("g", { class: "bar-group" + (row.key === currentDateKey ? " is-current" : "") });

    if (row.skipped) {
      // Hatched band: this day doesn't count either way
      g.appendChild(svgEl("rect", { class: "skip-band", x: cx - barW / 2, y: pad.top, width: barW, height: plotH, rx: Math.min(4, barW / 2) }));
    } else if (row.rated) {
      const h = Math.max(row.pct * plotH, row.pct > 0 ? 2 : 0);
      const r = Math.min(4, barW / 2, h);
      const x = cx - barW / 2;
      const top = pad.top + plotH - h;
      // Rounded top, square base anchored on the baseline
      if (h > 0) {
        g.appendChild(svgEl("path", {
          class: "bar",
          d: `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`
        }));
      } else {
        g.appendChild(svgEl("line", { class: "zero-mark", x1: x, x2: x + barW, y1: y(0) - 1, y2: y(0) - 1 }));
      }
    } else {
      g.appendChild(svgEl("line", { class: "empty-mark", x1: cx - barW / 4, x2: cx + barW / 4, y1: y(0) - 1, y2: y(0) - 1 }));
    }

    // Invisible full-height hit area, wider than the bar
    const hit = svgEl("rect", { class: "hit", x: pad.left + slot * i, y: pad.top, width: slot, height: plotH + pad.bottom, tabindex: 0 });
    const dateLabel = dateFromKey(row.key).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    hit.setAttribute("aria-label", row.skipped
      ? `${dateLabel}: skipped, ${skipReasonText(row.skipped)}`
      : row.rated
        ? `${dateLabel}: ${pctText(row.pct)} happy, ${row.happy} happy, ${row.okay} okay, ${row.tough} tough`
        : `${dateLabel}: not charted`);
    const show = () => showProgressTooltip(row, dateLabel, cx, row.rated ? y(row.pct) : y(0));
    hit.addEventListener("mouseenter", show);
    hit.addEventListener("focus", show);
    hit.addEventListener("mouseleave", () => { progressTooltipEl.hidden = true; });
    hit.addEventListener("blur", () => { progressTooltipEl.hidden = true; });
    hit.addEventListener("click", () => openChart(currentStudentId, row.key));
    hit.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openChart(currentStudentId, row.key); }
    });
    g.appendChild(hit);

    if ((rows.length - 1 - i) % every === 0) {
      const d = dateFromKey(row.key);
      const t = svgEl("text", { x: cx, y: height - 10, class: "axis-text", "text-anchor": "middle" });
      t.textContent = `${d.getMonth() + 1}/${d.getDate()}`;
      g.appendChild(t);
    }
    svg.appendChild(g);
  });

  progressChartEl.appendChild(svg);
}

function showProgressTooltip(row, dateLabel, x, yTop) {
  progressTooltipEl.textContent = "";
  const title = document.createElement("strong");
  title.textContent = dateLabel;
  const body = document.createElement("span");
  body.textContent = row.skipped
    ? `Skipped: ${skipReasonText(row.skipped)}${row.skipped.note ? ` (${row.skipped.note})` : ""}`
    : row.rated
      ? `${pctText(row.pct)} happy · 😊 ${row.happy}  😐 ${row.okay}  😞 ${row.tough}`
      : "Not charted";
  const hint = document.createElement("span");
  hint.className = "tooltip-hint";
  hint.textContent = "Click to open this day";
  progressTooltipEl.append(title, body, hint);
  progressTooltipEl.hidden = false;
  // Keep the tooltip inside the chart's box
  const box = progressChartEl.getBoundingClientRect();
  const tipW = progressTooltipEl.offsetWidth;
  const left = Math.min(Math.max(x - tipW / 2, 0), box.width - tipW);
  progressTooltipEl.style.left = `${left}px`;
  progressTooltipEl.style.top = `${Math.max(yTop - progressTooltipEl.offsetHeight - 10, 0) + progressChartEl.offsetTop}px`;
}

function renderProgressTable(rows) {
  const table = document.createElement("table");
  table.className = "data-table";
  const head = table.createTHead().insertRow();
  ["Day", "Happy", "😊", "😐", "😞"].forEach((h, i) => {
    const th = document.createElement("th");
    th.textContent = h;
    if (i > 0) th.className = "num";
    if (i > 1) th.setAttribute("aria-label", ["happy", "okay", "tough"][i - 2]);
    head.appendChild(th);
  });
  const body = table.createTBody();
  rows.forEach((row) => {
    const tr = body.insertRow();
    const day = tr.insertCell();
    const link = document.createElement("button");
    link.type = "button";
    link.className = "btn-quiet btn-small";
    link.textContent = dateFromKey(row.key).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    link.addEventListener("click", () => openChart(currentStudentId, row.key));
    day.appendChild(link);
    if (row.skipped) {
      const td = tr.insertCell();
      td.colSpan = 4;
      td.className = "skipped-cell";
      td.textContent = `Skipped: ${skipReasonText(row.skipped)}${row.skipped.note ? ` (${row.skipped.note})` : ""}`;
      return;
    }
    [row.rated ? pctText(row.pct) : "–", row.happy, row.okay, row.tough].forEach((v) => {
      const td = tr.insertCell();
      td.className = "num";
      td.textContent = row.rated ? v : (v === "–" ? "Not charted" : "");
    });
  });
  progressTableEl.textContent = "";
  progressTableEl.appendChild(table);
}

// Redraw the chart at the new width when the window is resized
let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (progressLoaded && !document.querySelector("#view-chart").hidden) renderProgress();
  }, 150);
});

// ===== Edit a student =====

const editStudentForm = document.querySelector("#edit-student-form");
const editNameInput = document.querySelector("#edit-name");
const editStudentIdInput = document.querySelector("#edit-student-id");
const editDescriptionInput = document.querySelector("#edit-description");
const editPeriodsList = document.querySelector("#edit-periods");
const editCategoriesList = document.querySelector("#edit-categories");
const editErrorEl = document.querySelector("#edit-error");
const saveEditBtn = document.querySelector("#save-edit-btn");
const editParentEmailsInput = document.querySelector("#edit-parent-emails");
const editUpdateFrequency = document.querySelector("#edit-update-frequency");
const editInviteStatusEl = document.querySelector("#edit-invite-status");

// One editable line in the rows/columns lists: text box, move up/down, remove
function addListItem(listEl, value, label) {
  const li = document.createElement("li");
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.maxLength = 60;
  input.setAttribute("aria-label", label);

  const makeBtn = (text, title, className = "") => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `icon-btn ${className}`.trim();
    btn.textContent = text;
    btn.title = title;
    btn.setAttribute("aria-label", title);
    return btn;
  };
  const up = makeBtn("↑", "Move up");
  const down = makeBtn("↓", "Move down");
  const remove = makeBtn("✕", "Remove", "remove");

  up.addEventListener("click", () => {
    if (li.previousElementSibling) listEl.insertBefore(li, li.previousElementSibling);
    refreshListButtons(listEl);
    up.focus();
  });
  down.addEventListener("click", () => {
    if (li.nextElementSibling) listEl.insertBefore(li.nextElementSibling, li);
    refreshListButtons(listEl);
    down.focus();
  });
  remove.addEventListener("click", () => {
    li.remove();
    refreshListButtons(listEl);
  });

  li.append(input, up, down, remove);
  listEl.appendChild(li);
  refreshListButtons(listEl);
  return input;
}

// First item can't move up, last can't move down, and the last one left can't be removed
function refreshListButtons(listEl) {
  const items = [...listEl.children];
  items.forEach((li, i) => {
    const [, up, down, remove] = li.children;
    up.disabled = i === 0;
    down.disabled = i === items.length - 1;
    remove.disabled = items.length === 1;
  });
}

function readList(listEl) {
  return [...listEl.querySelectorAll("input")].map((input) => input.value.trim());
}

// Checks a rows or columns list; returns an error message or null
function listProblem(items, what) {
  if (items.length === 0) return `Add at least one ${what}.`;
  if (items.some((item) => !item)) return `One of the ${what}s is blank. Fill it in or remove it.`;
  if (items.some((item) => item.includes("__"))) return `${what[0].toUpperCase() + what.slice(1)} names can't contain two underscores in a row.`;
  const seen = new Set();
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) return `There are two ${what}s called "${item}".`;
    seen.add(key);
  }
  return null;
}

function openEditStudent() {
  const s = currentStudent;
  document.querySelector("#edit-title").textContent = s.name;
  editNameInput.value = s.name || "";
  editStudentIdInput.value = s.studentId || "";
  editDescriptionInput.value = s.description || "";
  editPeriodsList.textContent = "";
  editCategoriesList.textContent = "";
  (s.periods || []).forEach((p) => addListItem(editPeriodsList, p, "Subject name"));
  (s.categories || []).forEach((c) => addListItem(editCategoriesList, c, "Behavior name"));
  editParentEmailsInput.value = (s.parentEmails || []).join(", ");
  editUpdateFrequency.value = s.parentUpdates?.frequency || "";
  const linked = (s.parentIds || []).length;
  document.querySelector("#edit-parent-count").textContent = linked
    ? `${linked} parent account${linked === 1 ? " is" : "s are"} linked and can view the chart.`
    : "No parent accounts are linked yet.";
  editInviteStatusEl.textContent = "";
  editTeacherStatusEl.textContent = "";
  editTeacherEmailInput.value = "";
  renderTeacherList();
  editErrorEl.textContent = "";
  showView("edit");
  window.scrollTo(0, 0);
}

document.querySelector("#edit-student-btn").addEventListener("click", openEditStudent);
document.querySelector("#add-period-btn").addEventListener("click", () => {
  addListItem(editPeriodsList, "", "Subject name").focus();
});
document.querySelector("#add-category-btn").addEventListener("click", () => {
  addListItem(editCategoriesList, "", "Behavior name").focus();
});
const backToChart = () => openChart(currentStudentId, currentDateKey);
document.querySelector("#edit-back-btn").addEventListener("click", backToChart);
document.querySelector("#cancel-edit-btn").addEventListener("click", backToChart);

editStudentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = editNameInput.value.trim();
  const studentId = editStudentIdInput.value.trim();
  const periods = readList(editPeriodsList);
  const categories = readList(editCategoriesList);

  let problem = null;
  if (!name || !studentId) problem = "Please fill in both the name and the student ID.";
  else if (
    studentId.toLowerCase() !== (currentStudent.studentId || "").toLowerCase() &&
    myStudentIds.has(studentId.toLowerCase())
  ) problem = `You already have a student with ID ${studentId}.`;
  else problem = listProblem(periods, "subject") || listProblem(categories, "behavior");
  const parentEmails = parseEmails(editParentEmailsInput.value);
  const frequency = editUpdateFrequency.value;
  if (!problem && !editParentEmailsInput.checkValidity()) {
    problem = "One of the parent email addresses doesn't look right. Separate several with commas.";
  } else if (!problem && frequency && !parentEmails.length) {
    problem = "Add a parent email to get progress update reminders.";
  }
  if (problem) {
    editErrorEl.textContent = problem;
    return;
  }

  // Keep the reminder schedule when only the emails change
  const before = currentStudent.parentUpdates;
  let parentUpdates;
  if (!frequency) parentUpdates = deleteField();
  else if (before && before.frequency === frequency) parentUpdates = before;
  else parentUpdates = { frequency, startedOn: todayKey(), lastSentOn: before?.lastSentOn || null };

  saveEditBtn.disabled = true;
  saveEditBtn.textContent = "Saving…";
  try {
    await setDoc(doc(db, "students", currentStudentId), {
      name,
      studentId,
      description: editDescriptionInput.value.trim(),
      periods,
      categories,
      parentEmails,
      parentUpdates,
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
    // Keep the duplicate-ID check in step with the new ID
    myStudentIds.delete((currentStudent.studentId || "").toLowerCase());
    myStudentIds.add(studentId.toLowerCase());
    await openChart(currentStudentId, currentDateKey);
  } catch (err) {
    editErrorEl.textContent = `Couldn't save: ${err.message}`;
  } finally {
    saveEditBtn.disabled = false;
    saveEditBtn.textContent = "Save changes";
  }
});

// ===== Skipping a day =====

const SKIP_REASONS = {
  "student-absent": "Student absent / sick",
  "teacher-absent": "Teacher absent / sick",
  "no-school": "No school",
  "special-event": "Field trip / special event",
  "testing": "Testing day",
  "other": "Other"
};

const skipDayBtn = document.querySelector("#skip-day-btn");
const skipForm = document.querySelector("#skip-form");
const skipNoteInput = document.querySelector("#skip-note");
const skipErrorEl = document.querySelector("#skip-error");
const saveSkipBtn = document.querySelector("#save-skip-btn");
const skipBannerEl = document.querySelector("#skip-banner");
const unskipBtn = document.querySelector("#unskip-btn");

function skipReasonText(skipped) {
  return SKIP_REASONS[skipped?.reason] || "Other";
}

function hideSkipForm() {
  skipForm.hidden = true;
  skipErrorEl.textContent = "";
}

// Skipped: banner instead of the grid (ratings are kept, just hidden).
// Not skipped: the grid as usual.
function showSkipState() {
  const skipped = currentDaySkipped;
  skipBannerEl.hidden = !skipped;
  skipDayBtn.hidden = Boolean(skipped) || !skipForm.hidden;
  document.querySelector("#chart-hint").hidden = Boolean(skipped);
  chartGridEl.hidden = Boolean(skipped);
  document.querySelector(".tally").hidden = Boolean(skipped);
  if (!skipped) return;

  document.querySelector("#skip-reason-text").textContent = skipReasonText(skipped).toLowerCase();
  document.querySelector("#skip-note-text").textContent = skipped.note || "";
  const rated = Object.keys(currentDayRatings).length;
  document.querySelector("#skip-hidden-ratings").textContent = rated
    ? `${rated} rating${rated === 1 ? " was" : "s were"} already filled in. They're kept, and come back if you undo the skip.`
    : "";
}

skipDayBtn.addEventListener("click", () => {
  skipForm.reset();
  skipErrorEl.textContent = "";
  skipForm.hidden = false;
  skipDayBtn.hidden = true;
  skipForm.querySelector('input[name="skip-reason"]:checked').focus();
});

document.querySelector("#cancel-skip-btn").addEventListener("click", () => {
  hideSkipForm();
  showSkipState();
});

skipForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const reason = skipForm.querySelector('input[name="skip-reason"]:checked')?.value || "other";
  const note = skipNoteInput.value.trim();
  if (reason === "other" && !note) {
    skipErrorEl.textContent = "Add a short note saying why the day is skipped.";
    skipNoteInput.focus();
    return;
  }
  const dayRef = currentDayRef;
  const dateKey = currentDateKey;
  saveSkipBtn.disabled = true;
  saveSkipBtn.textContent = "Saving…";
  try {
    await setDoc(dayRef, {
      skipped: { reason, note, by: currentUser.uid, at: serverTimestamp() },
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
    if (dateKey !== currentDateKey) return; // teacher already moved to another day
    currentDaySkipped = { reason, note, by: currentUser.uid };
    hideSkipForm();
    showSkipState();
    progressDayChanged(dateKey, currentDayRatings, currentDaySkipped);
  } catch (err) {
    skipErrorEl.textContent = `Couldn't skip the day: ${err.message}`;
  } finally {
    saveSkipBtn.disabled = false;
    saveSkipBtn.textContent = "Skip day";
  }
});

unskipBtn.addEventListener("click", async () => {
  const dayRef = currentDayRef;
  const dateKey = currentDateKey;
  unskipBtn.disabled = true;
  try {
    await setDoc(dayRef, {
      skipped: deleteField(),
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
    if (dateKey !== currentDateKey) return;
    currentDaySkipped = null;
    showSkipState();
    progressDayChanged(dateKey, currentDayRatings, null);
    chartErrorEl.textContent = "";
  } catch (err) {
    chartErrorEl.textContent = `Couldn't undo the skip: ${err.message}`;
  } finally {
    unskipBtn.disabled = false;
  }
});

// ===== Emailing a progress update =====
// No server needed: builds a plain-text summary and opens the teacher's own
// email app (mailto:) so they can check it and press Send themselves.

const emailForm = document.querySelector("#email-form");
const emailToInput = document.querySelector("#email-to");
const emailSubjectInput = document.querySelector("#email-subject");
const emailBodyInput = document.querySelector("#email-body");
const emailStatusEl = document.querySelector("#email-status");
const emailUpdateBtn = document.querySelector("#email-update-btn");

// Many email apps cut off mailto: links past roughly this many characters
const MAILTO_SAFE_LENGTH = 1800;

const longDate = (key) => dateFromKey(key).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

// Plain-text progress summary for the range on screen
function buildProgressEmail() {
  const s = currentStudent;
  const rows = progressRows();
  const { start, end } = progressBounds();
  const charted = rows.filter((r) => r.rated);
  const skippedRows = rows.filter((r) => r.skipped);
  const countable = rows.length - skippedRows.length;
  const happy = charted.reduce((n, r) => n + r.happy, 0);
  const rated = charted.reduce((n, r) => n + r.rated, 0);
  const best = charted.reduce((b, r) => (!b || r.pct > b.pct ? r : b), null);
  const rangeName = progressRange === "goal" ? "goal period" : `last ${progressRange === "30" ? "30 days" : "2 weeks"}`;
  const rangeText = `${longDate(start)} – ${longDate(end)}`;
  const lines = [];

  lines.push(`Hi,`, ``, `Here's ${s.name}'s behavior chart update for the ${rangeName} (${rangeText}).`, ``);

  const goal = (s.goal || "").trim();
  const goalDates = goalDurationText(s);
  if (goal || goalDates) {
    lines.push(`GOAL`);
    if (goal) lines.push(goal);
    if (goalDates) lines.push(goalDates);
    lines.push(``);
  }

  lines.push(`SUMMARY`);
  if (rated) {
    lines.push(`- Happy faces: ${pctText(happy / rated)} (${happy} of ${rated} rated boxes)`);
  } else {
    lines.push(`- No ratings yet in this period.`);
  }
  lines.push(`- Days charted: ${charted.length} of ${countable} school day${countable === 1 ? "" : "s"}${skippedRows.length ? ` (${skippedRows.length} skipped)` : ""}`);
  if (best) lines.push(`- Best day: ${longDate(best.key)}, ${pctText(best.pct)} happy`);

  // Trend: first half of charted days vs second half
  if (charted.length >= 4) {
    const half = Math.floor(charted.length / 2);
    const avg = (list) => {
      const h = list.reduce((n, r) => n + r.happy, 0);
      const t = list.reduce((n, r) => n + r.rated, 0);
      return t ? h / t : 0;
    };
    const first = avg(charted.slice(0, half));
    const second = avg(charted.slice(charted.length - half));
    const diff = Math.round((second - first) * 100);
    if (diff >= 5) lines.push(`- Trending up: ${pctText(first)} happy early in the period, ${pctText(second)} more recently`);
    else if (diff <= -5) lines.push(`- Trending down: ${pctText(first)} happy early in the period, ${pctText(second)} more recently`);
    else lines.push(`- Holding steady at about ${pctText(second)} happy`);
  }
  lines.push(``);

  lines.push(`DAY BY DAY`);
  rows.forEach((r) => {
    let text;
    if (r.skipped) text = `Skipped: ${skipReasonText(r.skipped)}${r.skipped.note ? ` (${r.skipped.note})` : ""}`;
    else if (r.rated) text = `${r.happy} happy, ${r.okay} okay, ${r.tough} tough (${pctText(r.pct)} happy)`;
    else text = `Not charted`;
    lines.push(`- ${longDate(r.key)}: ${text}`);
  });
  lines.push(``);

  // Teacher notes, newest first
  const noteLines = [];
  [...rows].reverse().forEach((r) => {
    const notes = progressDays.get(r.key)?.notes || {};
    Object.entries(notes)
      .filter(([, text]) => text && text.trim())
      .forEach(([period, text]) => noteLines.push(`- ${longDate(r.key)}, ${period}: ${text.trim()}`));
  });
  if (noteLines.length) {
    lines.push(`TEACHER NOTES`, ...noteLines, ``);
  }

  lines.push(`Thank you!`);
  return lines.join("\n");
}

function hideEmailForm() {
  emailForm.hidden = true;
  emailUpdateBtn.hidden = false;
  emailStatusEl.textContent = "";
}

// Set when the email panel was opened from a "Parent update due" reminder,
// so sending it marks the update as done
let emailIsDueUpdate = false;

function openEmailForm({ dueUpdate = false } = {}) {
  if (!progressLoaded) return;
  const { start, end } = progressBounds();
  emailIsDueUpdate = dueUpdate;
  emailToInput.value = (currentStudent.parentEmails || []).join(", ");
  emailSubjectInput.value = `${currentStudent.name}: behavior chart update (${longDate(start)} – ${longDate(end)})`;
  emailBodyInput.value = buildProgressEmail();
  emailStatusEl.textContent = "";
  emailForm.hidden = false;
  emailUpdateBtn.hidden = true;
  (emailToInput.value ? emailBodyInput : emailToInput).focus();
}

emailUpdateBtn.addEventListener("click", () => openEmailForm());

document.querySelector("#cancel-email-btn").addEventListener("click", hideEmailForm);

async function copyEmailText() {
  const text = `${emailSubjectInput.value}\n\n${emailBodyInput.value}`;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / no permission: select the text so Ctrl+C works
    emailBodyInput.focus();
    emailBodyInput.select();
    return false;
  }
}

document.querySelector("#copy-email-btn").addEventListener("click", async () => {
  emailStatusEl.textContent = (await copyEmailText())
    ? "Copied. Paste it into any email or message."
    : "Couldn't copy automatically. The message is selected, so press Ctrl+C (or ⌘+C).";
});

emailForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!emailToInput.checkValidity()) {
    emailStatusEl.textContent = "One of the email addresses doesn't look right. Separate several with commas.";
    emailToInput.focus();
    return;
  }
  const to = emailToInput.value.split(",").map((a) => a.trim()).filter(Boolean).map(encodeURIComponent).join(",");
  const subject = encodeURIComponent(emailSubjectInput.value);
  const fullBody = encodeURIComponent(emailBodyInput.value);
  const tooLong = fullBody.length > MAILTO_SAFE_LENGTH;
  let body = fullBody;

  if (tooLong) {
    // Long updates: put the text on the clipboard and keep the link short
    const copied = await copyEmailText();
    body = encodeURIComponent(copied
      ? "(The full update is copied. Paste it here with Ctrl+V or ⌘+V.)"
      : "(Paste the update here.)");
    emailStatusEl.textContent = copied
      ? "This update is long, so it's been copied. Paste it into the email that just opened."
      : "This update is too long for a link. Use Copy text, then paste it into the email.";
  } else {
    emailStatusEl.textContent = "Your email app should open with the update. Nothing is sent until you press Send there.";
  }
  window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
  if (emailIsDueUpdate) markUpdateSent();
});

// ===== Parents: invites, read-only view, update reminders =====

// "a@x.com, B@y.com" -> ["a@x.com", "b@y.com"] (lowercase, no blanks or repeats)
function parseEmails(text) {
  return [...new Set(text.split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
}

function randomCode() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function inviteLink(code) {
  return `${window.location.origin}${window.location.pathname}?invite=${code}`;
}

// True when the app is only reachable from this computer or home network,
// so a link in an email won't open for parents yet
function isLocalOnlyAddress() {
  const h = window.location.hostname;
  return h === "localhost" || h.endsWith(".localhost") || h === "[::1]" ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
}

// An invite lets anyone who signs in with one of these emails see this student
async function createInvite(studentDocId, studentName, emails, kind = "parent") {
  const code = randomCode();
  await setDoc(doc(db, "invites", code), {
    kind,
    studentDocId,
    studentName,
    emails,
    createdBy: currentUser.uid,
    createdAt: serverTimestamp()
  });
  return { code, link: inviteLink(code) };
}

function inviteEmailText(studentName, link) {
  return [
    "Hi,",
    "",
    `I've set up an online behavior chart for ${studentName}. Teachers fill it in during the school day, and you can look at it any time to see how the day is going.`,
    "",
    "To see it, open this link:",
    link,
    "",
    "The first time, create an account using this email address (the one this message was sent to). After that, just log in.",
    "",
    "Thank you!"
  ].join("\n");
}

function openMailto(emails, subject, body) {
  const to = emails.map(encodeURIComponent).join(",");
  window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ----- After adding a student: send the invite -----

let pendingInviteEmail = null; // { name, emails, link }
const inviteStepEl = document.querySelector("#invite-step");
const inviteStepStatusEl = document.querySelector("#invite-step-status");

function showInviteStep(name, emails, link) {
  pendingInviteEmail = { name, emails, link };
  document.querySelector("#invite-step-name").textContent = name;
  document.querySelector("#invite-step-emails").textContent = emails.join(", ");
  const warning = document.querySelector("#invite-step-warning");
  warning.hidden = !isLocalOnlyAddress();
  warning.textContent = "Heads up: the app is only running on this computer right now, so parents can't open the link yet. It will work once the app is put online. You can still send it now, or send it later from Edit student.";
  inviteStepStatusEl.textContent = "";
  inviteStepEl.hidden = false;
  inviteStepEl.scrollIntoView({ block: "nearest" });
  document.querySelector("#send-invite-btn").focus();
}

document.querySelector("#send-invite-btn").addEventListener("click", () => {
  const p = pendingInviteEmail;
  if (!p) return;
  openMailto(p.emails, `${p.name}'s behavior chart`, inviteEmailText(p.name, p.link));
  inviteStepStatusEl.textContent = "Your email app should open with the invite. Nothing is sent until you press Send there.";
});

document.querySelector("#copy-invite-btn").addEventListener("click", async () => {
  if (!pendingInviteEmail) return;
  try {
    await navigator.clipboard.writeText(pendingInviteEmail.link);
    inviteStepStatusEl.textContent = "Link copied.";
  } catch {
    inviteStepStatusEl.textContent = `Copy this link: ${pendingInviteEmail.link}`;
  }
});

document.querySelector("#done-invite-btn").addEventListener("click", () => {
  inviteStepEl.hidden = true;
  pendingInviteEmail = null;
});

// ----- From Edit student: invite (again) -----

document.querySelector("#edit-send-invite-btn").addEventListener("click", async () => {
  if (!editParentEmailsInput.checkValidity()) {
    editInviteStatusEl.textContent = "One of the email addresses doesn't look right. Separate several with commas.";
    return;
  }
  const emails = parseEmails(editParentEmailsInput.value);
  if (!emails.length) {
    editInviteStatusEl.textContent = "Type a parent email first.";
    editParentEmailsInput.focus();
    return;
  }
  const name = editNameInput.value.trim() || currentStudent.name;
  try {
    const invite = await createInvite(currentStudentId, name, emails);
    openMailto(emails, `${name}'s behavior chart`, inviteEmailText(name, invite.link));
    editInviteStatusEl.textContent = (isLocalOnlyAddress()
      ? "Invite created. Note: the app is only on this computer right now, so the link won't open for parents until it's put online. "
      : "") + "Your email app should open with the invite. If you changed the emails, remember to Save changes too.";
  } catch (err) {
    editInviteStatusEl.textContent = `Couldn't create the invite: ${err.message}`;
  }
});

// ----- Accepting an invite (runs right after sign-up or log-in) -----

// Returns null (no invite), { ok: message } or { error: message }
async function acceptPendingInvite(user) {
  const code = sessionStorage.getItem("pendingInvite");
  if (!code) return null;
  sessionStorage.removeItem("pendingInvite");
  try {
    const inviteRef = doc(db, "invites", code);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      return { error: "This invite link doesn't work any more. Ask the teacher who sent it for a new one." };
    }
    const invite = inviteSnap.data();
    const email = (user.email || "").toLowerCase();
    if (!(invite.emails || []).includes(email)) {
      return { error: `This invite was sent to a different email address. Log out and use that address, or ask the teacher to invite ${user.email}.` };
    }
    if (invite.kind === "teacher") return acceptTeacherInvite(user, code, invite);
    const userRef = doc(db, "users", user.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists() && userSnap.data().role === "teacher") {
      return { error: "You're logged in with a teacher account, so the parent invite wasn't used. Parents need their own account." };
    }
    if (!userSnap.exists()) {
      await setDoc(userRef, { name: user.email, email, role: "parent", viaInvite: code, createdAt: serverTimestamp() });
    }
    // joinInvite lets the security rules check this invite allows the change
    await setDoc(doc(db, "students", invite.studentDocId), { parentIds: arrayUnion(user.uid), joinInvite: code }, { merge: true });
    await setDoc(inviteRef, { acceptedBy: arrayUnion(user.uid), lastAcceptedAt: serverTimestamp() }, { merge: true });
    return { ok: `You're all set. You can now see ${invite.studentName}'s chart.` };
  } catch (err) {
    return { error: `Couldn't use the invite: ${err.message}` };
  }
}

// ----- Parent home -----

async function loadParentHome(message = null) {
  showView("parent");
  progressLoaded = false;
  const resultEl = document.querySelector("#invite-result");
  resultEl.hidden = !message;
  resultEl.classList.toggle("is-error", Boolean(message?.error));
  resultEl.textContent = message ? (message.ok || message.error) : "";

  const listEl = document.querySelector("#parent-student-list");
  listEl.textContent = "Loading…";
  try {
    const snap = await getDocs(query(collection(db, "students"), where("parentIds", "array-contains", currentUser.uid)));
    listEl.textContent = "";
    if (snap.empty) {
      listEl.textContent = "No charts are shared with you yet. Ask your child's teacher to send you an invite link.";
      return;
    }
    snap.forEach((studentDoc) => {
      const { name } = studentDoc.data();
      const card = document.createElement("button");
      card.className = "student-card";
      const initials = document.createElement("span");
      initials.className = "initials";
      initials.textContent = name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
      const label = document.createElement("span");
      label.textContent = name;
      card.append(initials, label);
      card.addEventListener("click", () => openChart(studentDoc.id));
      listEl.appendChild(card);
    });
  } catch (err) {
    listEl.textContent = `Couldn't load your child's chart: ${err.message}`;
  }
}

// ----- Progress update reminders -----

const FREQUENCY_TEXT = { weekly: "every week", biweekly: "every 2 weeks", monthly: "every month" };

// Next date an update is due: one interval after the last one sent
// (or after reminders were turned on, if none sent yet)
function nextUpdateDueKey(parentUpdates) {
  const from = dateFromKey(parentUpdates.lastSentOn || parentUpdates.startedOn);
  if (parentUpdates.frequency === "weekly") from.setDate(from.getDate() + 7);
  else if (parentUpdates.frequency === "biweekly") from.setDate(from.getDate() + 14);
  else addMonths(from, 1);
  return dateKeyOf(from);
}

function updateIsDue(parentUpdates) {
  if (!parentUpdates?.frequency || !(parentUpdates.lastSentOn || parentUpdates.startedOn)) return false;
  return nextUpdateDueKey(parentUpdates) <= todayKey();
}

function showUpdateDue() {
  const box = document.querySelector("#update-due");
  const pu = currentStudent.parentUpdates;
  const due = currentRole === "teacher" && updateIsDue(pu);
  box.hidden = !due;
  if (!due) return;
  const last = pu.lastSentOn ? `Last sent ${longDate(pu.lastSentOn)}` : "None sent yet";
  document.querySelector("#update-due-text").textContent =
    `You planned to send one ${FREQUENCY_TEXT[pu.frequency] || "regularly"} to ${(currentStudent.parentEmails || []).join(", ")}. ${last}.`;
}

document.querySelector("#send-due-update-btn").addEventListener("click", async () => {
  // Match the summary to how often updates go out
  const wanted = currentStudent.parentUpdates?.frequency === "monthly" ? "30" : "14";
  if (progressRange !== wanted || !progressLoaded) {
    progressRange = wanted;
    await loadProgress();
  }
  openEmailForm({ dueUpdate: true });
  emailForm.scrollIntoView({ block: "start", behavior: "smooth" });
});

// Called when the teacher opens a due update in their email app
async function markUpdateSent() {
  emailIsDueUpdate = false;
  const today = todayKey();
  try {
    await setDoc(doc(db, "students", currentStudentId), { parentUpdates: { lastSentOn: today } }, { merge: true });
    currentStudent = { ...currentStudent, parentUpdates: { ...currentStudent.parentUpdates, lastSentOn: today } };
    showUpdateDue();
  } catch (err) {
    emailStatusEl.textContent += ` (Couldn't mark the update as sent: ${err.message})`;
  }
}

// ===== Sharing a student with other teachers =====
// Teachers on a student are in teacherIds. Inviting one creates an invite with
// kind "teacher" and records it on the student as teacherInvites[code] until
// it's used or cancelled.

const editTeacherListEl = document.querySelector("#edit-teacher-list");
const editTeacherEmailInput = document.querySelector("#edit-teacher-email");
const editTeacherStatusEl = document.querySelector("#edit-teacher-status");
const addTeacherBtn = document.querySelector("#add-teacher-btn");
let teacherListToken = 0;
let loadedTeacherEmails = new Set();

function teacherInviteEmailText(studentName, link) {
  return [
    "Hi,",
    "",
    `I've added you as a teacher on ${studentName}'s behavior chart, so we can both fill it in during the day and keep one shared record.`,
    "",
    "To get to it, open this link:",
    link,
    "",
    "Log in with this email address (the one this message was sent to), or create an account with it if you don't have one yet. The student will then show up on your home page.",
    "",
    "Thanks!"
  ].join("\n");
}

function personRow(mainText, subText, buttons = []) {
  const li = document.createElement("li");
  const who = document.createElement("span");
  who.className = "person";
  const main = document.createElement("span");
  main.className = "person-name";
  main.textContent = mainText;
  who.appendChild(main);
  if (subText) {
    const sub = document.createElement("span");
    sub.className = "person-sub";
    sub.textContent = subText;
    who.appendChild(sub);
  }
  const actions = document.createElement("span");
  actions.className = "person-actions";
  buttons.forEach(([text, onClick]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-quiet btn-small";
    btn.textContent = text;
    btn.addEventListener("click", () => onClick(btn));
    actions.appendChild(btn);
  });
  li.append(who, actions);
  return li;
}

async function renderTeacherList() {
  const token = ++teacherListToken;
  const s = currentStudent;
  const teacherIds = s.teacherIds || [];
  const pending = Object.entries(s.teacherInvites || {})
    .sort(([, a], [, b]) => (a.invitedOn || "").localeCompare(b.invitedOn || ""));

  // Look up names; a missing or unreadable account still gets a row
  const people = await Promise.all(teacherIds.map(async (uid) => {
    if (uid === currentUser.uid) return { uid, name: null, email: currentUser.email };
    try {
      const snap = await getDoc(doc(db, "users", uid));
      const data = snap.exists() ? snap.data() : {};
      return { uid, name: data.name || null, email: data.email || null };
    } catch {
      return { uid, name: null, email: null };
    }
  }));
  if (token !== teacherListToken) return; // a newer render started

  loadedTeacherEmails = new Set(people.map((p) => (p.email || "").toLowerCase()).filter(Boolean));
  editTeacherListEl.textContent = "";
  const canRemove = teacherIds.length > 1;

  people.forEach((p) => {
    if (p.uid === currentUser.uid) {
      editTeacherListEl.appendChild(personRow("You", p.email,
        canRemove ? [["Remove me", leaveStudent]] : []));
      return;
    }
    const main = p.name && p.name !== p.email ? p.name : (p.email || "A teacher");
    const sub = p.name && p.email && p.name !== p.email ? p.email : "";
    editTeacherListEl.appendChild(personRow(main, sub, [["Remove", (btn) => removeTeacher(p, main, btn)]]));
  });

  pending.forEach(([code, inv]) => {
    const since = inv.invitedOn ? `Invited ${longDate(inv.invitedOn)}, hasn't joined yet` : "Invited, hasn't joined yet";
    editTeacherListEl.appendChild(personRow(inv.email, since, [
      ["Resend", () => sendTeacherInviteEmail(inv.email, code)],
      ["Cancel", (btn) => cancelTeacherInvite(code, inv.email, btn)]
    ])).classList.add("is-pending");
  });

  if (!canRemove && !pending.length) {
    const li = document.createElement("li");
    li.className = "people-empty";
    li.textContent = "Only you so far. Invite a co-teacher, aide or specialist below.";
    editTeacherListEl.appendChild(li);
  }
}

function sendTeacherInviteEmail(email, code) {
  const name = currentStudent.name;
  openMailto([email], `${name}'s behavior chart`, teacherInviteEmailText(name, inviteLink(code)));
  editTeacherStatusEl.textContent = (isLocalOnlyAddress()
    ? "Note: the app is only on this computer right now, so the link won't open for them until it's put online. "
    : "") + "Your email app should open with the invite. Nothing is sent until you press Send there.";
}

async function inviteTeacher() {
  const email = editTeacherEmailInput.value.trim().toLowerCase();
  if (!email || !editTeacherEmailInput.checkValidity() || email.includes(",")) {
    editTeacherStatusEl.textContent = "Type one teacher's email address.";
    editTeacherEmailInput.focus();
    return;
  }
  if (email === (currentUser.email || "").toLowerCase()) {
    editTeacherStatusEl.textContent = "That's you. You're already on this student.";
    return;
  }
  if (loadedTeacherEmails.has(email)) {
    editTeacherStatusEl.textContent = `${email} is already a teacher on this student.`;
    return;
  }
  // Already invited: just send the same link again
  const existing = Object.entries(currentStudent.teacherInvites || {}).find(([, inv]) => inv.email === email);
  if (existing) {
    editTeacherEmailInput.value = "";
    sendTeacherInviteEmail(email, existing[0]);
    return;
  }

  addTeacherBtn.disabled = true;
  try {
    const { code } = await createInvite(currentStudentId, currentStudent.name, [email], "teacher");
    const entry = { email, invitedBy: currentUser.uid, invitedOn: todayKey() };
    await setDoc(doc(db, "students", currentStudentId), { teacherInvites: { [code]: entry } }, { merge: true });
    currentStudent = { ...currentStudent, teacherInvites: { ...(currentStudent.teacherInvites || {}), [code]: entry } };
    editTeacherEmailInput.value = "";
    sendTeacherInviteEmail(email, code);
    renderTeacherList();
  } catch (err) {
    editTeacherStatusEl.textContent = `Couldn't create the invite: ${err.message}`;
  } finally {
    addTeacherBtn.disabled = false;
  }
}

addTeacherBtn.addEventListener("click", inviteTeacher);
editTeacherEmailInput.addEventListener("keydown", (event) => {
  // Enter adds the teacher instead of submitting the whole Edit form
  if (event.key === "Enter") {
    event.preventDefault();
    inviteTeacher();
  }
});

async function cancelTeacherInvite(code, email, btn) {
  if (!confirm(`Cancel the invite to ${email}? The link they were sent will stop working.`)) return;
  btn.disabled = true;
  try {
    await setDoc(doc(db, "students", currentStudentId), { teacherInvites: { [code]: deleteField() } }, { merge: true });
    await deleteDoc(doc(db, "invites", code));
    const rest = { ...(currentStudent.teacherInvites || {}) };
    delete rest[code];
    currentStudent = { ...currentStudent, teacherInvites: rest };
    editTeacherStatusEl.textContent = `Invite to ${email} cancelled.`;
    renderTeacherList();
  } catch (err) {
    btn.disabled = false;
    editTeacherStatusEl.textContent = `Couldn't cancel the invite: ${err.message}`;
  }
}

async function removeTeacher(person, label, btn) {
  if ((currentStudent.teacherIds || []).length < 2) return;
  if (!confirm(`Remove ${label} from ${currentStudent.name}? They won't be able to see or fill in this chart any more. Ratings they already entered stay.`)) return;
  btn.disabled = true;
  try {
    await setDoc(doc(db, "students", currentStudentId), { teacherIds: arrayRemove(person.uid) }, { merge: true });
    currentStudent = { ...currentStudent, teacherIds: currentStudent.teacherIds.filter((id) => id !== person.uid) };
    editTeacherStatusEl.textContent = `${label} was removed.`;
    renderTeacherList();
  } catch (err) {
    btn.disabled = false;
    editTeacherStatusEl.textContent = `Couldn't remove them: ${err.message}`;
  }
}

async function leaveStudent(btn) {
  if ((currentStudent.teacherIds || []).length < 2) return;
  if (!confirm(`Remove yourself from ${currentStudent.name}? The other teachers keep the chart, and you won't see it any more unless someone invites you again.`)) return;
  btn.disabled = true;
  try {
    await setDoc(doc(db, "students", currentStudentId), { teacherIds: arrayRemove(currentUser.uid) }, { merge: true });
    await loadTeacherHome({ ok: `You've been removed from ${currentStudent.name}.` });
  } catch (err) {
    btn.disabled = false;
    editTeacherStatusEl.textContent = `Couldn't remove you: ${err.message}`;
  }
}

// Called by acceptPendingInvite once the email has been checked
async function acceptTeacherInvite(user, code, invite) {
  // Teacher links work once, so an old link can't undo a removal
  if (invite.lastAcceptedAt) {
    return { error: "This teacher invite has already been used. If it was yours, the student is on your home page. Otherwise ask for a new invite." };
  }
  const email = (user.email || "").toLowerCase();
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef);
  if (userSnap.exists() && userSnap.data().role === "parent") {
    return { error: "This invite is for a teacher, but you're logged in with a parent account. Log out and create a teacher account with the invited email." };
  }
  if (!userSnap.exists()) {
    await setDoc(userRef, { name: user.email, email, role: "teacher", viaInvite: code, createdAt: serverTimestamp() });
  }
  await setDoc(doc(db, "students", invite.studentDocId), {
    teacherIds: arrayUnion(user.uid),
    teacherInvites: { [code]: deleteField() },
    joinInvite: code
  }, { merge: true });
  await setDoc(doc(db, "invites", code), { acceptedBy: arrayUnion(user.uid), lastAcceptedAt: serverTimestamp() }, { merge: true });
  return { ok: `You've joined ${invite.studentName}'s chart. It's in your list below.` };
}
