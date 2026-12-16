const buggyCode = `export function createWebhookProcessor({ chargeGateway, store = new Map() }) {
  let gatewayCalls = 0;

  async function processWebhook(event) {
    if (!event || !event.id) {
      throw new Error("Webhook event id is required");
    }
    if (store.has(event.id)) {
      return { ...store.get(event.id), deduplicated: true };
    }

    gatewayCalls += 1;
    const receipt = await chargeGateway(event);
    const record = {
      eventId: event.id,
      chargeId: receipt.chargeId,
      amountCents: event.amountCents
    };
    store.set(event.id, record);
    return { ...record, deduplicated: false };
  }

  function stats() {
    return {
      settledCount: store.size,
      gatewayCalls
    };
  }

  return { processWebhook, stats };
}
`;

const baselineTests = `import test from "node:test";
import assert from "node:assert/strict";
import { createWebhookProcessor } from "./target.mjs";

test("deduplicates sequential retries for the same webhook event", async () => {
  let calls = 0;
  const processor = createWebhookProcessor({
    chargeGateway: async (event) => {
      calls += 1;
      return { chargeId: "ch_" + event.id + "_" + calls };
    }
  });

  const first = await processor.processWebhook({ id: "evt_seq_1", amountCents: 4900 });
  const second = await processor.processWebhook({ id: "evt_seq_1", amountCents: 4900 });

  assert.equal(calls, 1);
  assert.equal(first.deduplicated, false);
  assert.equal(second.deduplicated, true);
  assert.equal(second.chargeId, first.chargeId);
});

test("prevents concurrent double-charge for simultaneous identical deliveries", async () => {
  let calls = 0;
  const processor = createWebhookProcessor({
    chargeGateway: async (event) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { chargeId: "ch_" + event.id + "_" + calls };
    }
  });

  const event = { id: "evt_race_42", amountCents: 12900 };
  const [a, b] = await Promise.all([
    processor.processWebhook(event),
    processor.processWebhook(event)
  ]);

  assert.equal(calls, 1, "gateway must only be charged once for concurrent deliveries");
  assert.equal(a.chargeId, b.chargeId);
});

test("processes distinct event ids independently", async () => {
  let calls = 0;
  const processor = createWebhookProcessor({
    chargeGateway: async (event) => {
      calls += 1;
      return { chargeId: "ch_" + event.id };
    }
  });

  const r1 = await processor.processWebhook({ id: "evt_a", amountCents: 1000 });
  const r2 = await processor.processWebhook({ id: "evt_b", amountCents: 2000 });
  assert.equal(calls, 2);
  assert.notEqual(r1.chargeId, r2.chargeId);
});
`;

const adversarialTests = `import test from "node:test";
import assert from "node:assert/strict";
import { createWebhookProcessor } from "./target.mjs";

test("evicts inflight lock after transient gateway error so retry succeeds", async () => {
  let attempt = 0;
  const processor = createWebhookProcessor({
    chargeGateway: async (event) => {
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (attempt === 1) {
        throw new Error("503 Gateway Timeout");
      }
      return { chargeId: "ch_recovered_" + event.id };
    }
  });

  const event = { id: "evt_transient_99", amountCents: 7500 };
  await assert.rejects(() => processor.processWebhook(event), /503 Gateway Timeout/);

  const recovered = await processor.processWebhook(event);
  assert.equal(attempt, 2);
  assert.equal(recovered.chargeId, "ch_recovered_evt_transient_99");
  assert.equal(recovered.deduplicated, false);
});

test("handles concurrent callers when the first attempt rejects", async () => {
  let attempt = 0;
  const processor = createWebhookProcessor({
    chargeGateway: async (event) => {
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      if (attempt === 1) {
        throw new Error("Upstream reset");
      }
      return { chargeId: "ch_ok_" + event.id };
    }
  });

  const event = { id: "evt_burst_fail", amountCents: 3200 };
  const results = await Promise.allSettled([
    processor.processWebhook(event),
    processor.processWebhook(event)
  ]);

  assert.equal(results[0].status, "rejected");
  assert.equal(results[1].status, "rejected");
  assert.equal(attempt, 1);

  const retry = await processor.processWebhook(event);
  assert.equal(retry.chargeId, "ch_ok_evt_burst_fail");
  assert.equal(attempt, 2);
});
`;

const surgicalPatchedCode = `export function createWebhookProcessor({ chargeGateway, store = new Map() }) {
  const inflight = new Map();
  let gatewayCalls = 0;

  async function processWebhook(event) {
    if (!event || !event.id) {
      throw new Error("Webhook event id is required");
    }
    if (store.has(event.id)) {
      return { ...store.get(event.id), deduplicated: true };
    }
    if (inflight.has(event.id)) {
      const existing = await inflight.get(event.id);
      return { ...existing, deduplicated: true };
    }

    const work = (async () => {
      gatewayCalls += 1;
      const receipt = await chargeGateway(event);
      const record = {
        eventId: event.id,
        chargeId: receipt.chargeId,
        amountCents: event.amountCents
      };
      store.set(event.id, record);
      inflight.delete(event.id);
      return { ...record, deduplicated: false };
    })();

    inflight.set(event.id, work);
    return work;
  }

  function stats() {
    return {
      settledCount: store.size,
      gatewayCalls
    };
  }

  return { processWebhook, stats };
}
`;

