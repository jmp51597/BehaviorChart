// Tests for firestore.rules, run against the Firestore emulator (never the live project).
// Run with:  npm run test:rules   (needs Java installed; see NOTES.md)
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, beforeEach, describe, it } from "vitest";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import {
  doc, getDoc, setDoc, addDoc, deleteDoc, collection, getDocs, query, where,
  documentId, arrayUnion, arrayRemove, deleteField, serverTimestamp
} from "firebase/firestore";

let env;

// Who's who in the test data
const TEACHER_A = { uid: "teacherA", email: "teacher.a@test.com" };   // on student s1
const TEACHER_B = { uid: "teacherB", email: "teacher.b@test.com" };   // also on s1
const TEACHER_C = { uid: "teacherC", email: "teacher.c@test.com" };   // NOT on s1
const PARENT_P  = { uid: "parentP",  email: "parent.p@test.com" };    // parent of s1
const NEW_PARENT  = { uid: "newParent",  email: "new.parent@test.com" };  // invited, no account doc yet
const NEW_TEACHER = { uid: "newTeacher", email: "new.teacher@test.com" }; // invited, no account doc yet
const STRANGER  = { uid: "stranger", email: "stranger@test.com" };    // signed in, no role

function dbAs(person) {
  return env.authenticatedContext(person.uid, { email: person.email }).firestore();
}
function dbSignedOut() {
  return env.unauthenticatedContext().firestore();
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-behaviorchart",
    firestore: { rules: readFileSync("firestore.rules", "utf8") }
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", TEACHER_A.uid), { name: "Ms. A", email: TEACHER_A.email, role: "teacher" });
    await setDoc(doc(db, "users", TEACHER_B.uid), { name: "Mr. B", email: TEACHER_B.email, role: "teacher" });
    await setDoc(doc(db, "users", TEACHER_C.uid), { name: "Ms. C", email: TEACHER_C.email, role: "teacher" });
    await setDoc(doc(db, "users", PARENT_P.uid),  { name: "Parent P", email: PARENT_P.email, role: "parent" });

    await setDoc(doc(db, "students", "s1"), {
      name: "Test Student",
      goal: "Stay in seat",
      teacherIds: [TEACHER_A.uid, TEACHER_B.uid],
      parentIds: [PARENT_P.uid],
      periods: ["Math"],
      categories: ["Stay in Seat"],
      createdBy: TEACHER_A.uid
    });
    await setDoc(doc(db, "students", "s2"), {
      name: "Other Student",
      teacherIds: [TEACHER_C.uid],
      parentIds: [],
      createdBy: TEACHER_C.uid
    });
    await setDoc(doc(db, "students", "s1", "days", "2026-12-01"), {
      ratings: { "Math__Stay in Seat": 2 },
      notes: {}
    });

    await setDoc(doc(db, "invites", "parentInviteS1"), {
      kind: "parent", studentDocId: "s1", studentName: "Test Student",
      emails: [NEW_PARENT.email], createdBy: TEACHER_A.uid
    });
    await setDoc(doc(db, "invites", "parentInviteS2"), {
      kind: "parent", studentDocId: "s2", studentName: "Other Student",
      emails: [NEW_PARENT.email], createdBy: TEACHER_C.uid
    });
    await setDoc(doc(db, "invites", "teacherInviteS1"), {
      kind: "teacher", studentDocId: "s1", studentName: "Test Student",
      emails: [NEW_TEACHER.email], createdBy: TEACHER_A.uid
    });
    await setDoc(doc(db, "invites", "usedTeacherInviteS1"), {
      kind: "teacher", studentDocId: "s1", studentName: "Test Student",
      emails: [NEW_TEACHER.email], createdBy: TEACHER_A.uid,
      acceptedBy: ["someoneElse"], lastAcceptedAt: new Date()
    });
  });
});

