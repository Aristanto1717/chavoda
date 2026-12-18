import type { NextFunction, Request, Response } from "express";

interface Bucket { count: number; resetAt: number }

const buckets = new Map<string, Bucket>();

export function createRateLimiter(limit: number, windowMs: number, keyPart: (req: Request) => string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${req.method}:${req.baseUrl}${req.path}:${keyPart(req)}`;
    const existing = buckets.get(key);
    const bucket = existing && existing.resetAt > now
      ? existing
      : { count: 0, resetAt: now + windowMs };

    bucket.count += 1;
    buckets.set(key, bucket);

    if (bucket.count > limit) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429).json({ error: "Too many requests", code: "RATE_LIMITED", retryAfter });
      return;
    }

    next();
  };
}

export const globalRateLimit = createRateLimiter(120, 60_000, (req) => req.ip || req.socket.remoteAddress || "unknown-ip");

export function authProfileRateLimit(req: Request, res: Response, next: NextFunction): void {
  const uid = (req as Request & { user?: { uid?: string } }).user?.uid;
  const keyPart = uid ? `uid:${uid}` : `ip:${req.ip || req.socket.remoteAddress || "unknown-ip"}`;
  createRateLimiter(30, 60_000, () => keyPart)(req, res, next);
}

export function financialRateLimit(req: Request, res: Response, next: NextFunction): void {
  const uid = (req as Request & { user?: { uid?: string } }).user?.uid;
  const keyPart = uid ? `uid:${uid}` : `ip:${req.ip || req.socket.remoteAddress || "unknown-ip"}`;
  createRateLimiter(20, 60_000, () => keyPart)(req, res, next);
}
