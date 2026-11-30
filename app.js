// Hybrid Notes — Firebase AI Logic hybrid inference demo.
//
// Flow:
//   1. Anonymous Auth sign-in (no account needed).
//   2. App Check with a debug token (enforcement OFF in the console for the
//      demo, so judges can test without registering tokens).
//   3. Hybrid model: getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE }).
//      initializeDeviceModel() runs after the first AI button click and before
//      generateContent(); if the on-device model is unavailable the SDK falls
//      back to cloud Gemini automatically. The engine badge reports what we
//      could honestly verify (see determineEngine below).
//   4. Notes are saved to Firestore at users/{uid}/notes/{noteId}.
//   5. Bodies over 4,000 chars are routed to a cloud-only model instance and
//      the UI says so — long documents are more reliable in the cloud.

import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  query,
  orderBy,
  serverTimestamp,
} from "firebase/firestore";
import { firebaseConfig, appCheckSiteKey } from "./config.js";

const LONG_DOC_CHARS = 4000;

const $ = (id) => document.getElementById(id);
const els = {
  statusAuth: $("status-auth"),
  statusDevice: $("status-device"),
  statusAppCheck: $("status-appcheck"),
  statusNote: $("status-note"),
  title: $("note-title"),
  body: $("note-body"),
  charCount: $("char-count"),
  longDocHint: $("long-doc-hint"),
  btnSummarize: $("btn-summarize"),
  btnKeyPoints: $("btn-keypoints"),
  btnSave: $("btn-save"),
  btnSample: $("btn-sample"),
  downloadProgress: $("download-progress"),
  resultCard: $("result-card"),
  engineBadge: $("engine-badge"),
  latency: $("latency"),
  resultSummary: $("result-summary"),
  resultKeyPoints: $("result-keypoints"),
  resultError: $("result-error"),
  notesList: $("notes-list"),
  notesEmpty: $("notes-empty"),
};

const SAMPLE_NOTE = {
  title: "Team sync — Hybrid Notes launch",
  body: [
    "We met on Monday 30 November 2026 to plan the Hybrid Notes launch for the Firebase #BuildHybridAI hackathon.",
    "Decisions: the app will be a single-page static site with no build step. Notes are saved to Firestore under the anonymous user's id, newest first.",
    "For AI we use Firebase AI Logic in hybrid mode: the model prefers on-device Gemini Nano and falls back to cloud Gemini when the device model is not available. Long notes over 4,000 characters are routed to the cloud model on purpose.",
    "Open items: Amira owns the demo video (under 3 minutes, due 1 December), Budi owns the Devpost write-up, and Citra will test the app on an Android phone with no Gemini Nano to confirm the cloud fallback works.",
    "Risks: the deadline is 1 December 05:00 WIB, so we cut scope early — no sharing, no tags, no offline sync in this version.",
  ].join("\n\n"),
};

let firebaseApp = null;
let ai = null;
let hybridModel = null;
let cloudModel = null;
let db = null;
let currentUser = null;
let deviceInitDone = false;
let deviceModelReady = false;
let deviceAvailability = "unknown";
let aiReady = false;
let lastResult = { summary: "", keyPoints: "", engine: "", latencyMs: null };

function setChip(el, text, tone) {
  el.textContent = text;
  el.dataset.tone = tone || "";
}

function setStatusNote(text) {
  els.statusNote.textContent = text;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

function initFirebase() {
  try {
    firebaseApp = initializeApp(firebaseConfig);
  } catch (err) {
    setStatusNote(`Firebase init failed: ${err.message} — check config.js.`);
    return false;
  }
  return true;
}

function initAppCheck() {
  // Debug token must be set BEFORE initializing App Check. With the token,
  // the reCAPTCHA provider uses a debug token instead of a real challenge.
  // Enforcement stays OFF in the console for the demo, so this never blocks.
  try {
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    setChip(els.statusAppCheck, "App Check: debug token on", "ok");
  } catch (err) {
    setChip(els.statusAppCheck, "App Check: not active", "warn");
    setStatusNote(`App Check init failed (non-fatal): ${err.message}`);
  }
}

function initAI() {
  try {
    ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
    hybridModel = getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE });
    cloudModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD });
    aiReady = true;
  } catch (err) {
    aiReady = false;
    setStatusNote(`AI init failed: ${err.message} — check config.js.`);
  }
}

async function checkDeviceAvailability() {
  try {
    if (typeof window.LanguageModel === "undefined") {
      deviceAvailability = "not-supported";
      setChip(els.statusDevice, "On-device: not supported by this browser", "warn");
      return;
    }
    const result = await window.LanguageModel.availability();
    deviceAvailability = String(result);
    setChip(els.statusDevice, `On-device: ${deviceAvailability}`, result === "available" ? "ok" : "warn");
  } catch (err) {
    deviceAvailability = "unknown";
    setChip(els.statusDevice, "On-device: check failed", "warn");
  }
}