// ---------------------------------------------------------------------------
describe("students: who can see a chart", () => {
  it("a teacher on the student can read it", async () => {
    await assertSucceeds(getDoc(doc(dbAs(TEACHER_A), "students/s1")));
  });
  it("a parent of the student can read it", async () => {
    await assertSucceeds(getDoc(doc(dbAs(PARENT_P), "students/s1")));
  });
  it("a teacher NOT on the student cannot read it", async () => {
    await assertFails(getDoc(doc(dbAs(TEACHER_C), "students/s1")));
  });
  it("a signed-in stranger cannot read it", async () => {
    await assertFails(getDoc(doc(dbAs(STRANGER), "students/s1")));
  });
  it("signed-out visitors cannot read it", async () => {
    await assertFails(getDoc(doc(dbSignedOut(), "students/s1")));
  });

  // These are the exact queries the home pages run
  it("teacher home query (teacherIds array-contains me) works", async () => {
    const db = dbAs(TEACHER_A);
    await assertSucceeds(getDocs(query(collection(db, "students"), where("teacherIds", "array-contains", TEACHER_A.uid))));
  });
  it("parent home query (parentIds array-contains me) works", async () => {
    const db = dbAs(PARENT_P);
    await assertSucceeds(getDocs(query(collection(db, "students"), where("parentIds", "array-contains", PARENT_P.uid))));
  });
  it("listing every student with no filter is refused", async () => {
    await assertFails(getDocs(collection(dbAs(TEACHER_A), "students")));
  });
});

// ---------------------------------------------------------------------------
describe("students: adding, editing, deleting", () => {
  const newStudent = (uid, extra = {}) => ({
    name: "New Kid", teacherIds: [uid], parentIds: [], periods: [], categories: [],
    createdBy: uid, createdAt: serverTimestamp(), ...extra
  });

  it("a teacher can add a student with only themselves as teacher", async () => {
    await assertSucceeds(addDoc(collection(dbAs(TEACHER_C), "students"), newStudent(TEACHER_C.uid)));
  });
  it("a teacher cannot add a student that lists another teacher too", async () => {
    await assertFails(addDoc(collection(dbAs(TEACHER_C), "students"),
      newStudent(TEACHER_C.uid, { teacherIds: [TEACHER_C.uid, TEACHER_A.uid] })));
  });
  it("a teacher cannot add a student 'created by' someone else", async () => {
    await assertFails(addDoc(collection(dbAs(TEACHER_C), "students"),
      newStudent(TEACHER_C.uid, { createdBy: TEACHER_A.uid })));
  });
  it("a parent cannot add a student", async () => {
    await assertFails(addDoc(collection(dbAs(PARENT_P), "students"), newStudent(PARENT_P.uid)));
  });
  it("a stranger with no role cannot add a student", async () => {
    await assertFails(addDoc(collection(dbAs(STRANGER), "students"), newStudent(STRANGER.uid)));
  });

  it("a teacher on the student can edit the goal", async () => {
    await assertSucceeds(setDoc(doc(dbAs(TEACHER_B), "students/s1"), { goal: "Raise hand" }, { merge: true }));
  });
  it("a teacher NOT on the student cannot edit it", async () => {
    await assertFails(setDoc(doc(dbAs(TEACHER_C), "students/s1"), { goal: "Hacked" }, { merge: true }));
  });
  it("a parent cannot edit the student", async () => {
    await assertFails(setDoc(doc(dbAs(PARENT_P), "students/s1"), { goal: "Hacked" }, { merge: true }));
  });
  it("a teacher can remove another teacher", async () => {
    await assertSucceeds(setDoc(doc(dbAs(TEACHER_A), "students/s1"),
      { teacherIds: arrayRemove(TEACHER_B.uid) }, { merge: true }));
  });
  it("the last teacher cannot be removed", async () => {
    await assertFails(setDoc(doc(dbAs(TEACHER_A), "students/s1"),
      { teacherIds: [] }, { merge: true }));
  });
  it("nobody can delete a student, not even its teacher", async () => {
    await assertFails(deleteDoc(doc(dbAs(TEACHER_A), "students/s1")));
  });
});

