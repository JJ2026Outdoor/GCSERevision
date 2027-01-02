import { MATHS_TESTS } from "../data/maths.js";
import { SCIENCE_TESTS } from "../data/science.js";
import { ENGLISH_TESTS } from "../data/english.js";
import { MATHS_GENERATORS } from "../data/maths-generators.js";
import { SCIENCE_GENERATORS } from "../data/science-generators.js";
import { ENGLISH_GENERATORS } from "../data/english-generators.js";
import { PAST_PAPER_QUESTIONS } from "../data/past-papers.js";
import { INTERACTIVE_QUESTIONS, INTERACTIVE_GENERATORS } from "../data/interactive-questions.js";
import { INTERACTIVE_TYPES } from "./interactive.js";
import { examFocusTopics } from "./report.js";

export const SUBJECTS = {
  maths: {
    key: "maths",
    name: "Maths",
    fullName: "GCSE Mathematics and Numeracy (Foundation)",
    className: "maths",
    topics: MATHS_TESTS
  },
  science: {
    key: "science",
    name: "Science",
    fullName: "GCSE The Sciences (Double Award)",
    className: "science",
    topics: SCIENCE_TESTS
  },
  english: {
    key: "english",
    name: "English",
    fullName: "GCSE English Language and Literature",
    className: "english",
    topics: ENGLISH_TESTS
  }
};

// Each "topic" (data/*.js calls these "tests") is a bank of ~8 questions on
// one area, e.g. Maths > Algebra. A session (daily mixed, or topic practice)
// draws 5 random questions from a pool built from one or more topics, so the
// same topic doesn't show the identical 5 questions every time.

export function getTopic(subjectKey, topicId) {
  const subject = SUBJECTS[subjectKey];
  if (!subject) return null;
  return subject.topics.find((t) => t.id === topicId) || null;
}

function tagQuestions(topic) {
  return topic.questions.map((q) => ({
    ...q,
    topicId: topic.id,
    topicTitle: topic.title,
    // A question can bring its own passage, or set null when the quote is in the prompt.
    passage: q.passage !== undefined ? q.passage : topic.passage || null
  }));
}

// All three subjects now draw from randomised "generator" questions — see
// data/maths-generators.js, data/science-generators.js and
// data/english-generators.js — each one re-rolled with fresh numbers/words
// every time it's included in a pool. Science's and English's generators are
// both deliberately limited to the parts of that subject which are genuinely
// rule-based rather than comprehension/recall-based: Science's cover Physics
// calculations, balancing an equation and a genetics cross (every formula/
// cross type already appears as a hand-written question in data/science.js);
// English's are confined entirely to topic english-1 (SPaG & Vocabulary) —
// synonyms/antonyms, homophones, possessive apostrophes, irregular verb
// tenses, word class identification, comma placement and formal/informal
// register — built from curated word/sentence banks or wrong-option rules
// that hold regardless of which words get slotted in, so the generated
// answer is correct by construction. english-2 through english-5
// (comprehension, fiction inference, literary devices, poetry) get no
// generators, for the same reason science-1 (pure recall) didn't.
function generatorsForSubject(subjectKey) {
  const own = { maths: MATHS_GENERATORS, science: SCIENCE_GENERATORS, english: ENGLISH_GENERATORS }[subjectKey] || [];
  return [...own, ...INTERACTIVE_GENERATORS.filter((g) => g.topicId.startsWith(`${subjectKey}-`))];
}

function interactiveForTopic(topicId) {
  return INTERACTIVE_QUESTIONS.filter((q) => q.topicId === topicId);
}

// The tap-based types are a small share of the bank, so left to chance she would
// rarely see one. Every daily and topic session gets at least one where it can.
function ensureInteractive(subjectKey, questions, excludeIds) {
  if (questions.some((q) => INTERACTIVE_TYPES.includes(q.type))) return questions;
  for (const i of shuffle(questions.map((_, index) => index))) {
    const pool = getTopicQuestionPool(subjectKey, questions[i].topicId).filter((q) => INTERACTIVE_TYPES.includes(q.type));
    if (!pool.length) continue;
    const fresh = pool.filter((q) => !excludeIds.has(q.id));
    questions[i] = shuffle(fresh.length ? fresh : pool)[0];
    break;
  }
  return questions;
}

