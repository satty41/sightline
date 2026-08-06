/**
 * Fixed-window rate limiting — the decision logic.
 *
 * ## Why the state lives in Postgres
 *
 * The obvious implementation keeps a counter in memory. On a serverless
 * platform that limits one function instance, not one attacker: the platform
 * runs many instances, each with its own counter, and an attacker distributing
 * requests across them multiplies their real budget by the instance count. The
 * dashboard shows a limiter working. There is no limiter.
 *
 * So the ledger is a database table shared by every instance, and this module
 * holds only the pure decision — given a window state and a clock, is this
 * request allowed? That separation is what makes the policy testable without a
 * database and without waiting for real time to pass.
 */

export interface RateLimitPolicy {
  /** Requests permitted per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface WindowState {
  /** Requests already counted in the current window. */
  count: number;
  /** When the current window opened, as epoch milliseconds. */
  windowStart: number;
}

export type RateLimitDecision =
  | {
      allowed: true;
      remaining: number;
      /** State to persist after this request. */
      next: WindowState;
      resetAt: number;
    }
  | {
      allowed: false;
      remaining: 0;
      retryAfterMs: number;
      resetAt: number;
    };

/**
 * Decide whether a request may proceed, and produce the state to store.
 *
 * `state` is `null` for a caller that has not been seen before, or whose
 * previous window has been swept away.
 */
export function evaluate(
  policy: RateLimitPolicy,
  state: WindowState | null,
  now: number,
): RateLimitDecision {
  const expired = state === null || now - state.windowStart >= policy.windowMs;

  if (expired) {
    return {
      allowed: true,
      remaining: policy.limit - 1,
      next: { count: 1, windowStart: now },
      resetAt: now + policy.windowMs,
    };
  }

  const resetAt = state.windowStart + policy.windowMs;

  if (state.count >= policy.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, resetAt - now),
      resetAt,
    };
  }

  return {
    allowed: true,
    remaining: policy.limit - state.count - 1,
    next: { count: state.count + 1, windowStart: state.windowStart },
    resetAt,
  };
}

/**
 * Decide when the ledger itself could not be read.
 *
 * **Fails closed.** A limiter that cannot count cannot responsibly permit — if
 * the backing store is unavailable during an attack, "allow everything" is
 * precisely the wrong response. This is the opposite choice from the
 * availability kill switch, which fails open, and the difference is deliberate:
 * failure direction is chosen per control, from the consequence of being wrong.
 */
export function decideOnBackendFailure(policy: RateLimitPolicy): RateLimitDecision {
  return {
    allowed: false,
    remaining: 0,
    retryAfterMs: policy.windowMs,
    resetAt: 0,
  };
}

/**
 * Bucket key for a caller and a route group.
 *
 * Related routes deliberately share a bucket. If document upload via the API and
 * document upload via the browser counted separately, an attacker would simply
 * alternate between them and double their budget. The bucket follows the
 * expensive resource, not the URL.
 */
export function bucketKey(subject: string, group: string): string {
  return `${group}:${subject}`;
}

/** Standard headers so clients can back off intelligently rather than retry blindly. */
export function rateLimitHeaders(
  policy: RateLimitPolicy,
  decision: RateLimitDecision,
): Record<string, string> {
  const headers: Record<string, string> = {
    'RateLimit-Limit': String(policy.limit),
    'RateLimit-Remaining': String(decision.remaining),
    'RateLimit-Reset': String(Math.ceil(decision.resetAt / 1000)),
  };
  if (!decision.allowed) {
    headers['Retry-After'] = String(Math.ceil(decision.retryAfterMs / 1000));
  }
  return headers;
}
