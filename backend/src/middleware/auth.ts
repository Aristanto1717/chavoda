import type { NextFunction, Request, Response } from "express";
import { auth, db } from "../lib/firebaseAdmin.js";

export interface AuthedRequest extends Request {
  user: {
    uid: string;
    email?: string;
    name?: string;
    picture?: string;
  };
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuth(req, res, async () => {
    const authedReq = req as AuthedRequest;
    try {
      const user = await db.collection("users").doc(authedReq.user.uid).get();
      if (!user.exists || user.data()?.role !== "admin") {
        res.status(403).json({ error: "Admin role required" });
        return;
      }
      next();
    } catch {
      res.status(500).json({ error: "Unable to verify admin role" });
    }
  });
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authorization = req.header("authorization") ?? "";
  const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const token = bearerMatch?.[1]?.trim() ?? "";

  if (!token) {
    res.status(401).json({ error: "Missing bearer token" });
    return;
  }

  try {
    const decoded = await auth.verifyIdToken(token);
    (req as AuthedRequest).user = {
      uid: decoded.uid,
      email: typeof decoded.email === "string" ? decoded.email : undefined,
      name: typeof decoded.name === "string" ? decoded.name : undefined,
      picture: typeof decoded.picture === "string" ? decoded.picture : undefined
    };
    next();
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "auth/unknown-error";
    console.warn("[auth] Firebase ID token rejected; code:", errorCode);
    res.status(401).json({ error: "Invalid Firebase ID token" });
  }
}
