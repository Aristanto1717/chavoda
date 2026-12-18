import { Router, type Response } from "express";
import { z } from "zod";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { getLeaderboard, getMyLeaderboardRank, type LeaderboardPeriod } from "../services/leaderboardService.js";

const router = Router();

const periodSchema = z.enum(["weekly", "monthly", "yearly"]);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);

router.get("/", requireAuth, async (req, res: Response) => {
  const period = periodSchema.safeParse(req.query.period ?? "weekly");
  const limit = limitSchema.safeParse(req.query.limit ?? 20);
  if (!period.success || !limit.success) {
    res.status(400).json({ error: "Invalid leaderboard parameters", details: {
      period: period.success ? undefined : period.error.flatten(),
      limit: limit.success ? undefined : limit.error.flatten()
    } });
    return;
  }

  try {
    const entries = await getLeaderboard({ period: period.data as LeaderboardPeriod, limit: limit.data });
    res.json(entries);
  } catch {
    res.status(500).json({ error: "Unable to retrieve leaderboard." });
  }
});

router.get("/me", requireAuth, async (req, res: Response) => {
  const period = periodSchema.safeParse(req.query.period ?? "weekly");
  if (!period.success) {
    res.status(400).json({ error: "Invalid leaderboard period", details: period.error.flatten() });
    return;
  }

  try {
    const authedReq = req as AuthedRequest;
    const entry = await getMyLeaderboardRank({ period: period.data as LeaderboardPeriod, uid: authedReq.user.uid });
    res.json(entry);
  } catch {
    res.status(500).json({ error: "Unable to retrieve leaderboard rank." });
  }
});

export default router;
