import {
  SUBJECTS,
  buildSession,
  hasDoneDailyToday,
  flattenAnswers,
  computeTopicLevel,
  GRADES,
  getAvailablePapers,
  pickExamPaper,
  timeAllowedMinutes,
  UNCONFIRMED_TIME_ALLOWED_PAPER_KEYS
} from "./subjects.js";
import { initStorage, getMode, getCurrentProfile, setCurrentProfile, saveResult, getResults, getLessonRecords, listProfiles, saveProfile, getProfileSettings, setProfileSettings, saveSharedSettings, syncProfileSettings } from "./storage.js";
import { pickLessonForToday, pickChecks, subjectsWithLessons, lessonsForTopic } from "./lessons.js";
import { pendingExams, currentExam, lessonsDue } from "./schedule.js";
import { isCorrect, correctAnswerDisplay, userAnswerDisplay, optionLabel, classifyAngleDeg } from "./marking.js";
import { Stopwatch, formatTime } from "./timer.js";
import { INTERACTIVE_TYPES, renderInteractiveHtml, setupInteractive, blanks } from "./interactive.js";
import { buildReport, spotMistake } from "./report.js";
import { renderDashboardScreen, SUBJECT_COLOR } from "./dashboard.js";
import { GLOSSARY } from "../data/glossary.js";
import { LESSONS } from "../data/lessons.js";
import { ASSESSOR_PIN } from "../firebase-config.js";

const WEAK_STREAK_THRESHOLD = 3;

const main = document.getElementById("main");
const profilePill = document.getElementById("profile-pill");
const homeLink = document.getElementById("home-link");

const BACKGROUND_THEMES = [
  { key: "default", label: "Default", swatchClass: "default" },
  { key: "cream", label: "Cream", swatchClass: "cream" },
  { key: "blue", label: "Soft blue", swatchClass: "blue" },
  { key: "green", label: "Soft green", swatchClass: "green" },
  { key: "grey", label: "Soft grey", swatchClass: "grey" },
  { key: "dark", label: "Dark", swatchClass: "dark" },
];

// Applies one profile's display settings (dyslexia font, background theme)
// to the page. Read-aloud isn't a page-wide style, so it isn't applied here
// — it's checked per-question from state.profileSettings instead.
function applyDisplaySettings(settings) {
  document.body.classList.toggle("dyslexia-mode", !!settings.dyslexia);
  BACKGROUND_THEMES.forEach((t) => document.body.classList.remove(`bg-theme-${t.key}`));
  document.body.classList.add(`bg-theme-${settings.background || "default"}`);
}

const state = {
  profile: null,
  profileSettings: { dyslexia: false, background: "default", audioHelp: false },
  subjectKey: null,
  session: null, // { mode, topicId, title, questions }
  qIndex: 0,
  answers: {},
  // Per-question "did she use this?" flags for the current session, keyed by
  // question id — surfaced to the parent/assessor view (see finishSession()
  // and renderAssessorProfile()) so a parent can see which answers had help,
  // not just which were right or wrong. Reset alongside state.answers at the
  // start of every session (startSession()).
  helpUsed: {},
  audioUsed: {},
  role: "child",
  subjects: null, // an adult's chosen qualifications; null means all of them
  stopwatch: null,
};

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function updateProfilePill() {
  const badge = getMode() === "cloud" ? '<span class="sync-badge cloud">Synced</span>' : '<span class="sync-badge local">This device</span>';
  profilePill.innerHTML = `${escapeHtml(state.profile || "Choose profile")} ${badge}`;
}

// In-page modal for entering a profile name, replacing window.prompt().
// Native prompt()/confirm()/alert() dialogs are unreliable across browsers —
// notably, Safari on iOS can silently suppress all future prompt() calls
// after a user (even accidentally) ticks "Prevent this page from creating
// additional dialogs", after which prompt() returns null with no dialog
// shown at all, and there is no way for the page to detect or undo that.
// A same-page modal (same overlay pattern as the glossary/calculator) has
// no such failure mode and is also more accessible — it's keyboard- and
// screen-reader-navigable, unlike the native prompt, which some
// accessibility tools handle inconsistently.
function showProfileNameModal(existingName, existingSettings) {
  const settings = existingSettings || { dyslexia: false, background: "default", audioHelp: false };
  return new Promise((resolve) => {
    const existingOverlay = document.getElementById("profile-name-overlay");
    if (existingOverlay) existingOverlay.remove();

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.id = "profile-name-overlay";
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <strong>Display settings</strong>
        </div>
        <div class="profile-modal-field">
          <label class="profile-modal-checkbox">
            <input type="checkbox" id="profile-dyslexia-check" ${settings.dyslexia ? "checked" : ""} />
            Dyslexia-friendly font and spacing
          </label>
          <label class="profile-modal-checkbox">
            <input type="checkbox" id="profile-audio-check" ${settings.audioHelp ? "checked" : ""} />
            Add a "read aloud" button on questions
          </label>
        </div>

        <div class="profile-modal-field">
          <div style="font-size:0.85rem; color:var(--muted); margin-bottom:4px;">Background</div>
          <div class="profile-theme-swatches" id="profile-theme-swatches">
            ${BACKGROUND_THEMES.map(
              (t) => `<button type="button" class="theme-swatch ${t.swatchClass} ${t.key === settings.background ? "selected" : ""}" data-theme="${t.key}" title="${t.label}" aria-label="${t.label}"></button>`
            ).join("")}
          </div>
        </div>

        <button class="btn block" id="profile-name-save">Save</button>
      </div>
    `;
    document.body.appendChild(overlay);

    let selectedTheme = settings.background || "default";
    const swatchWrap = document.getElementById("profile-theme-swatches");
    swatchWrap.querySelectorAll(".theme-swatch").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedTheme = btn.dataset.theme;
        swatchWrap.querySelectorAll(".theme-swatch").forEach((b) => b.classList.toggle("selected", b === btn));
        // Live preview so the choice can be judged against the actual app,
        // not just a small swatch — reverted if Save isn't pressed (below).
        applyDisplaySettings({ dyslexia: document.getElementById("profile-dyslexia-check").checked, background: selectedTheme });
      });
    });
    document.getElementById("profile-dyslexia-check").addEventListener("change", (e) => {
      applyDisplaySettings({ dyslexia: e.target.checked, background: selectedTheme });
    });

    function submit() {
      const finalSettings = {
        dyslexia: document.getElementById("profile-dyslexia-check").checked,
        audioHelp: document.getElementById("profile-audio-check").checked,
        background: selectedTheme,
      };
      overlay.remove();
      resolve({ name: existingName, settings: finalSettings });
    }

    document.getElementById("profile-name-save").addEventListener("click", submit);
    // Deliberately no click-outside-to-close and no close (✕) button here,
    // unlike the glossary/calculator modals — a profile name is required to
    // use the app at all (mirrors the old prompt(), which couldn't be
    // dismissed without a value either), so this modal always resolves via
    // Save or Enter. If closed some other way (e.g. browser back), the live
    // preview above could be left applied without saving — acceptable here
    // since applyDisplaySettings() is always re-run from saved settings on
    // the next profile load/switch anyway.
  });
}

async function editDisplaySettings() {
  if (!state.profile) return;
  const name = state.profile;
  const before = getProfileSettings(name);
  const { settings } = await showProfileNameModal(name, before);
  setProfileSettings(name, settings);
  if (JSON.stringify(settings) !== JSON.stringify(before)) {
    try {
      await saveSharedSettings(name, settings);
    } catch (err) {
      console.error("Could not share settings", err);
    }
  }
  state.profileSettings = settings;
  applyDisplaySettings(settings);
}

// ---------- PROFILES: who is using the app ----------

const ROLE_LABEL = { child: "Child", adult: "Adult learner" };
const isAdult = () => state.role === "adult";
const mySubjects = () => Object.values(SUBJECTS).filter((s) => !isAdult() || !state.subjects || state.subjects.includes(s.key));

async function hashPin(name, pin) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${name}:${pin}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function useProfile(profile) {
  setCurrentProfile(profile.name);
  state.profile = profile.name;
  state.role = profile.role;
  state.subjects = profile.subjects;
  state.profileSettings = getProfileSettings(profile.name);
  applyDisplaySettings(state.profileSettings);
  updateProfilePill();
}

// An adult profile has no locks, so it needs its PIN: otherwise she could just switch to it.
async function openProfile(profile) {
  if (profile.role === "adult") {
    const pin = await showAssessorPinModal(`PIN for ${profile.name}`);
    if (pin === null) return;
    if ((await hashPin(profile.name, pin)) !== profile.pinHash) {
      window.alert("Incorrect PIN.");
      return;
    }
  }
  useProfile(profile);
  renderHome();
}

async function renderProfilePicker() {
  destroyActiveCharts();
  main.innerHTML = `<div class="empty-state">Loading…</div>`;
  const profiles = await listProfiles();
  main.innerHTML = `
    <div class="card">
      <h2 style="margin-top:0;">Who's revising?</h2>
      ${profiles
        .map(
          (p, i) => `<button type="button" class="btn secondary block" data-pick="${i}" style="margin-top:8px;">${escapeHtml(p.name)}${p.role === "adult" ? " 🔒" : ""}</button>`
        )
        .join("")}
      ${profiles.length ? "" : "<div>No profiles yet. Open the assessor view to add one.</div>"}
    </div>
    ${state.profile ? `<button type="button" class="btn secondary" id="picker-back">Back</button>` : ""}
    <div class="assessor-link" id="assessor-link">🔍 Assessor / parent view</div>
  `;
  main.querySelectorAll("[data-pick]").forEach((btn) => btn.addEventListener("click", () => openProfile(profiles[btn.dataset.pick])));
  const back = document.getElementById("picker-back");
  if (back) back.addEventListener("click", () => renderHome());
  document.getElementById("assessor-link").addEventListener("click", openAssessorView);
}

profilePill.addEventListener("click", () => renderProfilePicker());

// The header "Aa" button changes display settings for the active profile.
const dyslexiaToggleBtn = document.getElementById("dyslexia-toggle");
if (dyslexiaToggleBtn) {
  dyslexiaToggleBtn.addEventListener("click", async () => {
    await editDisplaySettings();
    renderHome();
  });
}

homeLink.addEventListener("click", () => renderHome());

async function boot() {
  const { mode } = await initStorage();
  if (mode === "local") {
    console.info("Using on-device storage. Add a firebase-config.js to sync between devices — see README.md.");
  }
  updateProfilePill();
  const existing = getCurrentProfile();
  const profile = existing ? (await listProfiles()).find((p) => p.name === existing) : null;
  // A child goes straight in; an adult has to enter their PIN again.
  if (profile && profile.role !== "adult") {
    useProfile(profile);
    renderHome();
    return;
  }
  await renderProfilePicker();
  if (profile) openProfile(profile);
}

// ---------- shared helpers ----------

// Used when a question doesn't have its own `hint` (shouldn't normally
// happen, but keeps the help button useful for anything added later without
// one).
function genericHint(q) {
  if (q.type === "mcq") {
    return "Read each option carefully and rule out any that are clearly wrong before picking one.";
  }
  return "Read the question slowly, note down what you're given, and think about exactly what it's asking you to find.";
}

// ---------- question charts (graph-reading questions) ----------
//
// Any question can carry an optional `chart` field — { type: "line" | "bar"
// | "pie" | "scatter", labels: [...] (omit for scatter), datasets: [{
// label?, data: [...] }], xLabel?, yLabel? } — and gets rendered above the
// prompt via Chart.js (already loaded for the dashboard). A scatter
// dataset's `data` is an array of {x, y} points instead of a plain value
// array, matching Chart.js's own scatter format. A single-series line/bar/
// scatter uses that subject's identity colour; a pie or multi-series chart
// uses a small fixed colour-blind-safe categorical order (never cycled,
// same rule as the dashboard) so a 2nd/3rd series is always the same hue,
// not re-picked.
const CHART_CATEGORICAL = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"];

// Every Chart.js instance currently on screen, so we can destroy() them
// before wiping main.innerHTML — otherwise old chart objects keep a
// reference to a canvas that no longer exists in the page.
let activeCharts = [];
function destroyActiveCharts() {
  activeCharts.forEach((c) => c && c.destroy());
  activeCharts = [];
}

function buildChartConfig(subjectKey, chart) {
  const isPie = chart.type === "pie";
  const isScatter = chart.type === "scatter";
  const multiSeries = chart.datasets.length > 1;
  const dyslexia = document.body.classList.contains("dyslexia-mode");
  Chart.defaults.font.family = dyslexia ? "'Lexend', sans-serif" : "system-ui, -apple-system, sans-serif";
  Chart.defaults.font.size = dyslexia ? 13 : 12;

  const datasets = chart.datasets.map((ds, i) => {
    if (isPie) {
      return {
        label: ds.label || "",
        data: ds.data,
        backgroundColor: chart.labels.map((_, j) => CHART_CATEGORICAL[j % CHART_CATEGORICAL.length]),
        borderColor: "#ffffff",
        borderWidth: 2,
      };
    }
    const color = multiSeries ? CHART_CATEGORICAL[i % CHART_CATEGORICAL.length] : SUBJECT_COLOR[subjectKey] || "#2a78d6";
    if (isScatter) {
      return {
        label: ds.label || "",
        data: ds.data,
        showLine: false,
        backgroundColor: color,
        borderColor: color,
        pointRadius: 5,
      };
    }
    return {
      label: ds.label || "",
      data: ds.data,
      borderColor: color,
      backgroundColor: chart.type === "line" ? "transparent" : color,
      borderWidth: chart.type === "line" ? 3 : 0,
      pointRadius: chart.type === "line" ? 4 : 0,
      pointBackgroundColor: color,
      tension: 0.15,
      borderRadius: chart.type === "bar" ? 4 : 0,
    };
  });

  const xScale = {
    title: { display: !!chart.xLabel, text: chart.xLabel || "" },
    grid: { color: "rgba(0,0,0,0.06)" },
  };
  if (isScatter) xScale.type = "linear";

  return {
    type: isScatter ? "scatter" : chart.type,
    data: isScatter ? { datasets } : { labels: chart.labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      plugins: {
        legend: { display: isPie || multiSeries, labels: { boxWidth: 12 } },
        tooltip: { enabled: true },
      },
      scales: isPie
        ? {}
        : {
            x: xScale,
            y: {
              title: { display: !!chart.yLabel, text: chart.yLabel || "" },
              grid: { color: "rgba(0,0,0,0.06)" },
              beginAtZero: !isScatter,
            },
          },
    },
  };
}

function renderChartCanvas(canvasId, subjectKey, chart) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  const instance = new Chart(canvas.getContext("2d"), buildChartConfig(subjectKey, chart));
  activeCharts.push(instance);
  return instance;
}

// ---------- number-line questions (draggable marker) ----------
//
// A question can carry `type: "numberline"` instead of "mcq"/"short", with a
// `numberline` field: { min, max, step?, correct, tolerance, correctLabel?,
// ticks?: [{ value, label }], unitLabel? }. The learner drags (or taps, or
// arrow-keys while focused) a marker along a horizontal track; the answer
// stored is the snapped numeric value under the marker when they last moved
// it. `tolerance` is how far either side of `correct` still counts — the
// skill being tested is roughly locating a value on a scale, not landing on
// a single pixel, so this app's questions should always set a sensible
// tolerance (e.g. ±0.05 on a 0–1 probability scale) rather than 0.
//
// All the drag/keyboard listeners below are attached to elements created by
// this same render pass (inside #main), the same pattern every other
// question type already uses — so like the mcq option buttons and the
// short-answer input, they're automatically discarded (no manual cleanup
// needed) the next time renderQuestion() replaces main.innerHTML.
function clampNumberLine(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function snapNumberLine(value, min, step) {
  if (!step) return value;
  const snapped = Math.round((value - min) / step) * step + min;
  // Rounds away floating-point noise like 0.30000000000000004.
  return Math.round(snapped * 1e9) / 1e9;
}

// idSuffix defaults to "" (unchanged ids, e.g. "nl-track") so every existing
// caller — the single-question-per-screen renderQuestion(), used by daily/
// topic mode — keeps working exactly as before. Exam mode renders every
// question on one continuous page at once, so it passes a per-question
// suffix (e.g. "-3") to keep each question's ids unique on the page; the
// interactive logic itself (drag/keyboard handling) is unchanged either way.
function renderNumberLineHtml(nl, savedAnswer, idSuffix = "") {
  const initial = savedAnswer !== undefined ? savedAnswer : (nl.min + nl.max) / 2;
  const ticks = nl.ticks && nl.ticks.length ? nl.ticks : [{ value: nl.min, label: String(nl.min) }, { value: nl.max, label: String(nl.max) }];
  const ticksHtml = ticks
    .map((t) => {
      const pct = ((t.value - nl.min) / (nl.max - nl.min)) * 100;
      return `<div class="numberline-tick" style="left:${pct}%"><span class="numberline-tick-mark"></span><span class="numberline-tick-label">${escapeHtml(t.label)}</span></div>`;
    })
    .join("");
  return `
    <div class="numberline-wrap">
      <div class="numberline-value" id="nl-value${idSuffix}">${savedAnswer !== undefined ? escapeHtml(`${savedAnswer}${nl.unitLabel ? " " + nl.unitLabel : ""}`) : "Drag the marker onto the line"}</div>
      <div class="numberline-track" id="nl-track${idSuffix}">
        <div class="numberline-fill" id="nl-fill${idSuffix}"></div>
        ${ticksHtml}
        <div class="numberline-marker" id="nl-marker${idSuffix}" tabindex="0" role="slider" aria-valuemin="${nl.min}" aria-valuemax="${nl.max}" aria-valuenow="${initial}" aria-label="Answer position on the number line"></div>
      </div>
    </div>
  `;
}

function setupNumberLine(q, savedAnswer, idSuffix = "") {
  const nl = q.numberline;
  const track = document.getElementById(`nl-track${idSuffix}`);
  const marker = document.getElementById(`nl-marker${idSuffix}`);
  const fill = document.getElementById(`nl-fill${idSuffix}`);
  const valueLabel = document.getElementById(`nl-value${idSuffix}`);
  const hasAnswer = savedAnswer !== undefined;
  let value = hasAnswer ? savedAnswer : (nl.min + nl.max) / 2;

  function paint(answered) {
    const pct = ((value - nl.min) / (nl.max - nl.min)) * 100;
    marker.style.left = `${pct}%`;
    fill.style.width = `${pct}%`;
    marker.setAttribute("aria-valuenow", String(value));
    valueLabel.textContent = answered ? `${value}${nl.unitLabel ? " " + nl.unitLabel : ""}` : "Drag the marker onto the line";
  }

  // Only writes state.answers[q.id] once the learner actually moves the
  // marker — the starting position drawn at the midpoint (or wherever a
  // previous visit left it) is just a visual default, not an answer, so
  // leaving a question untouched still correctly counts as "no answer
  // given" rather than silently marking a guess right or wrong.
  function commit(newValue) {
    value = newValue;
    state.answers[q.id] = value;
    paint(true);
  }

  paint(hasAnswer);

  function valueFromClientX(clientX) {
    const rect = track.getBoundingClientRect();
    const fraction = clampNumberLine((clientX - rect.left) / rect.width, 0, 1);
    const raw = nl.min + fraction * (nl.max - nl.min);
    return snapNumberLine(clampNumberLine(raw, nl.min, nl.max), nl.min, nl.step);
  }

  let dragging = false;
  track.addEventListener("pointerdown", (e) => {
    dragging = true;
    track.setPointerCapture(e.pointerId);
    commit(valueFromClientX(e.clientX));
    e.preventDefault();
  });
  track.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    commit(valueFromClientX(e.clientX));
  });
  const endDrag = (e) => {
    dragging = false;
    if (track.hasPointerCapture && track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId);
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  marker.addEventListener("keydown", (e) => {
    const step = nl.step || (nl.max - nl.min) / 20;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      commit(snapNumberLine(clampNumberLine(value - step, nl.min, nl.max), nl.min, nl.step));
      e.preventDefault();
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      commit(snapNumberLine(clampNumberLine(value + step, nl.min, nl.max), nl.min, nl.step));
      e.preventDefault();
    }
  });
}

// A static (non-draggable) replay of a numberline question for the results/
// assessor screens: shows the tolerance band around the correct value, a
// marker at the correct value, and — when the learner actually answered —
// a second marker at wherever they left it, so "how close was I" is visible
// at a glance instead of just two numbers in text. `userValue` is the raw
// numeric answer (or undefined if the question was left unanswered).
function renderNumberLineReviewHtml(nl, userValue, wasCorrect) {
  const pct = (v) => ((clampNumberLine(v, nl.min, nl.max) - nl.min) / (nl.max - nl.min)) * 100;
  const tol = nl.tolerance || 0;
  const bandLeft = pct(nl.correct - tol);
  const bandRight = pct(nl.correct + tol);
  const ticks = nl.ticks && nl.ticks.length ? nl.ticks : [{ value: nl.min, label: String(nl.min) }, { value: nl.max, label: String(nl.max) }];
  const ticksHtml = ticks
    .map((t) => `<div class="numberline-tick" style="left:${pct(t.value)}%"><span class="numberline-tick-mark"></span><span class="numberline-tick-label">${escapeHtml(t.label)}</span></div>`)
    .join("");
  const hasUserValue = userValue !== undefined && userValue !== null;
  // Coloured red/green by whether that answer was actually marked correct —
  // this widget also appears (unconditionally) in the assessor view for
  // correct answers, so it can't just assume "shown = wrong".
  const userMarkerClass = wasCorrect ? "numberline-marker-user-correct" : "numberline-marker-user-incorrect";
  const userMarkerHtml = hasUserValue
    ? `<div class="numberline-marker numberline-marker-user ${userMarkerClass}" style="left:${pct(userValue)}%" title="Your answer"></div>`
    : "";
  return `
    <div class="numberline-review">
      <div class="numberline-track numberline-track-readonly">
        <div class="numberline-tolerance-band" style="left:${bandLeft}%; width:${Math.max(0, bandRight - bandLeft)}%;"></div>
        ${ticksHtml}
        <div class="numberline-marker numberline-marker-correct" style="left:${pct(nl.correct)}%" title="Correct answer"></div>
        ${userMarkerHtml}
      </div>
      <div class="numberline-review-legend">
        ${hasUserValue ? `<span><span class="legend-dot ${wasCorrect ? "legend-dot-user-correct" : "legend-dot-user-incorrect"}"></span>Your answer</span>` : ""}
        <span><span class="legend-dot legend-dot-correct"></span>Correct answer${tol ? " (± tolerance shown)" : ""}</span>
      </div>
    </div>
  `;
}

// ---------- grid-shade questions (tap-to-toggle grid) ----------
//
// A question can carry `type: "grid-shade"` instead of "mcq"/"short"/
// "numberline", with top-level fields: `rows`, `cols`, `givenShaded` (an
// array of pre-shaded, non-toggleable cell indices), `matchMode: "count" |
// "exact"`, and either `targetCount` (matchMode "count" — any N cells
// shaded is correct, position doesn't matter, e.g. "shade 3/8 of this
// grid") or `targetShaded` (matchMode "exact" — the shaded set must match
// this exact array of cell indices, given cells included, e.g. "shade
// cells so the pattern has rotational symmetry"). Cells are indexed
// row-major, 0-based: index = row * cols + col.
//
// Like numberline, the stored answer (a plain array of shaded cell
// indices, given cells included) is only written to state.answers[q.id]
// once the learner actually taps a cell or hits "Clear my shading" — the
// given cells are drawn as shaded from the start, but that's a starting
// position, not an answer, so an untouched question still correctly
// counts as unanswered.
// idSuffix — see the comment above renderNumberLineHtml(); same reasoning.
function renderGridShadeHtml(q, savedAnswer, idSuffix = "") {
  const total = q.rows * q.cols;
  const given = q.givenShaded || [];
  const shaded = new Set(savedAnswer || given);
  const givenSet = new Set(given);
  const cellsHtml = Array.from({ length: total }, (_, i) => {
    const isGiven = givenSet.has(i);
    const isShaded = shaded.has(i);
    return `<button type="button" class="grid-shade-cell ${isShaded ? "shaded" : ""} ${isGiven ? "given" : ""}" data-index="${i}" ${isGiven ? "disabled" : ""} aria-label="Cell ${i + 1}${isShaded ? ", shaded" : ", not shaded"}"></button>`;
  }).join("");
  return `
    <div class="grid-shade-wrap">
      <div class="grid-shade" id="grid-shade${idSuffix}" style="grid-template-columns: repeat(${q.cols}, 1fr);">
        ${cellsHtml}
      </div>
      <div class="grid-shade-hint-row">
        <button class="btn secondary small" id="grid-shade-clear${idSuffix}" type="button">Clear my shading</button>
      </div>
    </div>
  `;
}

function setupGridShade(q, savedAnswer, idSuffix = "") {
  const grid = document.getElementById(`grid-shade${idSuffix}`);
  const clearBtn = document.getElementById(`grid-shade-clear${idSuffix}`);
  const given = q.givenShaded || [];

  grid.querySelectorAll(".grid-shade-cell").forEach((cell) => {
    if (cell.disabled) return; // given cells aren't toggleable
    cell.addEventListener("click", () => {
      const index = Number(cell.dataset.index);
      const current = new Set(state.answers[q.id] || savedAnswer || given);
      if (current.has(index)) current.delete(index);
      else current.add(index);
      state.answers[q.id] = [...current];
      cell.classList.toggle("shaded", current.has(index));
      cell.setAttribute("aria-label", `Cell ${index + 1}${current.has(index) ? ", shaded" : ", not shaded"}`);
    });
  });

  clearBtn.addEventListener("click", () => {
    state.answers[q.id] = [...given];
    grid.querySelectorAll(".grid-shade-cell").forEach((cell) => {
      const index = Number(cell.dataset.index);
      const isShaded = given.includes(index);
      cell.classList.toggle("shaded", isShaded);
      cell.setAttribute("aria-label", `Cell ${index + 1}${isShaded ? ", shaded" : ", not shaded"}`);
    });
  });
}

// ---------- click-a-side questions (tap a labelled side/segment of a shape) ----------
//
// A question can carry `type: "click-a-side"` with top-level fields:
// `points` (array of `{ id, x, y }` vertex positions in the SVG's own
// coordinate space), `segments` (array of `{ id, from, to, label? }`, each
// naming two point ids to draw a line between), `correctSegmentIds` (array —
// usually one id, but e.g. "click either parallel side" needs two),
// optional `circle` (`{ cx, cy, r }`, a decorative non-interactive circle —
// for radius/diameter/chord questions), optional `viewBox` (defaults to
// "0 0 240 200"), and optional `showLabels` (defaults true — draws each
// point's id as a small letter next to its vertex). Pure vector geometry, no
// image assets: every segment is drawn twice — a thin visible line, and an
// invisible wide-stroke line on top that actually receives the click/tap
// (a thin line is a poor-quality target on a touchscreen).
function renderClickSideHtml(q, savedAnswer) {
  const viewBox = q.viewBox || "0 0 240 200";
  const pt = (id) => q.points.find((p) => p.id === id);
  const circleHtml = q.circle ? `<circle cx="${q.circle.cx}" cy="${q.circle.cy}" r="${q.circle.r}" class="click-side-bg-circle" />` : "";
  const lineHtml = q.segments
    .map((seg) => {
      const from = pt(seg.from);
      const to = pt(seg.to);
      const selected = savedAnswer === seg.id ? "selected" : "";
      return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" class="click-side-line ${selected}" data-line-for="${seg.id}" />`;
    })
    .join("");
  const hitHtml = q.segments
    .map((seg) => {
      const from = pt(seg.from);
      const to = pt(seg.to);
      return `<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" class="click-side-hit" data-segment-id="${seg.id}" pointer-events="all" tabindex="0" role="button" aria-label="Side ${escapeHtml(seg.label || seg.id)}" />`;
    })
    .join("");
  const labelsHtml =
    q.showLabels === false
      ? ""
      : q.points
          .map((p) => `<text x="${p.x + (p.labelDx ?? 0)}" y="${p.y + (p.labelDy ?? -8)}" class="click-side-point-label">${escapeHtml(p.id)}</text>`)
          .join("");
  const savedSeg = savedAnswer ? q.segments.find((s) => s.id === savedAnswer) : null;
  return `
    <div class="click-side-wrap">
      <svg viewBox="${viewBox}" class="click-side-svg" id="click-side-svg">
        ${circleHtml}
        ${lineHtml}
        ${hitHtml}
        ${labelsHtml}
      </svg>
      <div class="click-side-status" id="click-side-status">${savedSeg ? `Selected: ${escapeHtml(savedSeg.label || savedSeg.id)}` : "Tap a side to select it"}</div>
    </div>
  `;
}

function setupClickSide(q) {
  const svg = document.getElementById("click-side-svg");
  const status = document.getElementById("click-side-status");

  function select(segmentId) {
    state.answers[q.id] = segmentId;
    svg.querySelectorAll(".click-side-line").forEach((line) => {
      line.classList.toggle("selected", line.dataset.lineFor === segmentId);
    });
    const seg = q.segments.find((s) => s.id === segmentId);
    status.textContent = `Selected: ${seg ? seg.label || seg.id : segmentId}`;
  }

  svg.querySelectorAll(".click-side-hit").forEach((hit) => {
    const line = svg.querySelector(`.click-side-line[data-line-for="${hit.dataset.segmentId}"]`);
    hit.addEventListener("click", () => select(hit.dataset.segmentId));
    hit.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(hit.dataset.segmentId);
      }
    });
    if (line) {
      hit.addEventListener("pointerenter", () => line.classList.add("hovered"));
      hit.addEventListener("pointerleave", () => line.classList.remove("hovered"));
      hit.addEventListener("focus", () => line.classList.add("hovered"));
      hit.addEventListener("blur", () => line.classList.remove("hovered"));
    }
  });
}

