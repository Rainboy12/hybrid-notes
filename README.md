# Hybrid Notes

A single-page notes app that demonstrates **Firebase AI Logic hybrid inference**:
summaries and key points are generated on-device with Gemini Nano when the
browser has it, and fall back to cloud Gemini automatically when it doesn't.

Built for the **Firebase #BuildHybridAI 2026** hackathon
([Devpost](https://firebasehybridaihackathon.devpost.com/)).

> **Demo video:** _link placeholder — add the YouTube URL here after recording_
> (under 3 minutes, shows the app running in Chrome with the on-device badge,
> then the cloud fallback on a browser without Gemini Nano).

## What it does

- **Note editor** — title + body, prefilled with a sample note. A
  "Try a sample note" button refills the sample any time.
- **Summarize / Key points** — both call the *same* hybrid model with
  different prompts. The result shows an engine badge:
  - `On-device (Gemini Nano)` — only when the on-device model was verified ready.
  - `Cloud (Gemini)` — whenever the SDK falls back to the cloud, or the note
    is long (see below).
  - Inference latency (ms) is shown next to the badge.
- **Long documents** — bodies over 4,000 characters are routed to a cloud-only
  model instance on purpose (long context is more reliable in the cloud) and
  the UI says so with a hint under the editor.
- **Save to Firestore** — saves title, body, summary, key points, engine and
  `createdAt` under the anonymous user's id. Saved notes list newest-first;
  click one to load it back into the editor, delete it with its Delete button.
- **Status line** — live chips for auth state, on-device availability and
  App Check state, plus a note line for non-fatal warnings.

## How hybrid inference works here

1. The model is created with `InferenceMode.PREFER_ON_DEVICE`:
   `getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE })`.
   That is the hybrid mode: the SDK uses the on-device model when it can and
   falls back to cloud Gemini when it cannot.
2. After the first AI button click (user gesture required) and before the
   first `generateContent()`, the app calls `model.initializeDeviceModel(cb)`.
   The callback reports download progress, shown as a percentage in the UI.
   It is called once per page load; later clicks go straight to inference.
3. The engine badge is honest, not decorative. On-device is claimed only when
   `window.LanguageModel.availability()` returns `"available"` after the
   device-model init. In every other case — model missing, download failed,
   browser without Gemini Nano — the SDK's automatic fallback is the cloud,
   so the badge says `Cloud (Gemini)`. The availability check itself is
   wrapped in `try/catch`, so the app never crashes when on-device is absent.
4. Long documents (> 4,000 chars) use a second model created with
   `InferenceMode.ONLY_IN_CLOUD`, so the "routed to the cloud" hint is a real
   routing decision, not just a label.

## Firebase products used

| Product | Why |
| --- | --- |
| **Firebase AI Logic** (formerly Vertex AI in Firebase) | Hybrid inference: `PREFER_ON_DEVICE` Gemini Nano + cloud Gemini fallback. No API keys in the client — the SDK uses the Firebase project. |
| **Authentication** | Anonymous sign-in (`signInAnonymously`) so anyone can try the app with no account, and so notes are scoped per user. |
| **Cloud Firestore** | Stores notes at `users/{uid}/notes/{noteId}` (see rules below). |
| **App Check** | reCAPTCHA v3 provider with a debug token during development. Enforcement stays **OFF** in the console for the demo so judges can test without registering tokens. |

## Firestore rules

The app expects these rules (paste into Firebase console → Firestore → Rules).
They let a signed-in user read/write only their own notes:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/notes/{noteId} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

## How to run locally

No build step. Any static server works:

```bash
cd hybrid-notes
python3 -m http.server 8000
# open http://localhost:8000
```

Or with Node:

```bash
npx serve .
```

Then replace the placeholders in `config.js` with the real values from
Firebase console → Project settings → Your apps → Web app. Without real
values the page still loads and the editor works, but Auth / Firestore / AI
calls fail with a clean error shown in the status line.

## How to deploy

Deploy the `hybrid-notes/` directory as static hosting, for example:

```bash
firebase init hosting   # choose hybrid-notes/ as the public directory
firebase deploy --only hosting
```

Firebase Hosting serves `index.html` by default. The same files also work on
any static host (GitHub Pages, Netlify, Vercel) — there is nothing
server-side in this app.

## Config notes

- `config.js` holds the Firebase web config as a clearly-marked placeholder.
  The parent project fills it in from the Firebase console.
- The Firebase web `apiKey` is a **public identifier, not a secret**. It only
  identifies the project; real access control comes from Firestore Security
  Rules, App Check, and the API-key restrictions set in Google Cloud Console.
  Never put a Gemini API key or a service-account key in this repo.
- `config.js` is intentionally **not** gitignored: the web config is
  public-by-design and the hosted demo needs it.
- App Check needs a real reCAPTCHA v3 site key (`appCheckSiteKey` in
  `config.js`) for production. With the placeholder, App Check init fails
  cleanly inside `try/catch` and the app keeps working.
- Chrome desktop (recent versions) with Gemini Nano downloaded is the only
  environment where the on-device badge appears today; every other browser
  exercises the cloud fallback path, which is the point of the demo.

## Tech

- Firebase JS SDK **13.4.0** via ES-module import map from the Firebase CDN
  (`https://www.gstatic.com/firebasejs/13.4.0/...`). No bundler, no build step.
- Plain HTML + CSS + vanilla JS modules (`index.html`, `styles.css`,
  `app.js`, `config.js`).
- English-only UI, mobile-friendly, no external images.

## License

MIT — see `LICENSE`.
