import {
  FIREWORKS_DEFAULT_BASE_URL,
  MODELS,
  SPOT_PREEMPTION_FALLBACK_MAP,
  STRATEGIES,
  VIRTUAL_GATEWAY_MODELS,
  estimateCostUsd,
  estimateFrontierBaseline,
  isValidFireworksLoraId
} from "../contracts.mjs";

export {
  FIREWORKS_DEFAULT_BASE_URL,
  MODELS,
  SPOT_PREEMPTION_FALLBACK_MAP,
  STRATEGIES,
  VIRTUAL_GATEWAY_MODELS,
  estimateCostUsd,
  estimateFrontierBaseline,
  isValidFireworksLoraId
};

/**
 * List available Fireworks / Nexus models from the catalog.
 */
export function listModels({
  openWeightOnly = false,
  includeBaseline = false,
  includeSpot = false
} = {}) {
  return Object.values(MODELS).filter((model) => {
    if (!includeBaseline && model.id === "frontier-45tps") {
      return false;
    }
    if (!includeSpot && model.servingTier === "spot") {
      return false;
    }
    if (openWeightOnly && !model.openWeight) {
      return false;
    }
    return true;
  });
}

/**
 * Compare an observed Flashpoint CEGIS run against a legacy 45 tok/s closed frontier baseline.
 */
export function compareAgainstFrontier({
  promptTokens = 1800,
  completionTokens = 1200,
  causalCompletionTokens = completionTokens,
  wallMs = 1200,
  causalRounds = 2,
  totalCostUsd
} = {}) {
  const baseline = estimateFrontierBaseline({
    promptTokens,
    completionTokens,
    causalCompletionTokens,
    causalRounds
  });

  const actualCostUsd =
    typeof totalCostUsd === "number" && Number.isFinite(totalCostUsd)
      ? Math.max(0, totalCostUsd)
      : estimateCostUsd("deepseek-v4p1-flash-1017-ultrafast", promptTokens, completionTokens);

  const actualWallMs = Math.max(1, Math.round(wallMs));
  const legacyWallMs = Math.max(1, baseline.wallMs);
  const speedupFactor = Number((legacyWallMs / actualWallMs).toFixed(1));
  const frontierCostUsd = baseline.costUsd;
  const costSavedUsd = Number(Math.max(0, frontierCostUsd - actualCostUsd).toFixed(6));
  const costSavedPct =
    frontierCostUsd > 0
      ? Number((((frontierCostUsd - actualCostUsd) / frontierCostUsd) * 100).toFixed(1))
      : 0;

  return {
    wallMs: actualWallMs,
    legacyWallMs,
    frontierWallMs: legacyWallMs,
    speedupFactor,
    totalCostUsd: Number(actualCostUsd.toFixed(6)),
    frontierCostUsd,
    costSavedUsd,
    costSavedPct,
    baselineModelId: baseline.modelId,
    baselineTokPerSec: baseline.targetTokPerSec
  };
}