// ---------- drag-a-radius questions (drag a radius around a circle, angle classified live) ----------
//
// A question can carry `type: "drag-a-radius"` with top-level fields:
// `circle` (`{ cx, cy, r }`, defaults to `{ cx: 100, cy: 100, r: 80 }` on a
// "0 0 200 200" viewBox), `fixedAngleDeg` (the static reference radius,
// default 0 = pointing right/east), `correctClass` (one of "acute", "right",
// "obtuse", "straight", "reflex" — what the learner must drag the moving
// radius to form with the fixed one), and optional `classTolerance` (degrees
// either side of exactly 90°/180° that still count as "right"/"straight" —
// see classifyAngleDeg() in marking.js, the single source of truth both this
// live label and the actual marking use). Angles are measured in degrees,
// clockwise from the fixed radius, wrapped into [0, 360) — pure vector
// geometry (atan2 on the drag position), no image assets.
function pointFromClientToSvg(svg, clientX, clientY) {
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: clientX, y: clientY };
  const loc = pt.matrixTransform(ctm.inverse());
  return { x: loc.x, y: loc.y };
}

function angleFromCentreDeg(cx, cy, x, y) {
  let deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return deg;
}

function describeAngleLive(deg, tol) {
  const label = { acute: "Acute angle", right: "Right angle", obtuse: "Obtuse angle", straight: "Straight line", reflex: "Reflex angle" }[classifyAngleDeg(deg, tol)];
  return `${label} (${Math.round(deg)}°)`;
}

function arcPathD(cx, cy, arcR, fromDeg, toDeg) {
  const fromRad = (fromDeg * Math.PI) / 180;
  const toRad = (toDeg * Math.PI) / 180;
  const sx = cx + arcR * Math.cos(fromRad);
  const sy = cy + arcR * Math.sin(fromRad);
  const ex = cx + arcR * Math.cos(toRad);
  const ey = cy + arcR * Math.sin(toRad);
  const delta = ((toDeg - fromDeg) % 360 + 360) % 360;
  const largeArc = delta > 180 ? 1 : 0;
  return `M ${sx} ${sy} A ${arcR} ${arcR} 0 ${largeArc} 1 ${ex} ${ey}`;
}

function renderDragRadiusHtml(q, savedAnswer) {
  const c = q.circle || { cx: 100, cy: 100, r: 80 };
  const viewBox = q.viewBox || "0 0 200 200";
  const fixedDeg = q.fixedAngleDeg ?? 0;
  const fixedRad = (fixedDeg * Math.PI) / 180;
  const fx = c.cx + c.r * Math.cos(fixedRad);
  const fy = c.cy + c.r * Math.sin(fixedRad);
  const currentDeg = savedAnswer !== undefined ? savedAnswer : (fixedDeg + 90) % 360;
  const currentRad = (currentDeg * Math.PI) / 180;
  const mx = c.cx + c.r * Math.cos(currentRad);
  const my = c.cy + c.r * Math.sin(currentRad);
  const arcR = Math.max(18, c.r * 0.3);
  return `
    <div class="drag-radius-wrap">
      <div class="drag-radius-label" id="drag-radius-label">${savedAnswer !== undefined ? escapeHtml(describeAngleLive(currentDeg, q.classTolerance)) : "Drag the blue handle around the circle"}</div>
      <svg viewBox="${viewBox}" class="drag-radius-svg" id="drag-radius-svg" touch-action="none">
        <circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" class="drag-radius-circle" />
        <path d="${arcPathD(c.cx, c.cy, arcR, fixedDeg, currentDeg)}" class="drag-radius-arc" id="drag-radius-arc" />
        <line x1="${c.cx}" y1="${c.cy}" x2="${fx}" y2="${fy}" class="drag-radius-fixed" />
        <line x1="${c.cx}" y1="${c.cy}" x2="${mx}" y2="${my}" class="drag-radius-moving" id="drag-radius-moving-line" />
        <circle cx="${mx}" cy="${my}" r="9" class="drag-radius-handle" id="drag-radius-handle" tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="360" aria-valuenow="${Math.round(currentDeg)}" aria-label="Drag to change the angle, currently ${Math.round(currentDeg)} degrees" />
      </svg>
    </div>
  `;
}

function setupDragRadius(q, savedAnswer) {
  const c = q.circle || { cx: 100, cy: 100, r: 80 };
  const fixedDeg = q.fixedAngleDeg ?? 0;
  const arcR = Math.max(18, c.r * 0.3);
  const svg = document.getElementById("drag-radius-svg");
  const handle = document.getElementById("drag-radius-handle");
  const movingLine = document.getElementById("drag-radius-moving-line");
  const arc = document.getElementById("drag-radius-arc");
  const label = document.getElementById("drag-radius-label");
  let deg = savedAnswer !== undefined ? savedAnswer : (fixedDeg + 90) % 360;

  function paint(answered) {
    const rad = (deg * Math.PI) / 180;
    const mx = c.cx + c.r * Math.cos(rad);
    const my = c.cy + c.r * Math.sin(rad);
    handle.setAttribute("cx", mx);
    handle.setAttribute("cy", my);
    handle.setAttribute("aria-valuenow", String(Math.round(deg)));
    handle.setAttribute("aria-label", `Drag to change the angle, currently ${Math.round(deg)} degrees`);
    movingLine.setAttribute("x2", mx);
    movingLine.setAttribute("y2", my);
    arc.setAttribute("d", arcPathD(c.cx, c.cy, arcR, fixedDeg, deg));
    label.textContent = answered ? describeAngleLive(deg, q.classTolerance) : "Drag the blue handle around the circle";
  }

  function commit(newDeg) {
    deg = newDeg;
    state.answers[q.id] = deg;
    paint(true);
  }

  paint(savedAnswer !== undefined);

  let dragging = false;
  function degFromPointer(e) {
    const loc = pointFromClientToSvg(svg, e.clientX, e.clientY);
    return angleFromCentreDeg(c.cx, c.cy, loc.x, loc.y);
  }
  handle.addEventListener("pointerdown", (e) => {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    commit(degFromPointer(e));
    e.preventDefault();
  });
  handle.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    commit(degFromPointer(e));
  });
  const endDrag = (e) => {
    dragging = false;
    if (handle.hasPointerCapture && handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
  };
  handle.addEventListener("pointerup", endDrag);
  handle.addEventListener("pointercancel", endDrag);

  handle.addEventListener("keydown", (e) => {
    const step = 5;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      commit(((deg - step) % 360 + 360) % 360);
      e.preventDefault();
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      commit((deg + step) % 360);
      e.preventDefault();
    }
  });
}

// ---------- click-a-region questions (tap one or more shapes/points on a diagram) ----------
//
// A question can carry `type: "click-a-region"` with top-level fields:
// `viewBox` (defaults to "0 0 300 300"), `background` (array of purely
// decorative, non-interactive SVG element descriptors — map outlines,
// bearing lines, axes, north arrows — each `{ kind: "line"|"circle"|
// "polygon"|"path"|"text", ...attrs }`, see renderBackgroundElementHtml()),
// `regions` (array of clickable targets — `{ id, shape: "polygon"|"circle",
// points? (polygon: array of {x,y}), cx?, cy?, r? (circle), hitR? (circle
// only — invisible click-target radius, defaults to r+8 or 16, whichever's
// bigger, since a plotted dot is a poor touch target at its true radius),
// label? }`), `selectMode` ("single", the default — pick exactly one region,
// like click-a-side; or "multi" — toggle any number on/off, exact-set
// match required, like grid-shade's "exact" mode), and `correctRegionIds`
// (array of region ids — in "single" mode any one of these counts correct,
// e.g. "either of these two shapes"; in "multi" mode the learner's full
// selection must match this set exactly).
//
// This generalises click-a-side from "pick one labelled side of a fixed
// shape" to "pick one or more regions on an arbitrary diagram" — shape-
// matching (click the congruent shapes), a point plotted from given data
// (click the bearing intersection, click the outlier on a scatter plot),
// anything where the correct answer is "click here" rather than a typed
// value. Polygon regions are drawn with a real (if faint) fill so the whole
// interior — not just the outline — receives clicks; circle regions get an
// invisible, larger hit-circle layered on top of the visible dot, same
// thin-visible/wide-hit-target split as click-a-side's segment lines.
// Every background element carries pointer-events="none" directly (not just
// via the CSS class) so a decorative element can never steal a click meant
// for an interactive region beneath or beside it — this bit us once during
// this type's own smoke test (a shape's letter label, positioned right at
// its centroid, silently absorbed clicks meant for the shape itself) so the
// fix is applied at both layers rather than relying on style.css alone.
function renderBackgroundElementHtml(el) {
  const cls = `click-region-bg-el ${el.className || ""}`;
  if (el.kind === "line") {
    return `<line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" class="${cls}" pointer-events="none" ${el.dash ? `stroke-dasharray="${el.dash}"` : ""} />`;
  }
  if (el.kind === "circle") {
    return `<circle cx="${el.cx}" cy="${el.cy}" r="${el.r}" class="${cls}" pointer-events="none" />`;
  }
  if (el.kind === "polygon") {
    const pts = el.points.map((p) => `${p.x},${p.y}`).join(" ");
    return `<polygon points="${pts}" class="${cls}" pointer-events="none" />`;
  }
  if (el.kind === "path") {
    return `<path d="${el.d}" class="${cls}" pointer-events="none" />`;
  }
  if (el.kind === "text") {
    return `<text x="${el.x}" y="${el.y}" text-anchor="${el.anchor || "middle"}" class="${cls}" pointer-events="none">${escapeHtml(el.text)}</text>`;
  }
  return "";
}

function clickRegionLabel(q, id) {
  const r = (q.regions || []).find((x) => x.id === id);
  return r ? r.label || r.id : id;
}

