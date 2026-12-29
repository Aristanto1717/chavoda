import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const admin = require(path.resolve(process.cwd(), "backend/node_modules/firebase-admin"));

const PROJECT_ID = "pitalk-9eb51";
const COLLECTION_NAME = "voice_rooms";
const SEAT_COUNT = 10;

function parseArgs(args) {
  const options = { confirm: false, before: null, excludeNames: new Set(), excludeIds: new Set() };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--confirm") {
      options.confirm = true;
    } else if (arg === "--before") {
      const value = args[index + 1];
      if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error("--before requires a date in YYYY-MM-DD format.");
      }
      const date = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new Error("--before requires a valid calendar date.");
      }
      options.before = date;
      index += 1;
    } else if (arg === "--exclude-name" || arg === "--exclude-id") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value.`);
      }
      (arg === "--exclude-name" ? options.excludeNames : options.excludeIds).add(value);
      index += 1;
    } else if (arg === "--help") {
      console.log("Usage: node scripts/cleanup-legacy-voice-rooms.mjs [--confirm] [--before YYYY-MM-DD] [--exclude-name <name>] [--exclude-id <id>]");
      console.log("Exclusion flags may be repeated.");
      console.log("Default mode is dry-run. Only voice_rooms documents are considered.");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function isLegacyRoom(data) {
  const hasSeatCount = Object.hasOwn(data, "seatCount");
  const hasSeats = Object.hasOwn(data, "seats");
  return !hasSeatCount || !hasSeats || (typeof data.seatCount === "number" && data.seatCount < SEAT_COUNT);
}

function toDate(value) {
  if (value && typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function displayDate(value) {
  const date = toDate(value);
  return date ? date.toISOString() : "(missing)";
}

const options = parseArgs(process.argv.slice(2));
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS to a Firebase service-account file path.");
}

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: PROJECT_ID
});

const db = admin.firestore();
const snapshot = await db.collection(COLLECTION_NAME).get();
const legacyCandidates = snapshot.docs.filter((document) => {
  const data = document.data();
  if (!isLegacyRoom(data)) return false;
  if (!options.before) return true;
  const createdAt = toDate(data.createdAt);
  return createdAt !== null && createdAt < options.before;
});
const excluded = legacyCandidates.filter((document) => {
  const name = document.data().name;
  return options.excludeIds.has(document.id)
    || (typeof name === "string" && options.excludeNames.has(name));
});
const excludedIds = new Set(excluded.map((document) => document.id));
const candidates = legacyCandidates.filter((document) => !excludedIds.has(document.id));

console.log(`Project: ${PROJECT_ID}`);
console.log(`Collection: ${COLLECTION_NAME}`);
console.log(`Mode: ${options.confirm ? "CONFIRM (deleting)" : "DRY-RUN (no changes)"}`);
if (options.before) console.log(`Created before (UTC): ${options.before.toISOString().slice(0, 10)}`);
console.log(`Excluded ${excluded.length} legacy voice room(s).`);

for (const document of candidates) {
  const data = document.data();
  const name = typeof data.name === "string" ? data.name : "(unnamed)";
  console.log(`id=${document.id} | name=${JSON.stringify(name)} | createdAt=${displayDate(data.createdAt)} | fields=${Object.keys(data).length}`);
}

console.log(`${options.confirm ? "Deleting" : "Would delete"} ${candidates.length} legacy voice room(s).`);

if (!options.confirm) {
  console.log("Dry-run complete. Re-run with --confirm to delete these documents and their subcollections.");
} else {
  let deleted = 0;
  for (const document of candidates) {
    await db.recursiveDelete(document.ref);
    deleted += 1;
    console.log(`Deleted voice_rooms/${document.id}`);
  }
  console.log(`Deleted ${deleted} legacy voice room(s).`);
}

await admin.app().delete();
