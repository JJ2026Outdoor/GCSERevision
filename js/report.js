// The after-exam report, and which topics it pushes into daily revision. Pure functions (no DOM, no
// storage): everything is worked out from the saved results each time.
//
// The app only sees her final answer, never her working, so a "likely cause" is a best guess. It is
// only given when the answer matches a known mistake; otherwise it says the cause is unclear.

const NO_ANSWER = ["(no answer given)", "(no cells shaded)", "(no regions selected)"];

function num(value) {
  const s = String(value ?? "").replace(/[£€%,\s]/g, "").replace(/(cm|mm|km|m|mph)(\^?[23²³])?$/i, "").replace(/−/g, "-");
  if (s === "") return null;
  const fraction = s.match(/^(-?\d+)\/(\d+)$/);
  const n = fraction ? Number(fraction[1]) / Number(fraction[2]) : Number(s);
  return Number.isFinite(n) ? n : null;
}

const same = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;

// Works out "3 + 4 × 5" either properly or strictly left to right.
function evaluate(tokens, leftToRight) {
  const apply = (a, op, b) => (op === "+" ? a + b : op === "-" ? a - b : op === "×" ? a * b : a / b);
  const t = tokens.slice();
  const passes = leftToRight ? [["+", "-", "×", "÷"]] : [["×", "÷"], ["+", "-"]];
  passes.forEach((ops) => {
    for (let i = 1; i < t.length - 1; ) {
      if (ops.includes(t[i])) t.splice(i - 1, 3, apply(t[i - 1], t[i], t[i + 1]));
      else i += 2;
    }
  });
  return t[0];
}

function orderOfOperations(prompt, given, right) {
  const match = String(prompt).match(/\(?\d+(?:\.\d+)?\)?(?:\s*[+\-−×÷]\s*\(?\d+(?:\.\d+)?\)?){2,}/);
  if (!match) return null;
  const tokens = match[0]
    .replace(/[()\s]/g, "")
    .replace(/−/g, "-")
    .split(/([+\-×÷])/)
    .map((x) => (/^[+\-×÷]$/.test(x) ? x : Number(x)));
  if (match[0].includes("(")) {
    return same(evaluate(tokens, false), given) && !same(given, right) ? "Looks like the brackets weren't done first (BIDMAS)." : null;
  }
  return same(evaluate(tokens, false), right) && same(evaluate(tokens, true), given) ? "Looks like it was worked left to right instead of following BIDMAS." : null;
}

// q: the live question. Returns a sentence naming the mistake, or null if nothing matches.
export function spotMistake(q, userAnswer) {
  if (q.type !== "short" || userAnswer === undefined || userAnswer === null) return null;
  const text = (v) => String(v).replace(/[\s£€%]/g, "").toLowerCase();
  const given = num(userAnswer);
  const right = num(q.accept[0]);
  if (given !== null && same(given, right)) return null;
  // Known slips first; compared as text too, for answers like "2x+5".
  const known = (q.mistakes || []).find((m) => text(m.answer) === text(userAnswer) || same(num(m.answer), given));
  if (known) return known.cause;
  if (given === null || right === null) return null;
  const bidmas = orderOfOperations(q.prompt, given, right);
  if (bidmas) return bidmas;
  if (right !== 0 && same(given, -right)) return "Right number, wrong sign: check the negatives.";
  if (right !== 0 && [10, 100, 1000].some((f) => same(given, right * f) || same(given, right / f))) {
    return "Right digits, wrong size: a place value or unit conversion slip.";
  }
  if (!Number.isInteger(right) || /round|decimal place|significant/i.test(q.prompt)) {
    if (Math.abs(given - right) <= Math.abs(right) * 0.01) return "Very close: probably a rounding slip.";
  }
  return null;
}

// earlier: this topic's answers from before the exam, oldest first.
function likelyCause(answer, earlier) {
  if (NO_ANSWER.includes(answer.userAnswer)) return "Left blank: not sure how to start, or ran out of time.";
  if (answer.mistake) return answer.mistake;
  const recent = earlier.slice(-6);
  if (recent.length >= 3) {
    const share = recent.filter((a) => a.correct).length / recent.length;
    if (share >= 0.7) return "Usually gets this topic right, so possibly a slip or a misread question.";
    if (share <= 0.4) return "Keeps getting this topic wrong, so the method may not be understood yet.";
  }
  return "Cause unclear: talk through how the answer was reached.";
}

function answersFor(results, subject, topicId, keep) {
  return results
    .filter((r) => r.subject === subject && keep(new Date(r.timestamp).getTime()))
    .flatMap((r) => (r.answers || []).map((a) => ({ ...a, time: new Date(r.timestamp).getTime() })))
    .filter((a) => a.topicId === topicId);
}

const ORDER = { Missing: 0, Fragile: 1, Secure: 2 };

// exam: one saved exam record. results: ALL of that profile's results, oldest first.
export function buildReport(exam, results) {
  const at = new Date(exam.timestamp).getTime();
  const answers = exam.answers || [];
  const ids = [...new Set(answers.map((a) => a.topicId))];
  const topics = ids
    .map((topicId) => {
      const mine = answers.filter((a) => a.topicId === topicId);
      const right = mine.filter((a) => a.correct).length;
      const earlier = answersFor(results, exam.subject, topicId, (t) => t < at);
      const share = right / mine.length;
      let status = share >= 0.75 ? "Secure" : share <= 0.25 ? "Missing" : "Fragile";
      // One or two questions are too few to call a topic missing if she has been getting it right.
      if (status === "Missing" && mine.length < 3 && earlier.slice(-6).filter((a) => a.correct).length >= 3) status = "Fragile";
      return { topicId, title: mine[0].topicTitle, right, total: mine.length, lost: mine.length - right, status };
    })
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.lost - a.lost);
  const lost = answers
    .map((a, i) => ({ ...a, number: i + 1 }))
    .filter((a) => !a.correct)
    .map((a) => ({ ...a, cause: likelyCause(a, answersFor(results, exam.subject, a.topicId, (t) => t < at)) }));
  const previous = results.filter((r) => r.mode === "exam" && r.subject === exam.subject && new Date(r.timestamp).getTime() < at).pop();
  return {
    topics,
    lost,
    reviseFirst: topics.filter((t) => t.status !== "Secure").slice(0, 3),
    strengths: topics.filter((t) => t.status === "Secure"),
    change: previous ? exam.percentage - previous.percentage : null,
  };
}

// Topics from her latest exam in this subject that still need work, weakest first. A topic drops off
// once she has got it right (and nothing wrong in it that day) on two separate days since the exam.
export function examFocusTopics(subject, results) {
  const exam = results.filter((r) => r.mode === "exam" && r.subject === subject).pop();
  if (!exam) return [];
  const at = new Date(exam.timestamp).getTime();
  return buildReport(exam, results)
    .topics.filter((t) => t.status !== "Secure")
    .filter((t) => {
      const days = new Map();
      answersFor(results, subject, t.topicId, (time) => time > at).forEach((a) => {
        const day = new Date(a.time).toDateString();
        days.set(day, (days.get(day) ?? true) && a.correct);
      });
      return [...days.values()].filter(Boolean).length < 2;
    })
    .map((t) => t.topicId);
}
