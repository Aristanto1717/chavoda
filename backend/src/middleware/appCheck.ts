import type { NextFunction, Request, Response } from "express";
import { getAppCheck } from "firebase-admin/app-check";

function appCheckEnabled(): boolean {
  return process.env.APP_CHECK_ENFORCE?.toLowerCase() === "true";
}

export async function verifyAppCheck(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!appCheckEnabled()) {
    next();
    return;
  }

  const token = req.header("X-Firebase-AppCheck")?.trim();
  if (!token) {
    res.status(401).json({ error: "App verification required", code: "APPCHECK_REQUIRED" });
    return;
  }

  try {
    await getAppCheck().verifyToken(token);
    next();
  } catch {
    res.status(401).json({ error: "App verification failed", code: "APPCHECK_INVALID" });
  }
}
