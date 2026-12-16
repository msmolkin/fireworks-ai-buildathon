# Flashpoint 5-Scenario CEGIS Benchmark Results

- **Generated**: 2026-12-16T18:48:43.702Z
- **Routing Track**: `open-weight`
- **Execution Mode**: Recorded benchmark replay (paced at Fireworks Ultra-fast `~1,200 tok/s` + real `node:test` TAP sandbox)
- **Verified Winners**: 5/5 (100% TAP pass)

## Summary Table

| Scenario | Domain | Winner (Model) | CEGIS Rounds | Counterexamples Caught | Peak tok/s | Wall (ms) | Legacy 45 tok/s (ms) | Speedup | Cost Saved | TAP Score |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `webhook-idempotency` | Payments & Concurrency | `cegis_repair` (DeepSeek V4.1 Flash Ultra-fast) | 2 | 2 | 1251 | 987 | 15662 | 15.9x | 92.3% | 5/5 |
| `rate-limiter-drift` | API Gateway & Rate Limiting | `cegis_repair` (DeepSeek V4.1 Flash Ultra-fast) | 2 | 1 | 1258 | 858 | 15818 | 18.4x | 92.2% | 5/5 |
| `sse-chunk-parser` | Streaming & Protocol Parsers | `cegis_repair` (DeepSeek V4.1 Flash Ultra-fast) | 2 | 1 | 1249 | 980 | 19218 | 19.6x | 92.6% | 5/5 |
| `sql-null-filter` | Query Compilers & Security | `surgical` (DeepSeek V4.1 Flash Ultra-fast) | 1 | 0 | 1227 | 578 | 10487 | 18.1x | 92.4% | 5/5 |
| `dag-scheduler-lock` | Workflow Orchestration & Async Graphs | `adversarial` (GLM Fast Latest) | 1 | 0 | 1255 | 801 | 10064 | 12.6x | 91.8% | 4/4 |

## Aggregate Metrics

- **Average Speedup vs 45 tok/s**: **16.9x**
- **Median / Peak Throughput**: **1248 tok/s** avg peak / **1258 tok/s** max
- **Total Flashpoint Wall Time (all 5 scenarios)**: **4204 ms** vs **71249 ms** at 45 tok/s
- **Total Cost**: **$0.011136** vs **$0.144015** closed frontier (**92.3%** saved)
- **CEGIS Round-2 Repairs Triggered**: **3**

## Raw JSON Summary

```json
{
  "aggregate": {
    "totalScenarios": 5,
    "verifiedCount": 5,
    "totalWallMs": 4204,
    "totalLegacyWallMs": 71249,
    "avgSpeedupFactor": 16.9,
    "avgPeakTokPerSec": 1248,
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
      "peakTokPerSec": 1251,
      "wallMs": 987,
      "legacyWallMs": 15662,
      "speedupFactor": 15.9,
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
      "wallMs": 858,
      "legacyWallMs": 15818,
      "speedupFactor": 18.4,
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
      "peakTokPerSec": 1249,
      "wallMs": 980,
      "legacyWallMs": 19218,
      "speedupFactor": 19.6,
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
      "peakTokPerSec": 1227,
      "wallMs": 578,
      "legacyWallMs": 10487,
      "speedupFactor": 18.1,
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
      "peakTokPerSec": 1255,
      "wallMs": 801,
      "legacyWallMs": 10064,
      "speedupFactor": 12.6,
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