// ---------------------------------------------------------------------------
describe("days: the daily grid", () => {
  const dayPath = "students/s1/days/2026-12-02";

  it("a teacher on the student can save ratings", async () => {
    await assertSucceeds(setDoc(doc(dbAs(TEACHER_A), dayPath),
      { ratings: { "Math__Stay in Seat": 1 }, updatedBy: TEACHER_A.uid, updatedAt: serverTimestamp() }, { merge: true }));
  });
  it("a teacher can clear a rating and skip a day", async () => {
    await assertSucceeds(setDoc(doc(dbAs(TEACHER_A), "students/s1/days/2026-12-01"),
      { ratings: { "Math__Stay in Seat": deleteField() }, skipped: { reason: "no-school", note: "" } }, { merge: true }));
  });
  it("a parent can read a day", async () => {
    await assertSucceeds(getDoc(doc(dbAs(PARENT_P), "students/s1/days/2026-12-01")));
  });
  it("a parent cannot save ratings", async () => {
    await assertFails(setDoc(doc(dbAs(PARENT_P), dayPath), { ratings: { "Math__Stay in Seat": 2 } }, { merge: true }));
  });
  it("a teacher NOT on the student cannot read or write days", async () => {
    await assertFails(getDoc(doc(dbAs(TEACHER_C), "students/s1/days/2026-12-01")));
    await assertFails(setDoc(doc(dbAs(TEACHER_C), dayPath), { ratings: {} }));
  });
  it("the Progress date-range query works for a parent", async () => {
    const db = dbAs(PARENT_P);
    await assertSucceeds(getDocs(query(collection(db, "students", "s1", "days"),
      where(documentId(), ">=", "2026-11-01"), where(documentId(), "<=", "2026-12-31"))));
  });
});

// ---------------------------------------------------------------------------
describe("users: accounts and roles", () => {
  it("you can read your own account", async () => {
    await assertSucceeds(getDoc(doc(dbAs(PARENT_P), "users/parentP")));
  });
  it("you can check your own account even before it exists (login flow)", async () => {
    await assertSucceeds(getDoc(doc(dbAs(STRANGER), "users/stranger")));
  });
  it("a teacher can read another teacher's name", async () => {
    await assertSucceeds(getDoc(doc(dbAs(TEACHER_A), "users/teacherB")));
  });
  it("a parent cannot read a teacher's account", async () => {
    await assertFails(getDoc(doc(dbAs(PARENT_P), "users/teacherA")));
  });
  it("you can save your email on your own account (login flow)", async () => {
    await assertSucceeds(setDoc(doc(dbAs(TEACHER_A), "users/teacherA"), { email: TEACHER_A.email }, { merge: true }));
  });
  it("a parent cannot promote themselves to teacher", async () => {
    await assertFails(setDoc(doc(dbAs(PARENT_P), "users/parentP"), { role: "teacher" }, { merge: true }));
  });
  it("you cannot edit someone else's account", async () => {
    await assertFails(setDoc(doc(dbAs(TEACHER_A), "users/teacherB"), { name: "x" }, { merge: true }));
  });
  it("a stranger cannot give themselves a role without an invite", async () => {
    await assertFails(setDoc(doc(dbAs(STRANGER), "users/stranger"), { role: "teacher", name: "x" }));
    await assertFails(setDoc(doc(dbAs(STRANGER), "users/stranger"), { role: "parent", name: "x" }));
  });
  it("a stranger cannot borrow an invite sent to someone else's email", async () => {
    await assertFails(setDoc(doc(dbAs(STRANGER), "users/stranger"),
      { role: "parent", viaInvite: "parentInviteS1" }));
  });
  it("a parent invite cannot be used to make a teacher account", async () => {
    await assertFails(setDoc(doc(dbAs(NEW_PARENT), "users/newParent"),
      { role: "teacher", viaInvite: "parentInviteS1" }));
  });

  // Teachers may look up one account by its ID, but never download the whole list
  // (that would expose every parent's email).
  it("a teacher cannot list every account in the app", async () => {
    await assertFails(getDocs(collection(dbAs(TEACHER_C), "users")));
  });
});

