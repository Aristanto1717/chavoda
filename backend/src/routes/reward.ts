import { Router, type Response } from "express";
import { requireAuth } from "../middleware/auth.js";
import { REWARD_RULES } from "../services/rewardRulesService.js";

const router = Router();

router.get("/rules", requireAuth, (_req, res: Response) => {
  res.json(REWARD_RULES);
});

export default router;
