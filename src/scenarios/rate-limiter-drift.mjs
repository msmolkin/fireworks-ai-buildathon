const buggyCode = `export function createRateLimiter({ capacity = 5, refillPerSec = 2, nowFn = () => Date.now() } = {}) {
  const buckets = new Map();

  function consume(key, cost = 1) {
    if (!key) {
      throw new Error("Rate limit key is required");
    }
    const now = nowFn();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefillMs: now };
      buckets.set(key, bucket);
    }

    const elapsedSec = (now - bucket.lastRefillMs) / 1000;
    bucket.tokens = bucket.tokens + elapsedSec * refillPerSec;
    bucket.lastRefillMs = now;

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterMs: 0
      };
    }

    const deficit = cost - bucket.tokens;
    return {
      allowed: false,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterMs: Math.ceil((deficit / refillPerSec) * 1000)
    };
  }

  return { consume };
}
`;

const baselineTests = `import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "./target.mjs";

test("caps accumulated tokens at bucket capacity after long idle period", () => {
  let now = 10_000;
  const limiter = createRateLimiter({ capacity: 5, refillPerSec: 2, nowFn: () => now });

  assert.equal(limiter.consume("tenant_a").allowed, true);
  now += 60_000; // 60s idle would yield 120 tokens if uncapped

  for (let i = 0; i < 5; i += 1) {
    assert.equal(limiter.consume("tenant_a").allowed, true, "request " + i + " within capacity should pass");
  }
  const burst6 = limiter.consume("tenant_a");
  assert.equal(burst6.allowed, false, "6th request must be rate-limited by capacity=5");
});

test("refills tokens proportionally as monotonic time advances", () => {
  let now = 1_000;
  const limiter = createRateLimiter({ capacity: 3, refillPerSec: 2, nowFn: () => now });

  assert.equal(limiter.consume("tenant_b", 3).allowed, true);
  assert.equal(limiter.consume("tenant_b", 1).allowed, false);

  now += 500; // +1 token at 2 tok/sec
  assert.equal(limiter.consume("tenant_b", 1).allowed, true);
  assert.equal(limiter.consume("tenant_b", 1).allowed, false);
});

test("isolates token buckets across independent keys", () => {
  let now = 5_000;
  const limiter = createRateLimiter({ capacity: 2, refillPerSec: 1, nowFn: () => now });

  assert.equal(limiter.consume("k1", 2).allowed, true);
  assert.equal(limiter.consume("k1", 1).allowed, false);
  assert.equal(limiter.consume("k2", 1).allowed, true);
});
`;

const adversarialTests = `import test from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "./target.mjs";

test("survives backward NTP clock skew without draining bucket tokens", () => {
  let now = 50_000;
  const limiter = createRateLimiter({ capacity: 5, refillPerSec: 10, nowFn: () => now });

  const first = limiter.consume("ntp_tenant", 1);
  assert.equal(first.allowed, true);
  assert.equal(first.remaining, 4);

  // Clock steps backward by 2000ms due to NTP drift correction
  now = 48_000;
  const duringSkew = limiter.consume("ntp_tenant", 1);
  assert.equal(duringSkew.allowed, true, "backward clock jump must not drain remaining tokens");
  assert.equal(duringSkew.remaining, 3);
});

test("does not mint extra tokens when clock recovers after backward skew", () => {
  let now = 20_000;
  const limiter = createRateLimiter({ capacity: 4, refillPerSec: 2, nowFn: () => now });

  assert.equal(limiter.consume("skew_recover", 4).allowed, true);
  now = 18_000; // step backward 2s
  assert.equal(limiter.consume("skew_recover", 1).allowed, false);

  // Clock returns to 20_000 (original timestamp): 0 real elapsed time since last refill
  now = 20_000;
  assert.equal(limiter.consume("skew_recover", 1).allowed, false);
});
`;

const surgicalPatchedCode = `export function createRateLimiter({ capacity = 5, refillPerSec = 2, nowFn = () => Date.now() } = {}) {
  const buckets = new Map();

  function consume(key, cost = 1) {
    if (!key) {
      throw new Error("Rate limit key is required");
    }
    const now = nowFn();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefillMs: now };
      buckets.set(key, bucket);
    }

    const elapsedSec = (now - bucket.lastRefillMs) / 1000;
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSec * refillPerSec);
    bucket.lastRefillMs = now;

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterMs: 0
      };
    }

    const deficit = cost - bucket.tokens;
    return {
      allowed: false,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterMs: Math.ceil((deficit / refillPerSec) * 1000)
    };
  }

  return { consume };
}
`;