// idSuffix — see the comment above renderNumberLineHtml(); same reasoning.
function renderClickRegionHtml(q, savedAnswer, idSuffix = "") {
  const viewBox = q.viewBox || "0 0 300 300";
  const selectMode = q.selectMode || "single";
  const selectedIds = new Set(selectMode === "multi" ? savedAnswer || [] : savedAnswer !== undefined ? [savedAnswer] : []);
  const bgHtml = (q.background || []).map(renderBackgroundElementHtml).join("");
  const shapesHtml = q.regions
    .map((r) => {
      const selected = selectedIds.has(r.id) ? "selected" : "";
      const label = escapeHtml(r.label || r.id);
      if (r.shape === "polygon") {
        const pts = r.points.map((p) => `${p.x},${p.y}`).join(" ");
        return `<polygon points="${pts}" class="click-region-shape click-region-polygon ${selected}" data-region-id="${r.id}" tabindex="0" role="button" aria-label="${label}" />`;
      }
      const hitR = r.hitR || Math.max(r.r + 8, 16);
      return `<g class="click-region-circle-group" data-region-id="${r.id}">
        <circle cx="${r.cx}" cy="${r.cy}" r="${r.r}" class="click-region-shape click-region-dot ${selected}" />
        <circle cx="${r.cx}" cy="${r.cy}" r="${hitR}" class="click-region-hit" data-region-id="${r.id}" pointer-events="all" tabindex="0" role="button" aria-label="${label}" />
      </g>`;
    })
    .join("");
  const labelsHtml = q.regions
    .filter((r) => r.labelPos)
    .map((r) => `<text x="${r.labelPos.x}" y="${r.labelPos.y}" class="click-region-point-label" pointer-events="none">${escapeHtml(r.label || r.id)}</text>`)
    .join("");
  const hint = q.selectHint || (selectMode === "multi" ? "Tap the regions to select them" : "Tap a region to select it");
  const statusText =
    selectedIds.size === 0
      ? hint
      : `Selected: ${[...selectedIds].map((id) => clickRegionLabel(q, id)).join(", ")}`;

  return `
    <div class="click-region-wrap">
      <svg viewBox="${viewBox}" class="click-region-svg" id="click-region-svg${idSuffix}">
        ${bgHtml}
        ${shapesHtml}
        ${labelsHtml}
      </svg>
      <div class="click-region-status" id="click-region-status${idSuffix}">${escapeHtml(statusText)}</div>
      ${selectMode === "multi" ? `<div class="click-region-hint-row"><button class="btn secondary small" id="click-region-clear${idSuffix}" type="button">Clear my selection</button></div>` : ""}
    </div>
  `;
}

function setupClickRegion(q, savedAnswer, idSuffix = "") {
  const svg = document.getElementById(`click-region-svg${idSuffix}`);
  const status = document.getElementById(`click-region-status${idSuffix}`);
  const selectMode = q.selectMode || "single";
  const hint = q.selectHint || (selectMode === "multi" ? "Tap the regions to select them" : "Tap a region to select it");

  function shapeElFor(id) {
    const r = q.regions.find((x) => x.id === id);
    if (!r) return null;
    return r.shape === "polygon"
      ? svg.querySelector(`.click-region-polygon[data-region-id="${id}"]`)
      : svg.querySelector(`g.click-region-circle-group[data-region-id="${id}"] .click-region-dot`);
  }

  function paint(selectedIds) {
    q.regions.forEach((r) => {
      const shapeEl = shapeElFor(r.id);
      if (shapeEl) shapeEl.classList.toggle("selected", selectedIds.has(r.id));
    });
  }

  const interactiveEls = svg.querySelectorAll(".click-region-polygon, .click-region-hit");

  if (selectMode === "multi") {
    let current = new Set(savedAnswer || []);
    function toggle(id) {
      if (current.has(id)) current.delete(id);
      else current.add(id);
      state.answers[q.id] = [...current];
      paint(current);
      status.textContent = current.size ? `Selected: ${[...current].map((i) => clickRegionLabel(q, i)).join(", ")}` : hint;
    }
    interactiveEls.forEach((el) => {
      el.addEventListener("click", () => toggle(el.dataset.regionId));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle(el.dataset.regionId);
        }
      });
    });
    const clearBtn = document.getElementById(`click-region-clear${idSuffix}`);
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        current = new Set();
        state.answers[q.id] = [];
        paint(current);
        status.textContent = hint;
      });
    }
  } else {
    function select(id) {
      state.answers[q.id] = id;
      paint(new Set([id]));
      status.textContent = `Selected: ${clickRegionLabel(q, id)}`;
    }
    interactiveEls.forEach((el) => {
      el.addEventListener("click", () => select(el.dataset.regionId));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select(el.dataset.regionId);
        }
      });
    });
  }

  interactiveEls.forEach((el) => {
    const shapeEl = shapeElFor(el.dataset.regionId);
    if (!shapeEl) return;
    el.addEventListener("pointerenter", () => shapeEl.classList.add("hovered"));
    el.addEventListener("pointerleave", () => shapeEl.classList.remove("hovered"));
    el.addEventListener("focus", () => shapeEl.classList.add("hovered"));
    el.addEventListener("blur", () => shapeEl.classList.remove("hovered"));
  });
}

// A lightweight overlay (not a full screen change) so it can be opened from
// mid-question without losing her place or resetting the stopwatch. Shows
// every term for the subject, filtered live by a search box.
function showGlossaryModal(subjectKey) {
  const terms = GLOSSARY[subjectKey] || [];
  const existing = document.getElementById("glossary-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "glossary-overlay";
  overlay.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <strong>📖 ${escapeHtml(SUBJECTS[subjectKey].name)} key words</strong>
        <button class="modal-close" id="glossary-close" aria-label="Close">✕</button>
      </div>
      <input type="text" class="text-answer" id="glossary-search" placeholder="Search a word…" autocomplete="off" style="margin-bottom:12px;" />
      <div class="glossary-list" id="glossary-list"></div>
    </div>
  `;
  document.body.appendChild(overlay);

  const listEl = document.getElementById("glossary-list");
  function renderList(filter) {
    const f = filter.trim().toLowerCase();
    const filtered = terms.filter((t) => !f || t.term.toLowerCase().includes(f) || t.definition.toLowerCase().includes(f));
    listEl.innerHTML = filtered.length
      ? filtered.map((t) => `<div class="glossary-item"><strong>${escapeHtml(t.term)}</strong><div>${escapeHtml(t.definition)}</div></div>`).join("")
      : `<div class="empty-state">No matching words.</div>`;
  }
  renderList("");

  document.getElementById("glossary-search").addEventListener("input", (e) => renderList(e.target.value));
  document.getElementById("glossary-close").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

// Basic four-function calculator, maths only. Same overlay pattern as the
// glossary modal — a lightweight non-blocking popup, not a screen change.
// Reads text aloud using the browser's built-in Web Speech API — no
// external service, no API key, works offline. Voice quality varies by
// device/OS (this is the browser/OS's own voice, not something the app
// controls). Cancels any speech already in progress first, so tapping
// "Read aloud" again (or on a new question) doesn't overlap two readings.
function speakText(text) {
  if (!("speechSynthesis" in window)) {
    alert("Sorry, this browser doesn't support reading text aloud.");
    return;
  }
  window.speechSynthesis.cancel();
  // Long passages are spoken as a queue of short chunks: several browsers silently stop
  // a single long utterance part-way through.
  splitForSpeech(speechify(text)).forEach((chunk) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  });
}

function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

// Voices skip or mangle maths and science symbols ("7² × 2³", "Mg²⁺", "H₂O", "3/4"), so
// spell them out as words before speaking. Only affects what is heard, never what is shown.
function speechify(raw) {
  const sup = { "²": "2", "³": "3" };
  const sub = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9" };
  let t = String(raw == null ? "" : raw);
  t = t.replace(/([²³])([⁺⁻])/g, (m, n, sign) => ` ${sup[n]} ${sign === "⁺" ? "plus" : "minus"} `);
  t = t.replace(/⁺/g, " plus ").replace(/⁻/g, " minus ");
  t = t.replace(/[₀-₉]+/g, (m) => " " + m.split("").map((c) => sub[c]).join("") + " ");
  t = t.replace(/\^\s*(\d+)/g, " to the power $1 ");
  t = t.replace(/⁴/g, " to the power 4 ").replace(/⁵/g, " to the power 5 ");
  t = t.replace(/²/g, " squared ").replace(/³/g, " cubed ");
  t = t.replace(/(\d+)\s*\/\s*(\d+)/g, "$1 over $2");
  t = t.replace(/\bm\/s\b/g, "metres per second").replace(/\bN\/kg\b/g, "newtons per kilogram");
  t = t.replace(/(\d)\s*[–]\s*(\d)/g, "$1 to $2");
  t = t.replace(/(^|[\s(=])-(?=\d)/g, "$1minus ");
  const words = { "×": " times ", "÷": " divided by ", "−": " minus ", "+": " plus ", "=": " equals ", "≈": " is approximately ", "→": " gives ", "≤": " is less than or equal to ", "≥": " is greater than or equal to ", "<": " is less than ", ">": " is greater than ", "√": " square root of ", "π": " pi ", "°C": " degrees Celsius", "°": " degrees", "%": " percent", "Ω": " ohms", "Δ": " change in ", "½": " a half ", "¼": " a quarter ", "¾": " three quarters ", "…": ". ", "—": ", " };
  Object.keys(words).sort((a, b) => b.length - a.length).forEach((k) => {
    t = t.split(k).join(words[k]);
  });
  return t.replace(/\s+/g, " ").trim();
}

function splitForSpeech(text) {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const chunks = [];
  let cur = "";
  sentences.forEach((snt) => {
    if (cur && (cur + snt).length > 200) {
      chunks.push(cur.trim());
      cur = "";
    }
    cur += snt;
  });
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.length ? chunks : [text];
}

// Read-aloud is opt-in per profile (the "audio help" setting), so every button is only drawn
// when it is on. Buttons carry their text (or a lesson id) in a data attribute and one
// document-level listener does the speaking, so screens don't each need their own wiring.
function audioHelpOn() {
  return !!(state.profileSettings && state.profileSettings.audioHelp);
}

function speakBtnHtml(text, label = "🔊 Read aloud") {
  return `<button class="btn secondary small speak-btn" type="button" data-speak="${escapeHtml(text)}">${label}</button>`;
}

document.addEventListener("click", (e) => {
  const stopBtn = e.target.closest("[data-speak-stop]");
  if (stopBtn) {
    stopSpeaking();
    return;
  }
  const lessonBtn = e.target.closest("[data-speak-lesson]");
  if (lessonBtn) {
    const lesson = LESSONS.find((l) => l.id === lessonBtn.dataset.speakLesson);
    if (lesson) speakText(lessonSpeechText(lesson));
    return;
  }
  const btn = e.target.closest("[data-speak]");
  if (btn) speakText(btn.getAttribute("data-speak"));
});

function showCalculatorModal() {
  const existing = document.getElementById("calculator-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "calculator-overlay";
  overlay.innerHTML = `
    <div class="modal-card calculator-card">
      <div class="modal-header">
        <strong>🧮 Calculator</strong>
        <button class="modal-close" id="calc-close" aria-label="Close">✕</button>
      </div>
      <input type="text" class="text-answer calc-display" id="calc-display" readonly value="0" />
      <div class="calc-grid">
        ${["7", "8", "9", "÷", "4", "5", "6", "×", "1", "2", "3", "−", "0", ".", "=", "+"]
          .map((k) => `<button class="calc-key ${"÷×−+=".includes(k) ? "calc-op" : ""}" data-key="${k}">${k}</button>`)
          .join("")}
        <button class="calc-key calc-clear" data-key="C">C</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  let expr = "";
  const display = document.getElementById("calc-display");

  function render() {
    display.value = expr === "" ? "0" : expr;
  }

  function toEvalString(s) {
    return s.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  }

  overlay.querySelectorAll(".calc-key").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      if (key === "C") {
        expr = "";
      } else if (key === "=") {
        try {
          // Only digits, ., and the four operators reach here — expr is
          // built exclusively from this keypad, never free text input.
          const result = Function(`"use strict"; return (${toEvalString(expr)})`)();
          expr = Number.isFinite(result) ? String(Math.round(result * 1e10) / 1e10) : "Error";
        } catch {
          expr = "Error";
        }
      } else {
        if (expr === "Error") expr = "";
        expr += key;
      }
      render();
    });
  });

  document.getElementById("calc-close").addEventListener("click", () => overlay.remove());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

// Trailing wrong-streak per topic: how many times in a row (most recent
// first) a question from that topic was answered incorrectly.
function computeWeakTopics(flatAnswers) {
  const byTopic = {};
  flatAnswers.forEach((a) => {
    if (!byTopic[a.topicId]) byTopic[a.topicId] = [];
    byTopic[a.topicId].push(a);
  });
  const streaks = [];
  Object.entries(byTopic).forEach(([topicId, list]) => {
    let streak = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      if (!list[i].correct) streak += 1;
      else break;
    }
    if (streak > 0) streaks.push({ topicId, topicTitle: list[list.length - 1].topicTitle, streak });
  });
  return streaks.sort((a, b) => b.streak - a.streak);
}

// ---------- STREAK CALENDAR ----------

// A simple current-month grid on the home screen: a tick for any day with at
// least one completed session (any subject), a small dot for a day that was
// missed. "Missed" only applies from her first-ever session onward — days
// before she started aren't counted against her, and future days (including
// today, until she's done something) are left neutral rather than flagged.
function buildCalendarHtml(results) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0

  const doneDates = new Set(results.map((r) => new Date(r.timestamp).toDateString()));
  const timestamps = results.map((r) => new Date(r.timestamp).getTime());
  const firstSessionDay = timestamps.length ? new Date(Math.min(...timestamps)).toDateString() : null;
  const firstSessionTime = timestamps.length ? new Date(firstSessionDay).getTime() : null;

  let cells = "";
  for (let i = 0; i < startWeekday; i++) cells += `<div class="cal-cell empty"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const dateStr = date.toDateString();
    const isToday = dateStr === now.toDateString();
    const isFuture = date.getTime() > new Date(now.toDateString()).getTime();
    const done = doneDates.has(dateStr);
    const beforeStart = firstSessionTime === null || date.getTime() < firstSessionTime;

    let cls = "cal-cell";
    let marker = "";
    if (isFuture) {
      cls += " future";
    } else if (done) {
      cls += " done";
      marker = "✅";
    } else if (!beforeStart) {
      cls += " missed";
      marker = "●";
    }
    if (isToday) cls += " today";
    cells += `<div class="${cls}"><span class="cal-day">${d}</span><span class="cal-marker">${marker}</span></div>`;
  }

  const monthLabel = now.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return `
    <div class="card">
      <h3 style="margin-top:0;">${escapeHtml(monthLabel)}</h3>
      <div class="cal-weekdays">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<div>${d}</div>`).join("")}</div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-legend"><span>✅ Practised</span><span>● Missed</span></div>
    </div>
  `;
}

