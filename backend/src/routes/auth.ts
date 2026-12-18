import { Router } from "express";
import type { Response } from "express";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { ensureUserProfile } from "../services/userService.js";
import { awardDailyLogin } from "../services/rewardRulesService.js";
import { notifyUser } from "./notifications.js";
import { authProfileRateLimit } from "../middleware/rateLimit.js";

const router = Router();

router.post("/profile", requireAuth, authProfileRateLimit, async (req, res: Response) => {
  try {
    const authedReq = req as AuthedRequest;
    const result = await ensureUserProfile(authedReq.user);
    const award = await awardDailyLogin({ uid: authedReq.user.uid });
    if (typeof award === "object" && award !== null && !("duplicated" in award)) {
      await notifyUser(authedReq.user.uid, {
        title: "Reward harian diterima",
        body: "Kamu mendapat 2 reward dari login harian.",
        data: { type: "daily_login" }
      });
    }
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to initialize profile";
    res.status(500).json({ error: message });
  }
});

export default router;
