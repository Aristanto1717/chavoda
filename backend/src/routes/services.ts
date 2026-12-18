import { Router, type Response } from "express";
import { requireAuth } from "../middleware/auth.js";
import { adapterStatus } from "../services/adapters/index.js";

const router = Router();

router.get("/status", requireAuth, (_req, res: Response) => {
  res.status(200).json(adapterStatus);
});

export default router;