function initAuth() {
  const auth = getAuth(firebaseApp);
  setChip(els.statusAuth, "Auth: signing in…", "");
  onAuthStateChanged(auth, (user) => {
    if (user) {
      currentUser = user;
      setChip(els.statusAuth, "Auth: anonymous", "ok");
      loadNotes();
    } else {
      currentUser = null;
      setChip(els.statusAuth, "Auth: signed out", "warn");
    }
  });
  signInAnonymously(auth).catch((err) => {
    setChip(els.statusAuth, "Auth: failed", "warn");
    setStatusNote(`Anonymous sign-in failed: ${err.message} — check config.js.`);
  });
}

// ---------------------------------------------------------------------------
// Hybrid inference
// ---------------------------------------------------------------------------

// Runs after a user click and before the first generateContent() call.
// Returns true only if we could verify the on-device model is ready.
async function ensureDeviceModel() {
  if (deviceInitDone) return deviceModelReady;
  deviceInitDone = true;
  try {
    await hybridModel.initializeDeviceModel((progress) => {
      const pct = Math.round(progress * 100);
      els.downloadProgress.hidden = false;
      els.downloadProgress.textContent = `Downloading on-device model… ${pct}%`;
    });
    els.downloadProgress.hidden = true;
    // Re-check availability: only "available" counts as verified on-device.
    try {
      if (typeof window.LanguageModel !== "undefined") {
        const result = await window.LanguageModel.availability();
        deviceAvailability = String(result);
        setChip(
          els.statusDevice,
          `On-device: ${deviceAvailability}`,
          deviceAvailability === "available" ? "ok" : "warn"
        );
      }
    } catch {
      // Keep whatever availability we already had.
    }
    deviceModelReady = deviceAvailability === "available";
  } catch (err) {
    els.downloadProgress.hidden = true;
    deviceModelReady = false;
    setStatusNote(`On-device model init failed, using cloud fallback: ${err.message}`);
  }
  return deviceModelReady;
}

// Honest engine label: we can only claim on-device when the device model was
// verified ready. In every other case the SDK's automatic fallback is cloud,
// so we label it Cloud.
function determineEngine({ longDoc, onDeviceReady }) {
  if (longDoc) return "Cloud (Gemini)";
  return onDeviceReady ? "On-device (Gemini Nano)" : "Cloud (Gemini)";
}

function buildPrompt(kind, title, body) {
  const note = `Title: ${title || "(untitled)"}\n\n${body}`;
  if (kind === "keypoints") {
    return (
      "Extract the key points from the following note as a short bullet list " +
      `(max 6 bullets, one fact per bullet). Reply with only the bullet list.\n\n${note}`
    );
  }
  return (
    "Summarize the following note in 2-4 sentences. Keep the key facts, " +
    `names, dates and decisions. Reply with only the summary.\n\n${note}`
  );
}

function renderResult({ summary, keyPoints, engine, latencyMs, error }) {
  els.resultCard.hidden = false;
  els.engineBadge.textContent = engine || "—";
  els.engineBadge.dataset.engine = engine && engine.startsWith("On-device") ? "device" : "cloud";
  els.latency.textContent = latencyMs == null ? "—" : `${latencyMs} ms`;
  els.resultSummary.textContent = summary || "—";
  els.resultKeyPoints.textContent = keyPoints || "—";
  if (error) {
    els.resultError.hidden = false;
    els.resultError.textContent = error;
  } else {
    els.resultError.hidden = true;
    els.resultError.textContent = "";
  }
}

