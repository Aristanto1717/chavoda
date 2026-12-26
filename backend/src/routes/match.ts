import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

const router = Router();
const ageRangeSchema = z.object({
  min: z.number().int().min(13).max(100),
  max: z.number().int().min(13).max(100)
}).refine((value) => value.min <= value.max, { message: "Minimum age must not exceed maximum age." });
const joinSchema = z.object({
  genderPreference: z.enum(["male", "female", "any"]).optional(),
  ageRange: ageRangeSchema.nullable().optional()
}).strict();

type MatchGender = "male" | "female" | "other" | null;
type GenderPreference = "male" | "female" | "any";
type AgeRange = { min: number; max: number };

function isMatchGender(value: unknown): value is MatchGender {
  return value === "male" || value === "female" || value === "other" || value === null;
}

function birthYearValue(value: unknown): number | null {
  const year = new Date().getFullYear();
  return typeof value === "number" && Number.isInteger(value) && value >= 1900 && value <= year ? value : null;
}

function ageRangeValue(value: unknown): AgeRange | null {
  const parsed = ageRangeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function ageFits(range: AgeRange | null, birthYear: number | null): boolean {
  if (!range || birthYear === null) return true;
  const age = new Date().getFullYear() - birthYear;
  return age >= range.min && age <= range.max;
}

function genderFits(preference: GenderPreference, gender: MatchGender): boolean {
  return preference === "any" || gender === null || gender === preference;
}

function usersAreCompatible(
  current: { gender: MatchGender; birthYear: number | null; genderPreference: GenderPreference; ageRange: AgeRange | null },
  candidate: { gender: MatchGender; birthYear: number | null; genderPreference: GenderPreference; ageRange: AgeRange | null }
): boolean {
  return genderFits(current.genderPreference, candidate.gender)
    && genderFits(candidate.genderPreference, current.gender)
    && ageFits(current.ageRange, candidate.birthYear)
    && ageFits(candidate.ageRange, current.birthYear);
}

router.post("/join", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const parsed = joinSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid match preferences", code: "VALIDATION_ERROR", details: parsed.error.flatten() });
    return;
  }

  try {
    const userSnapshot = await db.collection("users").doc(authedReq.user.uid).get();
    const userData = userSnapshot.exists ? userSnapshot.data() as FirebaseFirestore.DocumentData : {};
    if (userData.isDiscoverable === false) {
      res.status(403).json({ error: "Enable discoverability before joining random match", code: "MATCH_DISCOVERABILITY_DISABLED" });
      return;
    }
    const gender: MatchGender = isMatchGender(userData.gender) ? userData.gender : null;
    const birthYear = birthYearValue(userData.birthYear);
    const savedGenderPreference = userData.genderPreference === "male" || userData.genderPreference === "female"
      ? userData.genderPreference as GenderPreference
      : "any";
    const savedAgeRange = ageRangeValue(userData.ageRangePreference);
    const genderPreference = parsed.data.genderPreference ?? savedGenderPreference;
    const ageRange = parsed.data.ageRange === undefined ? savedAgeRange : parsed.data.ageRange;
    const preferences = { gender, birthYear, genderPreference, ageRange };
    const displayName = typeof userData.displayName === "string" && userData.displayName.trim()
      ? userData.displayName.trim()
      : "Chavoda User";
    const ownQueueRef = db.collection("match_queue").doc(authedReq.user.uid);
    const waiting = await db.collection("match_queue")
      .where("status", "==", "waiting")
      .orderBy("joinedAt", "asc")
      .limit(250)
      .get();

    const partner = waiting.docs.find((document) => {
      if (document.id === authedReq.user.uid) return false;
      const candidate = document.data() as FirebaseFirestore.DocumentData;
      if (candidate.isDiscoverable === false) return false;
      const candidateGender: MatchGender = isMatchGender(candidate.gender) ? candidate.gender : null;
      return usersAreCompatible(preferences, {
        gender: candidateGender,
        birthYear: birthYearValue(candidate.birthYear),
        genderPreference: candidate.genderPreference === "male" || candidate.genderPreference === "female"
          ? candidate.genderPreference
          : "any",
        ageRange: ageRangeValue(candidate.ageRange)
      });
    });

    const now = FieldValue.serverTimestamp();
    const waitingQueueEntry = (joinedAt: unknown) => ({
      uid: authedReq.user.uid,
      displayName,
      gender,
      birthYear,
      isDiscoverable: userData.isDiscoverable !== false,
      genderPreference,
      ageRange,
      joinedAt,
      status: "waiting"
    });

    if (!partner) {
      const result = await db.runTransaction(async (transaction) => {
        const ownSnapshot = await transaction.get(ownQueueRef);
        const ownData = ownSnapshot.exists ? ownSnapshot.data() as FirebaseFirestore.DocumentData : {};
        if (ownData.status === "matched" && typeof ownData.roomId === "string") {
          return { status: "matched" as const, roomId: ownData.roomId };
        }
        transaction.set(ownQueueRef, waitingQueueEntry(ownData.status === "waiting" ? ownData.joinedAt : now));
        return { status: "waiting" as const };
      });
      res.json(result);
      return;
    }

    const roomRef = db.collection("voice_rooms").doc();
    const partnerMemberRef = roomRef.collection("members").doc(partner.id);
    const userMemberRef = roomRef.collection("members").doc(authedReq.user.uid);

    const result = await db.runTransaction(async (transaction) => {
      const partnerQueueRef = db.collection("match_queue").doc(partner.id);
      const [ownSnapshot, partnerSnapshot] = await Promise.all([
        transaction.get(ownQueueRef),
        transaction.get(partnerQueueRef)
      ]);
      const ownData = ownSnapshot.exists ? ownSnapshot.data() as FirebaseFirestore.DocumentData : {};
      if (ownData.status === "matched" && typeof ownData.roomId === "string") {
        return { status: "matched" as const, roomId: ownData.roomId };
      }
      if (!partnerSnapshot.exists || partnerSnapshot.data()?.status !== "waiting") {
        transaction.set(ownQueueRef, waitingQueueEntry(ownData.status === "waiting" ? ownData.joinedAt : now));
        return { status: "waiting" as const };
      }

      const partnerData = partnerSnapshot.data() as FirebaseFirestore.DocumentData;
      const partnerGender: MatchGender = isMatchGender(partnerData.gender) ? partnerData.gender : null;
      const compatible = usersAreCompatible(preferences, {
        gender: partnerGender,
        birthYear: birthYearValue(partnerData.birthYear),
        genderPreference: partnerData.genderPreference === "male" || partnerData.genderPreference === "female"
          ? partnerData.genderPreference
          : "any",
        ageRange: ageRangeValue(partnerData.ageRange)
      });
      if (!compatible) {
        transaction.set(ownQueueRef, waitingQueueEntry(ownData.status === "waiting" ? ownData.joinedAt : now));
        return { status: "waiting" as const };
      }

      const room = {
        id: roomRef.id,
        name: "Random Match",
        topic: "Voice match acak",
        category: "random",
        hostId: authedReq.user.uid,
        hostName: displayName,
        listenerCount: 2,
        isLive: true,
        createdAt: now,
        updatedAt: now
      };
      transaction.set(roomRef, room);
      transaction.set(partnerMemberRef, { uid: partner.id, joinedAt: now });
      transaction.set(userMemberRef, { uid: authedReq.user.uid, joinedAt: now });
      transaction.update(partnerQueueRef, {
        status: "matched",
        roomId: roomRef.id
      });
      transaction.set(ownQueueRef, {
        ...waitingQueueEntry(now),
        status: "matched",
        roomId: roomRef.id
      });
      return { status: "matched" as const, roomId: roomRef.id };
    });

    res.json(result);
  } catch {
    res.status(500).json({ error: "Unable to join random match." });
  }
});

