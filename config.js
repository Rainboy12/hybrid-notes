// Hybrid Notes — Firebase configuration.
//
// REPLACE WITH REAL VALUES FROM FIREBASE CONSOLE:
// Firebase console -> Project settings -> "Your apps" -> Web app -> SDK setup
// and configuration. Copy the firebaseConfig object here.
//
// The values below are PLACEHOLDERS. The app runs with them (the page loads
// and the editor works) but Auth / Firestore / AI calls will fail with a
// clean configuration error until real values are pasted in.
//
// NOTE: the Firebase web apiKey is a PUBLIC identifier, not a secret. It only
// identifies the project; access is controlled by Firebase Security Rules,
// App Check, and (for the Gemini API) the API key restrictions you set in
// Google Cloud Console. Never put a Gemini API key or a service-account key
// in this file or anywhere in the client code.

export const firebaseConfig = {
  apiKey: "REPLACE_WITH_REAL_API_KEY",
  authDomain: "REPLACE_WITH_REAL_PROJECT_ID.firebaseapp.com",
  projectId: "REPLACE_WITH_REAL_PROJECT_ID",
  storageBucket: "REPLACE_WITH_REAL_PROJECT_ID.appspot.com",
  messagingSenderId: "REPLACE_WITH_REAL_SENDER_ID",
  appId: "REPLACE_WITH_REAL_APP_ID",
};

// reCAPTCHA v3 site key used by App Check.
// Get it from Firebase console -> App Check -> Apps -> reCAPTCHA v3.
// Also REPLACE WITH REAL VALUE. With the placeholder above, App Check
// initialisation fails cleanly and the app keeps working without it
// (App Check enforcement stays OFF in the console for the demo).
export const appCheckSiteKey = "REPLACE_WITH_RECAPTCHA_V3_SITE_KEY";