// How many consecutive days (ending today, or ending yesterday if nothing's
// been done yet today) have at least one completed session, any subject.
// Reuses the same doneDates-by-toDateString() approach as the calendar above
// so the two stay consistent with each other. Deliberately doesn't zero out
// the moment a new day starts with nothing done yet — "yesterday" still
// counts until today ends with nothing logged, otherwise the number would
// flicker to 0 first thing every morning before she's had a chance to open
// the app.
function computeStreak(results) {
  const doneDates = new Set(results.map((r) => new Date(r.timestamp).toDateString()));
  if (!doneDates.size) return 0;
  const cursor = new Date();
  if (!doneDates.has(cursor.toDateString())) {
    cursor.setDate(cursor.getDate() - 1);
    if (!doneDates.has(cursor.toDateString())) return 0;
  }
  let streak = 0;
  while (doneDates.has(cursor.toDateString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// ---------- HOME ----------

async function renderHome() {
  if (!state.profile) return renderProfilePicker();
  destroyActiveCharts();
  main.innerHTML = `<div class="empty-state">Loading your progress…</div>`;
  try {
    const shared = await syncProfileSettings(state.profile);
    if (shared) {
      state.profileSettings = shared;
      applyDisplaySettings(shared);
    }
  } catch (err) {
    console.error("Could not fetch shared settings", err);
  }
  const results = await getResults({ profile: state.profile });
  const owedExams = pendingExams(results);
  if (owedExams.length && !isAdult()) {
    renderExamLock(owedExams);
    return;
  }
  const streak = computeStreak(results);
  // Heads-up that lessons are due before she can revise (the gate itself lives in
  // startSession()). Never lets a lookup problem break the home screen.
  let lessonBannerHtml = "";
  try {
    const pendingLesson = await getPendingLesson();
    if (pendingLesson) {
      lessonBannerHtml = `
      <div class="card lesson-banner">
        <strong>📘 ${pendingLesson.due === 1 ? "A short lesson comes" : `${pendingLesson.due} short lessons come`} first</strong>
        <div style="color:var(--muted); font-size:0.85rem; margin-top:2px;">${escapeHtml(pendingLesson.lesson.title)} (${escapeHtml(SUBJECTS[pendingLesson.weak.subject].name)}). ${pendingLesson.due === 1 ? "Read it" : "First up. Read each one"} and get at least 1 of the 2 check questions right.${pendingLesson.owed > pendingLesson.due ? ` ${pendingLesson.owed - pendingLesson.due} more carried over to another day.` : ""}</div>
      </div>`;
    }
  } catch (err) {
    console.error("Could not check for a lesson", err);
  }
  // Overall-average dials (built for the assessor view in rev.24) shown on the
  // student's own home screen too. Left out entirely on a brand-new profile
  // (no sessions in any subject) — each subject card already says "no sessions
  // yet" there, so an empty dial row would only duplicate it. The red
  // under-40% flag is deliberately switched off here (showLowFlag=false); the
  // assessor view keeps it.
  const homeDialAvgs = computeAssessorSubjectOverallAverages(results);
  const homeDialsHtml = Object.keys(homeDialAvgs).length
    ? `<div class="assessor-dials home-dials">${buildAssessorSubjectDialsHtml(homeDialAvgs, false)}</div>`
    : "";

  // Adults get the same Saturday paper offered, with no lock, and their own reports.
  const due = isAdult() ? currentExam(results, mySubjects().map((s) => s.key)) : null;
  const adultHtml = !isAdult()
    ? ""
    : `
    <div class="card">
      ${due ? `<button class="btn block" id="exam-start-btn">📝 Sit this week's ${escapeHtml(SUBJECTS[due.subjectKey].name)} exam</button>` : ""}
      ${results.some((r) => r.mode === "exam") ? `<button class="btn secondary block" id="my-reports-btn" style="margin-top:8px;">📋 My exam reports</button>` : "<div>Your report appears here after your first exam.</div>"}
    </div>`;

  const subjectCards = mySubjects()
    .map((subject) => {
      const subjectResults = results.filter((r) => r.subject === subject.key);
      let subtitle = "No sessions yet";
      if (subjectResults.length) {
        const avg = Math.round(subjectResults.reduce((sum, r) => sum + r.percentage, 0) / subjectResults.length);
        subtitle = `${subjectResults.length} session${subjectResults.length === 1 ? "" : "s"} · avg ${avg}%`;
      }
      return `
        <button class="subject-card ${subject.className}" data-subject="${subject.key}">
          <h3>${subject.name}</h3>
          <p>${subtitle}</p>
        </button>
      `;
    })
    .join("");

  main.innerHTML = `
    <div class="card">
      <div>
        <strong>Hi ${escapeHtml(state.profile)} 👋</strong>
        ${streak > 0 ? `<span class="streak-badge" title="Consecutive days with at least one completed session">🔥 ${streak} day streak</span>` : ""}
        <div style="color:var(--muted); font-size:0.85rem; margin-top:2px;">Pick a subject — 5 random questions, however long it takes</div>
      </div>
      ${homeDialsHtml}
      <div class="subject-grid">${subjectCards}</div>
    </div>
    ${lessonBannerHtml}
    ${adultHtml}
    ${buildCalendarHtml(results)}
    <button class="btn secondary" id="dashboard-btn">📈 View progress dashboard</button>
    <div class="assessor-link" id="assessor-link">🔍 Assessor / parent view</div>
  `;

  main.querySelectorAll("[data-subject]").forEach((btn) => {
    btn.addEventListener("click", () => renderSubject(btn.dataset.subject));
  });
  document.getElementById("assessor-link").addEventListener("click", openAssessorView);
  document.getElementById("dashboard-btn").addEventListener("click", () => renderDashboard());
  if (due) document.getElementById("exam-start-btn").addEventListener("click", () => startExam(due.subjectKey));
  const reportsBtn = document.getElementById("my-reports-btn");
  if (reportsBtn) reportsBtn.addEventListener("click", () => renderMyReports(results));
}

function renderMyReports(results) {
  main.innerHTML = `
    <span class="back-link" id="back-home">&larr; Back</span>
    ${buildAssessorReportsHtml(results.slice().reverse())}
  `;
  document.getElementById("back-home").addEventListener("click", renderHome);
}

// ---------- EXAM LOCK ----------

// Replaces the home screen while any exam is owed: no lessons, no revision, no dashboard.
// The assessor link stays, so a parent can still get in.
function renderExamLock(owed) {
  destroyActiveCharts();
  const { subjectKey, slotStart } = owed[0];
  const name = SUBJECTS[subjectKey].name;
  const daysLate = Math.round((new Date(new Date().toDateString()) - slotStart) / 86400000);
  const when = daysLate === 0 ? "Today's exam" : `This exam was due ${daysLate} day${daysLate === 1 ? "" : "s"} ago`;
  const more = owed.length > 1 ? ` You have ${owed.length} exams to do, oldest first.` : "";
  main.innerHTML = `
    <div class="card" style="border:2px solid ${SUBJECT_COLOR[subjectKey]};">
      <strong>📝 ${escapeHtml(name)} exam</strong>
      <div style="margin-top:6px;">${when}.${more}</div>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:6px;">A full, timed real past paper. Lessons and revision open again once it's done.</div>
      <button class="btn block" id="exam-start-btn" style="margin-top:12px;">Start the ${escapeHtml(name)} exam</button>
    </div>
    <div class="assessor-link" id="assessor-link">🔍 Assessor / parent view</div>
  `;
  document.getElementById("exam-start-btn").addEventListener("click", () => startExam(subjectKey));
  document.getElementById("assessor-link").addEventListener("click", openAssessorView);
}

// True (and shows the lock screen) if this profile owes an exam.
async function showExamLockIfOwed() {
  if (isAdult()) return false;
  const owed = pendingExams(await getResults({ profile: state.profile }));
  if (!owed.length) return false;
  renderExamLock(owed);
  return true;
}

// ---------- SUBJECT (mixed CTA + topic picker) ----------

async function renderSubject(subjectKey) {
  destroyActiveCharts();
  if (await showExamLockIfOwed()) return;
  const subject = SUBJECTS[subjectKey];
  state.subjectKey = subjectKey;
  main.innerHTML = `<div class="empty-state">Loading…</div>`;
  const results = await getResults({ profile: state.profile, subject: subjectKey });
  const doneToday = hasDoneDailyToday(results, subjectKey);
  const flat = flattenAnswers(results);

  const byTopic = {};
  flat.forEach((a) => {
    if (!byTopic[a.topicId]) byTopic[a.topicId] = { correct: 0, total: 0 };
    byTopic[a.topicId].total += 1;
    if (a.correct) byTopic[a.topicId].correct += 1;
  });

  const topicRows = subject.topics
    .map((topic) => {
      const stat = byTopic[topic.id];
      const meta = stat ? `${Math.round((stat.correct / stat.total) * 100)}% accuracy · ${stat.total} answered` : "Not tried yet";
      const level = GRADES[computeTopicLevel(flat, topic.id)];
      return `
        <div class="test-row" data-topic="${topic.id}">
          <div>
            <div><strong>${escapeHtml(topic.title)}</strong> <span class="grade-badge grade-${level}" title="Current level — questions here are drawn around this grade">${level}</span></div>
            <div class="meta">${meta}</div>
          </div>
        </div>
      `;
    })
    .join("");

  const topicSectionHtml = doneToday
    ? `
      <div class="card">
        <h3 style="margin-top:0;">Or practice one topic</h3>
        <div class="test-list">${topicRows}</div>
      </div>
    `
    : `
      <div class="card locked-card">
        <h3 style="margin-top:0;">🔒 Topic practice</h3>
        <div style="color:var(--muted); font-size:0.9rem;">Finish today's 5 first to unlock picking a topic.</div>
      </div>
    `;

  main.innerHTML = `
    <span class="back-link" id="back-home">&larr; All subjects</span>
    <div class="card">
      <h2 style="margin-top:0;">${subject.name}</h2>
      <div style="color:var(--muted); font-size:0.88rem; margin-top:-8px;">${subject.fullName}</div>
      <button class="btn block" id="daily-btn" style="margin-top:16px;">🔀 Today's 5 (mixed topics)</button>
      ${doneToday ? `<div style="text-align:center; color:var(--muted); font-size:0.8rem; margin-top:6px;">✅ Already done today — do it again anytime</div>` : ""}
    </div>
    ${topicSectionHtml}
    <div class="nav-row">
      <button class="btn secondary" id="dashboard-btn">📈 Dashboard</button>
      <button class="btn secondary" id="glossary-btn">📖 Key words</button>
    </div>
  `;

  document.getElementById("back-home").addEventListener("click", renderHome);
  document.getElementById("dashboard-btn").addEventListener("click", () => renderDashboard(subjectKey));
  document.getElementById("glossary-btn").addEventListener("click", () => showGlossaryModal(subjectKey));
  document.getElementById("daily-btn").addEventListener("click", () => startSession(subjectKey, { mode: "daily" }));
  if (doneToday) {
    main.querySelectorAll("[data-topic]").forEach((row) => {
      row.addEventListener("click", () => startSession(subjectKey, { mode: "topic", topicId: row.dataset.topic }));
    });
  }
}

// ---------- LESSONS (owed before she can revise) ----------
//
// If she has been getting a Maths or Science topic wrong (the same "3 wrong in a row" rule
// used everywhere else for weak topics), one lesson is owed for that day. Missed days stack,
// up to MAX_LESSONS_PER_DAY are shown in a day, and none on a Saturday (see js/schedule.js).
// It is a hard gate: startSession() checks getPendingLesson() first. A lesson only counts
// once she gets at least 1 of its 2 check questions right. Her answers are saved (mode:
// "lesson", hidden from every session statistic — see storage.js) for the assessor view.

function lessonDoneFlagKey(profile) {
  return `gcse_revision_lessons_done_${profile}`;
}

// A same-device backstop counting today's finished lessons, so a failed save to the shared
// store can't trap her in the lesson gate.
function lessonsDoneTodayHere(profile) {
  try {
    const saved = JSON.parse(localStorage.getItem(lessonDoneFlagKey(profile)));
    return saved && saved.day === new Date().toDateString() ? saved.count : 0;
  } catch (err) {
    return 0;
  }
}

function markLessonDone(profile) {
  try {
    const count = lessonsDoneTodayHere(profile) + 1;
    localStorage.setItem(lessonDoneFlagKey(profile), JSON.stringify({ day: new Date().toDateString(), count }));
  } catch (err) {
    console.error("Could not save lesson flag", err);
  }
}

// The weak topics (with a lesson) as they stood just before `before`.
function weakLessonTopics(results, before) {
  const weak = [];
  subjectsWithLessons().forEach((subjectKey) => {
    const flat = flattenAnswers(results.filter((r) => r.subject === subjectKey && new Date(r.timestamp) < before));
    computeWeakTopics(flat)
      .filter((w) => w.streak >= WEAK_STREAK_THRESHOLD && lessonsForTopic(subjectKey, w.topicId).length)
      .forEach((w) => {
        // The questions in the current wrong streak — used to pick the lesson that matches them.
        const prompts = flat
          .filter((a) => a.topicId === w.topicId)
          .slice(-w.streak)
          .map((a) => String(a.prompt || ""));
        weak.push({ subject: subjectKey, ...w, prompts });
      });
  });
  return weak;
}

function lessonCount(profile, results, lessonRecords) {
  return lessonsDue({
    lessonRecords,
    hadWeakTopic: (before) => weakLessonTopics(results, before).length > 0,
    extraDoneToday: lessonsDoneTodayHere(profile),
  });
}

async function getPendingLesson() {
  const profile = state.profile;
  if (!profile || isAdult()) return null;
  const [results, lessonRecords] = await Promise.all([getResults({ profile }), getLessonRecords({ profile })]);
  const due = lessonCount(profile, results, lessonRecords);
  if (!due.today) return null;
  // If every weak topic has since been cleared there is nothing to teach, so nothing is due.
  const pick = pickLessonForToday({ weak: weakLessonTopics(results, new Date(Date.now() + 86400000)), lessonRecords });
  return pick ? { ...pick, due: due.today, owed: due.owed } : null;
}

// The reading part of a lesson (explanation, worked example, watch-outs) — shared by the
// lesson she sees and the assessor's read-only preview.
function lessonBodyHtml(lesson) {
  const sectionsHtml = lesson.sections
    .map(
      (sec) => `
      <div class="lesson-section">
        <h3>${escapeHtml(sec.h)}</h3>
        ${(sec.p || []).map((t) => `<p>${escapeHtml(t)}</p>`).join("")}
        ${sec.list && sec.list.length ? `<ul>${sec.list.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>` : ""}
      </div>`
    )
    .join("");
  return `
      ${sectionsHtml}
      <div class="lesson-worked">
        <div class="lesson-worked-title">✏️ Worked example</div>
        <div class="lesson-worked-problem">${escapeHtml(lesson.worked.title)}</div>
        <ol>${lesson.worked.steps.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ol>
        <div class="lesson-worked-answer">Answer: ${escapeHtml(lesson.worked.answer)}</div>
      </div>
      <div class="lesson-watch">
        <div class="lesson-watch-title">⚠️ Watch out for</div>
        <ul>${lesson.watch.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
      </div>`;
}

function lessonSpeechText(lesson) {
  const parts = [lesson.title];
  if (lesson.why) parts.push(lesson.why);
  lesson.sections.forEach((sec) => {
    parts.push(sec.h);
    (sec.p || []).forEach((t) => parts.push(t));
    (sec.list || []).forEach((t) => parts.push(t));
  });
  parts.push("Worked example", lesson.worked.title);
  lesson.worked.steps.forEach((t, i) => parts.push(`Step ${i + 1}: ${t}`));
  parts.push(`The answer is ${lesson.worked.answer}`, "Watch out for");
  lesson.watch.forEach((t) => parts.push(t));
  return parts.map((t) => (/[.!?:]$/.test(t.trim()) ? t : t + ".")).join(" ");
}

function checkSpeechText(c) {
  const parts = [c.prompt];
  if (c.type === "mcq") c.options.forEach((o, i) => parts.push(`Option ${i + 1}: ${o}`));
  return parts.join(". ");
}

function renderLesson(pending, onDone, attempt = 1, earlier = []) {
  destroyActiveCharts();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  const { lesson, weak } = pending;
  const checks = pickChecks(lesson, attempt, earlier.slice(-2).map((g) => g.check.id));
  const startedAt = pending.startedAt || (pending.startedAt = Date.now());
  const given = [];

  main.innerHTML = `
    <div class="card lesson-card">
      <div class="lesson-tag">📘 ${attempt > 1 ? "Let's go through it again" : pending.due > 1 ? `Lesson 1 of ${pending.due}` : "Lesson"}</div>
      <h2 class="lesson-title">${escapeHtml(lesson.title)}</h2>
      <div class="lesson-why">${escapeHtml(SUBJECTS[weak.subject].name)} · ${escapeHtml(weak.topicTitle)} has been wrong ${weak.streak} times in a row, so let's go over it before you start. ${escapeHtml(lesson.why)}</div>
      ${audioHelpOn() ? `<div class="speak-row"><button class="btn secondary small" type="button" data-speak-lesson="${escapeHtml(lesson.id)}">🔊 Read the lesson to me</button><button class="btn secondary small" type="button" data-speak-stop="1">⏹ Stop</button></div>` : ""}
      ${lessonBodyHtml(lesson)}
      <button class="btn block" id="lesson-checks-btn" type="button">I've read it — show me the ${checks.length} check questions</button>
    </div>
    <div id="lesson-checks-area"></div>
  `;
  window.scrollTo(0, 0);

  const area = document.getElementById("lesson-checks-area");

  function renderCheck(i) {
    const c = checks[i];
    const isLastCheck = i === checks.length - 1;
    const answerHtml =
      c.type === "mcq"
        ? `<div class="option-list">${c.options.map((o, k) => `<button class="option-btn" type="button" data-index="${k}">${escapeHtml(o)}</button>`).join("")}</div>`
        : `<input type="text" class="text-answer" id="lesson-short" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your answer" />`;
    area.innerHTML = `
      <div class="card lesson-check">
        <div class="question-number">Check question ${i + 1} of ${checks.length}</div>
        <p class="question-prompt">${escapeHtml(c.prompt)}</p>
        ${audioHelpOn() ? `<div class="speak-row">${speakBtnHtml(checkSpeechText(c), "🔊 Read the question")}</div>` : ""}
        ${answerHtml}
        <div class="lesson-feedback" id="lesson-feedback" hidden></div>
        <div class="nav-row"><button class="btn" id="lesson-check-btn" type="button">Check my answer</button></div>
      </div>
    `;
    let answer;
    let checked = false;
    if (c.type === "mcq") {
      area.querySelectorAll(".option-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (checked) return;
          answer = Number(btn.dataset.index);
          area.querySelectorAll(".option-btn").forEach((b) => b.classList.remove("selected"));
          btn.classList.add("selected");
        });
      });
    } else {
      const input = document.getElementById("lesson-short");
      input.addEventListener("input", () => {
        answer = input.value;
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") document.getElementById("lesson-check-btn").click();
      });
      input.focus();
    }
    const btn = document.getElementById("lesson-check-btn");
    btn.addEventListener("click", async () => {
      if (checked) {
        if (!isLastCheck) {
          renderCheck(i + 1);
        } else {
          await finishLesson();
        }
        return;
      }
      if (answer === undefined || answer === "") return; // nothing chosen yet
      checked = true;
      const ok = isCorrect(c, answer);
      given.push({ check: c, userAnswer: answer, correct: ok });
      const fb = document.getElementById("lesson-feedback");
      fb.hidden = false;
      fb.className = `lesson-feedback ${ok ? "good" : "bad"}`;
      fb.innerHTML = `<strong>${ok ? "✅ Correct!" : "❌ Not quite."}</strong> The answer is <strong>${escapeHtml(correctAnswerDisplay(c))}</strong>. ${escapeHtml(c.explanation)}${
        audioHelpOn() ? `<div class="speak-row">${speakBtnHtml(`${ok ? "Correct." : "Not quite."} The answer is ${correctAnswerDisplay(c)}. ${c.explanation}`, "🔊 Read the answer")}</div>` : ""
      }`;
      if (c.type === "short") document.getElementById("lesson-short").readOnly = true;
      btn.textContent = !isLastCheck ? "Next check question" : given.some((x) => x.correct) ? "Finish lesson" : "Go through the lesson again";
    });
  }

  async function finishLesson() {
    const all = [...earlier, ...given];
    // Neither right: the same lesson again, straight away, with different questions.
    if (!given.some((g) => g.correct)) {
      renderLesson(pending, onDone, attempt + 1, all);
      return;
    }
    const correctCount = all.filter((g) => g.correct).length;
    const record = {
      profile: state.profile,
      subject: lesson.subject,
      mode: "lesson",
      // The topic she was weak in (not always the lesson's own topic — a lesson can serve
      // several), so the "taught longest ago" rotation works per weak topic.
      topicId: weak.topicId,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      weakStreak: weak.streak,
      paperKey: null,
      timeAllowedMinutes: null,
      timedOut: false,
      sessionTitle: `Lesson: ${lesson.title}`,
      score: correctCount,
      total: all.length,
      percentage: Math.round((correctCount / all.length) * 100),
      attempts: attempt,
      durationSeconds: Math.round((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
      answers: all.map((g) => ({
        questionId: g.check.id,
        topicId: weak.topicId,
        topicTitle: weak.topicTitle,
        prompt: g.check.prompt,
        correct: g.correct,
        userAnswer: userAnswerDisplay(g.check, g.userAnswer),
        correctAnswer: correctAnswerDisplay(g.check),
        explanation: g.check.explanation,
        source: null,
        grade: null,
        chart: null,
        image: null,
        numberline: null,
        userAnswerRaw: null,
        usedHint: false,
        usedAudio: false,
      })),
    };
    markLessonDone(state.profile);
    try {
      await saveResult(record);
    } catch (err) {
      console.error("Could not save lesson record", err);
    }
    main.innerHTML = `
      <div class="card lesson-card" style="text-align:center;">
        <div style="font-size:2.4rem;">📘</div>
        <h2 class="lesson-title">Lesson done</h2>
        <p>You got ${given.filter((g) => g.correct).length} of ${given.length} check questions right.</p>
        <button class="btn block" id="lesson-continue-btn" type="button">Continue</button>
      </div>
    `;
    document.getElementById("lesson-continue-btn").addEventListener("click", () => onDone());
  }

  document.getElementById("lesson-checks-btn").addEventListener("click", () => {
    document.getElementById("lesson-checks-btn").hidden = true;
    renderCheck(0);
    area.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

// ---------- SESSION RUNNER ----------

async function startSession(subjectKey, { mode, topicId }) {
  // Hard gates: an owed exam comes first, then any lessons due. Neither lessons nor
  // revision is required on exam day.
  if (await showExamLockIfOwed()) return;
  const pendingLesson = await getPendingLesson();
  if (pendingLesson) {
    renderLesson(pendingLesson, () => startSession(subjectKey, { mode, topicId }));
    return;
  }
  const priorResults = await getResults({ profile: state.profile, subject: subjectKey });
  // Topic practice is gated behind finishing today's mixed 5 first — enforce
  // it here too, not just in the UI, in case this is reached some other way
  // (e.g. a future deep link).
  if (mode === "topic" && !hasDoneDailyToday(priorResults, subjectKey)) {
    renderSubject(subjectKey);
    return;
  }
  const session = buildSession(subjectKey, { mode, topicId }, priorResults);
  beginSession(subjectKey, session);
}

// Picks which real paper is due (pickExamPaper — least-recently-sat first),
// builds the whole-paper session, and starts it running against a countdown
// instead of the normal count-up clock. No daily-done gate here — exam mode
// is independent of daily/topic practice.
async function startExam(subjectKey) {
  const priorResults = await getResults({ profile: state.profile, subject: subjectKey });
  let paper = pickExamPaper(subjectKey, priorResults);
  // An adult sits the same paper as the child's latest one in this subject, if they haven't already.
  if (isAdult()) {
    const children = (await listProfiles()).filter((p) => p.role === "child").map((p) => p.name);
    const theirs = (await getResults({ subject: subjectKey })).filter((r) => r.mode === "exam" && children.includes(r.profile)).pop();
    if (theirs && !priorResults.some((r) => r.paperKey === theirs.paperKey)) {
      paper = getAvailablePapers(subjectKey).find((p) => p.key === theirs.paperKey) || paper;
    }
  }
  if (!paper) {
    renderHome();
    return;
  }
  const session = buildSession(subjectKey, { mode: "exam", paperKey: paper.key }, priorResults);
  beginSession(subjectKey, session);
}

// Manual override reached from the assessor view's new "Exam papers" list —
// starts one specific real paper immediately, for a chosen profile, bypassing
// both the Saturday rotation gate and pickExamPaper()'s "least recently sat"
// auto-selection entirely. The profile being browsed in assessor view isn't
// necessarily the one currently active on this device (assessor view can
// look at any profile's history), so this switches the active profile first
// — exactly like tapping the profile pill — so the resulting session, and
// the screen the app lands on afterwards, both belong to the right child.
async function startExamFromAssessor(profileName, subjectKey, paperKey) {
  useProfile((await listProfiles()).find((p) => p.name === profileName));
  const priorResults = await getResults({ profile: profileName, subject: subjectKey });
  const session = buildSession(subjectKey, { mode: "exam", paperKey }, priorResults);
  beginSession(subjectKey, session);
}

function beginSession(subjectKey, session) {
  state.subjectKey = subjectKey;
  state.session = session;
  state.qIndex = 0;
  state.answers = {};
  state.helpUsed = {};
  state.audioUsed = {};
  state.examFinishing = false;
  if (state.stopwatch) state.stopwatch.stop();
  state.stopwatch = new Stopwatch({ onTick: updateClock });
  // Exam mode gets its own continuous-scroll renderer (the whole paper at
  // once, front cover to finish button); daily/topic mode keeps the
  // original one-question-per-screen flow.
  if (session.mode === "exam") {
    renderExamPaper();
  } else {
    renderQuestion();
  }
  state.stopwatch.start();
}

function updateClock(elapsed) {
  const clockEl = document.getElementById("clock");
  if (!clockEl) return;
  const session = state.session;
  if (session && session.mode === "exam") {
    const totalSeconds = session.timeAllowedMinutes * 60;
    const remaining = totalSeconds - elapsed;
    clockEl.textContent = formatTime(Math.max(remaining, 0));
    // Reuses the existing (already-styled, previously-unused) .low class —
    // style.css already has a rule for it (.timer-bar .clock.low), just
    // nothing in app.js ever toggled it before exam mode existed.
    clockEl.classList.toggle("low", remaining <= 300 && remaining > 0); // last 5 minutes
    // Auto-submit the moment time runs out. Guarded by state.examFinishing
    // so this fires exactly once — onTick keeps calling after remaining
    // drops below zero (the stopwatch itself doesn't stop on its own), and
    // finishSession() is async, so without the guard every tick before it
    // resolves would kick off another finishSession() call.
    if (remaining <= 0 && !state.examFinishing) {
      state.examFinishing = true;
      finishSession({ timedOut: true });
    }
    // Piggybacks on the same once-a-second tick that already drives the
    // countdown, rather than hooking a callback into every answer-type's own
    // commit/toggle/select logic (numberline drag, grid-shade tap, click-a-
    // region select, mcq click, short-answer input) individually — at most a
    // one-second lag between answering and the count updating, which isn't
    // perceptible, for a much smaller diff across the answer-handling code.
    const progressEl = document.getElementById("exam-progress");
    if (progressEl) {
      const answered = session.questions.filter((q) => state.answers[q.id] !== undefined).length;
      progressEl.textContent = `${answered} of ${session.questions.length} answered`;
    }
  } else {
    clockEl.textContent = formatTime(elapsed);
  }
}

// Same same-page-modal pattern as showProfileNameModal()/showAssessorPinModal()
// — used here to confirm ending an exam early, rather than window.confirm(),
// which iOS Safari can silently and permanently suppress after one accidental
// dismissal, with no way for the page to detect it.
function showConfirmModal(title, message, confirmLabel) {
  return new Promise((resolve) => {
    const existing = document.getElementById("confirm-modal-overlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.id = "confirm-modal-overlay";
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <strong>${escapeHtml(title)}</strong>
          <button class="modal-close" id="confirm-modal-close" aria-label="Close">✕</button>
        </div>
        <p style="margin-top:0;">${escapeHtml(message)}</p>
        <button class="btn block" id="confirm-modal-confirm">${escapeHtml(confirmLabel)}</button>
        <button class="btn secondary block" id="confirm-modal-cancel" style="margin-top:8px;">Cancel</button>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = (result) => {
      overlay.remove();
      resolve(result);
    };
    document.getElementById("confirm-modal-close").addEventListener("click", () => close(false));
    document.getElementById("confirm-modal-cancel").addEventListener("click", () => close(false));
    document.getElementById("confirm-modal-confirm").addEventListener("click", () => close(true));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close(false);
    });
  });
}

// Only ever used for daily/topic mode — one question per screen, with a
// Next/Finish button to advance. Exam mode has its own renderer,
// renderExamPaper() (below), which lays out the whole paper as one
// continuous scroll instead; see beginSession() for the dispatch between
// the two.
function renderQuestion() {
  destroyActiveCharts();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  const session = state.session;
  const q = session.questions[state.qIndex];
  const total = session.questions.length;
  const pct = Math.round((state.qIndex / total) * 100);
  const savedAnswer = state.answers[q.id];

  const passageHtml = q.passage ? `<div class="passage-box">${escapeHtml(q.passage)}</div>` : "";
  // Some real past-paper reading questions (an infographic, e.g. WJEC S25
  // English Unit 2/3's "Text A"/"Text D") can't be answered from the prompt
  // text alone — the actual source document's image is the thing being
  // read, same as a real candidate would open the resource booklet. `image`
  // is a path (relative to the site root) to that page, scanned from the
  // real resource material.
  const imageHtml = q.image ? `<img class="question-image" src="${escapeHtml(q.image)}" alt="Exam resource material" />` : "";
  const chartHtml = q.chart ? `<div class="chart-wrap"><canvas id="question-chart"></canvas></div>` : "";
  const paperBadgeHtml = q.source ? `<span class="paper-badge" title="${escapeHtml(q.source.label)} — ${escapeHtml(q.source.paper)}">${escapeHtml(q.source.code)} paper</span>` : "";
  const hintText = q.hint || genericHint(q);

  let answerHtml = "";
  if (q.type === "mcq") {
    // Options are usually plain strings, but Geometry & Measures questions
    // can use picture options instead — `{ label, svg }` — for things like
    // "which of these is a cylinder" that don't have a sensible text form.
    const hasPictureOptions = q.options.some((opt) => typeof opt === "object");
    answerHtml = `<div class="option-list ${hasPictureOptions ? "option-list-picture" : ""}">${q.options
      .map((opt, i) => {
        const selected = savedAnswer === i ? "selected" : "";
        if (typeof opt === "object") {
          return `<button class="option-btn option-btn-picture ${selected}" data-index="${i}">
            <span class="option-picture">${opt.svg}</span>
            <span class="option-picture-label">${escapeHtml(opt.label)}</span>
          </button>`;
        }
        return `<button class="option-btn ${selected}" data-index="${i}">${escapeHtml(opt)}</button>`;
      })
      .join("")}</div>`;
  } else if (q.type === "numberline") {
    answerHtml = renderNumberLineHtml(q.numberline, savedAnswer);
  } else if (q.type === "grid-shade") {
    answerHtml = renderGridShadeHtml(q, savedAnswer);
  } else if (q.type === "click-a-side") {
    answerHtml = renderClickSideHtml(q, savedAnswer);
  } else if (q.type === "drag-a-radius") {
    answerHtml = renderDragRadiusHtml(q, savedAnswer);
  } else if (q.type === "click-a-region") {
    answerHtml = renderClickRegionHtml(q, savedAnswer);
  } else if (q.type === "selfmark") {
    answerHtml = renderSelfMarkHtml(q, savedAnswer);
  } else if (INTERACTIVE_TYPES.includes(q.type)) {
    answerHtml = renderInteractiveHtml(q, savedAnswer);
  } else {
    answerHtml = `<input type="text" class="text-answer" id="short-answer" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your answer" value="${savedAnswer !== undefined ? escapeHtml(savedAnswer) : ""}" />`;
  }

  const isLast = state.qIndex === total - 1;
  const showCalcBtn = state.subjectKey === "maths";
  const helpRowButtons = [
    `<button class="btn secondary small" id="help-btn" type="button">🤔 Need help?</button>`,
    `<button class="btn secondary small" id="glossary-btn" type="button">📖 Key words</button>`,
    showCalcBtn ? `<button class="btn secondary small" id="calc-btn" type="button">🧮 Calculator</button>` : "",
    state.profileSettings && state.profileSettings.audioHelp ? `<button class="btn secondary small" id="read-aloud-btn" type="button">🔊 Read aloud</button>` : ""
  ].join("");

  main.innerHTML = `
    <div class="timer-bar">
      <div>⏱ <span class="clock" id="clock">0:00</span></div>
      <div style="color:var(--muted); font-size:0.85rem;">${escapeHtml(q.topicTitle || session.title)}</div>
    </div>
    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
    <div class="question-number-row">
      <div class="question-number">Question ${state.qIndex + 1} of ${total}</div>
      ${paperBadgeHtml}
    </div>
    ${passageHtml}
    ${imageHtml}
    ${chartHtml}
    <p class="question-prompt">${escapeHtml(q.prompt)}</p>
    ${helpRowButtons ? `<div class="help-row">${helpRowButtons}</div>` : ""}
    <div class="hint-box" id="hint-box" hidden>${escapeHtml(hintText)}</div>
    ${answerHtml}
    <div class="nav-row">
      <button class="btn" id="next-btn">${isLast ? "Finish" : "Next question"}</button>
    </div>
  `;
  updateClock(state.stopwatch.elapsed);
  if (q.chart) renderChartCanvas("question-chart", state.subjectKey, q.chart);
  if (q.type === "numberline") setupNumberLine(q, savedAnswer);
  if (q.type === "grid-shade") setupGridShade(q, savedAnswer);
  if (q.type === "click-a-side") setupClickSide(q);
  if (q.type === "drag-a-radius") setupDragRadius(q, savedAnswer);
  if (q.type === "click-a-region") setupClickRegion(q, savedAnswer);
  if (q.type === "selfmark") setupSelfMark(q, savedAnswer);
  if (INTERACTIVE_TYPES.includes(q.type)) {
    setupInteractive(q, savedAnswer, (value) => {
      if (value === undefined) delete state.answers[q.id];
      else state.answers[q.id] = value;
    });
  }

  const helpBtn = document.getElementById("help-btn");
  const hintBox = document.getElementById("hint-box");
  helpBtn.addEventListener("click", () => {
    hintBox.hidden = !hintBox.hidden;
    helpBtn.textContent = hintBox.hidden ? "🤔 Need help?" : "🙈 Hide hint";
    // Recorded the moment she opens it, never cleared even if she closes it
    // again — the parent-facing question is "did she need a hint on this
    // one", not "is the hint currently showing".
    if (!hintBox.hidden) state.helpUsed[q.id] = true;
  });
  document.getElementById("glossary-btn").addEventListener("click", () => showGlossaryModal(state.subjectKey));
  const calcBtn = document.getElementById("calc-btn");
  if (calcBtn) calcBtn.addEventListener("click", showCalculatorModal);
  const readAloudBtn = document.getElementById("read-aloud-btn");
  if (readAloudBtn) {
    readAloudBtn.addEventListener("click", () => {
      state.audioUsed[q.id] = true;
      const parts = [];
      if (q.passage) parts.push(q.passage);
      parts.push(q.prompt);
      if (q.type === "mcq") {
        q.options.forEach((opt, i) => parts.push(`Option ${i + 1}: ${optionLabel(opt)}`));
      }
      if (q.type === "numberline") {
        parts.push(`Drag the marker to a position between ${q.numberline.min} and ${q.numberline.max}${q.numberline.unitLabel ? " " + q.numberline.unitLabel : ""}`);
      }
      if (q.type === "grid-shade") {
        parts.push(`Tap cells to shade them on a ${q.rows} by ${q.cols} grid. ${q.matchMode === "count" ? `Shade ${q.targetCount} cells in total.` : "Shade cells to match the pattern described."}`);
      }
      if (q.type === "order") parts.push(`Tap these in order: ${[...q.items].sort().join(", ")}`);
      if (q.type === "match") parts.push(`Match ${q.pairs.map((p) => p[0]).join(", ")} with ${q.pairs.map((p) => p[1]).sort().join(", ")}`);
      if (q.type === "table") parts.push(`Fill in the ${blanks(q).length} empty boxes in the table`);
      if (q.type === "click-a-side") {
        parts.push(`Tap the side of the shape that answers the question. The sides are: ${q.segments.map((s) => s.label || s.id).join(", ")}.`);
      }
      if (q.type === "drag-a-radius") {
        parts.push("Drag the blue handle around the circle until the angle it makes with the fixed grey line matches what's asked for.");
      }
      if (q.type === "click-a-region") {
        const modeText = (q.selectMode || "single") === "multi" ? "Tap all the regions on the diagram that answer the question." : "Tap the one region on the diagram that answers the question.";
        parts.push(modeText);
      }
      speakText(parts.join(". "));
    });
  }

  if (q.type === "mcq") {
    main.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.answers[q.id] = Number(btn.dataset.index);
        main.querySelectorAll(".option-btn").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
      });
    });
  } else if (q.type === "numberline") {
    // Dragging/keyboard interaction is already wired up by setupNumberLine()
    // above (called right after this markup was inserted into the page).
  } else if (q.type === "grid-shade") {
    // Tap-to-toggle interaction is already wired up by setupGridShade()
    // above, same reasoning as the numberline branch.
  } else if (q.type === "click-a-side" || q.type === "drag-a-radius" || q.type === "click-a-region") {
    // Click/drag interaction is already wired up by setupClickSide()/
    // setupDragRadius()/setupClickRegion() above, same reasoning as the
    // numberline branch.
  } else if (q.type === "selfmark") {
    // Textarea + mark-scheme checklist are wired up by setupSelfMark() above.
  } else if (INTERACTIVE_TYPES.includes(q.type)) {
    // Wired up by setupInteractive() above.
  } else {
    const input = document.getElementById("short-answer");
    input.addEventListener("input", () => {
      state.answers[q.id] = input.value;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") document.getElementById("next-btn").click();
    });
    input.focus();
  }

  document.getElementById("next-btn").addEventListener("click", () => {
    if (isLast) {
      finishSession();
    } else {
      state.qIndex += 1;
      renderQuestion();
    }
  });
}

// ---------- SELF-MARKED WRITTEN ANSWER (e.g. Unit 1 Q1b-style) ----------
//
// Some exam questions (like the 4-mark "explain the effect of these two
// words" question in WJEC Unit 1) are written answers that no instant marker
// can fairly judge. This type lets her practise the real thing anyway: write
// the answer in a box, press "Show mark scheme", then tick each mark-scheme
// point her answer actually made. Once the scheme is showing, the writing is
// locked so she can't quietly improve it after seeing what was wanted. The
// saved answer is { text, ticks: [indices] } — see isCorrect() in marking.js.
// Not used in exam mode (exam mode only draws real past-paper questions).
function renderSelfMarkHtml(q, savedAnswer) {
  const saved = savedAnswer && typeof savedAnswer === "object" ? savedAnswer : { text: "", ticks: [] };
  const revealed = !!saved.revealed;
  return `
    <div class="selfmark">
      <textarea class="text-answer selfmark-text" id="selfmark-text" rows="6" autocomplete="off" spellcheck="true" placeholder="Write your answer here, in full sentences…" ${revealed ? "readonly" : ""}>${escapeHtml(saved.text || "")}</textarea>
      <button class="btn secondary" id="selfmark-reveal" type="button" ${revealed ? "hidden" : ""}>I've finished — show the mark scheme</button>
      <div class="selfmark-scheme" id="selfmark-scheme" ${revealed ? "" : "hidden"}>
        <div class="selfmark-model"><strong>A strong answer might say:</strong><br />${escapeHtml(q.modelAnswer)}</div>
        <p class="selfmark-tick-title">Tick each point your own answer made — be strict, as an examiner would be:</p>
        ${q.checklist
          .map(
            (item, i) => `<label class="selfmark-item"><input type="checkbox" data-i="${i}" ${(saved.ticks || []).includes(i) ? "checked" : ""} /> <span>${escapeHtml(item)}</span></label>`
          )
          .join("")}
        <div class="selfmark-score" id="selfmark-score"></div>
      </div>
    </div>
  `;
}

function setupSelfMark(q, savedAnswer) {
  const answer = savedAnswer && typeof savedAnswer === "object" ? { ...savedAnswer } : { text: "", ticks: [], revealed: false };
  if (!Array.isArray(answer.ticks)) answer.ticks = [];
  state.answers[q.id] = answer;
  const textEl = document.getElementById("selfmark-text");
  const revealBtn = document.getElementById("selfmark-reveal");
  const scheme = document.getElementById("selfmark-scheme");
  const scoreEl = document.getElementById("selfmark-score");
  const updateScore = () => {
    scoreEl.textContent = `You've given yourself ${answer.ticks.length} / ${q.checklist.length}`;
  };
  updateScore();
  textEl.addEventListener("input", () => {
    answer.text = textEl.value;
  });
  revealBtn.addEventListener("click", () => {
    // Nothing written yet → nothing to mark, so don't reveal the scheme.
    if (!textEl.value.trim()) {
      textEl.focus();
      return;
    }
    answer.revealed = true;
    answer.text = textEl.value;
    textEl.readOnly = true;
    revealBtn.hidden = true;
    scheme.hidden = false;
  });
  scheme.querySelectorAll('input[type="checkbox"]').forEach((box) => {
    box.addEventListener("change", () => {
      const i = Number(box.dataset.i);
      answer.ticks = answer.ticks.filter((t) => t !== i);
      if (box.checked) answer.ticks.push(i);
      updateScore();
    });
  });
}

// ---------- EXAM PAPER (continuous scroll, all questions on one page) ----------
//
// Requested directly, as a follow-up refinement to exam mode: "I want it to
// look more like an exam — start with a front page of exam paper, and to
// scroll down to do all the questions, so no need for a next button and the
// finish exam button will be at the end." Unlike renderQuestion() (one
// question per screen, used by daily/topic mode), this renders a cover page
// followed by every question in the paper at once, and there's no per-
// question navigation — just one "Finish exam" button at the very end.
//
// Every interactive question type real past papers actually use — mcq,
// short, numberline, grid-shade, click-a-region (confirmed against
// past-papers.js; click-a-side/drag-a-radius are maths.js-only hand-written
// types that never appear in real past-paper content, so exam mode never
// needs them) — has to coexist on one page instead of being the only thing
// on screen, so every element that used to have a fixed id (the numberline
// track, the grid-shade grid, the click-region SVG, etc.) is now suffixed
// with "-<question index>" to stay unique across the whole page. That
// suffixing is handled by the idSuffix parameter added to
// renderNumberLineHtml()/setupNumberLine(), renderGridShadeHtml()/
// setupGridShade() and renderClickRegionHtml()/setupClickRegion() —
// defaulting to "" so renderQuestion() (single question, needs no
// suffixing) keeps working exactly as it always did.
function renderExamPaper() {
  destroyActiveCharts();
  const session = state.session;
  const subject = SUBJECTS[state.subjectKey];
  const total = session.questions.length;
  const firstSource = session.questions[0] && session.questions[0].source;

  // Calculator is offered once, for the whole paper, in the sticky header —
  // not per question — mirroring how a real exam calculator is just present
  // throughout, not something reissued each question. Only ever relevant for
  // Maths, and gated by whether THIS specific paper allows one at all (every
  // Maths past paper's own `source.paper` label already says
  // "Calculator-Allowed" or "Non-Calculator").
  const paperIsNonCalculator = !!(session.title && session.title.includes("Non-Calculator"));
  const showCalcBtn = state.subjectKey === "maths" && !paperIsNonCalculator;
  const calcLine = state.subjectKey === "maths" ? (paperIsNonCalculator ? "No calculator allowed" : "Calculator allowed") : "";

  // Formula list, as printed at the front of the WJEC paper. New spec (SAM): Units 1 and 3 only,
  // trapezium and prism. Summer 2025 (old spec) papers: trapezium, on both units.
  const paperName = (firstSource && firstSource.paper) || "";
  let formulas = [];
  if (state.subjectKey === "maths" && firstSource) {
    const trapezium = "Area of a trapezium = ½ × (a + b) × h, where a and b are the parallel sides and h is the height between them";
    if (firstSource.code === "S25") formulas = [trapezium];
    else if (/Unit [13]\b/.test(paperName)) formulas = [trapezium, "Volume of a prism = area of cross-section × length"];
  }
  const formulaHtml = formulas.length
    ? `<div class="card"><strong>Formula list</strong><ul>${formulas.map((f) => `<li>${f}</li>`).join("")}</ul></div>`
    : "";

  const coverHtml = `
    <div class="card exam-cover" style="border:2px solid ${SUBJECT_COLOR[state.subjectKey]};">
      <div class="exam-cover-board">WJEC GCSE ${escapeHtml(subject.fullName)}</div>
      <h2 class="exam-cover-title">${escapeHtml(subject.name)} — ${escapeHtml(session.title)}</h2>
      ${firstSource ? `<div class="exam-cover-source">${escapeHtml(firstSource.label)}</div>` : ""}
      <div class="exam-cover-meta">
        <div><strong>Candidate:</strong> ${escapeHtml(state.profile)}</div>
        <div><strong>Time allowed:</strong> ${session.timeAllowedMinutes} minutes${!session.timeConfirmed ? " (approximate)" : ""}</div>
        <div><strong>Questions:</strong> ${total}</div>
        ${calcLine ? `<div><strong>Calculator:</strong> ${calcLine}</div>` : ""}
      </div>
      <div class="exam-cover-instructions">
        <strong>Instructions</strong>
        <ul>
          <li>Answer every question — scroll down to work through the whole paper in order.</li>
          <li>Write or select your answer directly under each question.</li>
          <li>Keep an eye on the timer at the top of the screen.</li>
          ${showCalcBtn ? `<li>Use the calculator button at the top of the screen if you need it.</li>` : ""}
          <li>When you've answered everything, scroll to the very end and tap Finish exam.</li>
        </ul>
      </div>
    </div>
  `;

  const questionsHtml = session.questions
    .map((q, i) => {
      const savedAnswer = state.answers[q.id];
      const imageHtml = q.image ? `<img class="question-image" src="${escapeHtml(q.image)}" alt="Exam resource material" />` : "";
      const chartHtml = q.chart ? `<div class="chart-wrap"><canvas id="question-chart-${i}"></canvas></div>` : "";
      const idSuffix = `-${i}`;

      let answerHtml = "";
      if (q.type === "mcq") {
        const hasPictureOptions = q.options.some((opt) => typeof opt === "object");
        answerHtml = `<div class="option-list ${hasPictureOptions ? "option-list-picture" : ""}">${q.options
          .map((opt, optIndex) => {
            const selected = savedAnswer === optIndex ? "selected" : "";
            if (typeof opt === "object") {
              return `<button class="option-btn option-btn-picture ${selected}" data-index="${optIndex}">
                <span class="option-picture">${opt.svg}</span>
                <span class="option-picture-label">${escapeHtml(opt.label)}</span>
              </button>`;
            }
            return `<button class="option-btn ${selected}" data-index="${optIndex}">${escapeHtml(opt)}</button>`;
          })
          .join("")}</div>`;
      } else if (q.type === "numberline") {
        answerHtml = renderNumberLineHtml(q.numberline, savedAnswer, idSuffix);
      } else if (q.type === "grid-shade") {
        answerHtml = renderGridShadeHtml(q, savedAnswer, idSuffix);
      } else if (q.type === "click-a-region") {
        answerHtml = renderClickRegionHtml(q, savedAnswer, idSuffix);
      } else {
        answerHtml = `<input type="text" class="text-answer" id="short-answer${idSuffix}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your answer" value="${savedAnswer !== undefined ? escapeHtml(savedAnswer) : ""}" />`;
      }

      return `
        <div class="card exam-question-block" id="exam-q-${i}">
          <div class="question-number">Question ${i + 1} of ${total}</div>
          ${imageHtml}
          ${chartHtml}
          <p class="question-prompt">${escapeHtml(q.prompt)}</p>
          ${answerHtml}
        </div>
      `;
    })
    .join("");

  main.innerHTML = `
    <div class="timer-bar exam-sticky-bar">
      <div>
        ⏳ Time left <span class="clock" id="clock">0:00</span>
        <div class="exam-progress-line" id="exam-progress">0 of ${total} answered</div>
      </div>
      <div style="color:var(--muted); font-size:0.85rem;">Exam: ${escapeHtml(subject.name)}</div>
      ${showCalcBtn ? `<button class="btn secondary small" id="calc-btn" type="button">🧮 Calculator</button>` : ""}
    </div>
    ${coverHtml}
    ${formulaHtml}
    ${questionsHtml}
    <div class="card exam-finish-section">
      <button class="btn block" id="finish-exam-btn" type="button">🏁 Finish exam</button>
    </div>
  `;

  updateClock(state.stopwatch.elapsed);

  // Docks the sticky timer bar directly under the app's own header rather
  // than guessing its height in CSS — the header's real rendered height
  // (padding + content) is measured here instead.
  const stickyBar = document.querySelector(".exam-sticky-bar");
  const headerEl = document.querySelector("header.top-bar");
  if (stickyBar && headerEl) stickyBar.style.top = `${headerEl.offsetHeight}px`;

  const calcBtn = document.getElementById("calc-btn");
  if (calcBtn) calcBtn.addEventListener("click", showCalculatorModal);

  session.questions.forEach((q, i) => {
    const savedAnswer = state.answers[q.id];
    const idSuffix = `-${i}`;
    if (q.chart) renderChartCanvas(`question-chart-${i}`, state.subjectKey, q.chart);
    if (q.type === "numberline") {
      setupNumberLine(q, savedAnswer, idSuffix);
    } else if (q.type === "grid-shade") {
      setupGridShade(q, savedAnswer, idSuffix);
    } else if (q.type === "click-a-region") {
      setupClickRegion(q, savedAnswer, idSuffix);
    } else if (q.type === "mcq") {
      const container = document.getElementById(`exam-q-${i}`);
      container.querySelectorAll(".option-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.answers[q.id] = Number(btn.dataset.index);
          container.querySelectorAll(".option-btn").forEach((b) => b.classList.remove("selected"));
          btn.classList.add("selected");
        });
      });
    } else {
      const input = document.getElementById(`short-answer${idSuffix}`);
      input.addEventListener("input", () => {
        state.answers[q.id] = input.value;
      });
    }
  });

  document.getElementById("finish-exam-btn").addEventListener("click", async () => {
    const unanswered = session.questions.filter((sq) => state.answers[sq.id] === undefined).length;
    const message = unanswered
      ? `You still have ${unanswered} question${unanswered === 1 ? "" : "s"} unanswered — those will be marked wrong. Finish the exam now?`
      : "Finish the exam now?";
    const confirmed = await showConfirmModal("Finish exam", message, "Yes, finish now");
    if (confirmed) finishSession();
  });
}