const surgicalRepairedCode = `export function createWebhookProcessor({ chargeGateway, store = new Map() }) {
  const inflight = new Map();
  let gatewayCalls = 0;

  async function processWebhook(event) {
    if (!event || !event.id) {
      throw new Error("Webhook event id is required");
    }
    if (store.has(event.id)) {
      return { ...store.get(event.id), deduplicated: true };
    }
    if (inflight.has(event.id)) {
      const existing = await inflight.get(event.id);
      return { ...existing, deduplicated: true };
    }

    const work = (async () => {
      try {
        gatewayCalls += 1;
        const receipt = await chargeGateway(event);
        const record = {
          eventId: event.id,
          chargeId: receipt.chargeId,
          amountCents: event.amountCents
        };
        store.set(event.id, record);
        return { ...record, deduplicated: false };
      } finally {
        inflight.delete(event.id);
      }
    })();

    inflight.set(event.id, work);
    return work;
  }

  function stats() {
    return {
      settledCount: store.size,
      gatewayCalls
    };
  }

  return { processWebhook, stats };
}
`;

const hardenedPatchedCode = `export function createWebhookProcessor({ chargeGateway, store = new Map() }) {
  if (typeof chargeGateway !== "function") {
    throw new TypeError("chargeGateway must be a function");
  }

  const inflight = new Map();
  let gatewayCalls = 0;

  async function processWebhook(event) {
    if (!event || typeof event.id !== "string" || event.id.length === 0) {
      throw new Error("Webhook event id is required");
    }
    if (store.has(event.id)) {
      return { ...store.get(event.id), deduplicated: true };
    }
    if (inflight.has(event.id)) {
      const settled = await inflight.get(event.id);
      return { ...settled, deduplicated: true };
    }

    const pending = (async () => {
      try {
        gatewayCalls += 1;
        const receipt = await chargeGateway(event);
        if (!receipt || !receipt.chargeId) {
          throw new Error("Gateway returned invalid charge receipt");
        }
        const record = Object.freeze({
          eventId: event.id,
          chargeId: receipt.chargeId,
          amountCents: event.amountCents
        });
        store.set(event.id, record);
        return { ...record, deduplicated: false };
      } finally {
        inflight.delete(event.id);
      }
    })();

    inflight.set(event.id, pending);
    return pending;
  }

  function stats() {
    return {
      settledCount: store.size,
      inflightCount: inflight.size,
      gatewayCalls
    };
  }

  return { processWebhook, stats };
}
`;

const adversarialPatchedCode = `export function createWebhookProcessor({ chargeGateway, store = new Map() }) {
  const inflight = new Map();
  let gatewayCalls = 0;

  async function processWebhook(event) {
    if (!event || typeof event.id !== "string" || !event.id.trim()) {
      throw new Error("Webhook event id is required");
    }
    if (store.has(event.id)) {
      return { ...store.get(event.id), deduplicated: true };
    }

    let pending = inflight.get(event.id);
    if (pending) {
      const existing = await pending;
      return { ...existing, deduplicated: true };
    }

    pending = (async () => {
      try {
        gatewayCalls += 1;
        const receipt = await chargeGateway(event);
        const record = {
          eventId: event.id,
          chargeId: receipt.chargeId,
          amountCents: event.amountCents
        };
        store.set(event.id, record);
        return { ...record, deduplicated: false };
      } finally {
        inflight.delete(event.id);
      }
    })();

    inflight.set(event.id, pending);
    return pending;
  }

  function stats() {
    return {
      settledCount: store.size,
      gatewayCalls
    };
  }

  return { processWebhook, stats };
}
`;

export default {
  id: "webhook-idempotency",
  title: "Stripe Webhook Double-Charge Race",
  domain: "Payments & Concurrency",
  severity: "P0",
  summary:
    "Concurrent webhook deliveries bypass the settled-idempotency cache before the first charge settles, triggering duplicate gateway charges and poisoned locks on transient errors.",
  stackTrace: `AssertionError [ERR_ASSERTION]: gateway must only be charged once for concurrent deliveries
    at processWebhook (file:///srv/billing/webhook-processor.mjs:14:21)
    Expected: 1
    Actual:   2`,
  buggyCode,
  baselineTests,
  adversarialTests,
  candidates: {
    surgical: {
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      rationale:
        "Coalesce concurrent calls using an inflight Promise map keyed by event.id so only one gateway charge executes.",
      patchedCode: surgicalPatchedCode,
      repairedCode: surgicalRepairedCode,
      repairRationale:
        "Wrap the inflight work in try/finally so transient gateway rejections evict the lock from inflight and permit retries."
    },
    hardened: {
      modelId: "kimi-k3p1-pro-ultrafast",
      rationale:
        "Add inflight coalescing with guaranteed finally eviction, receipt/event validation, and frozen store records.",
      patchedCode: hardenedPatchedCode
    },
    adversarial: {
      modelId: "glm-fast-latest",
      rationale:
        "Synthesize transient 503 failure + concurrent burst retry tests and guard inflight cleanup with try/finally.",
      patchedCode: adversarialPatchedCode,
      adversarialTests
    }
  }
};
