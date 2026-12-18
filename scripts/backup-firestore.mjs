import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const admin = require(path.resolve(process.cwd(), "backend/node_modules/firebase-admin"));

function initializeFirebase() {
  const credentialJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (credentialJson) {
    const serviceAccount = JSON.parse(credentialJson);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  } else {
    const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!credentialPath) throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_APPLICATION_CREDENTIALS_JSON.");
    const resolved = path.isAbsolute(credentialPath) ? credentialPath : path.resolve(process.cwd(), credentialPath);
    if (!fs.existsSync(resolved)) throw new Error("Firebase credential file not found.");
    const serviceAccount = JSON.parse(fs.readFileSync(resolved, "utf8"));
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }
}

function serializeTimestamp(value) {
  if (value && typeof value.toDate === "function") {
    return { __timestamp__: value.toDate().toISOString() };
  }
  if (value instanceof Date) return { __timestamp__: value.toISOString() };
  return value;
}

function serialize(value) {
  if (value === null || typeof value !== "object") return value;
  if (value && typeof value.toDate === "function") return serializeTimestamp(value);
  if (Array.isArray(value)) return value.map(serialize);
  const result = {};
  for (const [key, nested] of Object.entries(value)) result[key] = serialize(nested);
  return result;
}

initializeFirebase();
const db = admin.firestore();
const collections = [
  "users",
  "wallets",
  "rewards",
  "ledger",
  "gift_transactions",
  "withdrawal_requests",
  "chat_threads",
  "events",
  "voice_rooms"
];
const now = new Date();
const date = now.toISOString().slice(0, 10);
const timestamp = now.toISOString().replace(/[:.]/g, "-").replace("T", "-").replace("Z", "");
const backupDir = path.resolve(process.cwd(), "backups", `${date}-${timestamp}`);
if (fs.existsSync(backupDir)) throw new Error(`Backup folder already exists: ${backupDir}`);
fs.mkdirSync(backupDir, { recursive: true });

for (const collectionName of collections) {
  const snapshot = await db.collection(collectionName).get();
  const documents = snapshot.docs.map((document) => ({ id: document.id, ...serialize(document.data()) }));
  fs.writeFileSync(path.join(backupDir, `${collectionName}.json`), JSON.stringify(documents, null, 2), "utf8");
  console.log(`${collectionName}: ${documents.length} document(s)`);
}

console.log(`Backup complete: ${backupDir}`);
