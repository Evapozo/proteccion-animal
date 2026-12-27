interface Bucket {
  count: number;
  pending: number;
  resetAt: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

type AttemptOutcome = 'success' | 'failure' | 'cancel';

type Reservation =
  | {
      readonly allowed: false;
      readonly retryAfterSeconds: number;
    }
  | {
      readonly allowed: true;
      readonly retryAfterSeconds: number;
      finish(outcome: AttemptOutcome): void;
    };

const MAX_TRACKED_KEYS = 5000;

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly windowMs: number) {}

  check(key: string, max: number): RateLimitResult {
    const now = Date.now();
    const bucket = this.currentBucket(key, now);

    if (bucket === undefined) {
      return { allowed: false, retryAfterSeconds: 1 };
    }

    return this.evaluate(bucket, max, now);
  }

  consume(key: string, max: number): RateLimitResult {
    const now = Date.now();
    const bucket = this.currentBucket(key, now);

    if (bucket === undefined) {
      return { allowed: false, retryAfterSeconds: 1 };
    }

    const result = this.evaluate(bucket, max, now);

    if (result.allowed) {
      bucket.count++;
    }

    return result;
  }

  reserve(key: string, max: number): Reservation {
    const now = Date.now();
    const bucket = this.currentBucket(key, now);

    if (bucket === undefined) {
      return { allowed: false, retryAfterSeconds: 1 };
    }

    const result = this.evaluate(bucket, max, now);

    if (!result.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: result.retryAfterSeconds,
      };
    }

    // Reservar el intento antes de las operaciones asíncronas.
    bucket.pending++;

    let finished = false;

    return {
      allowed: true,
      retryAfterSeconds: 0,

      finish: (outcome: AttemptOutcome): void => {
        if (finished) return;
        finished = true;

        bucket.pending--;

        if (outcome === 'failure') {
          bucket.count++;
        } else if (outcome === 'success') {
          bucket.count = 0;
        }
      },
    };
  }

  increment(key: string): RateLimitResult {
    return this.consume(key, Number.MAX_SAFE_INTEGER);
  }

  reset(key: string): void {
    const bucket = this.buckets.get(key);

    if (bucket === undefined) return;

    bucket.count = 0;

    if (bucket.pending === 0) {
      this.buckets.delete(key);
    }
  }

  private evaluate(bucket: Bucket, max: number, now: number): RateLimitResult {
    if (bucket.count + bucket.pending >= max) {
      return {
        allowed: false,
        retryAfterSeconds:
          bucket.count >= max ? Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) : 1,
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  private currentBucket(key: string, now: number): Bucket | undefined {
    const existing = this.buckets.get(key);

    if (existing !== undefined) {
      if (existing.resetAt <= now) {
        existing.count = 0;
        existing.resetAt = now + this.windowMs;
      }

      return existing;
    }

    if (this.buckets.size >= MAX_TRACKED_KEYS) {
      this.prune(now);

      if (this.buckets.size >= MAX_TRACKED_KEYS) {
        return undefined;
      }
    }

    const bucket: Bucket = {
      count: 0,
      pending: 0,
      resetAt: now + this.windowMs,
    };

    this.buckets.set(key, bucket);

    return bucket;
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now && bucket.pending === 0) {
        this.buckets.delete(key);
      }
    }
  }
}