// timedOut is only ever true when the exam countdown itself calls this (see
// updateClock()) — every other path (the normal "Finish" button, and the
// exam-mode "Finish exam now" button) means she ended it herself.
async function finishSession({ timedOut = false } = {}) {
  const durationSeconds = state.stopwatch ? state.stopwatch.stop() : 0;
  const session = state.session;

  const details = session.questions.map((q) => {
    const userAnswer = state.answers[q.id];
    const correct = isCorrect(q, userAnswer);
    return {
      questionId: q.id,
      topicId: q.topicId,
      topicTitle: q.topicTitle,
      prompt: q.prompt,
      correct,
      userAnswerDisplay: userAnswerDisplay(q, userAnswer),
      correctAnswerDisplay: correctAnswerDisplay(q),
      explanation: q.explanation,
      source: q.source || null,
      grade: q.grade || null,
      chart: q.chart || null,
      image: q.image || null,
      numberline: q.numberline || null,
      // null (not undefined) when unanswered/not applicable — Firestore
      // rejects undefined field values, and this object gets persisted
      // as part of the session record below.
      userAnswerRaw: (q.type === "numberline" || q.type === "drag-a-radius") && userAnswer !== undefined ? userAnswer : null,
      // Whether she opened the hint box or used read-aloud on this specific
      // question — surfaced as a small icon per question in the assessor
      // view, and rolled up into a per-subject "% of questions using help"
      // stat there too. Plain booleans (never undefined) — Firestore-safe.
      usedHint: !!state.helpUsed[q.id],
      usedAudio: !!state.audioUsed[q.id],
      // A recognised mistake, worked out now while the live question (and its numbers) is to hand.
      mistake: correct ? null : spotMistake(q, userAnswer),
    };
  });
  const score = details.filter((d) => d.correct).length;
  const total = details.length;
  const percentage = Math.round((score / total) * 100);

  const priorResults = await getResults({ profile: state.profile, subject: state.subjectKey });
  // Exam mode's "previous attempts" comparison is scoped to the SAME real
  // paper (paperKey), not just the same mode — otherwise sitting Science
  // Unit 5 would get compared against a completely different paper (Unit 2)
  // just because both happen to be "exam" mode sessions.
  const priorMatching = priorResults.filter((r) =>
    r.mode === session.mode && (session.mode === "exam" ? r.paperKey === session.paperKey : r.topicId === session.topicId)
  );
  const previousBest = priorMatching.length ? Math.max(...priorMatching.map((r) => r.percentage)) : null;
  const previousLast = priorMatching.length ? priorMatching[priorMatching.length - 1].percentage : null;

  const record = {
    profile: state.profile,
    subject: state.subjectKey,
    mode: session.mode,
    topicId: session.topicId,
    // null (not undefined — Firestore-safe, same convention as every other
    // optional field here) outside exam mode, where there's no single real
    // paper to identify a session by.
    paperKey: session.paperKey || null,
    timeAllowedMinutes: session.timeAllowedMinutes || null,
    timedOut,
    sessionTitle: session.title,
    score,
    total,
    percentage,
    durationSeconds,
    timestamp: new Date().toISOString(),
    // Stores the full question text and explanation alongside each answer
    // (not just the questionId) so a session stays fully reviewable later —
    // in the assessor view, or if this question ever changes or is removed
    // from the data files down the line — without needing to re-look it up
    // from live content.
    answers: details.map(({ questionId, topicId, topicTitle, prompt, correct, userAnswerDisplay: u, correctAnswerDisplay: c, explanation, source, grade, chart, image, numberline, userAnswerRaw, usedHint, usedAudio, mistake }) => ({
      questionId,
      topicId,
      topicTitle,
      prompt,
      correct,
      userAnswer: u,
      correctAnswer: c,
      explanation,
      source,
      grade,
      chart,
      image,
      numberline,
      userAnswerRaw,
      usedHint,
      usedAudio,
      mistake,
    })),
  };

  // Work out which topics got harder as a direct result of this session, by
  // comparing each touched topic's level before vs. after — used for a small
  // "levelled up" callout on the results screen.
  const touchedTopicIds = [...new Set(details.map((d) => d.topicId))];
  const flatBefore = flattenAnswers(priorResults);
  const flatAfter = flattenAnswers([...priorResults, record]);
  const leveledUp = touchedTopicIds
    .map((topicId) => ({
      topicId,
      topicTitle: details.find((d) => d.topicId === topicId).topicTitle,
      before: computeTopicLevel(flatBefore, topicId),
      after: computeTopicLevel(flatAfter, topicId),
    }))
    .filter((t) => t.after > t.before);

  // "Hat trick" congratulations: is THIS session about to complete the set
  // of all three subjects for today? Fetched — and captured into a Set —
  // BEFORE saveResult() below, deliberately: getResults() re-reads storage,
  // so fetching it after saving would already include this very session and
  // make "before" and "after" identical every time. Compared against every
  // result for this profile (not just this subject, unlike priorResults
  // above), scoped to today's date only. Keyed off "before this record,
  // today was missing a subject; after it, today has all three" rather than
  // just "today has all three" — that way it fires exactly once, on
  // whichever session completes the set, and never again if a 4th or 5th
  // session gets done today after the hat trick is already achieved.
  const allProfileResultsBefore = await getResults({ profile: state.profile });
  const todayStr = new Date().toDateString();
  const subjectsDoneTodayBefore = new Set(
    allProfileResultsBefore.filter((r) => new Date(r.timestamp).toDateString() === todayStr).map((r) => r.subject)
  );
  const subjectsDoneTodayAfter = new Set([...subjectsDoneTodayBefore, record.subject]);
  const hatTrick =
    mySubjects().length > 1 &&
    mySubjects().every((s) => subjectsDoneTodayAfter.has(s.key)) &&
    !mySubjects().every((s) => subjectsDoneTodayBefore.has(s.key));

  await saveResult(record);

  const weakTopics = computeWeakTopics(flatAfter).filter((w) => w.streak >= WEAK_STREAK_THRESHOLD);

  const report = session.mode === "exam" ? buildReport(record, [...allProfileResultsBefore, record]) : null;
  renderResults(record, details, { report, examHistory: [...allProfileResultsBefore, record], previousBest, previousLast, weakTopic: weakTopics[0] || null, leveledUp, hatTrick });
}

