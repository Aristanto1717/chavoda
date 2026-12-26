import { Router, type Response } from "express";
import { z } from "zod";
import { db } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

const router = Router();
const ageFilterSchema = z.object({
  gender: z.enum(["male", "female", "any"]).default("any"),
  minAge: z.coerce.number().int().min(13).max(100).optional(),
  maxAge: z.coerce.number().int().min(13).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().trim().min(1).max(128).optional(),
  q: z.string().trim().max(80).optional()
}).refine((value) => value.minAge === undefined || value.maxAge === undefined || value.minAge <= value.maxAge, {
  message: "Minimum age must not exceed maximum age."
});

function calculatedAge(birthYear: unknown, year: number): number | null {
  if (typeof birthYear !== "number" || !Number.isInteger(birthYear) || birthYear < 1900 || birthYear > year) return null;
  return year - birthYear;
}

function validGender(value: unknown): string | null {
  return value === "male" || value === "female" || value === "other" ? value : null;
}

router.get("/discover", requireAuth, async (req, res: Response) => {
  const parsed = ageFilterSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid discovery filters", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const authedReq = req as AuthedRequest;
  const filters = parsed.data;
  const year = new Date().getFullYear();
  try {
    let query = db.collection("users").where("isDiscoverable", "==", true);
    if (filters.gender !== "any") query = query.where("gender", "==", filters.gender);
    const hasAgeFilter = filters.minAge !== undefined || filters.maxAge !== undefined;
    if (filters.minAge !== undefined) query = query.where("birthYear", "<=", year - filters.minAge);
    if (filters.maxAge !== undefined) query = query.where("birthYear", ">=", year - filters.maxAge);
    query = hasAgeFilter ? query.orderBy("birthYear", "asc") : query.orderBy("createdAt", "desc");

    if (filters.cursor) {
      const cursor = await db.collection("users").doc(filters.cursor).get();
      if (!cursor.exists) {
        res.status(400).json({ error: "Invalid discovery cursor", code: "INVALID_CURSOR" });
        return;
      }
      query = query.startAfter(cursor);
    }

    const scanLimit = filters.q ? Math.min(filters.limit * 10, 250) : filters.limit + 1;
    const snapshot = await query.limit(scanLimit).get();
    const searchTerm = filters.q?.toLocaleLowerCase("id-ID");
    const users: Array<{
      uid: string;
      displayName: string;
      photoURL: string;
      gender: string | null;
      age: number | null;
      bio: string;
    }> = [];
    let lastScannedId: string | null = null;
    let hasMore = false;

    for (let index = 0; index < snapshot.docs.length; index += 1) {
      const document = snapshot.docs[index];
      lastScannedId = document.id;
      const data = document.data();
      if (document.id === authedReq.user.uid || data.isDiscoverable !== true) continue;

      const displayName = typeof data.displayName === "string" && data.displayName.trim()
        ? data.displayName.trim()
        : "Chavoda User";
      const username = typeof data.username === "string" ? data.username : "";
      if (searchTerm && ![displayName, username, document.id].some((value) => value.toLocaleLowerCase("id-ID").includes(searchTerm))) continue;

      users.push({
        uid: document.id,
        displayName,
        photoURL: typeof data.photoURL === "string" ? data.photoURL : "",
        gender: validGender(data.gender),
        age: calculatedAge(data.birthYear, year),
        bio: typeof data.bio === "string" ? data.bio : ""
      });
      if (users.length === filters.limit) {
        hasMore = index < snapshot.docs.length - 1 || snapshot.docs.length === scanLimit;
        break;
      }
    }
    if (!hasMore && snapshot.docs.length === scanLimit && lastScannedId) hasMore = true;
    res.json({ users, nextCursor: hasMore ? lastScannedId : null });
  } catch {
    res.status(500).json({ error: "Unable to discover users", code: "USER_DISCOVERY_FAILED" });
  }
});

export default router;
