import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { z } from "zod";
import { auth, db, FieldValue } from "./lib/firebaseAdmin.js";
import authRoutes from "./routes/auth.js";
import giftRoutes from "./routes/gift.js";
import walletRoutes from "./routes/wallet.js";
import withdrawalRoutes from "./routes/withdrawal.js";
import servicesRoutes from "./routes/services.js";
import voiceRoutes from "./routes/voice.js";
import partyRoomRoutes from "./routes/partyRoom.js";
import matchRoutes from "./routes/match.js";
import notificationsRoutes from "./routes/notifications.js";
import rewardRulesRoutes from "./routes/reward.js";
import leaderboardRoutes from "./routes/leaderboard.js";
import piRoutes from "./routes/pi.js";
import auditRoutes from "./routes/audit.js";
import { globalRateLimit } from "./middleware/rateLimit.js";
import { requestContext, type RequestContext } from "./middleware/requestContext.js";
import { getMetricsSummary, metricsMiddleware } from "./services/metricsService.js";
import { requireAdmin } from "./middleware/auth.js";
import chatRoutes from "./routes/chat.js";
import eventsRoutes from "./routes/events.js";
import friendsRoutes from "./routes/friends.js";
import adminRoutes from "./routes/admin.js";
import userProfileRoutes from "./routes/userProfile.js";
import userDiscoveryRoutes from "./routes/userDiscovery.js";

const app = express();

app.use(requestContext);
app.use(metricsMiddleware);
app.use(globalRateLimit);
app.use(helmet());
app.use(express.json({ limit: "100kb" }));
app.use(cors({
  origin: (process.env.CORS_ORIGIN ?? process.env.ALLOWED_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
}));

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing bearer token" });

  try {
    res.locals.auth = await auth.verifyIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: "Invalid Firebase ID token" });
  }
}

app.get("/health", (_req, res) => res.json({ status: "ok", service: "chavoda" }));

app.get("/metrics", requireAdmin, async (_req, res: Response) => {
  try {
    res.status(200).json(await getMetricsSummary());
  } catch {
    res.status(500).json({ error: "Unable to retrieve metrics", code: "METRICS_READ_FAILED" });
  }
});

app.get("/version", requireAuth, (_req, res: Response) => {
  res.status(200).json({ version: process.env.APP_VERSION ?? "0.1.0" });
});

app.get("/ready", async (_req, res: Response) => {
  try {
    await db.collection("users").limit(1).get();
    res.status(200).json({ ready: true });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "unknown";
    const message = error instanceof Error ? error.message : "Firestore readiness check failed";
    console.error("[ready] Firestore check failed", { code, message });
    res.status(503).json({ ready: false });
  }
});

app.post("/api/auth/google", requireAuth, async (req, res) => {
  const schema = z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    photoURL: z.string().url().max(500).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid profile input" });

  const uid = res.locals.auth.uid as string;
  const claims = await auth.getUser(uid);
  const now = FieldValue.serverTimestamp();

  await db.runTransaction(async (tx) => {
    const userRef = db.collection("users").doc(uid);
    const walletRef = db.collection("wallets").doc(uid);
    const rewardRef = db.collection("reward_accounts").doc(uid);

    const [userSnap, walletSnap, rewardSnap] = await Promise.all([
      tx.get(userRef), tx.get(walletRef), tx.get(rewardRef)
    ]);

    if (!userSnap.exists) {
      tx.set(userRef, {
        uid,
        authProvider: "google",
        email: claims.email ?? "",
        displayName: parsed.data.displayName ?? claims.displayName ?? "Chavoda User",
        username: `chavoda_${uid.slice(0, 8)}`,
        photoURL: parsed.data.photoURL ?? claims.photoURL ?? "",
        bio: "",
        country: "",
        language: "id",
        role: "user",
        accountStatus: "active",
        verificationStatus: "unverified",
        piLinked: false,
        createdAt: now,
        lastActiveAt: now
      });
    } else {
      tx.update(userRef, { lastActiveAt: now });
    }

    if (!walletSnap.exists) {
      tx.set(walletRef, {
        uid,
        walletType: "internal",
        currency: "PI_CREDIT",
        giftCreditBalance: 0,
        giftCredit: 0,
        piAsset: "0.000000",
        withdrawableReward: 0,
        status: "active",
        createdAt: now,
        updatedAt: now
      });
    }

    if (!rewardSnap.exists) {
      tx.set(rewardRef, {
        uid,
        asset: "PI",
        minimumWithdrawal: 1,
        status: "active",
        updatedAt: now
      });
    }
  });

  res.status(200).json({ ok: true, uid });
});