// ---------- RESULTS ----------

// What she sees after an exam: what went well and up to three topics to work on.
function buildExamSummaryHtml(report) {
  const list = (topics) => `<ul>${topics.map((t) => `<li>${escapeHtml(t.title)}</li>`).join("")}</ul>`;
  if (!report.strengths.length && !report.reviseFirst.length) return "";
  return `
    <div class="card">
      ${report.strengths.length ? `<h3 style="margin-top:0;">Going well</h3>${list(report.strengths)}` : ""}
      ${report.reviseFirst.length ? `<h3>Work on next</h3>${list(report.reviseFirst)}<div>Your daily questions will include these.</div>` : ""}
    </div>
  `;
}

// The assessor's full report: one block per sat exam, newest first and the newest one open.
function buildAssessorReportsHtml(results) {
  const chronological = results.slice().reverse();
  const exams = results.filter((r) => r.mode === "exam");
  if (!exams.length) return `<div class="empty-state">No exams sat yet. A report appears here after each one.</div>`;
  return exams
    .map((exam, i) => {
      const report = buildReport(exam, chronological);
      const date = new Date(exam.timestamp).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
      const change = report.change === null ? "first paper in this subject" : `${report.change > 0 ? "+" : ""}${report.change}% on the last one`;
      return `
        <details class="card report"${i === 0 ? " open" : ""}>
          <summary><strong>${escapeHtml(SUBJECTS[exam.subject].name)}, ${escapeHtml(date)}: ${exam.percentage}%</strong></summary>
          <div class="report-meta">${escapeHtml(exam.sessionTitle)}<br/>${exam.score} of ${exam.total} questions right, ${escapeHtml(change)}<br/>
            Time: ${formatTime(exam.durationSeconds || 0)}${exam.timeAllowedMinutes ? ` of ${exam.timeAllowedMinutes} min` : ""}${exam.timedOut ? " (ran out)" : ""}</div>
          <h4>Revise first</h4>
          ${report.reviseFirst.length ? `<ol>${report.reviseFirst.map((t) => `<li>${escapeHtml(t.title)}</li>`).join("")}</ol>` : "<div>Nothing stands out.</div>"}
          <h4>Topics</h4>
          ${report.topics
            .map((t) => `<div class="report-topic"><span>${escapeHtml(t.title)} <span class="report-meta">${t.right}/${t.total}</span></span><span class="status status-${t.status.toLowerCase()}">${t.status}</span></div>`)
            .join("")}
          <h4>Questions lost (${report.lost.length})</h4>
          ${report.lost
            .map(
              (a) => `
            <div class="result-item incorrect">
              <div class="tag">Question ${a.number} · ${escapeHtml(a.topicTitle || "")}${a.usedHint ? " · used the hint" : ""}</div>
              <div style="font-weight:600; margin-top:4px;">${escapeHtml(a.prompt)}</div>
              ${a.image ? `<img class="question-image" src="${escapeHtml(a.image)}" alt="Exam resource material" />` : ""}
              <div class="answers">Answer given: <strong>${escapeHtml(a.userAnswer)}</strong><br/>Correct answer: <strong>${escapeHtml(a.correctAnswer)}</strong></div>
              <div class="report-cause">Likely cause: ${escapeHtml(a.cause)}</div>
              <div class="explanation">${escapeHtml(a.explanation || "")}</div>
            </div>`
            )
            .join("")}
          <div class="report-meta">Causes are best guesses from her final answer; the app can't see the working.</div>
        </details>
      `;
    })
    .join("");
}

const GRADE_DESCRIPTIONS = {
  GG: "Easiest band — basic recall",
  FF: "Easy",
  EE: "Medium",
  DD: "Harder",
  CC: "Hardest band — top of Foundation tier",
};

function renderResults(record, details, { previousBest, previousLast, weakTopic, leveledUp = [], hatTrick = false, report = null, examHistory = [] }) {
  destroyActiveCharts();
  let improvementHtml = "";
  if (previousLast !== null) {
    const delta = record.percentage - previousLast;
    const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "→";
    const color = delta > 0 ? "var(--good)" : delta < 0 ? "var(--bad)" : "var(--muted)";
    improvementHtml = `<div style="color:${color}; font-weight:700; margin-top:6px;">${arrow} ${delta > 0 ? "+" : ""}${delta}% vs last time${previousBest !== null ? ` (best so far: ${previousBest}%)` : ""}</div>`;
  } else {
    improvementHtml = `<div style="color:var(--muted); margin-top:6px;">First time doing this one — nice work getting started!</div>`;
  }

  const levelUpHtml = leveledUp.length
    ? `
      <div class="card" style="border-left: 5px solid var(--good);">
        🎉 ${leveledUp.map((t) => `<strong>${escapeHtml(t.topicTitle)}</strong> levelled up to grade ${GRADES[t.after]}`).join(", ")} — the next questions on ${leveledUp.length === 1 ? "that topic" : "those topics"} will be a little tougher.
      </div>
    `
    : "";

  const recommendationHtml =
    weakTopic && weakTopic.topicId
      ? `
      <div class="card" style="border-left: 5px solid var(--bad);">
        <strong>⚠️ ${escapeHtml(weakTopic.topicTitle)}</strong> has been wrong ${weakTopic.streak} times in a row.
        <div style="margin-top:10px;">
          <button class="btn" id="practice-weak-btn">Practise ${escapeHtml(weakTopic.topicTitle)} now (5 more)</button>
        </div>
      </div>
    `
      : "";

  // An adult sees the full report for this paper; a child sees the short summary.
  let reportHtml = "";
  if (report) reportHtml = isAdult() ? buildAssessorReportsHtml([...examHistory].reverse()) : buildExamSummaryHtml(report);

  const items = details
    .map(
      (d, i) => `
      <div class="result-item ${d.correct ? "correct" : "incorrect"}">
        <div class="tag">${d.correct ? "Correct" : "Incorrect"} · ${escapeHtml(d.topicTitle)} ${
        d.grade ? `<span class="grade-badge grade-${d.grade}" title="${escapeHtml(GRADE_DESCRIPTIONS[d.grade] || "")}">${d.grade}</span>` : ""
      } ${
        d.source ? `<span class="paper-badge" title="${escapeHtml(d.source.label)} — ${escapeHtml(d.source.paper)}">${escapeHtml(d.source.code)} paper</span>` : ""
      }</div>
        <div style="font-weight:600; margin-top:4px;">${escapeHtml(d.prompt)}</div>
        ${!d.correct && d.image ? `<img class="question-image" src="${escapeHtml(d.image)}" alt="Exam resource material" />` : ""}
        ${!d.correct && d.chart ? `<div class="chart-wrap result-chart-wrap"><canvas id="result-chart-${i}"></canvas></div>` : ""}
        ${!d.correct && d.numberline ? renderNumberLineReviewHtml(d.numberline, d.userAnswerRaw, d.correct) : ""}
        <div class="answers">Your answer: <strong>${escapeHtml(d.userAnswerDisplay)}</strong>${
          d.correct ? "" : `<br/>Correct answer: <strong>${escapeHtml(d.correctAnswerDisplay)}</strong>`
        }</div>
        ${!d.correct ? `<div class="explanation">${escapeHtml(d.explanation)}</div>` : ""}
        ${
          audioHelpOn()
            ? `<div class="speak-row">${speakBtnHtml(
                `${d.prompt}. Your answer: ${d.userAnswerDisplay}. ${d.correct ? "That is correct." : `The correct answer is ${d.correctAnswerDisplay}. ${d.explanation || ""}`}`,
                "🔊 Read the answer"
              )}</div>`
            : ""
        }
      </div>
    `
    )
    .join("");

  const isExamResult = record.mode === "exam";
  const timeSummary = isExamResult
    ? `⏱ ${record.timedOut ? "Time ran out at" : "Finished in"} ${formatTime(record.durationSeconds)}${record.timeAllowedMinutes ? ` (${record.timeAllowedMinutes} min allowed)` : ""}`
    : `⏱ Completed in ${formatTime(record.durationSeconds)}`;

  main.innerHTML = `
    <div class="card score-hero">
      <div class="big">${record.percentage}%</div>
      <div class="sub">${record.score} out of ${record.total} correct — ${escapeHtml(record.sessionTitle)}</div>
      <div style="color:var(--muted); margin-top:4px;">${timeSummary}</div>
      ${improvementHtml}
    </div>
    ${reportHtml}
    ${levelUpHtml}
    ${recommendationHtml}
    <div class="card">
      <h3 style="margin-top:0;">Review your answers</h3>
      ${items}
    </div>
    <div class="nav-row">
      ${isExamResult ? "" : `<button class="btn secondary" id="retry-btn">Do 5 more like this</button>`}
      <button class="btn" id="subject-btn">Back to ${escapeHtml(SUBJECTS[state.subjectKey].name)}</button>
    </div>
  `;

  details.forEach((d, i) => {
    if (!d.correct && d.chart) renderChartCanvas(`result-chart-${i}`, record.subject, d.chart);
  });

  const retryBtn = document.getElementById("retry-btn");
  if (retryBtn) retryBtn.addEventListener("click", () => startSession(state.subjectKey, { mode: record.mode, topicId: record.topicId }));
  document.getElementById("subject-btn").addEventListener("click", () => renderSubject(state.subjectKey));
  const weakBtn = document.getElementById("practice-weak-btn");
  if (weakBtn) {
    weakBtn.addEventListener("click", () => startSession(state.subjectKey, { mode: "topic", topicId: weakTopic.topicId }));
  }

  if (hatTrick) showHatTrickModal();
}

