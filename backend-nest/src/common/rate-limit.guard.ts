import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export const RATE_LIMIT_KEY = 'rate_limit_options';
export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_KEY, options);

interface Bucket {
  timestamps: number[];
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    const forwardedFor = req.headers?.['x-forwarded-for'];
    const clientIp = Array.isArray(forwardedFor)
      ? forwardedFor[0]
      : typeof forwardedFor === 'string'
        ? forwardedFor.split(',')[0].trim()
        : req.ip || req.socket?.remoteAddress || 'unknown';

    const routeKey = `${context.getClass().name}:${context.getHandler().name}:${clientIp}`;
    const now = Date.now();
    const windowStart = now - options.windowMs;

    const bucket = this.buckets.get(routeKey) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

    if (bucket.timestamps.length >= options.limit) {
      const oldestInWindow = bucket.timestamps[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestInWindow + options.windowMs - now) / 1000),
      );
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      throw new HttpException(
        `Too many requests. Please wait ${retryAfterSeconds}s and try again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.timestamps.push(now);
    this.buckets.set(routeKey, bucket);

    // Opportunistic cleanup to keep memory bounded
    if (this.buckets.size > 5000) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.timestamps.every((ts) => ts <= windowStart)) {
          this.buckets.delete(k);
        }
      }
    }

    return true;
  }
}