app.get("/api/users/search", requireAuth, async (req, res) => {
  const uid = res.locals.auth.uid as string;
  const rawQuery = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const minAge = typeof req.query.minAge === "string" ? Number(req.query.minAge) : undefined;
  const maxAge = typeof req.query.maxAge === "string" ? Number(req.query.maxAge) : undefined;
  const gender = typeof req.query.gender === "string" ? req.query.gender : "any";
  if (!rawQuery) {
    res.json([]);
    return;
  }

  try {
    const snapshot = await db.collection("users").where("isDiscoverable", "==", true).limit(250).get();
    const currentYear = new Date().getFullYear();
    const matches = snapshot.docs
      .filter((document) => document.id !== uid)
      .map((document): FirebaseFirestore.DocumentData & { uid: string } => ({
        ...(document.data() as FirebaseFirestore.DocumentData),
        uid: document.id
      }))
      .filter((profile) => {
        if (profile.isDiscoverable !== true) return false;
        const displayName = typeof profile.displayName === "string" ? profile.displayName.toLowerCase() : "";
        const username = typeof profile.username === "string" ? profile.username.toLowerCase() : "";
        const matchesQuery = displayName.includes(rawQuery) || username.includes(rawQuery) || profile.uid.toLowerCase().includes(rawQuery);
        if (!matchesQuery) return false;
        if (gender !== "any" && profile.gender !== gender) return false;
        if (Number.isSafeInteger(minAge) || Number.isSafeInteger(maxAge)) {
          if (typeof profile.birthYear !== "number") return false;
          const age = currentYear - profile.birthYear;
          if (Number.isSafeInteger(minAge) && age < (minAge as number)) return false;
          if (Number.isSafeInteger(maxAge) && age > (maxAge as number)) return false;
        }
        return true;
      })
      .slice(0, 20)
      .map((profile) => ({
        uid: profile.uid,
        displayName: typeof profile.displayName === "string" && profile.displayName.trim()
          ? profile.displayName.trim()
          : "Chavoda User",
        photoURL: typeof profile.photoURL === "string" ? profile.photoURL : ""
      }));
    res.json(matches);
  } catch {
    res.status(500).json({ error: "Unable to search users", code: "USER_SEARCH_FAILED" });
  }
});

app.get("/api/users/me", requireAuth, async (_req, res) => {
  const uid = res.locals.auth.uid as string;
  const [userSnap, walletSnap] = await Promise.all([
    db.collection("users").doc(uid).get(),
    db.collection("wallets").doc(uid).get()
  ]);

  if (!userSnap.exists) return res.status(404).json({ error: "Profile not initialized" });
  res.json({
    user: userSnap.data(),
    wallet: walletSnap.exists ? walletSnap.data() : null
  });
});

app.post("/api/users/profile", requireAuth, async (req, res) => {
  const schema = z.object({
    displayName: z.string().trim().min(1).max(80),
    username: z.string().trim().regex(/^[a-zA-Z0-9_.]{3,30}$/),
    bio: z.string().trim().max(240).default(""),
    country: z.string().trim().length(2).optional(),
    language: z.string().trim().min(2).max(10).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const uid = res.locals.auth.uid as string;
  await db.collection("users").doc(uid).set({
    ...parsed.data,
    lastActiveAt: FieldValue.serverTimestamp()
  }, { merge: true });
  res.json({ ok: true });
});

app.use("/api/auth", authRoutes);
app.use("/api/gift", giftRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/reward", withdrawalRoutes);
app.use("/api/services", servicesRoutes);
app.use("/api/voice", voiceRoutes);
app.use("/api/party-rooms", partyRoomRoutes);
app.use("/api/match", matchRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/reward", rewardRulesRoutes);
app.use("/api/leaderboard", leaderboardRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/pi", piRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/events", eventsRoutes);
app.use("/api/friends", friendsRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/user", userProfileRoutes);
app.use("/api/users", userDiscoveryRoutes);

app.use((_req, res: Response) => res.status(404).json({ error: "Not found", code: "NOT_FOUND" }));

app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
  const requestId = (req as RequestContext).requestId;
  console.error(`[request:${requestId ?? "unknown"}] Unhandled error`, error instanceof Error ? error.message : "Unknown error");
  res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR", requestId });
});

const port = Number(process.env.PORT ?? 8080);
const host = "0.0.0.0";
console.log(`Chavoda API starting (PORT=${process.env.PORT ?? "unset"}, node=${process.version})`);
app.listen(port, host, (error?: Error) => {
  if (error) {
    console.error(`Chavoda API failed to listen on ${host}:${port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Chavoda API listening on http://${host}:${port}`);
});
