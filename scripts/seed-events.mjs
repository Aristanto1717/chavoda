import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const admin = require(path.resolve(process.cwd(), "backend/node_modules/firebase-admin"));

const credentialJson = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (admin.apps.length === 0) {
  if (credentialJson) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(credentialJson)) });
  } else {
    if (!credentialPath) throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_APPLICATION_CREDENTIALS_JSON.");
    const resolved = path.isAbsolute(credentialPath) ? credentialPath : path.resolve(process.cwd(), credentialPath);
    if (!fs.existsSync(resolved)) throw new Error("Firebase credential file not found.");
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(resolved, "utf8"))) });
  }
}

const db = admin.firestore();
const now = new Date();
const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

const events = [
  {
    id: "pitalk-weekly-music",
    title: "Chavoda Music Night",
    description: "Ngobrol santai sambil berbagi lagu favorit komunitas.",
    startAt: tomorrow,
    endAt: new Date(tomorrow.getTime() + 2 * 60 * 60 * 1000),
    bannerEmoji: "🎵",
    isActive: true
  },
  {
    id: "pitalk-community-gaming",
    title: "Community Gaming Room",
    description: "Temukan tim baru dan diskusikan game minggu ini.",
    startAt: nextWeek,
    endAt: new Date(nextWeek.getTime() + 2 * 60 * 60 * 1000),
    bannerEmoji: "🎮",
    isActive: true
  }
];

for (const event of events) {
  await db.collection("events").doc(event.id).set({
    ...event,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });
  console.log(`Seeded event: ${event.id}`);
}
