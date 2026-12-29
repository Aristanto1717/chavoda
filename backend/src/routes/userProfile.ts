import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

const router = Router();
const currentYear = new Date().getFullYear();
const genderSchema = z.enum(["male", "female", "other"]);
const genderPreferenceSchema = z.enum(["male", "female", "any"]);
const ageRangeSchema = z.object({
  min: z.number().int().min(13).max(100),
  max: z.number().int().min(13).max(100)
}).refine((value) => value.min <= value.max, { message: "Minimum age must not exceed maximum age." });

function profileResponse(uid: string, data: FirebaseFirestore.DocumentData) {
  return {
    uid,
    displayName: typeof data.displayName === "string" ? data.displayName : "",
    username: typeof data.username === "string" ? data.username : "",
    photoURL: typeof data.photoURL === "string" ? data.photoURL : "",
    bio: typeof data.bio === "string" ? data.bio : "",
    statusMessage: typeof data.statusMessage === "string" ? data.statusMessage : "",
    interests: Array.isArray(data.interests)
      ? data.interests.filter((interest: unknown): interest is string => typeof interest === "string").slice(0, 12)
      : [],
    gender: genderSchema.safeParse(data.gender).success ? data.gender : null,
    birthYear: typeof data.birthYear === "number" ? data.birthYear : null,
    createdAt: data.createdAt ?? null,
    ageRangePreference: ageRangeSchema.safeParse(data.ageRangePreference).success ? data.ageRangePreference : null,
    genderPreference: genderPreferenceSchema.safeParse(data.genderPreference).success ? data.genderPreference : null,
    isDiscoverable: data.isDiscoverable !== false
  };
}

function publicProfileResponse(uid: string, data: FirebaseFirestore.DocumentData) {
  const age = typeof data.birthYear === "number"
    && Number.isInteger(data.birthYear)
    && data.birthYear >= 1900
    && data.birthYear <= currentYear
    ? currentYear - data.birthYear
    : null;
  return {
    uid,
    displayName: typeof data.displayName === "string" && data.displayName.trim() ? data.displayName.trim() : "Chavoda User",
    photoURL: typeof data.photoURL === "string" ? data.photoURL : "",
    gender: genderSchema.safeParse(data.gender).success ? data.gender : null,
    age,
    bio: typeof data.bio === "string" ? data.bio : ""
  };
}

router.get("/:uid/public", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const uid = typeof req.params.uid === "string" ? req.params.uid.trim() : "";
  if (!uid || uid.length > 128) {
    res.status(400).json({ error: "Invalid profile ID", code: "VALIDATION_ERROR" });
    return;
  }
  try {
    const snapshot = await db.collection("users").doc(uid).get();
    if (!snapshot.exists) {
      res.status(404).json({ error: "Public profile not found", code: "PROFILE_NOT_FOUND" });
      return;
    }
    const data = snapshot.data() as FirebaseFirestore.DocumentData;
    if (uid !== authedReq.user.uid && data.isDiscoverable !== true) {
      res.status(404).json({ error: "Public profile not found", code: "PROFILE_NOT_FOUND" });
      return;
    }
    res.json(publicProfileResponse(snapshot.id, data));
  } catch {
    res.status(500).json({ error: "Unable to retrieve public profile", code: "PROFILE_READ_FAILED" });
  }
});

router.get("/me", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    const snapshot = await db.collection("users").doc(authedReq.user.uid).get();
    if (!snapshot.exists) {
      res.status(404).json({ error: "Profile not initialized", code: "PROFILE_NOT_FOUND" });
      return;
    }
    res.json(profileResponse(snapshot.id, snapshot.data() as FirebaseFirestore.DocumentData));
  } catch {
    res.status(500).json({ error: "Unable to retrieve profile", code: "PROFILE_READ_FAILED" });
  }
});

const patchSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  username: z.string().trim().regex(/^[a-zA-Z0-9_.]{3,30}$/).optional(),
  country: z.string().trim().length(2).optional(),
  language: z.string().trim().min(2).max(10).optional(),
  gender: genderSchema.nullable().optional(),
  birthYear: z.number().int().min(1900).max(currentYear).nullable().optional(),
  ageRangePreference: ageRangeSchema.nullable().optional(),
  genderPreference: genderPreferenceSchema.nullable().optional(),
  bio: z.string().trim().max(240).optional(),
  statusMessage: z.string().trim().max(80).optional(),
  interests: z.array(z.string().trim().min(1).max(24)).max(12).optional(),
  isDiscoverable: z.boolean().optional()
}).strict().refine((value) => Object.keys(value).length > 0, { message: "At least one profile field is required." });

router.patch("/me", requireAuth, async (req, res: Response) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid profile update", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  const authedReq = req as AuthedRequest;
  try {
    const reference = db.collection("users").doc(authedReq.user.uid);
    const snapshot = await reference.get();
    if (!snapshot.exists) {
      res.status(404).json({ error: "Profile not initialized", code: "PROFILE_NOT_FOUND" });
      return;
    }
    await reference.update({ ...parsed.data, updatedAt: FieldValue.serverTimestamp() });
    const updated = await reference.get();
    res.json(profileResponse(updated.id, updated.data() as FirebaseFirestore.DocumentData));
  } catch {
    res.status(500).json({ error: "Unable to update profile", code: "PROFILE_UPDATE_FAILED" });
  }
});

export default router;
