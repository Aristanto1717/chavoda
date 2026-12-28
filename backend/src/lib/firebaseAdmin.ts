import fs from "node:fs";
import path from "node:path";
import admin from "firebase-admin";
import { parseFirebaseCredentials } from "./firebaseCredentials.js";

const credentialJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

if (admin.apps.length === 0) {
  if (credentialJson) {
    let serviceAccount: admin.ServiceAccount;
    try {
      serviceAccount = parseFirebaseCredentials(credentialJson);
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is invalid.");
    }
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  } else {
    if (!credentialPath) {
      throw new Error("Firebase credentials are required. Set GOOGLE_APPLICATION_CREDENTIALS_JSON or GOOGLE_APPLICATION_CREDENTIALS.");
    }

    const resolvedCredentialPath = path.isAbsolute(credentialPath)
      ? credentialPath
      : path.resolve(process.cwd(), credentialPath);

    if (!fs.existsSync(resolvedCredentialPath)) {
      throw new Error("Firebase credential file was not found.");
    }

    const serviceAccount = JSON.parse(fs.readFileSync(resolvedCredentialPath, "utf8")) as admin.ServiceAccount;
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
}

export const auth = admin.auth();
export const db = admin.firestore();
export const FieldValue = admin.firestore.FieldValue;