// Popup shown the moment a session completes the set of all three subjects
// (English, Maths, Science) practised on the same calendar day — see the
// hatTrick computation in finishSession(). A genuine popup (not just a
// banner on the results card) so it reads as an instant reward rather than
// something easy to miss scrolling past.
function showHatTrickModal() {
  const existing = document.getElementById("hattrick-overlay");
  if (existing) existing.remove();
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "hattrick-overlay";
  overlay.innerHTML = `
    <div class="modal-card hattrick-card">
      <div class="hattrick-emoji">🏆</div>
      <h3 style="margin-top:0; text-align:center;">All three subjects done today!</h3>
      <div style="color:var(--muted); text-align:center;">English, Maths and Science all practised today — that's a full house. Brilliant work.</div>
      <button class="btn" id="hattrick-close" style="margin-top:16px; width:100%;">Nice!</button>
    </div>
  `;
  document.body.appendChild(overlay);
  document.getElementById("hattrick-close").addEventListener("click", () => overlay.remove());
}

// ---------- ASSESSOR / PARENT VIEW ----------
//
// A read-only screen for seeing every profile's full session history,
// question by question — not just the aggregate stats the dashboard shows.
// It's gated behind a single shared PIN set in firebase-config.js (see
// ASSESSOR_PIN there) — the SAME PIN on every device, not one each device
// invents for itself on first use (that would let anyone who opens the
// link set their own PIN and walk straight in). This is still NOT real
// security: it's a plain-text password sitting in a public file, readable
// by anyone who views the page source. It stops a casual visitor clicking
// their way in; it does not stop someone who goes looking for it. In
// cloud-sync mode all profiles already share one Firestore collection with
// no per-profile access rules, so this view doesn't reveal anything that
// wasn't already reachable in principle — it just makes it usable.

// In-page modal for the assessor PIN, replacing window.prompt() — same
// reasoning as the profile-name modal fix: prompt() can be silently
// suppressed by the browser (notably Safari on iOS) with no way for the
// page to detect it, which would make this view permanently inaccessible
// with no visible error. A same-page modal has no such failure mode.
function showAssessorPinModal(title = "Assessor PIN") {
  return new Promise((resolve) => {
    const existing = document.getElementById("assessor-pin-overlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.id = "assessor-pin-overlay";
    overlay.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <strong>${escapeHtml(title)}</strong>
          <button class="modal-close" id="assessor-pin-close" aria-label="Close">✕</button>
        </div>
        <input type="password" inputmode="numeric" class="text-answer" id="assessor-pin-input" autocomplete="off" placeholder="Enter PIN" />
        <button class="btn block" id="assessor-pin-submit">Continue</button>
      </div>
    `;
    document.body.appendChild(overlay);

    const input = document.getElementById("assessor-pin-input");
    input.focus();

    function close(value) {
      overlay.remove();
      resolve(value);
    }

    document.getElementById("assessor-pin-close").addEventListener("click", () => close(null));
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close(null);
    });
    document.getElementById("assessor-pin-submit").addEventListener("click", () => close(input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") close(input.value);
    });
  });
}

async function openAssessorView() {
  if (!ASSESSOR_PIN || ASSESSOR_PIN === "CHANGE_ME") {
    window.alert(
      "The assessor view needs a PIN set before it can be used.\n\nOpen firebase-config.js, change ASSESSOR_PIN from \"CHANGE_ME\" to whatever you like, then upload it."
    );
    return;
  }
  const entered = await showAssessorPinModal();
  if (entered === null) return;
  if (entered !== ASSESSOR_PIN) {
    window.alert("Incorrect PIN.");
    return;
  }
  renderAssessorProfiles();
}

async function renderAssessorProfiles() {
  destroyActiveCharts();
  main.innerHTML = `<div class="empty-state">Loading profiles…</div>`;
  const list = await listProfiles();
  const profiles = list.map((p) => p.name);

  const rows = await Promise.all(
    profiles.map(async (name) => {
      const results = await getResults({ profile: name });
      const avg = results.length ? Math.round(results.reduce((s, r) => s + r.percentage, 0) / results.length) : null;
      return `
        <div class="test-row" data-profile="${escapeHtml(name)}">
          <div>
            <div><strong>${escapeHtml(name)}</strong></div>
            <div class="meta">${ROLE_LABEL[list.find((x) => x.name === name).role]}${(list.find((x) => x.name === name).subjects || []).map((k) => ` · ${SUBJECTS[k].name}`).join("")} · ${results.length} session${results.length === 1 ? "" : "s"}${avg !== null ? ` · avg ${avg}%` : ""}</div>
          </div>
        </div>
      `;
    })
  );

  main.innerHTML = `
    <span class="back-link" id="back-home">&larr; Back</span>
    <div class="card">
      <h2 style="margin-top:0;">Assessor view</h2>
      <div style="color:var(--muted); font-size:0.88rem; margin-top:-8px;">Pick a profile to see its full session-by-session history.</div>
      <div class="test-list" style="margin-top:14px;">${rows.join("") || "<div>No profiles yet. Add one below.</div>"}</div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Add a profile</h3>
      <input type="text" class="text-answer" id="new-name" autocomplete="off" placeholder="Name" />
      <select class="text-answer" id="new-role" style="margin-top:8px;">
        <option value="child">Child (exams and lessons are compulsory)</option>
        <option value="adult">Adult learner (no locks, sees own report)</option>
      </select>
      <fieldset id="new-subjects" style="margin-top:8px;" hidden>
        <legend>Qualifications (adult)</legend>
        ${Object.values(SUBJECTS)
          .map((s) => `<label class="profile-modal-checkbox"><input type="checkbox" value="${s.key}" checked /> ${escapeHtml(s.fullName)}</label>`)
          .join("")}
      </fieldset>
      <input type="password" inputmode="numeric" class="text-answer" id="new-pin" autocomplete="off" placeholder="PIN for an adult (4 digits or more)" style="margin-top:8px;" />
      <button class="btn block" id="new-save" type="button" style="margin-top:10px;">Save profile</button>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:8px;">Using an existing name changes its type or PIN and keeps its history.</div>
      <div id="new-status" role="status" style="margin-top:6px;"></div>
    </div>
    <button class="btn secondary block" id="assessor-lib-btn" type="button">📘 Browse the lesson library</button>
  `;
  document.getElementById("back-home").addEventListener("click", renderHome);
  document.getElementById("assessor-lib-btn").addEventListener("click", () => renderLessonLibrary(renderAssessorProfiles));
  document.getElementById("new-role").addEventListener("change", (e) => {
    document.getElementById("new-subjects").hidden = e.target.value !== "adult";
  });
  document.getElementById("new-save").addEventListener("click", async () => {
    const status = document.getElementById("new-status");
    const typed = document.getElementById("new-name").value.trim();
    const role = document.getElementById("new-role").value;
    const pin = document.getElementById("new-pin").value.trim();
    // Reuse the existing spelling so "sam" and "Sam" stay one profile.
    const name = profiles.find((n) => n.toLowerCase() === typed.toLowerCase()) || typed;
    if (!name) return (status.textContent = "Enter a name.");
    if (role === "adult" && pin.length < 4) return (status.textContent = "An adult needs a PIN of at least 4 digits.");
    const subjects = role === "adult" ? [...main.querySelectorAll("#new-subjects input:checked")].map((c) => c.value) : null;
    if (subjects && !subjects.length) return (status.textContent = "Pick at least one qualification.");
    status.textContent = "Saving…";
    try {
      await saveProfile({ name, role, subjects, pinHash: role === "adult" ? await hashPin(name, pin) : null });
      if (name === state.profile) Object.assign(state, { role, subjects });
      renderAssessorProfiles();
    } catch (err) {
      console.error("Could not save profile", err);
      status.textContent = "Couldn't save. Check the connection and try again.";
    }
  });
  main.querySelectorAll("[data-profile]").forEach((row) => {
    row.addEventListener("click", () => renderAssessorProfile(row.dataset.profile));
  });
}

// ---------- assessor calendar (which days had revision, per subject) ----------

// A subject's average — whether one day's worth (the calendar's own red
// marker, per session-day) or its all-time figure (the overall-averages
// dials, below) — is flagged whenever it sits below this.
const CALENDAR_LOW_THRESHOLD = 40;

// Groups a profile's full result history by calendar day, then by subject
// within that day, into { count, totalPct } — everything the calendar and
// its per-day detail modal need. Built once per renderAssessorProfile() call
// from the results already fetched for that screen (no extra storage call),
// then reused across every month the parent navigates to without recomputing.
function computeAssessorCalendarByDay(results) {
  const byDay = {};
  results.forEach((r) => {
    const day = new Date(r.timestamp).toDateString();
    if (!byDay[day]) byDay[day] = {};
    if (!byDay[day][r.subject]) byDay[day][r.subject] = { count: 0, totalPct: 0 };
    byDay[day][r.subject].count += 1;
    byDay[day][r.subject].totalPct += r.percentage;
  });
  return byDay;
}

// Each subject's ALL-TIME average and session count, independent of any
// single day — feeds the "Overall averages" dials, which are the app's
// answer to "is this subject trending badly overall" (as opposed to the
// calendar's per-day marker, which answers "was this specific day bad").
// Kept as a genuinely separate figure/widget rather than folded into the
// calendar, after the calendar's per-day marker and this all-time trend
// figure turned out to be two different things a parent wants to see, not
// one thing rendered two ways.
function computeAssessorSubjectOverallAverages(results) {
  const bySubject = {};
  results.forEach((r) => {
    if (!bySubject[r.subject]) bySubject[r.subject] = { count: 0, totalPct: 0 };
    bySubject[r.subject].count += 1;
    bySubject[r.subject].totalPct += r.percentage;
  });
  const averages = {};
  Object.entries(bySubject).forEach(([subjectKey, s]) => {
    averages[subjectKey] = { avg: Math.round(s.totalPct / s.count), count: s.count };
  });
  return averages;
}

// A small semicircular "dial" per subject showing its all-time average —
// the arc fills left-to-right in proportion to the percentage, using the
// standard stroke-dasharray/dashoffset trick on a fixed semicircle path so
// no per-subject path math is needed, just the offset. Coloured to match
// that subject everywhere else in the app (SUBJECT_COLOR), or red when the
// all-time average is below CALENDAR_LOW_THRESHOLD.
function buildAssessorSubjectDialsHtml(subjectOverallAvg, showLowFlag = true) {
  const radius = 50;
  const circumference = Math.PI * radius; // semicircle arc length
  const dials = Object.values(SUBJECTS)
    .filter((subject) => subjectOverallAvg[subject.key])
    .map((subject) => {
      const { avg, count } = subjectOverallAvg[subject.key];
      // showLowFlag=false (the student's own home screen) never takes the red
      // branch — every dial keeps its normal subject colour regardless of average.
      const low = showLowFlag && avg < CALENDAR_LOW_THRESHOLD;
      const offset = circumference * (1 - avg / 100);
      const color = low ? "var(--bad)" : SUBJECT_COLOR[subject.key];
      return `
        <div class="assessor-dial">
          <svg viewBox="0 0 120 65" class="assessor-dial-svg">
            <path d="M 10 60 A 50 50 0 0 1 110 60" class="assessor-dial-track" />
            <path d="M 10 60 A 50 50 0 0 1 110 60" class="assessor-dial-fill" style="stroke:${color}; stroke-dasharray:${circumference.toFixed(2)}; stroke-dashoffset:${offset.toFixed(2)};" />
          </svg>
          <div class="dial-pct" style="color:${color};">${avg}%</div>
          <div class="dial-subject" style="color:${SUBJECT_COLOR[subject.key]};">${escapeHtml(subject.name)}</div>
          <div class="dial-meta">${count} session${count === 1 ? "" : "s"} overall</div>
        </div>
      `;
    })
    .join("");
  return dials || `<div class="empty-state">No sessions yet.</div>`;
}

// Renders one month's grid for the assessor calendar (nav header + weekday
// row + day cells). A day with any sessions gets one small dot per subject
// practised that day, coloured to match that subject everywhere else in the
// app (SUBJECT_COLOR); a dot gets a red ring when THAT DAY's own average for
// that subject is below CALENDAR_LOW_THRESHOLD — a per-day fact, deliberately
// separate from the all-time trend the dials above show. Days with no
// sessions are blank, not a "missed" marker — unlike the student's own
// home-screen calendar, this view has no "should have practised" expectation
// baked in.
function buildAssessorCalendarInnerHtml(byDay, year, month) {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = (new Date(year, month, 1).getDay() + 6) % 7; // Monday = 0
  const now = new Date();
  const todayStr = now.toDateString();
  const monthLabel = new Date(year, month, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();

  let cells = "";
  for (let i = 0; i < startWeekday; i++) cells += `<div class="assessor-cal-cell empty"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const dateStr = date.toDateString();
    const isToday = dateStr === todayStr;
    const isFuture = date.getTime() > new Date(todayStr).getTime();
    const daySubjects = !isFuture ? byDay[dateStr] : null;
    const hasData = !!daySubjects;

    const dotsHtml = hasData
      ? Object.values(SUBJECTS)
          .filter((subject) => daySubjects[subject.key])
          .map((subject) => {
            const s = daySubjects[subject.key];
            const dayAvg = Math.round(s.totalPct / s.count);
            const low = dayAvg < CALENDAR_LOW_THRESHOLD;
            return `<span class="assessor-cal-dot ${low ? "low" : ""}" style="background:${SUBJECT_COLOR[subject.key]};"></span>`;
          })
          .join("")
      : "";

    const cls = ["assessor-cal-cell"];
    if (isToday) cls.push("today");
    if (isFuture) cls.push("future");
    if (hasData) cls.push("has-data");

    cells += `
      <button type="button" class="${cls.join(" ")}" ${hasData ? `data-cal-day="${dateStr}"` : "disabled"}>
        <span class="cal-day">${d}</span>
        <span class="assessor-cal-dots">${dotsHtml}</span>
      </button>
    `;
  }

  return `
    <div class="assessor-cal-nav">
      <button type="button" class="btn secondary small" id="assessor-cal-prev" aria-label="Previous month">&larr;</button>
      <strong>${escapeHtml(monthLabel)}</strong>
      <button type="button" class="btn secondary small" id="assessor-cal-next" aria-label="Next month" ${isCurrentMonth ? "disabled" : ""}>&rarr;</button>
    </div>
    <div class="cal-weekdays">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<div>${d}</div>`).join("")}</div>
    <div class="cal-grid">${cells}</div>
    <div class="assessor-cal-legend">
      ${Object.values(SUBJECTS)
        .map((subject) => `<span><span class="assessor-cal-dot" style="background:${SUBJECT_COLOR[subject.key]};"></span>${escapeHtml(subject.name)}</span>`)
        .join("")}
      <span><span class="assessor-cal-dot low" style="background:var(--muted);"></span>Below ${CALENDAR_LOW_THRESHOLD}% that day</span>
    </div>
  `;
}

// In-page modal (same pattern as every other modal in this file — see the
// comment above showProfileNameModal() for why native dialogs are avoided)
// showing exactly what a tapped calendar day covers: every subject practised
// that day, how many times, and the average score, with the
// below-CALENDAR_LOW_THRESHOLD ones called out in red — this is THAT DAY's
// own average, matching what the dot's ring means. For a subject's all-time
// trend instead, see the "Overall averages" dials above the calendar.
function showAssessorCalendarDayModal(dateStr, daySubjects) {
  const existing = document.getElementById("assessor-cal-day-overlay");
  if (existing) existing.remove();

  const dateLabel = new Date(dateStr).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const rows = Object.values(SUBJECTS)
    .filter((subject) => daySubjects[subject.key])
    .map((subject) => {
      const s = daySubjects[subject.key];
      const avg = Math.round(s.totalPct / s.count);
      const low = avg < CALENDAR_LOW_THRESHOLD;
      return `
        <div class="assessor-cal-day-row">
          <div style="font-weight:700; color:${SUBJECT_COLOR[subject.key]};">${escapeHtml(subject.name)}</div>
          <div style="font-size:0.9rem;">Completed ${s.count} time${s.count === 1 ? "" : "s"} — average <strong class="${low ? "assessor-cal-low-text" : ""}">${avg}%</strong>${low ? ` ⚠️ below ${CALENDAR_LOW_THRESHOLD}%` : ""}</div>
        </div>
      `;
    })
    .join("");

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.id = "assessor-cal-day-overlay";
  overlay.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <strong>${escapeHtml(dateLabel)}</strong>
        <button class="modal-close" id="assessor-cal-day-close" aria-label="Close">✕</button>
      </div>
      ${rows}
    </div>
  `;
  document.body.appendChild(overlay);

  function close() {
    overlay.remove();
  }
  document.getElementById("assessor-cal-day-close").addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
}

// The "Lessons taught" card: which daily lessons she has been given and how her 2 check
// questions went. Lessons are separate from sessions and never count in any average.
function buildAssessorLessonsHtml(lessonRecords) {
  const rows = lessonRecords
    .slice(0, 12)
    .map((r) => {
      const subj = SUBJECTS[r.subject];
      const when = new Date(r.timestamp).toLocaleDateString(undefined, { day: "numeric", month: "short" });
      return `
        <div style="margin-bottom:8px;${r.lessonId ? " cursor:pointer;" : ""}" ${r.lessonId ? `data-open-lesson="${escapeHtml(r.lessonId)}"` : ""}>
          <div style="font-weight:700;">${escapeHtml(r.lessonTitle || r.sessionTitle || "Lesson")}${r.lessonId ? " ›" : ""}</div>
          <div style="font-size:0.85rem; color:var(--muted);"><span style="color:${subj ? SUBJECT_COLOR[subj.key] : "inherit"}; font-weight:700;">${escapeHtml(subj ? subj.name : r.subject)}</span> · ${escapeHtml(when)} · checks ${r.score}/${r.total}${r.weakStreak ? ` · topic had been wrong ${r.weakStreak} in a row` : ""}</div>
        </div>`;
    })
    .join("");
  return `
    <div class="card">
      <h3 style="margin-top:0;">Lessons taught</h3>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:-6px; margin-bottom:10px;">When a Maths or Science topic has been wrong 3 times in a row, a lesson is owed for each day (not Saturdays) before she can revise. Missed days stack, up to 3 are shown a day, and she needs 1 of 2 checks right. These are kept separate from her sessions and don't change any average.</div>
      ${rows || `<div class="empty-state">No lessons taught yet.</div>`}
      <button class="btn secondary small" id="assessor-lib-btn2" type="button" style="margin-top:6px;">📘 Browse all lessons</button>
    </div>
  `;
}

// ---------- assessor: lesson library ----------

// Every lesson the app can teach, grouped by subject and topic, so the assessor can read them
// (and sit down and go through one with her). Read-only: nothing here is ever recorded.
function renderLessonLibrary(backFn, taughtIds = new Set()) {
  destroyActiveCharts();
  stopSpeaking();
  const groupsHtml = ["maths", "science"]
    .filter((k) => SUBJECTS[k])
    .map((k) => {
      const topics = SUBJECTS[k].topics
        .map((t) => {
          const own = LESSONS.filter((l) => l.subject === k && l.topicId === t.id);
          if (!own.length) return "";
          const rows = own
            .map((l) => {
              const also = (l.alsoTopics || []).map((id) => (SUBJECTS[k].topics.find((x) => x.id === id) || {}).title).filter(Boolean);
              return `
              <div class="test-row" data-lesson-id="${escapeHtml(l.id)}" data-search="${escapeHtml((l.title + " " + t.title).toLowerCase())}">
                <div>
                  <div><strong>${escapeHtml(l.title)}</strong>${taughtIds.has(l.id) ? ` <span class="lesson-taught-tag">✓ taught</span>` : ""}</div>
                  <div class="meta">${l.checks.length} check questions${also.length ? ` · also used for ${escapeHtml(also.join(", "))}` : ""}</div>
                </div>
              </div>`;
            })
            .join("");
          return `<div class="library-topic" data-topic-block><h4>${escapeHtml(t.title)}</h4><div class="test-list">${rows}</div></div>`;
        })
        .join("");
      return `<h3 class="library-subject" style="color:${SUBJECT_COLOR[k]};">${escapeHtml(SUBJECTS[k].name)}</h3>${topics}`;
    })
    .join("");
  main.innerHTML = `
    <span class="back-link" id="lib-back">&larr; Back</span>
    <div class="card">
      <h2 style="margin-top:0;">Lesson library</h2>
      <div style="color:var(--muted); font-size:0.88rem; margin-top:-8px;">All ${LESSONS.length} lessons she can be taught. Tap one to read it — with the answers to its check questions. Nothing you open here is recorded.</div>
      <input type="text" id="lib-filter" class="text-answer" style="margin-top:12px;" placeholder="Search lessons (e.g. ratio, cells, circuits)" autocomplete="off" />
      <div id="lib-list">${groupsHtml}</div>
      <div class="empty-state" id="lib-empty" hidden>No lessons match that.</div>
    </div>
  `;
  document.getElementById("lib-back").addEventListener("click", backFn);
  main.querySelectorAll("[data-lesson-id]").forEach((row) => {
    row.addEventListener("click", () => renderLessonPreview(row.dataset.lessonId, () => renderLessonLibrary(backFn, taughtIds)));
  });
  document.getElementById("lib-filter").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    let any = false;
    main.querySelectorAll("[data-lesson-id]").forEach((row) => {
      const show = !q || row.dataset.search.includes(q);
      row.hidden = !show;
      if (show) any = true;
    });
    main.querySelectorAll("[data-topic-block]").forEach((blk) => {
      blk.hidden = !blk.querySelector("[data-lesson-id]:not([hidden])");
    });
    document.getElementById("lib-empty").hidden = any;
  });
}