async function runInference(kind) {
  const title = els.title.value.trim();
  const body = els.body.value.trim();
  if (!body) {
    renderResult({
      summary: "",
      keyPoints: "",
      engine: "—",
      latencyMs: null,
      error: "Write something in the note body first.",
    });
    return;
  }
  if (!aiReady) {
    renderResult({
      summary: "",
      keyPoints: "",
      engine: "—",
      latencyMs: null,
      error: "AI is not configured yet — fill in config.js with real Firebase values.",
    });
    return;
  }

  const longDoc = body.length > LONG_DOC_CHARS;
  els.btnSummarize.disabled = true;
  els.btnKeyPoints.disabled = true;
  renderResult({
    summary: "Thinking…",
    keyPoints: "Thinking…",
    engine: longDoc ? "Cloud (Gemini)" : "—",
    latencyMs: null,
    error: null,
  });

  let onDeviceReady = false;
  let model = hybridModel;
  if (longDoc) {
    model = cloudModel; // long documents are routed to the cloud model
  } else {
    onDeviceReady = await ensureDeviceModel();
  }

  const prompt = buildPrompt(kind, title, body);
  const started = performance.now();
  try {
    const result = await model.generateContent(prompt);
    const text = result.response.text().trim();
    const latencyMs = Math.round(performance.now() - started);
    const engine = determineEngine({ longDoc, onDeviceReady });
    if (kind === "summarize") {
      lastResult = { ...lastResult, summary: text, engine, latencyMs };
    } else {
      lastResult = { ...lastResult, keyPoints: text, engine, latencyMs };
    }
    renderResult({ ...lastResult, error: null });
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    renderResult({
      ...lastResult,
      engine: determineEngine({ longDoc, onDeviceReady }),
      latencyMs,
      error: `Inference failed: ${err.message}`,
    });
  } finally {
    els.btnSummarize.disabled = false;
    els.btnKeyPoints.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Firestore notes
// ---------------------------------------------------------------------------

function notesCollection() {
  return collection(db, "users", currentUser.uid, "notes");
}

async function saveNote() {
  if (!currentUser) {
    setStatusNote("Sign-in is still in progress — try saving again in a moment.");
    return;
  }
  const title = els.title.value.trim();
  const body = els.body.value.trim();
  if (!title && !body) {
    setStatusNote("Nothing to save — give the note a title or a body first.");
    return;
  }
  try {
    await addDoc(notesCollection(), {
      title,
      body,
      summary: lastResult.summary || "",
      keyPoints: lastResult.keyPoints || "",
      engine: lastResult.engine || "",
      createdAt: serverTimestamp(),
    });
    setStatusNote("Note saved.");
    loadNotes();
  } catch (err) {
    setStatusNote(`Save failed: ${err.message}`);
  }
}

async function loadNotes() {
  if (!currentUser || !db) return;
  try {
    const snap = await getDocs(query(notesCollection(), orderBy("createdAt", "desc")));
    renderNotes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  } catch (err) {
    setStatusNote(`Could not load saved notes: ${err.message}`);
  }
}

function renderNotes(notes) {
  els.notesList.innerHTML = "";
  els.notesEmpty.hidden = notes.length > 0;
  for (const note of notes) {
    const li = document.createElement("li");
    li.className = "note-item";

    const main = document.createElement("button");
    main.type = "button";
    main.className = "note-main";
    main.title = "Load this note into the editor";
    const created = note.createdAt && note.createdAt.toDate
      ? note.createdAt.toDate().toLocaleString()
      : "";
    main.innerHTML = "";
    const titleEl = document.createElement("span");
    titleEl.className = "note-title";
    titleEl.textContent = note.title || "(untitled)";
    const metaEl = document.createElement("span");
    metaEl.className = "note-meta";
    metaEl.textContent = [created, note.engine].filter(Boolean).join(" · ");
    main.append(titleEl, metaEl);
    main.addEventListener("click", () => loadNoteIntoEditor(note));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "note-delete";
    del.textContent = "Delete";
    del.setAttribute("aria-label", `Delete note ${note.title || "(untitled)"}`);
    del.addEventListener("click", () => deleteNote(note.id));

    li.append(main, del);
    els.notesList.appendChild(li);
  }
}

function loadNoteIntoEditor(note) {
  els.title.value = note.title || "";
  els.body.value = note.body || "";
  updateCharCount();
  lastResult = {
    summary: note.summary || "",
    keyPoints: note.keyPoints || "",
    engine: note.engine || "",
    latencyMs: null,
  };
  if (note.summary || note.keyPoints) {
    renderResult({ ...lastResult, error: null });
  } else {
    els.resultCard.hidden = true;
  }
  els.title.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteNote(id) {
  if (!currentUser) return;
  try {
    await deleteDoc(doc(db, "users", currentUser.uid, "notes", id));
    loadNotes();
  } catch (err) {
    setStatusNote(`Delete failed: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Editor helpers
// ---------------------------------------------------------------------------

function updateCharCount() {
  const len = els.body.value.length;
  els.charCount.textContent = `${len.toLocaleString()} chars`;
  els.longDocHint.hidden = len <= LONG_DOC_CHARS;
}

function fillSample() {
  els.title.value = SAMPLE_NOTE.title;
  els.body.value = SAMPLE_NOTE.body;
  updateCharCount();
  els.body.focus();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot() {
  fillSample();
  els.body.addEventListener("input", updateCharCount);
  els.btnSummarize.addEventListener("click", () => runInference("summarize"));
  els.btnKeyPoints.addEventListener("click", () => runInference("keypoints"));
  els.btnSave.addEventListener("click", saveNote);
  els.btnSample.addEventListener("click", fillSample);

  if (!initFirebase()) return;
  db = getFirestore(firebaseApp);
  initAppCheck();
  initAI();
  checkDeviceAvailability();
  initAuth();
}

boot();
