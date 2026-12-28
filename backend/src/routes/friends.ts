import { Router, type Response } from "express";
import { z } from "zod";
import { db, FieldValue } from "../lib/firebaseAdmin.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

const router = Router();

function requestId(fromUid: string, toUid: string): string {
  return `${fromUid}_${toUid}`;
}

router.post("/requests", requireAuth, async (req, res: Response) => {
  const schema = z.object({ friendUid: z.string().trim().min(1).max(128) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid friend request", code: "VALIDATION_ERROR" });
    return;
  }

  const authedReq = req as AuthedRequest;
  const friendUid = parsed.data.friendUid;
  if (friendUid === authedReq.user.uid) {
    res.status(400).json({ error: "Cannot add yourself as a friend", code: "SELF_FRIEND" });
    return;
  }

  try {
    const [profile, friendProfile, existingFriend, reverseRequest] = await Promise.all([
      db.collection("users").doc(authedReq.user.uid).get(),
      db.collection("users").doc(friendUid).get(),
      db.collection("friendships").doc(authedReq.user.uid).collection("friends").doc(friendUid).get(),
      db.collection("friend_requests").doc(requestId(friendUid, authedReq.user.uid)).get()
    ]);
    if (!profile.exists || !friendProfile.exists) {
      res.status(404).json({ error: "User not found", code: "USER_NOT_FOUND" });
      return;
    }
    if (existingFriend.exists) {
      res.json({ ok: true, status: "friends", idempotent: true });
      return;
    }
    if (reverseRequest.exists) {
      const reverseData = reverseRequest.data() as FirebaseFirestore.DocumentData;
      if (reverseData.status === "pending") {
        res.json({ ok: true, status: "pending", requestId: reverseRequest.id, idempotent: true });
        return;
      }
      if (reverseData.status === "accepted") {
        res.json({ ok: true, status: "friends", idempotent: true });
        return;
      }
      if (reverseData.status === "rejected") {
        res.json({ ok: true, status: "rejected", requestId: reverseRequest.id, idempotent: true });
        return;
      }
    }

    const id = requestId(authedReq.user.uid, friendUid);
    const reference = db.collection("friend_requests").doc(id);
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(reference);
      if (existing.exists) {
        const existingStatus = existing.data()?.status;
        if (existingStatus === "pending" || existingStatus === "accepted" || existingStatus === "rejected") return;
      }
      const reverseReference = db.collection("friend_requests").doc(requestId(friendUid, authedReq.user.uid));
      const reverse = await transaction.get(reverseReference);
      if (reverse.exists && reverse.data()?.status === "pending") return;
      transaction.set(reference, {
        id,
        fromUid: authedReq.user.uid,
        toUid: friendUid,
        status: "pending",
        createdAt: FieldValue.serverTimestamp()
      });
    });
    res.json({ ok: true, status: "pending", requestId: id, idempotent: false });
  } catch {
    res.status(500).json({ error: "Unable to send friend request", code: "FRIEND_REQUEST_FAILED" });
  }
});

router.post("/requests/:id/accept", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const reference = db.collection("friend_requests").doc(id);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw Object.assign(new Error("Friend request not found"), { status: 404 });
      const request = snapshot.data() as FirebaseFirestore.DocumentData;
      if (request.toUid !== authedReq.user.uid) throw Object.assign(new Error("Friend request forbidden"), { status: 403 });
      if (request.status !== "pending") throw Object.assign(new Error("Friend request is no longer pending"), { status: 409 });
      const now = FieldValue.serverTimestamp();
      transaction.set(db.collection("friendships").doc(request.fromUid).collection("friends").doc(request.toUid), {
        uid: request.toUid,
        createdAt: now
      });
      transaction.set(db.collection("friendships").doc(request.toUid).collection("friends").doc(request.fromUid), {
        uid: request.fromUid,
        createdAt: now
      });
      transaction.update(reference, { status: "accepted", respondedAt: now });
    });
    res.json({ ok: true, status: "accepted", requestId: id });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    res.status(status >= 400 && status <= 599 ? status : 500).json({
      error: error instanceof Error ? error.message : "Unable to accept friend request"
    });
  }
});

router.post("/requests/:id/reject", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const reference = db.collection("friend_requests").doc(id);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists) throw Object.assign(new Error("Friend request not found"), { status: 404 });
      const request = snapshot.data() as FirebaseFirestore.DocumentData;
      if (request.toUid !== authedReq.user.uid) throw Object.assign(new Error("Friend request forbidden"), { status: 403 });
      if (request.status !== "pending") throw Object.assign(new Error("Friend request is no longer pending"), { status: 409 });
      transaction.update(reference, { status: "rejected", respondedAt: FieldValue.serverTimestamp() });
    });
    res.json({ ok: true, status: "rejected", requestId: id });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    res.status(status >= 400 && status <= 599 ? status : 500).json({
      error: error instanceof Error ? error.message : "Unable to reject friend request"
    });
  }
});

