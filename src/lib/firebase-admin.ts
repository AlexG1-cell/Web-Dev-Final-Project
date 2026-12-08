// Sets up the Firebase Admin SDK, which is how the server talks to Firebase.
//
// Admin access bypasses every Firestore security rule, so this module must only ever
// be imported by server code. If it ends up in a client component the service account
// key goes to the browser, which would hand anybody full access to the database.
//
// Everything here is lazy. The app has to keep working for anyone who has not set up
// Firebase yet, so nothing connects until a route actually asks for it.

import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { firebaseAdminCredentials, hasFirebaseAdminCredentials } from "@/lib/env";

// The name we give our app instance.
// Naming it rather than using the default avoids clashing with anything else that
// might initialise Firebase in the same process.
const APP_NAME = "bookmatch-admin";

// Returns the Admin app, creating it the first time it is needed.
//
// Next.js reloads modules constantly in development, and Firebase throws if you
// initialise the same app twice, so we check for an existing instance first.
function adminApp(): App {
  // Reuse the app when it already exists.
  const existing = getApps().find((app) => app.name === APP_NAME);
  if (existing) return getApp(APP_NAME);

  // Read the service account. This throws a clear error when it is not configured,
  // which the route turns into a config-error response.
  const credentials = firebaseAdminCredentials();

  // Create the app.
  return initializeApp(
    {
      credential: cert({
        projectId: credentials.projectId,
        clientEmail: credentials.clientEmail,
        privateKey: credentials.privateKey,
      }),
    },
    APP_NAME
  );
}

// Returns the Auth service, for verifying the tokens the browser sends us.
export function adminAuth(): Auth {
  return getAuth(adminApp());
}

// Returns the Firestore database.
export function adminDb(): Firestore {
  return getFirestore(adminApp());
}

// True when Firebase is configured at all.
//
// Routes call this first so they can return a clear "not set up" message instead of
// throwing somewhere deep inside the SDK.
export function isFirebaseConfigured(): boolean {
  return hasFirebaseAdminCredentials();
}

// Where everything lives in Firestore.
//
// Keeping the paths in one place means a route never builds a path by hand, which is
// how you end up writing one user's data into another user's document.
export const paths = {
  // One document per user, holding their profile.
  user: (uid: string) => `users/${uid}`,
  // A user's saved books. The document id is the book id.
  library: (uid: string) => `users/${uid}/library`,
  libraryEntry: (uid: string, bookId: string) => `users/${uid}/library/${bookId}`,
  // A user's ratings. The document id is the book id.
  ratings: (uid: string) => `users/${uid}/ratings`,
  rating: (uid: string, bookId: string) => `users/${uid}/ratings/${bookId}`,
  // Which books we have recommended to a user, so the dashboard can show a history.
  history: (uid: string) => `users/${uid}/recommendationHistory`,
} as const;