function tagGenerated(subjectKey, generatorDef) {
  const topic = getTopic(subjectKey, generatorDef.topicId);
  const q = generatorDef.generate();
  return {
    ...q,
    id: generatorDef.id,
    topicId: generatorDef.topicId,
    topicTitle: topic ? topic.title : generatorDef.topicId,
    passage: null,
    generated: true,
    // grade/hint live on the generator descriptor (fixed per generator),
    // not on the freshly-generated question itself.
    grade: generatorDef.grade,
    hint: generatorDef.hint
  };
}

// Real past-paper questions (see data/past-papers.js) are folded into the
// same pools as the hand-written and generated ones, tagged with `pastPaper`
// so the UI can show a small "which paper this came from" stamp. All three
// subjects have real past-paper content now (Maths, Science and English), as
// long as each question's topicId matches a real topic in that subject —
// this comment used to say "only Maths has any right now", which was true
// when it was written but is stale as of the content added since.
function pastPapersForSubject(subjectKey) {
  return PAST_PAPER_QUESTIONS.filter(
    (q) =>
      getTopic(subjectKey, q.topicId) !== null &&
      !(q.source && PAUSED_PAPER_KEYS.includes(paperKeyFor(q.source)))
  );
}

// Papers temporarily switched OFF everywhere — daily/topic pools, exam mode
// and the assessor's "start any paper" list — without deleting a single
// question from data/past-papers.js. The two Summer 2025 English papers below
// (3700U20 / 3700U30) belong to the older, separate WJEC English Language
// qualification (entry codes 3700), not the 3750 English Language and
// Literature course she sits; Unit 2 and Unit 3 there are non-exam
// assessments anyway. Paused until after the Unit 1 exam on 2 Nov 2026 so
// English revision time goes on Unit 1. To bring them back, empty this array.
export const PAUSED_PAPER_KEYS = [
  "S25|Unit 2: Reading and Writing: Description, Narration and Exposition",
  "S25|Unit 3: Reading and Writing: Argumentation, Persuasion and Instructional"
];

function tagPastPaper(subjectKey, q) {
  const topic = getTopic(subjectKey, q.topicId);
  return {
    ...q,
    topicTitle: topic ? topic.title : q.topicId,
    passage: null,
    pastPaper: true
  };
}

// ---------- exam mode: sitting one real past paper, start to finish ----------
//
// Unlike "daily"/"topic" (which draw a small, level-adjusted sample), exam
// mode runs every question from one specific real past paper, in the order
// they appeared in that paper — nothing adaptive, since the whole point is
// sitting the same paper anyone would.

// Every question's `source` field (see past-papers.js) already identifies
// which real paper it came from — this just turns that into a single stable
// string key, since `source.paper` alone isn't guaranteed unique across the
// two source codes (S25, SAM).
export function paperKeyFor(source) {
  return `${source.code}|${source.paper}`;
}

