import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Gives every request an ID, returned as X-Request-Id and present in its log lines. An ID sent by
 * the client is ignored, so nobody can forge or pollute log entries.
 */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  req.id = randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}
