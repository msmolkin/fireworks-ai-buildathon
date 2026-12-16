# Flashpoint 5-Scenario CEGIS Benchmark Results

- **Generated**: 2026-12-16T21:49:11.476Z
- **Routing Track**: `open-weight`
- **Execution Mode**: Recorded benchmark replay (paced at Fireworks Ultra-fast `~1,200 tok/s` + real `node:test` TAP sandbox)
- **Verified Winners**: 5/5 (100% TAP pass)

## Summary Table

| Scenario | Domain | Winner (Model) | CEGIS Rounds | Counterexamples Caught | Peak tok/s | Wall (ms) | Legacy 45 tok/s (ms) | Speedup | Cost Saved | TAP Score |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `webhook-idempotency` | Payments & Concurrency | `cegis_repair` (DeepSeek V4.1 Flash Ultra-fast) | 2 | 2 | 1234 | 1051 | 15662 | 14.9x | 92.3% | 5/5 |
| `rate-limiter-drift` | API Gateway & Rate Limiting | `cegis_repair` (DeepSeek V4.1 Flash Ultra-fast) | 2 | 1 | 1258 | 949 | 15818 | 16.7x | 92.2% | 5/5 |
| `sse-chunk-parser` | Streaming & Protocol Parsers | `cegis_repair` (DeepSeek V4.1 Flash Ultra-fast) | 2 | 1 | 1247 | 1114 | 19218 | 17.3x | 92.6% | 5/5 |
| `sql-null-filter` | Query Compilers & Security | `surgical` (DeepSeek V4.1 Flash Ultra-fast) | 1 | 0 | 1226 | 634 | 10487 | 16.5x | 92.4% | 5/5 |
| `dag-scheduler-lock` | Workflow Orchestration & Async Graphs | `adversarial` (GLM Fast Latest) | 1 | 0 | 1249 | 858 | 10064 | 11.7x | 91.8% | 4/4 |

## Aggregate Metrics

- **Average Speedup vs 45 tok/s**: **15.4x**
- **Median / Peak Throughput**: **1243 tok/s** avg peak / **1258 tok/s** max
- **Total Flashpoint Wall Time (all 5 scenarios)**: **4606 ms** vs **71249 ms** at 45 tok/s
- **Total Cost**: **$0.011136** vs **$0.144015** closed frontier (**92.3%** saved)
- **CEGIS Round-2 Repairs Triggered**: **3**

## Raw JSON Summary

```json
{
  "aggregate": {
    "totalScenarios": 5,
    "verifiedCount": 5,
    "totalWallMs": 4606,
    "totalLegacyWallMs": 71249,
    "avgSpeedupFactor": 15.4,
    "avgPeakTokPerSec": 1243,
    "maxPeakTokPerSec": 1258,
    "totalCostUsd": 0.011136,
    "totalFrontierCostUsd": 0.144015,
    "avgCostSavedPct": 92.3,
    "cegisRepairsTriggered": 3
  },
  "scenarios": [
    {
      "scenarioId": "webhook-idempotency",
      "title": "Stripe Webhook Double-Charge Race",
      "domain": "Payments & Concurrency",
      "executionMode": "replay",
      "winnerStrategy": "cegis_repair",
      "winnerModelId": "deepseek-v4p1-flash-1017-ultrafast",
      "cegisRoundsUsed": 2,
      "counterexamplesCaught": 2,
      "peakTokPerSec": 1234,
      "wallMs": 1051,
      "legacyWallMs": 15662,
      "speedupFactor": 14.9,
      "totalCostUsd": 0.002376,
      "frontierCostUsd": 0.030759,
      "costSavedPct": 92.3,
      "testsPassed": 5,
      "testsRun": 5,
      "cegisRepairTriggered": true
    },
    {
      "scenarioId": "rate-limiter-drift",
      "title": "Token Bucket Burst & NTP Clock Skew",
      "domain": "API Gateway & Rate Limiting",
      "executionMode": "replay",
      "winnerStrategy": "cegis_repair",
      "winnerModelId": "deepseek-v4p1-flash-1017-ultrafast",
      "cegisRoundsUsed": 2,
      "counterexamplesCaught": 1,
      "peakTokPerSec": 1258,
      "wallMs": 949,
      "legacyWallMs": 15818,
      "speedupFactor": 16.7,
      "totalCostUsd": 0.002326,
      "frontierCostUsd": 0.029856,
      "costSavedPct": 92.2,
      "testsPassed": 5,
      "testsRun": 5,
      "cegisRepairTriggered": true
    },
    {
      "scenarioId": "sse-chunk-parser",
      "title": "Streaming SSE TCP Chunk Boundary Corruption",
      "domain": "Streaming & Protocol Parsers",
      "executionMode": "replay",
      "winnerStrategy": "cegis_repair",
      "winnerModelId": "deepseek-v4p1-flash-1017-ultrafast",
      "cegisRoundsUsed": 2,
      "counterexamplesCaught": 1,
      "peakTokPerSec": 1247,
      "wallMs": 1114,
      "legacyWallMs": 19218,
      "speedupFactor": 17.3,
      "totalCostUsd": 0.002517,
      "frontierCostUsd": 0.033978,
      "costSavedPct": 92.6,
      "testsPassed": 5,
      "testsRun": 5,
      "cegisRepairTriggered": true
    },
    {
      "scenarioId": "sql-null-filter",
      "title": "Parameterized SQL NULL & Empty IN() Compiler",
      "domain": "Query Compilers & Security",
      "executionMode": "replay",
      "winnerStrategy": "surgical",
      "winnerModelId": "deepseek-v4p1-flash-1017-ultrafast",
      "cegisRoundsUsed": 1,
      "counterexamplesCaught": 0,
      "peakTokPerSec": 1226,
      "wallMs": 634,
      "legacyWallMs": 10487,
      "speedupFactor": 16.5,
      "totalCostUsd": 0.001826,
      "frontierCostUsd": 0.024033,
      "costSavedPct": 92.4,
      "testsPassed": 5,
      "testsRun": 5,
      "cegisRepairTriggered": false
    },
    {
      "scenarioId": "dag-scheduler-lock",
      "title": "Async Diamond DAG Deadlock on Parent Rejection",
      "domain": "Workflow Orchestration & Async Graphs",
      "executionMode": "replay",
      "winnerStrategy": "adversarial",
      "winnerModelId": "glm-fast-latest",
      "cegisRoundsUsed": 1,
      "counterexamplesCaught": 0,
      "peakTokPerSec": 1249,
      "wallMs": 858,
      "legacyWallMs": 10064,
      "speedupFactor": 11.7,
      "totalCostUsd": 0.002091,
      "frontierCostUsd": 0.025389,
      "costSavedPct": 91.8,
      "testsPassed": 4,
      "testsRun": 4,
      "cegisRepairTriggered": false
    }
  ]
}
```
