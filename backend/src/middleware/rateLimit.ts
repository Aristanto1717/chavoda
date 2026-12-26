import type { NextFunction, Request, Response } from "express";

interface Bucket { count: number; resetAt: number }

export interface RateLimitConsumeResult {
  allowed: boolean;
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitConsumeResult>;
}

export type RateLimiterMiddleware = (req: Request, res: Response, next: NextFunction) => void | Promise<void>;

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, Bucket>();

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitConsumeResult> {
    const now = Date.now();
    const existing = this.buckets.get(key);
    const bucket = existing && existing.resetAt > now
      ? existing
      : { count: 0, resetAt: now + windowMs };

    bucket.count += 1;
    this.buckets.set(key, bucket);

    return {
      allowed: bucket.count <= limit,
      count: bucket.count,
      resetAt: bucket.resetAt
    };
  }
}

export const inMemoryRateLimitStore = new InMemoryRateLimitStore();

export function createRateLimiter(
  limit: number,
  windowMs: number,
  keyPart: (req: Request) => string,
  store: RateLimitStore = inMemoryRateLimitStore
): RateLimiterMiddleware {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const key = `${req.method}:${req.baseUrl}${req.path}:${keyPart(req)}`;
    const result = await store.consume(key, limit, windowMs);

    if (!result.allowed) {
      const retryAfter = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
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
