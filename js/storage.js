// Storage layer with two interchangeable backends, behind one interface:
//  - "local": browser localStorage on this device only (zero setup)
//  - "cloud": Firebase Firestore, shared between every device signed in to
//    the same Firebase project (see README.md for setup)
//
// The app never needs to know which one is active — it just calls
// saveResult()/getResults(). initStorage() decides which backend to use
// based on firebase-config.js.

import { firebaseConfig, isFirebaseConfigured } from "../firebase-config.js";

const LOCAL_KEY = "gcse_revision_results_v1";
const PROFILE_KEY = "gcse_revision_profile_v1";
const FIREBASE_SDK_VERSION = "10.12.2";

let mode = "local"; // "local" | "cloud"
let db = null;
let auth = null;
let firestoreFns = null;

export async function initStorage() {
  if (!isFirebaseConfigured) {
    mode = "local";
    return { mode };
  }
  try {
    const [{ initializeApp }, authMod, fsMod] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-firestore.js`)
    ]);
    const app = initializeApp(firebaseConfig);
    auth = authMod.getAuth(app);
    await authMod.signInAnonymously(auth);
    await new Promise((resolve) => {
      const unsub = authMod.onAuthStateChanged(auth, (user) => {
        if (user) {
          unsub();
          resolve();
        }
      });
    });
    db = fsMod.getFirestore(app);
    firestoreFns = fsMod;
    mode = "cloud";
    return { mode };
  } catch (err) {
    console.error("Firebase setup failed, falling back to on-device storage:", err);
    mode = "local";
    return { mode, error: err };
  }
}

export function getMode() {
  return mode;
}

export function getCurrentProfile() {
  return localStorage.getItem(PROFILE_KEY) || null;
}

export function setCurrentProfile(name) {
  localStorage.setItem(PROFILE_KEY, name);
}

// Per-profile accessibility settings (dyslexia-friendly font, background
// theme, read-aloud). Deliberately local-only, not synced through Firestore
// even in "cloud" mode — these are reading/display preferences tied to a
// name on this device, not revision data, and there's no need for them to
// follow a profile between devices.
const PROFILE_SETTINGS_KEY = "gcse_revision_profile_settings_v1";
const DEFAULT_PROFILE_SETTINGS = { dyslexia: false, background: "default", audioHelp: false };

function readAllProfileSettings() {
  try {
    const raw = localStorage.getItem(PROFILE_SETTINGS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.error("Could not read profile settings", err);
    return {};
  }
}

export function getProfileSettings(name) {
  const all = readAllProfileSettings();
  return { ...DEFAULT_PROFILE_SETTINGS, ...(all[name] || {}) };
}

export function setProfileSettings(name, settings) {
  const all = readAllProfileSettings();
  all[name] = { ...DEFAULT_PROFILE_SETTINGS, ...settings };
  try {
    localStorage.setItem(PROFILE_SETTINGS_KEY, JSON.stringify(all));
  } catch (err) {
    console.error("Could not save profile settings", err);
  }
}

function readLocalResults() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.error("Could not read local results", err);
    return [];
  }
}

function writeLocalResults(results) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(results));
}

export async function saveResult(record) {
  const withId = { ...record, id: record.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
  if (mode === "cloud") {
    const { collection, addDoc } = firestoreFns;
    await addDoc(collection(db, "results"), withId);
    return withId;
  }
  const results = readLocalResults();
  results.push(withId);
  writeLocalResults(results);
  return withId;
}

// Lesson records (the daily "teaching" screen — see js/lessons.js) are saved in the same
// results store as sessions, tagged mode: "lesson", so they sync exactly like everything
// else. getResults() hides them by default so that nothing which averages, counts or
// streaks over "sessions" (dials, calendar, day streak, weak topics, hat trick, dashboard)
// ever sees a lesson as a session; getLessonRecords() is the one way to read them back.
export async function getResults({ profile, subject, includeLessons = false } = {}) {
  let results;
  if (mode === "cloud") {
    const { collection, getDocs } = firestoreFns;
    const snap = await getDocs(collection(db, "results"));
    results = snap.docs.map((d) => d.data());
  } else {
    results = readLocalResults();
  }
  results = results.filter((r) => r.mode !== "settings" && r.mode !== "profile");
  if (!includeLessons) results = results.filter((r) => r.mode !== "lesson");
  if (profile) results = results.filter((r) => r.profile === profile);
  if (subject) results = results.filter((r) => r.subject === subject);
  return results.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
}

export async function getLessonRecords({ profile } = {}) {
  const all = await getResults({ profile, includeLessons: true });
  return all.filter((r) => r.mode === "lesson");
}

export async function getAllProfiles() {
  return (await listProfiles()).map((p) => p.name);
}

async function readAllRecords() {
  if (mode !== "cloud") return readLocalResults();
  const { collection, getDocs } = firestoreFns;
  return (await getDocs(collection(db, "results"))).docs.map((d) => d.data());
}

// Profiles are made by the assessor and saved as mode: "profile" records; the newest one for a
// name wins. A name that only has sessions (from before this) counts as a child. Removing a
// profile hides it but keeps its history.
export async function listProfiles() {
  const all = (await readAllRecords()).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const byName = new Map();
  all.forEach((r) => {
    if (r.mode === "settings") return;
    if (r.mode === "profile") byName.set(r.profile, { name: r.profile, role: r.role, pinHash: r.pinHash || null, subjects: r.subjects || null, removed: !!r.removed });
    else if (!byName.has(r.profile)) byName.set(r.profile, { name: r.profile, role: "child", pinHash: null, removed: false });
  });
  return [...byName.values()].filter((p) => !p.removed).sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveProfile({ name, role, pinHash = null, subjects = null, removed = false }) {
  await saveResult({ profile: name, mode: "profile", role, pinHash, subjects, removed, timestamp: new Date().toISOString() });
}

// ---------- settings shared between devices ----------
//
// So the assessor can change a profile's settings from another device, each change is also
// saved as a record in the results store (tagged mode: "settings", which the existing
// Firestore rules already allow). getResults() never returns these. The newest one wins.
export async function saveSharedSettings(profile, settings) {
  setProfileSettings(profile, settings);
  await saveResult({ profile, mode: "settings", settings, timestamp: new Date().toISOString() });
}

// Returns the newest shared settings for a profile (and keeps a copy on this device),
// or null if none have ever been saved.
export async function syncProfileSettings(profile) {
  let all;
  if (mode === "cloud") {
    const { collection, getDocs } = firestoreFns;
    all = (await getDocs(collection(db, "results"))).docs.map((d) => d.data());
  } else {
    all = readLocalResults();
  }
  const latest = all
    .filter((r) => r.mode === "settings" && r.profile === profile)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  if (!latest) return null;
  setProfileSettings(profile, latest.settings);
  return getProfileSettings(profile);
}