// ---------------------------------------------------------------------------
describe("parent invite: the full accept flow from the app", () => {
  it("an invited parent can create their account, join the student, and mark the invite used", async () => {
    const db = dbAs(NEW_PARENT);
    // Same three writes as acceptPendingInvite() in src/main.js, in the same order
    await assertSucceeds(getDoc(doc(db, "invites/parentInviteS1")));
    await assertSucceeds(setDoc(doc(db, "users/newParent"),
      { name: NEW_PARENT.email, email: NEW_PARENT.email, role: "parent", viaInvite: "parentInviteS1", createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, "students/s1"),
      { parentIds: arrayUnion(NEW_PARENT.uid), joinInvite: "parentInviteS1" }, { merge: true }));
    await assertSucceeds(setDoc(doc(db, "invites/parentInviteS1"),
      { acceptedBy: arrayUnion(NEW_PARENT.uid), lastAcceptedAt: serverTimestamp() }, { merge: true }));
    // ...and can now see the chart
    await assertSucceeds(getDoc(doc(db, "students/s1")));
    await assertSucceeds(getDoc(doc(db, "students/s1/days/2026-12-01")));
  });

  it("an existing parent can join a second child with a new invite", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "invites/parentInviteForP"), {
        kind: "parent", studentDocId: "s2", emails: [PARENT_P.email], createdBy: TEACHER_C.uid
      });
    });
    await assertSucceeds(setDoc(doc(dbAs(PARENT_P), "students/s2"),
      { parentIds: arrayUnion(PARENT_P.uid), joinInvite: "parentInviteForP" }, { merge: true }));
  });

  describe("with an account already made", () => {
    beforeEach(async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "users/newParent"),
          { name: "New Parent", email: NEW_PARENT.email, role: "parent", viaInvite: "parentInviteS1" });
      });
    });

    it("cannot join using an invite for a different student", async () => {
      await assertFails(setDoc(doc(dbAs(NEW_PARENT), "students/s1"),
        { parentIds: arrayUnion(NEW_PARENT.uid), joinInvite: "parentInviteS2" }, { merge: true }));
    });
    it("cannot join with no invite", async () => {
      await assertFails(setDoc(doc(dbAs(NEW_PARENT), "students/s1"),
        { parentIds: arrayUnion(NEW_PARENT.uid) }, { merge: true }));
    });
    it("cannot add someone else to parentIds", async () => {
      await assertFails(setDoc(doc(dbAs(NEW_PARENT), "students/s1"),
        { parentIds: arrayUnion(NEW_PARENT.uid, STRANGER.uid), joinInvite: "parentInviteS1" }, { merge: true }));
    });
    it("cannot change anything else while joining", async () => {
      await assertFails(setDoc(doc(dbAs(NEW_PARENT), "students/s1"),
        { parentIds: arrayUnion(NEW_PARENT.uid), joinInvite: "parentInviteS1", goal: "Hacked" }, { merge: true }));
    });
    it("cannot join through a teacher invite", async () => {
      await assertFails(setDoc(doc(dbAs(NEW_PARENT), "students/s1"),
        { parentIds: arrayUnion(NEW_PARENT.uid), joinInvite: "teacherInviteS1" }, { merge: true }));
    });
  });
});