function renderLessonPreview(lessonId, backFn) {
  destroyActiveCharts();
  stopSpeaking();
  const lesson = LESSONS.find((l) => l.id === lessonId);
  if (!lesson) {
    backFn();
    return;
  }
  const subj = SUBJECTS[lesson.subject];
  const topic = subj.topics.find((t) => t.id === lesson.topicId);
  const checksHtml = lesson.checks
    .map((c, i) => {
      const answerHtml =
        c.type === "mcq"
          ? `<ul class="key-options">${c.options.map((o, k) => `<li class="${k === c.correctIndex ? "key-correct" : ""}">${escapeHtml(o)}${k === c.correctIndex ? " ✅" : ""}</li>`).join("")}</ul>`
          : `<div class="key-short">Accepted answer: <strong>${escapeHtml(correctAnswerDisplay(c))}</strong></div>`;
      return `
      <div class="lesson-key-item">
        <div class="question-number">Check question ${i + 1} of ${lesson.checks.length}</div>
        <p class="question-prompt">${escapeHtml(c.prompt)}</p>
        ${answerHtml}
        <div class="explanation">${escapeHtml(c.explanation)}</div>
      </div>`;
    })
    .join("");
  main.innerHTML = `
    <span class="back-link" id="lp-back">&larr; Back to lessons</span>
    <div class="card lesson-card">
      <div class="lesson-tag">📘 Lesson preview <span class="lesson-preview-note">assessor view — nothing is recorded</span></div>
      <h2 class="lesson-title">${escapeHtml(lesson.title)}</h2>
      <div class="lesson-why">${escapeHtml(subj.name)} · ${escapeHtml(topic ? topic.title : lesson.topicId)}. ${escapeHtml(lesson.why || "")}</div>
      ${lessonBodyHtml(lesson)}
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Check questions and answers</h3>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:-6px; margin-bottom:10px;">She is asked 2 of these, picked at random, after reading the lesson.</div>
      ${checksHtml}
    </div>
  `;
  window.scrollTo(0, 0);
  document.getElementById("lp-back").addEventListener("click", backFn);
}

async function renderAssessorProfile(profileName) {
  destroyActiveCharts();
  const initializedSessions = new Set();
  main.innerHTML = `<div class="empty-state">Loading…</div>`;
  const results = (await getResults({ profile: profileName })).slice().reverse(); // newest first
  const lessonRecords = (await getLessonRecords({ profile: profileName })).slice().reverse(); // newest first

  // Built once from the results already fetched above — every month the
  // parent navigates to in the calendar re-renders from this same object,
  // no repeat storage calls.
  const calendarByDay = computeAssessorCalendarByDay(results);
  const calendarSubjectOverallAvg = computeAssessorSubjectOverallAverages(results);
  const dialsSectionHtml = `
    <div class="card">
      <h3 style="margin-top:0;">Overall averages</h3>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:-6px; margin-bottom:14px;">Each subject's all-time average, across every session ever recorded.</div>
      <div class="assessor-dials">${buildAssessorSubjectDialsHtml(calendarSubjectOverallAvg)}</div>
    </div>
  `;
  const calendarSectionHtml = `
    <div class="card">
      <h3 style="margin-top:0;">Revision calendar</h3>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:-6px; margin-bottom:10px;">Tap a day to see which subjects were practised, how many times, and that day's average score. A red-ringed dot means that subject averaged below ${CALENDAR_LOW_THRESHOLD}% on that specific day — for the all-time trend instead, see the dials above.</div>
      <div id="assessor-cal-wrap"></div>
    </div>
  `;

  // Same weak-topic detection already used to steer in-session difficulty
  // (computeWeakTopics/WEAK_STREAK_THRESHOLD, above) — surfaced here as a
  // quick "where does she need help" summary, grouped by subject, rather
  // than making a parent scroll through every session looking for a pattern.
  const chronological = results.slice().reverse(); // oldest first, for streak calculation
  const weakBySubject = Object.values(SUBJECTS)
    .map((subject) => {
      const subjectResults = chronological.filter((r) => r.subject === subject.key);
      const flat = flattenAnswers(subjectResults);
      const weak = computeWeakTopics(flat).filter((w) => w.streak >= WEAK_STREAK_THRESHOLD);
      return { subject, weak };
    })
    .filter((s) => s.weak.length);

  const weakSummaryHtml = weakBySubject.length
    ? `
      <div class="card">
        <h3 style="margin-top:0;">Currently struggling with</h3>
        ${weakBySubject
          .map(
            (s) => `
          <div style="margin-bottom:10px;">
            <div style="font-weight:700; color:${SUBJECT_COLOR[s.subject.key]};">${escapeHtml(s.subject.name)}</div>
            ${s.weak
              .map((w) => `<div style="font-size:0.9rem; margin-left:4px;">${escapeHtml(w.topicTitle)} — ${w.streak} wrong in a row (most recent)</div>`)
              .join("")}
          </div>
        `
          )
          .join("")}
      </div>
    `
    : "";

  // How much she's leaning on the hint button / read-aloud, per subject —
  // computed straight off each session's own recorded answers (usedHint/
  // usedAudio, set in finishSession()) rather than via flattenAnswers(),
  // since that helper's field set is defined in subjects.js and isn't
  // guaranteed to pass these two booleans through. Older sessions recorded
  // before this feature existed simply have no usedHint/usedAudio on their
  // answers, which reads as "not used" here — an honest default, not a
  // guess, since help wasn't tracked at all before now.
  const helpAudioBySubject = Object.values(SUBJECTS)
    .map((subject) => {
      const subjectResults = chronological.filter((r) => r.subject === subject.key);
      const allAnswers = subjectResults.flatMap((r) => r.answers || []);
      const total = allAnswers.length;
      const usedHintCount = allAnswers.filter((a) => a.usedHint).length;
      const usedAudioCount = allAnswers.filter((a) => a.usedAudio).length;
      const usedEitherCount = allAnswers.filter((a) => a.usedHint || a.usedAudio).length;
      return { subject, total, usedHintCount, usedAudioCount, usedEitherCount };
    })
    .filter((s) => s.total > 0);

  const helpSummaryHtml = helpAudioBySubject.length
    ? `
      <div class="card">
        <h3 style="margin-top:0;">Help &amp; audio use</h3>
        <div style="color:var(--muted); font-size:0.85rem; margin-top:-6px; margin-bottom:10px;">Share of questions where she opened the hint (🤔) or used read-aloud (🔊) at least once.</div>
        ${helpAudioBySubject
          .map((s) => {
            const pct = Math.round((s.usedEitherCount / s.total) * 100);
            return `
          <div style="margin-bottom:8px;">
            <div style="font-weight:700; color:${SUBJECT_COLOR[s.subject.key]};">${escapeHtml(s.subject.name)}</div>
            <div style="font-size:0.9rem; margin-left:4px;">${pct}% of ${s.total} questions — 🤔 ${s.usedHintCount} &middot; 🔊 ${s.usedAudioCount}</div>
          </div>
        `;
          })
          .join("")}
      </div>
    `
    : "";

  // Lets a parent start any real exam paper immediately, for this profile,
  // from inside the assessor view — the point being to test the exam flow
  // (or run a specific paper on demand) without waiting for the next
  // rotation Saturday. Every real paper across all 3 subjects is listed via
  // getAvailablePapers(), independent of pickExamPaper()'s rotation logic —
  // this is a deliberate manual override, not the automatic weekly pick.
  const examPapersHtml = `
    <div class="card">
      <h3 style="margin-top:0;">Exam papers</h3>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:-6px; margin-bottom:10px;">Start any real past paper for ${escapeHtml(
        profileName
      )} right now — useful for testing, or to run one outside the usual Saturday rotation. Switches the active profile to ${escapeHtml(profileName)} and jumps straight into it.</div>
      ${Object.values(SUBJECTS)
        .map((subject) => {
          const papers = getAvailablePapers(subject.key);
          if (!papers.length) return "";
          return `
            <div style="margin-bottom:12px;">
              <div style="font-weight:700; color:${SUBJECT_COLOR[subject.key]};">${escapeHtml(subject.name)}</div>
              ${papers
                .map((p) => {
                  const mins = timeAllowedMinutes(p.key);
                  const unconfirmed = UNCONFIRMED_TIME_ALLOWED_PAPER_KEYS.includes(p.key);
                  return `
                <div class="test-row" data-start-paper="${escapeHtml(p.key)}" data-subject="${subject.key}">
                  <div>
                    <div><strong>${escapeHtml(p.paper)}</strong></div>
                    <div class="meta">${p.count} question${p.count === 1 ? "" : "s"} · ${mins} min${unconfirmed ? " (time unconfirmed)" : ""}</div>
                  </div>
                  <button class="btn secondary small" type="button">Start</button>
                </div>
              `;
                })
                .join("")}
            </div>
          `;
        })
        .join("")}
    </div>
  `;

  const sessionRows = results
    .map((r, i) => {
      const date = new Date(r.timestamp).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const subjectName = SUBJECTS[r.subject] ? SUBJECTS[r.subject].name : r.subject;
      return `
        <div class="card assessor-session">
          <div class="assessor-session-head" data-toggle="${i}">
            <div>
              <strong>${escapeHtml(subjectName)}</strong> — ${escapeHtml(r.sessionTitle)}
              <div class="meta">${escapeHtml(date)} · ${formatTime(r.durationSeconds || 0)}</div>
            </div>
            <div class="pct" style="font-weight:800;">${r.percentage}%</div>
          </div>
          <div class="assessor-session-body" id="assessor-body-${i}" hidden>
            ${(r.answers || [])
              .map(
                (a, j) => `
              <div class="result-item ${a.correct ? "correct" : "incorrect"}">
                <div class="tag">${a.correct ? "Correct" : "Incorrect"} · ${escapeHtml(a.topicTitle || "")} ${
                  a.grade ? `<span class="grade-badge grade-${a.grade}">${a.grade}</span>` : ""
                } ${a.source ? `<span class="paper-badge">${escapeHtml(a.source.code)} paper</span>` : ""}${
                  a.usedHint ? `<span class="help-badge" title="Used the hint">🤔</span>` : ""
                }${a.usedAudio ? `<span class="help-badge" title="Used read-aloud">🔊</span>` : ""}</div>
                <div style="font-weight:600; margin-top:4px;">${escapeHtml(a.prompt || "(question text not recorded for this older session)")}</div>
                ${a.image ? `<img class="question-image" src="${escapeHtml(a.image)}" alt="Exam resource material" />` : ""}
                ${a.chart ? `<div class="chart-wrap result-chart-wrap"><canvas id="assessor-chart-${i}-${j}"></canvas></div>` : ""}
                ${a.numberline ? renderNumberLineReviewHtml(a.numberline, a.userAnswerRaw, a.correct) : ""}
                <div class="answers">Answer given: <strong>${escapeHtml(a.userAnswer)}</strong>${
                  a.correct ? "" : `<br/>Correct answer: <strong>${escapeHtml(a.correctAnswer)}</strong>`
                }</div>
                ${a.explanation ? `<div class="explanation">${escapeHtml(a.explanation)}</div>` : ""}
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `;
    })
    .join("");

  const role = (await listProfiles()).find((p) => p.name === profileName).role;
  const current = (await syncProfileSettings(profileName)) || getProfileSettings(profileName);
  const settingsHtml = `
    <div class="card">
      <h3 style="margin-top:0;">Settings for ${escapeHtml(profileName)}</h3>
      <div style="color:var(--muted); font-size:0.85rem; margin-bottom:10px;">Saving replaces the settings on their device the next time they open the home screen.</div>
      <label class="profile-modal-checkbox"><input type="checkbox" id="set-dyslexia" ${current.dyslexia ? "checked" : ""} /> Dyslexia-friendly font and spacing</label>
      <label class="profile-modal-checkbox"><input type="checkbox" id="set-audio" ${current.audioHelp ? "checked" : ""} /> "Read aloud" button on questions</label>
      <label style="display:block; margin-top:10px;">Background
        <select id="set-background" class="text-answer">
          ${BACKGROUND_THEMES.map((t) => `<option value="${t.key}" ${t.key === current.background ? "selected" : ""}>${escapeHtml(t.label)}</option>`).join("")}
        </select>
      </label>
      <button class="btn block" id="set-save" type="button" style="margin-top:12px;">Save settings</button>
      <div id="set-status" role="status" style="margin-top:8px;"></div>
    </div>
    <div class="card">
      <button class="btn secondary block" id="remove-profile" type="button">Remove this profile</button>
      <div style="color:var(--muted); font-size:0.85rem; margin-top:6px;">Hides it from the app. Its history is kept and comes back if you add the same name again.</div>
    </div>
  `;
  const owedExams = pendingExams(results);
  const owedLessons = lessonCount(profileName, results, lessonRecords).owed;
  const examList = owedExams
    .map((e) => `${SUBJECTS[e.subjectKey].name} (${e.slotStart.toLocaleDateString("en-GB", { day: "numeric", month: "short" })})`)
    .join(", ");
  const owedHtml = role === "adult" ? `<div class="card">Adult learner: nothing is locked or compulsory.</div>` : `
    <div class="card">
      <h3 style="margin-top:0;">Owed right now</h3>
      <div><strong>Exams: ${owedExams.length}</strong>${examList ? ` — ${escapeHtml(examList)}` : ""}</div>
      <div style="margin-top:4px;"><strong>Lessons: ${owedLessons}</strong></div>
    </div>
  `;
  const tabs = [
    ["overview", "Overview", owedHtml + dialsSectionHtml + weakSummaryHtml + helpSummaryHtml],
    ["reports", "Exam reports", buildAssessorReportsHtml(results)],
    ["calendar", "Calendar", calendarSectionHtml],
    ["exams", "Exam papers", examPapersHtml],
    ["lessons", `Lessons (${lessonRecords.length})`, buildAssessorLessonsHtml(lessonRecords)],
    ["settings", "Settings", settingsHtml],
    ["history", `History (${results.length})`, sessionRows || `<div class="empty-state">No sessions yet.</div>`],
  ];

  main.innerHTML = `
    <span class="back-link" id="back-assessor">&larr; All profiles</span>
    <div class="card">
      <h2 style="margin-top:0;">${escapeHtml(profileName)}</h2>
      <div style="color:var(--muted); font-size:0.88rem; margin-top:-8px;">${results.length} session${results.length === 1 ? "" : "s"} recorded — tap one to see every question and answer.</div>
    </div>
    <div class="assessor-tabs">${tabs
      .map(([key, label], i) => `<button type="button" class="assessor-tab${i === 0 ? " active" : ""}" data-tab="${key}">${label}</button>`)
      .join("")}</div>
    ${tabs.map(([key, , html], i) => `<div data-tab-panel="${key}"${i === 0 ? "" : " hidden"}>${html}</div>`).join("")}
  `;

  // The calendar keeps its own little bit of view state (which month is
  // currently shown) local to this screen instance — navigating months only
  // ever re-renders the #assessor-cal-wrap contents below, not the whole
  // assessor screen, so it doesn't re-fetch results or collapse any expanded
  // session rows elsewhere on the page.
  main.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      main.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      main.querySelectorAll("[data-tab-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.tabPanel !== btn.dataset.tab;
      });
    });
  });

  document.getElementById("remove-profile").addEventListener("click", async () => {
    if (!(await showConfirmModal("Remove profile", `Remove ${profileName}?`, "Remove"))) return;
    await saveProfile({ name: profileName, role, removed: true });
    if (state.profile === profileName) {
      state.profile = null;
      setCurrentProfile("");
      updateProfilePill();
    }
    renderAssessorProfiles();
  });

  document.getElementById("set-save").addEventListener("click", async () => {
    const status = document.getElementById("set-status");
    const settings = {
      dyslexia: document.getElementById("set-dyslexia").checked,
      audioHelp: document.getElementById("set-audio").checked,
      background: document.getElementById("set-background").value,
    };
    status.textContent = "Saving…";
    try {
      await saveSharedSettings(profileName, settings);
      if (profileName === state.profile) {
        state.profileSettings = settings;
        applyDisplaySettings(settings);
      }
      status.textContent = getMode() === "cloud" ? "Saved and synced." : "Saved on this device only (not synced).";
    } catch (err) {
      console.error("Could not save settings", err);
      status.textContent = "Couldn't save. Check the connection and try again.";
    }
  });

  const calViewDate = new Date();
  calViewDate.setDate(1);

  function refreshCalendar() {
    const wrap = document.getElementById("assessor-cal-wrap");
    if (!wrap) return;
    wrap.innerHTML = buildAssessorCalendarInnerHtml(calendarByDay, calViewDate.getFullYear(), calViewDate.getMonth());
    const prevBtn = document.getElementById("assessor-cal-prev");
    const nextBtn = document.getElementById("assessor-cal-next");
    if (prevBtn) {
      prevBtn.addEventListener("click", () => {
        calViewDate.setMonth(calViewDate.getMonth() - 1);
        refreshCalendar();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        calViewDate.setMonth(calViewDate.getMonth() + 1);
        refreshCalendar();
      });
    }
    wrap.querySelectorAll("[data-cal-day]").forEach((cell) => {
      cell.addEventListener("click", () => showAssessorCalendarDayModal(cell.dataset.calDay, calendarByDay[cell.dataset.calDay]));
    });
  }
  refreshCalendar();

  document.getElementById("back-assessor").addEventListener("click", renderAssessorProfiles);
  const taughtIds = new Set(lessonRecords.map((r) => r.lessonId).filter(Boolean));
  const backToProfile = () => renderAssessorProfile(profileName);
  main.querySelectorAll("[data-open-lesson]").forEach((row) => {
    row.addEventListener("click", () => renderLessonPreview(row.dataset.openLesson, backToProfile));
  });
  const libBtn = document.getElementById("assessor-lib-btn2");
  if (libBtn) libBtn.addEventListener("click", () => renderLessonLibrary(backToProfile, taughtIds));
  main.querySelectorAll("[data-start-paper]").forEach((row) => {
    row.addEventListener("click", () => startExamFromAssessor(profileName, row.dataset.subject, row.dataset.startPaper));
  });
  main.querySelectorAll("[data-toggle]").forEach((head) => {
    head.addEventListener("click", () => {
      const i = head.dataset.toggle;
      const body = document.getElementById(`assessor-body-${i}`);
      body.hidden = !body.hidden;
      // Charts can't size themselves correctly while their container is
      // hidden (display:none), so they're only built the first time a
      // session is expanded, not up-front for every session on the page.
      if (!body.hidden && !initializedSessions.has(i)) {
        initializedSessions.add(i);
        (results[i].answers || []).forEach((a, j) => {
          if (a.chart) renderChartCanvas(`assessor-chart-${i}-${j}`, results[i].subject, a.chart);
        });
      }
    });
  });
}

// ---------- DASHBOARD ----------

async function renderDashboard(preselectSubject) {
  if (await showExamLockIfOwed()) return;
  main.innerHTML = `<div class="empty-state">Loading dashboard…</div>`;
  await renderDashboardScreen(main, {
    profile: state.profile,
    preselectSubject,
    getResults,
    onBack: renderHome,
    escapeHtml,
  });
}

boot();