router.delete("/:uid", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const friendUid = Array.isArray(req.params.uid) ? req.params.uid[0] : req.params.uid;
  if (!friendUid || friendUid === authedReq.user.uid) {
    res.status(400).json({ error: "Invalid friend UID", code: "INVALID_FRIEND" });
    return;
  }
  try {
    await db.runTransaction(async (transaction) => {
      const ownRef = db.collection("friendships").doc(authedReq.user.uid).collection("friends").doc(friendUid);
      const otherRef = db.collection("friendships").doc(friendUid).collection("friends").doc(authedReq.user.uid);
      const [own, other] = await Promise.all([transaction.get(ownRef), transaction.get(otherRef)]);
      if (!own.exists && !other.exists) {
        throw Object.assign(new Error("Friendship not found"), { status: 404 });
      }
      if (own.exists) transaction.delete(ownRef);
      if (other.exists) transaction.delete(otherRef);
    });
    res.json({ ok: true, removedUid: friendUid });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: number }).status)
      : 500;
    res.status(status >= 400 && status <= 599 ? status : 500).json({
      error: error instanceof Error ? error.message : "Unable to remove friend"
    });
  }
});

router.get("/", requireAuth, async (req, res: Response) => {
  const authedReq = req as AuthedRequest;
  const filterSchema = z.object({
    gender: z.enum(["male", "female", "any"]).default("any"),
    minAge: z.coerce.number().int().min(13).max(100).optional(),
    maxAge: z.coerce.number().int().min(13).max(100).optional()
  }).refine((value) => value.minAge === undefined || value.maxAge === undefined || value.minAge <= value.maxAge, {
    message: "Minimum age must not exceed maximum age."
  });
  const filters = filterSchema.safeParse(req.query);
  if (!filters.success) {
    res.status(400).json({ error: "Invalid friend filters", code: "VALIDATION_ERROR", details: filters.error.flatten() });
    return;
  }
  try {
    const [friendsSnapshot, incomingSnapshot, outgoingSnapshot] = await Promise.all([
      db.collection("friendships").doc(authedReq.user.uid).collection("friends").limit(100).get(),
      db.collection("friend_requests").where("toUid", "==", authedReq.user.uid).where("status", "==", "pending").limit(100).get(),
      db.collection("friend_requests").where("fromUid", "==", authedReq.user.uid).where("status", "==", "pending").limit(100).get()
    ]);

    const currentYear = new Date().getFullYear();
    const allFriends = await Promise.all(friendsSnapshot.docs.map(async (document) => {
      const profile = await db.collection("users").doc(document.id).get();
      const data = profile.exists ? profile.data() as FirebaseFirestore.DocumentData : {};
      const birthYear = typeof data.birthYear === "number" && Number.isInteger(data.birthYear)
        && data.birthYear >= 1900 && data.birthYear <= currentYear
        ? data.birthYear
        : null;
      return {
        uid: document.id,
        displayName: typeof data.displayName === "string" && data.displayName.trim() ? data.displayName.trim() : "Chavoda User",
        photoURL: typeof data.photoURL === "string" ? data.photoURL : "",
        gender: data.gender === "male" || data.gender === "female" || data.gender === "other" ? data.gender : null,
        age: birthYear === null ? null : currentYear - birthYear,
        bio: typeof data.bio === "string" ? data.bio : ""
      };
    }));
    const friends = allFriends.filter((friend) => {
      if (filters.data.gender !== "any" && friend.gender !== filters.data.gender) return false;
      if ((filters.data.minAge !== undefined || filters.data.maxAge !== undefined) && friend.age === null) return false;
      if (filters.data.minAge !== undefined && friend.age !== null && friend.age < filters.data.minAge) return false;
      if (filters.data.maxAge !== undefined && friend.age !== null && friend.age > filters.data.maxAge) return false;
      return true;
    });
    res.json({
      friends,
      incoming: incomingSnapshot.docs.map((document) => ({ id: document.id, ...document.data() })),
      outgoing: outgoingSnapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
    });
  } catch {
    res.status(500).json({ error: "Unable to retrieve friends", code: "FRIENDS_READ_FAILED" });
  }
});

export default router;
