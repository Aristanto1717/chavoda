import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const admin = require(path.resolve(process.cwd(), "backend/node_modules/firebase-admin"));

const backupArg = process.argv.find((arg) => arg.startsWith("--backup="))?.slice("--backup=".length);
const dryRun = process.argv.includes("--dry-run");
const confirm = process.argv.includes("--confirm-production-restore");

if (!backupArg) throw new Error("Usage: node scripts/restore-firestore.mjs --backup=backups/YYYY-MM-DD [--dry-run]");
const backupDir = path.resolve(process.cwd(), backupArg);
if (!fs.existsSync(backupDir) || !fs.statSync(backupDir).isDirectory()) throw new Error("Backup directory not found.");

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
let total = 0;
for (const collectionName of collections) {
  const file = path.join(backupDir, `${collectionName}.json`);
  if (!fs.existsSync(file)) continue;
  const documents = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(documents)) throw new Error(`${collectionName}.json must contain an array.`);
  console.log(`${collectionName}: ${documents.length} document(s)`);
  total += documents.length;
}

if (dryRun || !confirm) {
  console.log(`Dry run complete. ${total} document(s) would be inspected. No writes performed.`);
  process.exit(0);
}

const credentialJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (credentialJson) {
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(credentialJson)) });
} else {
  if (!credentialPath) throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_APPLICATION_CREDENTIALS_JSON.");
  const resolved = path.isAbsolute(credentialPath) ? credentialPath : path.resolve(process.cwd(), credentialPath);
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(resolved, "utf8"))) });
}

const db = admin.firestore();
for (const collectionName of collections) {
  const file = path.join(backupDir, `${collectionName}.json`);
  if (!fs.existsSync(file)) continue;
  const documents = JSON.parse(fs.readFileSync(file, "utf8"));
  const batch = db.batch();
  let count = 0;
  for (const document of documents) {
    const id = typeof document.id === "string" ? document.id : "";
    if (!id) continue;
    const { id: _id, ...data } = document;
    batch.set(db.collection(collectionName).doc(id), data);
    count += 1;
  }
  await batch.commit();
  console.log(`Restored ${collectionName}: ${count} document(s)`);
}