router.get("/status", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const snapshot = await db.collection("match_queue").doc(authedReq.user.uid).get();
  if (!snapshot.exists) {
    res.json({ status: "idle" });
    return;
  }
  const queue = snapshot.data() as FirebaseFirestore.DocumentData;
  if (queue.status === "matched") {
    res.json({ status: "matched", roomId: typeof queue.roomId === "string" ? queue.roomId : undefined });
    return;
  }
  res.json({ status: "waiting" });
});

router.post("/leave", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  try {
    await db.runTransaction(async (transaction) => {
      const queueRef = db.collection("match_queue").doc(authedReq.user.uid);
      const queueSnapshot = await transaction.get(queueRef);
      if (!queueSnapshot.exists) return;
      const queue = queueSnapshot.data() as FirebaseFirestore.DocumentData;
      if (typeof queue.roomId === "string") {
        const roomRef = db.collection("voice_rooms").doc(queue.roomId);
        const membershipRef = roomRef.collection("members").doc(authedReq.user.uid);
        const [roomSnapshot, membershipSnapshot] = await Promise.all([
          transaction.get(roomRef),
          transaction.get(membershipRef)
        ]);
        if (roomSnapshot.exists && membershipSnapshot.exists) {
          const room = roomSnapshot.data() as FirebaseFirestore.DocumentData;
          transaction.update(roomRef, {
            listenerCount: Math.max(0, (typeof room.listenerCount === "number" ? room.listenerCount : 0) - 1),
            updatedAt: FieldValue.serverTimestamp()
          });
          transaction.delete(membershipRef);
        }
      }
      transaction.delete(queueRef);
    });
    res.json({ ok: true, status: "idle" });
  } catch {
    res.status(500).json({ error: "Unable to leave random match." });
  }
});

export default router;