// Natural (alphanumeric-aware) comparator for question ids like "pp-u1-6a"
// vs "pp-u1-13", or "sam-sci2-1a-ii" vs "sam-sci2-7" — splits each id into
// alternating digit/non-digit runs and compares numeric runs as numbers, so
// "13" sorts after "6" instead of before it (as plain string comparison
// would). This is what puts a paper's questions back into their original
// paper order — the ids were assigned following each paper's own question
// numbering when the content was transcribed, so sorting ids this way
// reconstructs that order without needing a separate stored sequence number.
function naturalIdCompare(a, b) {
  const chunk = (s) => s.match(/\d+|\D+/g) || [];
  const ca = chunk(a);
  const cb = chunk(b);
  for (let i = 0; i < Math.max(ca.length, cb.length); i++) {
    const x = ca[i] ?? "";
    const y = cb[i] ?? "";
    const nx = Number(x);
    const ny = Number(y);
    if (x !== "" && y !== "" && !isNaN(nx) && !isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

// Lists the real past papers available for a subject — one entry per
// distinct paper (grouped by paperKeyFor), with a question count, in the
// order that paper's questions first appear in the subject's pool.
export function getAvailablePapers(subjectKey) {
  const pool = pastPapersForSubject(subjectKey).map((q) => tagPastPaper(subjectKey, q));
  const byKey = new Map();
  for (const q of pool) {
    if (!q.source) continue;
    const key = paperKeyFor(q.source);
    if (!byKey.has(key)) {
      byKey.set(key, { key, code: q.source.code, label: q.source.label, paper: q.source.paper, count: 0 });
    }
    byKey.get(key).count += 1;
  }
  return [...byKey.values()];
}

// Official "time allowed" for each real past paper, taken directly from that
// paper's own front page/instructions (not estimated) — confirmed against
// the source PDF for every paper except the two SAM English ones, which
// don't have a source PDF in this project's uploads to confirm from (see
// GCSERevision-current-state.md). Those two fall back to
// DEFAULT_TIME_ALLOWED_MINUTES, clearly flagged as unconfirmed rather than
// presented as a real figure. The two real S25 English papers added since
// (Unit 2 and Unit 3) both state "2 hours" directly on their own front page,
// so those ARE confirmed and listed below like every other real paper.
export const PAPER_TIME_ALLOWED_MINUTES = {
  "S25|Unit 1 (Non-Calculator)": 90,
  "S25|Unit 2 (Calculator-Allowed)": 90,
  "S25|Unit 2: Reading and Writing: Description, Narration and Exposition": 120,
  "S25|Unit 3: Reading and Writing: Argumentation, Persuasion and Instructional": 120,
  // Both English SAMs state "Time 1 hour 30 minutes" on their own front page
  // (Unit 1 SAM v4 Feb 2026; Unit 6 SAM), so they're confirmed, not defaulted.
  "SAM|Unit 1: Context and Meaning": 90,
  "SAM|Unit 6: Connections": 90,
  "SAM|Mathematics and Numeracy Unit 1 (Calculator-Allowed)": 90,
  "SAM|Mathematics and Numeracy Unit 2 (Non-Calculator)": 90,
  "SAM|Mathematics and Numeracy Unit 3 (Calculator-Allowed)": 105,
  "SAM|Unit 1: Biology - Basis of Life": 75,
  "SAM|Unit 2: Chemistry - Chemical Substances and How They Behave": 75,
  "SAM|Unit 3: Physics - Forces, Motion and the Universe": 75,
  "SAM|Unit 4: Biology - Continuity of Life": 75,
  "SAM|Unit 5: Chemistry - Chemical Bonding, Reactions and Resources": 75,
  "SAM|Unit 6: Physics - Waves, Electricity and Energy": 75,
  "SAM|Unit 7a: Scientific Enquiry - An Enquiry into the Effect of Temperature on Respiration in Yeast": 60,
  "SAM|Unit 7b: Scientific Enquiry - An Enquiry into the Changes in Temperature in an Exothermic Reaction": 60,
  "SAM|Unit 7c: Scientific Enquiry - An Enquiry into the Angle of Light Refraction": 60
};
const DEFAULT_TIME_ALLOWED_MINUTES = 60;
// Papers not present in PAPER_TIME_ALLOWED_MINUTES above — currently just
// the two English past papers — so the UI can say so plainly instead of
// quietly presenting a guessed number as if it were real.
export const UNCONFIRMED_TIME_ALLOWED_PAPER_KEYS = [];

export function timeAllowedMinutes(paperKey) {
  return PAPER_TIME_ALLOWED_MINUTES[paperKey] || DEFAULT_TIME_ALLOWED_MINUTES;
}

// Which specific real paper to sit next for a subject's turn in the exam
// rotation: whichever of that subject's real papers she hasn't sat yet
// (earliest-added first), or — once she's sat all of them at least once —
// whichever one she sat longest ago. Keeps a 4-weekly rotation from
// repeating the same paper every cycle while there's still a fresh one
// available, without needing any separate "which paper next" setting stored
// anywhere.
export function pickExamPaper(subjectKey, priorResults) {
  const papers = getAvailablePapers(subjectKey);
  if (!papers.length) return null;
  const lastSatAt = new Map();
  priorResults
    .filter((r) => r.subject === subjectKey && r.mode === "exam" && r.paperKey)
    .forEach((r) => {
      const t = new Date(r.timestamp).getTime();
      if (!lastSatAt.has(r.paperKey) || t > lastSatAt.get(r.paperKey)) lastSatAt.set(r.paperKey, t);
    });
  const notYetSat = papers.filter((p) => !lastSatAt.has(p.key));
  if (notYetSat.length) return notYetSat[0];
  return papers.slice().sort((a, b) => lastSatAt.get(a.key) - lastSatAt.get(b.key))[0];
}

export function getSubjectQuestionPool(subjectKey) {
  const subject = SUBJECTS[subjectKey];
  if (!subject) return [];
  const generated = generatorsForSubject(subjectKey).map((g) => tagGenerated(subjectKey, g));
  const pastPapers = pastPapersForSubject(subjectKey).map((q) => tagPastPaper(subjectKey, q));
  const tapped = subject.topics.flatMap((t) => tagQuestions({ ...t, questions: interactiveForTopic(t.id) }));
  return [...subject.topics.flatMap(tagQuestions), ...tapped, ...generated, ...pastPapers];
}

export function getTopicQuestionPool(subjectKey, topicId) {
  const topic = getTopic(subjectKey, topicId);
  if (!topic) return [];
  const generated = generatorsForSubject(subjectKey)
    .filter((g) => g.topicId === topicId)
    .map((g) => tagGenerated(subjectKey, g));
  const pastPapers = pastPapersForSubject(subjectKey)
    .filter((q) => q.topicId === topicId)
    .map((q) => tagPastPaper(subjectKey, q));
  return [...tagQuestions(topic), ...tagQuestions({ ...topic, questions: interactiveForTopic(topic.id) }), ...generated, ...pastPapers];
}

function shuffle(array) {
  const arr = array.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const SESSION_LENGTH = 5;

// The real grade ladder Wales uses for these double-award GCSEs (English
// Language and Literature, Mathematics and Numeracy, The Sciences) is a
// paired-letter scale — GG, FF, EE, DD, CC, BB, AA, A*A*. This app only
// covers Foundation-tier content, which realistically tops out well below
// the highest bands, so questions are graded across the bottom 5 of those —
// GG (easiest) through CC (hardest) — rather than the full 8-point scale.
export const GRADES = ["GG", "FF", "EE", "DD", "CC"];
const LEVEL_UP_STREAK = 3; // matches the "3 wrong in a row" weak-topic threshold, mirrored the other way

// Flattens every session's `answers` array (in date order) into one list —
// used both for weak-topic detection (app.js) and for working out a topic's
// current difficulty level (below).
export function flattenAnswers(results) {
  const sorted = [...results].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const flat = [];
  sorted.forEach((r) => (r.answers || []).forEach((a) => flat.push(a)));
  return flat;
}

// Everyone starts a topic at the easiest band. 3 correct answers in a row on
// that topic (across any session, daily or topic-practice) nudges the next
// questions up one grade; any wrong answer nudges back down one grade — never
// a hard reset to the bottom on a single slip. This is deliberately the
// mirror image of the existing "3 wrong in a row" weak-topic flag: that one
// flags for remedial practice, this one raises the ceiling as she improves.
export function computeTopicLevel(flatAnswers, topicId) {
  let level = 0;
  let streak = 0;
  flatAnswers
    .filter((a) => a.topicId === topicId)
    .forEach((a) => {
      if (a.correct) {
        streak += 1;
        if (streak >= LEVEL_UP_STREAK) {
          level = Math.min(level + 1, GRADES.length - 1);
          streak = 0;
        }
      } else {
        level = Math.max(level - 1, 0);
        streak = 0;
      }
    });
  return level;
}

function gradeIndex(q) {
  const idx = GRADES.indexOf(q.grade);
  return idx === -1 ? Math.floor(GRADES.length / 2) : idx; // any ungraded question defaults to the middle band
}

// Picks `n` questions from `pool`, biased toward grade band `level`: tries an
// exact match first, then widens to both neighbouring bands, then the next
// pair out, and so on — at each step preferring questions not in
// `excludeIds` (last session's set, so the same batch doesn't repeat) before
// re-using them. Degrades gracefully: a topic with little content at the
// exact right level still gets a full session, just from the nearest bands
// available rather than a random assortment.
function drawGraded(pool, level, n, excludeIds) {
  const picked = [];
  const pickedIds = new Set();
  for (let radius = 0; radius <= GRADES.length && picked.length < n; radius++) {
    const band = pool.filter((q) => !pickedIds.has(q.id) && Math.abs(gradeIndex(q) - level) === radius);
    const ordered = [...shuffle(band.filter((q) => !excludeIds.has(q.id))), ...shuffle(band.filter((q) => excludeIds.has(q.id)))];
    for (const q of ordered) {
      if (picked.length >= n) break;
      picked.push(q);
      pickedIds.add(q.id);
    }
  }
  return picked;
}

// mode: "daily" draws exactly one question from EVERY topic in the subject
// (so a subject with 5 topics always covers all 5 in one go); "topic" draws
// all 5 from a single topic. Both are graded: each draw is biased toward
// that topic's current level (see computeTopicLevel) rather than picked
// uniformly at random, so a session gets a little harder as she gets
// consecutive answers right on that topic, and eases off again if something
// is a genuine struggle.
//
// priorResults (this profile's past sessions for this subject, oldest first)
// drives both the level calculation and the "don't repeat last time's exact
// set" exclusion described above drawGraded.
//
// mode: "exam" is different from both of the above: it draws every question
// from one specific real past paper (identified by `paperKey`, from
// paperKeyFor()/getAvailablePapers()), in that paper's own order, with no
// grade-leveling and no exclusion of anything — a real paper is sat whole,
// not adaptively sampled. `timeAllowedMinutes` is carried on the returned
// session so the UI can run a countdown against it without needing a second
// lookup.
export function buildSession(subjectKey, { mode, topicId, paperKey } = { mode: "daily" }, priorResults = []) {
  const subject = SUBJECTS[subjectKey];
  const flat = flattenAnswers(priorResults);

  if (mode === "exam") {
    const pool = pastPapersForSubject(subjectKey).map((q) => tagPastPaper(subjectKey, q));
    const questions = pool
      .filter((q) => q.source && paperKeyFor(q.source) === paperKey)
      .sort((a, b) => naturalIdCompare(a.id, b.id));
    const first = questions[0];
    const paperLabel = first && first.source ? first.source.paper : "Exam";
    return {
      mode: "exam",
      topicId: null,
      paperKey,
      title: paperLabel,
      timeAllowedMinutes: timeAllowedMinutes(paperKey),
      timeConfirmed: !UNCONFIRMED_TIME_ALLOWED_PAPER_KEYS.includes(paperKey),
      questions
    };
  }

  if (mode === "topic") {
    const pool = getTopicQuestionPool(subjectKey, topicId);
    const n = Math.min(SESSION_LENGTH, pool.length);
    const level = computeTopicLevel(flat, topicId);
    const matchingPrior = priorResults.filter((r) => r.mode === "topic" && r.topicId === topicId);
    const lastSession = matchingPrior[matchingPrior.length - 1];
    const excludeIds = new Set(lastSession ? (lastSession.answers || []).map((a) => a.questionId) : []);
    const questions = shuffle(ensureInteractive(subjectKey, drawGraded(pool, level, n, excludeIds), excludeIds));
    const topic = getTopic(subjectKey, topicId);
    return { mode, topicId, title: topic.title, questions };
  }

  const matchingPrior = priorResults.filter((r) => r.mode === "daily" && r.topicId === null);
  const lastSession = matchingPrior[matchingPrior.length - 1];
  const excludeIds = new Set(lastSession ? (lastSession.answers || []).map((a) => a.questionId) : []);
  // Self-marked writing practice stays in topic practice only. The starting topic moves on
  // each session, so subjects with more than five topics still cover all of them.
  const topics = subject.topics.filter((t) => getTopicQuestionPool(subjectKey, t.id).some((q) => q.type !== "selfmark"));
  const questions = [];
  const addFrom = (topic, n) => {
    const pool = getTopicQuestionPool(subjectKey, topic.id);
    questions.push(...drawGraded(pool, computeTopicLevel(flat, topic.id), n, excludeIds));
  };
  // A topic with `focus` gets that many questions every time; the rest take turns.
  topics.filter((t) => t.focus).forEach((t) => addFrom(t, t.focus));
  // Topics she lost in her latest exam come next: 2 places, or 3 where nothing has a standing focus.
  const weak = examFocusTopics(subjectKey, priorResults)
    .map((id) => topics.find((t) => t.id === id && !t.focus))
    .filter(Boolean);
  const weakSlots = weak.length ? Math.min(questions.length ? 2 : 3, SESSION_LENGTH - questions.length) : 0;
  const share = new Map();
  for (let i = 0; i < weakSlots; i++) share.set(weak[i % weak.length], (share.get(weak[i % weak.length]) || 0) + 1);
  share.forEach((n, topic) => addFrom(topic, n));
  const others = topics.filter((t) => !t.focus && !share.has(t));
  const slots = SESSION_LENGTH - questions.length;
  const start = matchingPrior.length * slots;
  for (let i = 0; i < slots; i++) addFrom(others[(start + i) % others.length], 1);
  return { mode: "daily", topicId: null, title: "Today's 5 (Mixed)", questions: shuffle(ensureInteractive(subjectKey, questions, excludeIds)) };
}

function todayKey() {
  return new Date().toDateString();
}

export function hasDoneDailyToday(results, subjectKey) {
  return results.some((r) => r.subject === subjectKey && r.mode === "daily" && new Date(r.timestamp).toDateString() === todayKey());
}
