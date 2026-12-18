import "server-only";

import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

// Server-only: never import this from a Client Component. Reads Firestore
// directly with a service account, bypassing Firestore security rules and
// App Check — that's intentional (admins need full read access), but it also
// means every route that touches this must gate access via requireAdmin().
//
// Lazily initialized (rather than top-level constants) so that importing this
// module doesn't throw when FIREBASE_* env vars aren't set — e.g. during
// `next build`, which imports every route module to collect page data.
let app: App | undefined;
let webApp: App | undefined;

const DEFAULT_APP_NAME = "[DEFAULT]";
const WEB_APP_NAME = "pahincho-web";

function serviceAccount() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Missing Firebase Admin credentials. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY."
    );
  }
  return { projectId, clientEmail, privateKey };
}

function getAdminApp(): App {
  if (app) return app;

  const existing = getApps().find((a) => a.name === DEFAULT_APP_NAME);
  if (existing) {
    app = existing;
    return app;
  }

  app = initializeApp({ credential: cert(serviceAccount()) });
  return app;
}

// The marketing site (website feedback) lives in a separate Firebase project.
// Same service account; it holds roles/datastore.user on that project.
function getWebApp(): App {
  if (webApp) return webApp;

  const existing = getApps().find((a) => a.name === WEB_APP_NAME);
  if (existing) {
    webApp = existing;
    return webApp;
  }

  webApp = initializeApp(
    {
      credential: cert(serviceAccount()),
      projectId: process.env.WEB_FIREBASE_PROJECT_ID || "pahincho-web",
    },
    WEB_APP_NAME,
  );
  return webApp;
}

let authInstance: Auth | undefined;
let dbInstance: Firestore | undefined;

export function getAdminAuth(): Auth {
  if (!authInstance) authInstance = getAuth(getAdminApp());
  return authInstance;
}

export function getAdminDb(): Firestore {
  if (!dbInstance) dbInstance = getFirestore(getAdminApp());
  return dbInstance;
}

let webDbInstance: Firestore | undefined;

export function getWebDb(): Firestore {
  if (!webDbInstance) webDbInstance = getFirestore(getWebApp());
  return webDbInstance;
}
