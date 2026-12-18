import { Router, type Response } from "express";
import { db } from "../lib/firebaseAdmin.js";
import { requireAdmin } from "../middleware/auth.js";

const router = Router();

router.get("/logs", requireAdmin, async (req, res: Response) => {
  try {
    const action = typeof req.query.action === "string" ? req.query.action : undefined;
    let query = db.collection("audit_logs").orderBy("createdAt", "desc").limit(50);
    if (action) query = db.collection("audit_logs").where("action", "==", action).orderBy("createdAt", "desc").limit(50);
    const snapshot = await query.get();
    res.json(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })));
  } catch {
    res.status(500).json({ error: "Unable to retrieve audit logs.", code: "AUDIT_READ_FAILED" });
  }
});

export default router;
