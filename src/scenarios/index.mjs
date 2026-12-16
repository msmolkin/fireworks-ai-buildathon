import webhookIdempotency from "./webhook-idempotency.mjs";
import rateLimiterDrift from "./rate-limiter-drift.mjs";
import sseChunkParser from "./sse-chunk-parser.mjs";
import sqlNullFilter from "./sql-null-filter.mjs";
import dagSchedulerLock from "./dag-scheduler-lock.mjs";

export const SCENARIOS = Object.freeze([
  webhookIdempotency,
  rateLimiterDrift,
  sseChunkParser,
  sqlNullFilter,
  dagSchedulerLock
]);

/**
 * Return scenario descriptors and incident inputs for CLI and workbench UI.
 */
export function listScenarios() {
  return SCENARIOS.map((scenario) => ({
    id: scenario.id,
    title: scenario.title,
    domain: scenario.domain,
    severity: scenario.severity,
    summary: scenario.summary,
    stackTrace: scenario.stackTrace,
    buggyCode: scenario.buggyCode,
    baselineTests: scenario.baselineTests,
    adversarialTests: scenario.adversarialTests
  }));
}

/**
 * Look up a full scenario definition by its unique id.
 */
export function getScenarioById(id) {
  if (!id) return null;
  return SCENARIOS.find((scenario) => scenario.id === id) || null;
}
