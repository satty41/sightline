import { describe, expect, it } from 'vitest';
import {
  bucketKey,
  decideOnBackendFailure,
  evaluate,
  rateLimitHeaders,
  type RateLimitPolicy,
  type WindowState,
} from './rate-limit';

const POLICY: RateLimitPolicy = { limit: 3, windowMs: 60_000 };
const T0 = 1_700_000_000_000;

describe('evaluate', () => {
  it('allows a first-time caller and opens a window', () => {
    const decision = evaluate(POLICY, null, T0);
    expect(decision.allowed).toBe(true);
    if (!decision.allowed) return;
    expect(decision.remaining).toBe(2);
    expect(decision.next).toEqual({ count: 1, windowStart: T0 });
  });

  it('counts down remaining across a window', () => {
    let state: WindowState | null = null;
    const seen: number[] = [];

    for (let i = 0; i < 3; i += 1) {
      const decision = evaluate(POLICY, state, T0 + i * 1000);
      expect(decision.allowed).toBe(true);
      if (!decision.allowed) return;
      seen.push(decision.remaining);
      state = decision.next;
    }

    expect(seen).toEqual([2, 1, 0]);
  });

  it('denies the request that exceeds the limit', () => {
    const state: WindowState = { count: 3, windowStart: T0 };
    const decision = evaluate(POLICY, state, T0 + 1000);
    expect(decision.allowed).toBe(false);
    if (decision.allowed) return;
    expect(decision.remaining).toBe(0);
    expect(decision.retryAfterMs).toBe(59_000);
  });

  it('keeps the window anchored to its start, not to the last request', () => {
    // A sliding anchor would let a steady stream of requests hold the window
    // open indefinitely and never reset.
    const state: WindowState = { count: 2, windowStart: T0 };
    const decision = evaluate(POLICY, state, T0 + 30_000);
    expect(decision.allowed).toBe(true);
    if (!decision.allowed) return;
    expect(decision.next.windowStart).toBe(T0);
  });

  it('opens a fresh window once the old one has elapsed', () => {
    const state: WindowState = { count: 3, windowStart: T0 };
    const decision = evaluate(POLICY, state, T0 + 60_000);
    expect(decision.allowed).toBe(true);
    if (!decision.allowed) return;
    expect(decision.next).toEqual({ count: 1, windowStart: T0 + 60_000 });
  });

  it('treats the boundary millisecond as a new window', () => {
    const state: WindowState = { count: 3, windowStart: T0 };
    expect(evaluate(POLICY, state, T0 + 59_999).allowed).toBe(false);
    expect(evaluate(POLICY, state, T0 + 60_000).allowed).toBe(true);
  });

  it('never reports a negative retry delay if the clock has drifted', () => {
    const state: WindowState = { count: 3, windowStart: T0 };
    const decision = evaluate(POLICY, state, T0 - 5_000);
    if (decision.allowed) return;
    expect(decision.retryAfterMs).toBeGreaterThanOrEqual(0);
  });

  it('denies immediately under a zero-limit policy', () => {
    const closed: RateLimitPolicy = { limit: 0, windowMs: 60_000 };
    const state: WindowState = { count: 0, windowStart: T0 };
    expect(evaluate(closed, state, T0).allowed).toBe(false);
  });
});

describe('decideOnBackendFailure', () => {
  // The opposite choice from the availability kill switch, on purpose.
  it('fails closed when the ledger cannot be read', () => {
    const decision = decideOnBackendFailure(POLICY);
    expect(decision.allowed).toBe(false);
    if (decision.allowed) return;
    expect(decision.retryAfterMs).toBe(POLICY.windowMs);
  });
});

describe('bucketKey', () => {
  it('shares one bucket across routes in the same group', () => {
    expect(bucketKey('user-1', 'upload')).toBe(bucketKey('user-1', 'upload'));
  });

  it('separates subjects', () => {
    expect(bucketKey('user-1', 'upload')).not.toBe(bucketKey('user-2', 'upload'));
  });

  it('separates groups', () => {
    expect(bucketKey('user-1', 'upload')).not.toBe(bucketKey('user-1', 'search'));
  });
});

describe('rateLimitHeaders', () => {
  it('reports limit, remaining and reset on an allowed request', () => {
    const decision = evaluate(POLICY, null, T0);
    const headers = rateLimitHeaders(POLICY, decision);
    expect(headers['RateLimit-Limit']).toBe('3');
    expect(headers['RateLimit-Remaining']).toBe('2');
    expect(headers['Retry-After']).toBeUndefined();
  });

  it('adds Retry-After only when denied', () => {
    const state: WindowState = { count: 3, windowStart: T0 };
    const decision = evaluate(POLICY, state, T0 + 1000);
    const headers = rateLimitHeaders(POLICY, decision);
    expect(headers['Retry-After']).toBe('59');
  });
});
