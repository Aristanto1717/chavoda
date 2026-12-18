import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export interface RequestContext extends Request {
  requestId: string;
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const headerRequestId = req.header("x-request-id")?.trim();
  const requestId = headerRequestId && /^[A-Za-z0-9._:-]{8,128}$/.test(headerRequestId)
    ? headerRequestId
    : randomUUID();

  (req as RequestContext).requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
}