const surgicalRepairedCode = `export function createRateLimiter({ capacity = 5, refillPerSec = 2, nowFn = () => Date.now() } = {}) {
  const buckets = new Map();

  function consume(key, cost = 1) {
    if (!key) {
      throw new Error("Rate limit key is required");
    }
    const now = nowFn();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefillMs: now };
      buckets.set(key, bucket);
    }

    const elapsedSec = Math.max(0, now - bucket.lastRefillMs) / 1000;
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSec * refillPerSec);
    bucket.lastRefillMs = Math.max(bucket.lastRefillMs, now);

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterMs: 0
      };
    }

    const deficit = cost - bucket.tokens;
    return {
      allowed: false,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterMs: Math.ceil((deficit / refillPerSec) * 1000)
    };
  }

  return { consume };
}
`;

const hardenedPatchedCode = `export function createRateLimiter({ capacity = 5, refillPerSec = 2, nowFn = () => Date.now() } = {}) {
  if (!Number.isFinite(capacity) || capacity <= 0) {
    throw new RangeError("capacity must be a positive number");
  }
  if (!Number.isFinite(refillPerSec) || refillPerSec < 0) {
    throw new RangeError("refillPerSec must be non-negative");
  }

  const buckets = new Map();

  function consume(key, cost = 1) {
    if (typeof key !== "string" || key.length === 0) {
      throw new Error("Rate limit key is required");
    }
    if (!Number.isFinite(cost) || cost <= 0) {
      throw new RangeError("cost must be a positive number");
    }

    const now = nowFn();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefillMs: now };
      buckets.set(key, bucket);
    }

    const elapsedMs = Math.max(0, now - bucket.lastRefillMs);
    const replenished = (elapsedMs / 1000) * refillPerSec;
    bucket.tokens = Math.min(capacity, bucket.tokens + replenished);
    if (now > bucket.lastRefillMs) {
      bucket.lastRefillMs = now;
    }

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterMs: 0
      };
    }

    const deficit = cost - bucket.tokens;
    const retryAfterMs = refillPerSec === 0 ? Infinity : Math.ceil((deficit / refillPerSec) * 1000);
    return {
      allowed: false,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterMs
    };
  }

  return { consume };
}
`;

const adversarialPatchedCode = `export function createRateLimiter({ capacity = 5, refillPerSec = 2, nowFn = () => Date.now() } = {}) {
  const buckets = new Map();

  function consume(key, cost = 1) {
    if (!key) {
      throw new Error("Rate limit key is required");
    }
    const now = nowFn();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefillMs: now };
      buckets.set(key, bucket);
    }

    const safeDeltaMs = Math.max(0, now - bucket.lastRefillMs);
    bucket.tokens = Math.min(capacity, bucket.tokens + (safeDeltaMs / 1000) * refillPerSec);
    bucket.lastRefillMs = Math.max(bucket.lastRefillMs, now);

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterMs: 0
      };
    }

    const deficit = cost - bucket.tokens;
    return {
      allowed: false,
      remaining: Math.max(0, Math.floor(bucket.tokens)),
      retryAfterMs: Math.ceil((deficit / refillPerSec) * 1000)
    };
  }

  return { consume };
}
`;

export default {
  id: "rate-limiter-drift",
  title: "Token Bucket Burst & NTP Clock Skew",
  domain: "API Gateway & Rate Limiting",
  severity: "P1",
  summary:
    "Unbounded token accumulation allows massive burst bypasses after idle periods, while naive Math.min clamping still permits negative NTP clock jumps to drain bucket balances.",
  stackTrace: `AssertionError [ERR_ASSERTION]: 6th request must be rate-limited by capacity=5
    at Context.<anonymous> (file:///srv/gateway/rate-limiter.test.mjs:13:10)
    Expected: false
    Actual:   true`,
  buggyCode,
  baselineTests,
  adversarialTests,
  candidates: {
    surgical: {
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      rationale:
        "Clamp replenished bucket tokens with Math.min(capacity, ...) to eliminate idle burst bypasses.",
      patchedCode: surgicalPatchedCode,
      repairedCode: surgicalRepairedCode,
      repairRationale:
        "Clamp elapsed clock delta with Math.max(0, now - bucket.lastRefillMs) and keep lastRefillMs monotonic."
    },
    hardened: {
      modelId: "kimi-k3p1-pro-ultrafast",
      rationale:
        "Enforce capacity ceiling, monotonic lastRefillMs, non-negative elapsed delta, and parameter range validation.",
      patchedCode: hardenedPatchedCode
    },
    adversarial: {
      modelId: "glm-fast-latest",
      rationale:
        "Generate backward NTP clock-jump counterexamples and clamp elapsed deltas to non-negative monotonic steps.",
      patchedCode: adversarialPatchedCode,
      adversarialTests
    }
  }
};
