// When exams are owed and how many lessons are owed. Pure functions (no DOM,
// no storage). Both are recomputed from the saved results every time, so there
// is no stored "locked" flag that can drift out of step with what she has done.

export const EXAM_START = new Date(2027, 0, 9); // Saturday 9 January 2027
export const EXAM_SUBJECTS = ["maths", "science"]; // English left out for now: its papers are too short
export const LESSON_START = new Date(2027, 0, 4); // Monday 4 January 2027: lessons stack from this day
export const MAX_LESSONS_PER_DAY = 3;

function startOfDay(d) {
  const x = new Date(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

// Every Saturday from EXAM_START adds one exam, and missed ones stack. Each
// sat exam pays off the oldest slot of its subject, however late it was sat.
// An exam sat before a slot's Saturday does not count towards that slot.
// results: ALL of one profile's results. Returns unpaid slots, oldest first.
export function pendingExams(results, now = new Date()) {
  const sat = results
    .filter((r) => r.mode === "exam")
    .map((r) => ({ subject: r.subject, time: new Date(r.timestamp).getTime() }))
    .sort((a, b) => a.time - b.time);
  const owed = [];
  const today = startOfDay(now);
  for (let i = 0, slot = EXAM_START; slot <= today; i += 1, slot = addDays(EXAM_START, i * 7)) {
    const subjectKey = EXAM_SUBJECTS[i % EXAM_SUBJECTS.length];
    const match = sat.findIndex((s) => s.subject === subjectKey && s.time >= slot.getTime());
    if (match === -1) owed.push({ subjectKey, slotStart: slot });
    else sat.splice(match, 1);
  }
  return owed;
}

// How many lessons she has to do right now. Each day except Saturday adds one
// if she had a weak topic that day; unfinished ones carry over. No lessons are
// shown on a Saturday, and no more than MAX_LESSONS_PER_DAY on any day.
// hadWeakTopic(endOfDay) says whether a topic with a lesson was weak then.
export function lessonsDue({ lessonRecords, hadWeakTopic, now = new Date(), extraDoneToday = 0 }) {
  const today = startOfDay(now);
  let owed = 0;
  let doneToday = 0;
  for (let i = 0, day = LESSON_START; day <= today; i += 1, day = addDays(LESSON_START, i)) {
    const key = day.toDateString();
    let done = lessonRecords.filter((r) => new Date(r.timestamp).toDateString() === key).length;
    if (key === today.toDateString()) {
      done = Math.max(done, extraDoneToday);
      doneToday = done;
    }
    if (day.getDay() !== 6 && hadWeakTopic(addDays(day, 1))) owed += 1;
    owed = Math.max(0, owed - done);
  }
  if (now.getDay() === 6) return { owed, today: 0 };
  return { owed, today: Math.max(0, Math.min(owed, MAX_LESSONS_PER_DAY - doneToday)) };
}

// Adult learners are never locked: this is just the latest Saturday's exam, until it has been sat.
export function currentExam(results, subjects = EXAM_SUBJECTS, now = new Date()) {
  const today = startOfDay(now);
  let latest = null;
  for (let i = 0, slot = EXAM_START; slot <= today; i += 1, slot = addDays(EXAM_START, i * 7)) {
    const subjectKey = EXAM_SUBJECTS[i % EXAM_SUBJECTS.length];
    if (subjects.includes(subjectKey)) latest = { subjectKey, slotStart: slot };
  }
  if (!latest) return null;
  const sat = results.some((r) => r.mode === "exam" && r.subject === latest.subjectKey && new Date(r.timestamp) >= latest.slotStart);
  return sat ? null : latest;
}