// ---------------------------------------------------------------------------
describe("teacher invite: the full accept flow from the app", () => {
  it("an invited teacher can create their account, join the student, and mark the invite used", async () => {
    const db = dbAs(NEW_TEACHER);
    // Same writes as acceptTeacherInvite() in src/main.js, in the same order
    await assertSucceeds(setDoc(doc(db, "users/newTeacher"),
      { name: NEW_TEACHER.email, email: NEW_TEACHER.email, role: "teacher", viaInvite: "teacherInviteS1", createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, "students/s1"), {
      teacherIds: arrayUnion(NEW_TEACHER.uid),
      teacherInvites: { teacherInviteS1: deleteField() },
      joinInvite: "teacherInviteS1"
    }, { merge: true }));
    await assertSucceeds(setDoc(doc(db, "invites/teacherInviteS1"),
      { acceptedBy: arrayUnion(NEW_TEACHER.uid), lastAcceptedAt: serverTimestamp() }, { merge: true }));
    // ...and can now rate
    await assertSucceeds(setDoc(doc(db, "students/s1/days/2026-12-02"), { ratings: { "Math__Stay in Seat": 2 } }, { merge: true }));
  });

  it("a used teacher invite cannot be used again", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users/newTeacher"),
        { name: "New Teacher", email: NEW_TEACHER.email, role: "teacher" });
    });
    await assertFails(setDoc(doc(dbAs(NEW_TEACHER), "students/s1"), {
      teacherIds: arrayUnion(NEW_TEACHER.uid), joinInvite: "usedTeacherInviteS1"
    }, { merge: true }));
  });

  it("a parent account cannot join as a teacher", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "invites/teacherInviteForP"), {
        kind: "teacher", studentDocId: "s1", emails: [PARENT_P.email], createdBy: TEACHER_A.uid
      });
    });
    await assertFails(setDoc(doc(dbAs(PARENT_P), "students/s1"), {
      teacherIds: arrayUnion(PARENT_P.uid), joinInvite: "teacherInviteForP"
    }, { merge: true }));
  });
});

// ---------------------------------------------------------------------------
describe("invites", () => {
  const newInvite = (createdBy, studentDocId = "s1") => ({
    kind: "parent", studentDocId, studentName: "Test Student",
    emails: ["someone@test.com"], createdBy, createdAt: serverTimestamp()
  });

  it("anyone signed in can open one invite by its code", async () => {
    await assertSucceeds(getDoc(doc(dbAs(STRANGER), "invites/parentInviteS1")));
  });
  it("signed-out visitors cannot open an invite", async () => {
    await assertFails(getDoc(doc(dbSignedOut(), "invites/parentInviteS1")));
  });
  it("nobody can list invites, not even a teacher", async () => {
    await assertFails(getDocs(collection(dbAs(TEACHER_A), "invites")));
  });
  it("a teacher on the student can create an invite", async () => {
    await assertSucceeds(setDoc(doc(dbAs(TEACHER_A), "invites/newCode"), newInvite(TEACHER_A.uid)));
  });
  it("a teacher NOT on the student cannot create an invite for it", async () => {
    await assertFails(setDoc(doc(dbAs(TEACHER_C), "invites/newCode"), newInvite(TEACHER_C.uid)));
  });
  it("a parent cannot create an invite", async () => {
    await assertFails(setDoc(doc(dbAs(PARENT_P), "invites/newCode"), newInvite(PARENT_P.uid)));
  });
  it("only the invited email can mark an invite accepted", async () => {
    await assertFails(setDoc(doc(dbAs(STRANGER), "invites/parentInviteS1"),
      { acceptedBy: arrayUnion(STRANGER.uid), lastAcceptedAt: serverTimestamp() }, { merge: true }));
  });
  it("the invited person cannot change the invite's emails", async () => {
    await assertFails(setDoc(doc(dbAs(NEW_PARENT), "invites/parentInviteS1"),
      { emails: [NEW_PARENT.email, STRANGER.email] }, { merge: true }));
  });
  it("a teacher on the student can cancel an invite", async () => {
    await assertSucceeds(deleteDoc(doc(dbAs(TEACHER_B), "invites/teacherInviteS1")));
  });
  it("a parent cannot cancel an invite", async () => {
    await assertFails(deleteDoc(doc(dbAs(PARENT_P), "invites/parentInviteS1")));
  });
});
