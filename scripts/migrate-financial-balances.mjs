import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const admin = require(path.resolve(process.cwd(), "backend/node_modules/firebase-admin"));

function initializeFirebase() {
  const credentialJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (credentialJson) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(credentialJson)) });
    return;
  }

  const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!credentialPath) throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_APPLICATION_CREDENTIALS_JSON.");
  const resolved = path.isAbsolute(credentialPath) ? credentialPath : path.resolve(process.cwd(), credentialPath);
  if (!fs.existsSync(resolved)) throw new Error("Firebase credential file not found.");
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(resolved, "utf8"))) });
}

initializeFirebase();
const db = admin.firestore();

const walletLegacyFields = [
  "rewardPending",
  "rewardAvailable",
  "rewardWithdrawn"
];
const rewardAccountLegacyFields = [
  "rewardAvailable",
  "rewardPending",
  "withdrawnReward",
  "pendingReward",
  "availableReward"
];
const rewardsLegacyFields = ["balance"];

async function migrateCollection(collectionName, legacyFields) {
  const snapshot = await db.collection(collectionName).get();
  let migrated = 0;

  for (const document of snapshot.docs) {
    const data = document.data();
    const updates = {};

    if (collectionName === "wallets") {
      if (typeof data.withdrawableReward !== "number") {
        const fallback = typeof data.rewardAvailable === "number" ? data.rewardAvailable : 0;
        updates.withdrawableReward = Number.isSafeInteger(fallback) && fallback >= 0 ? fallback : 0;
      }
    }

    for (const field of legacyFields) {
      if (Object.prototype.hasOwnProperty.call(data, field)) {
        updates[field] = admin.firestore.FieldValue.delete();
      }
    }

    if (Object.keys(updates).length > 0) {
      await document.ref.update(updates);
      migrated += 1;
    }
  }

  console.log(`${collectionName}: migrated ${migrated} document(s)`);
}

await migrateCollection("wallets", walletLegacyFields);
await migrateCollection("reward_accounts", rewardAccountLegacyFields);
await migrateCollection("rewards", rewardsLegacyFields);
