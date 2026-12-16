const LORA_ID_REGEX = /^accounts\/[a-zA-Z0-9_-]+\/models\/[a-zA-Z0-9._-]+$/;

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTestScore(result) {
  if (!result) return "Pending";
  const passed = Number(result.passedCount ?? 0);
  const total = Number(result.totalCount ?? 0);
  if (total === 0) return result.passed ? "Pass" : "Fail";
  return `${result.passed ? "Pass" : "Caught"} ${passed}/${total}`;
}

export function renderScenarioSelect(selectEl, scenarios, selectedId) {
  if (!scenarios || scenarios.length === 0) {
    selectEl.innerHTML = '<option value="">No scenarios loaded</option>';
    return;
  }
  selectEl.innerHTML = scenarios
    .map((sc) => {
      const selected = sc.id === selectedId ? " selected" : "";
      return `<option value="${escapeHtml(sc.id)}"${selected}>${escapeHtml(sc.title)} (${escapeHtml(sc.domain)})</option>`;
    })
    .join("");
}

export function renderRouteAnalysis(containerEl, routeInfo) {
  if (!routeInfo) {
    containerEl.innerHTML = '<div class="route-row"><span class="route-row-key">Status</span><span class="route-row-val">Waiting for code</span></div>';
    return;
  }

  const c = routeInfo.complexity || {};
  const signals = Array.isArray(c.signals) ? c.signals.join(", ") : "Standard";
  const lanesObj = Array.isArray(routeInfo.lanes)
    ? Object.fromEntries(routeInfo.lanes.map((l) => [l.strategy, l]))
    : routeInfo.lanes || {};

  const decision = routeInfo.nexusDecision;
  const isSpot = (decision?.servingTier || routeInfo.servingTier) === "spot";
  const rows = [
    ["Routing track", routeInfo.routingMode === "nexus-auto" ? "Nexus Auto (open + closed auto)" : "Open-weight only (Fireworks Ultra-fast)"],
    ["Serving tier", isSpot ? "Spot CI (50% off)" : "Ultra-fast"],
    ["AST complexity score", `${c.score ?? 0} / 100`],
    ...(decision ? [["Nexus decision", decision.autoResolutionLabel], ["Open-weight token share", `${decision.openWeightTokenSharePct ?? 100}%`]] : []),
    ...(decision?.loraAdapter ? [["Serverless LoRA", decision.loraAdapter]] : []),
    ...(decision?.securityAdvisory ? [["Security advisory", decision.securityAdvisory]] : []),
    ["Code metrics", `${c.lineCount ?? 0} lines, ${c.asyncCount ?? 0} async primitives, ${c.branchCount ?? 0} branches`],
    ["Detected signals", signals],
    ["Lane A (Surgical)", lanesObj.surgical?.modelId || (isSpot ? "deepseek-v4p1-flash-1017-us-spot" : "deepseek-v4p1-flash-1017-ultrafast")],
    ["Lane B (Hardened)", lanesObj.hardened?.modelId || (routeInfo.routingMode === "nexus-auto" ? "auto" : isSpot ? "kimi-k3p1-pro-us-spot" : "kimi-k3p1-pro-ultrafast")],
    ["Lane C (Breaker)", lanesObj.adversarial?.modelId || (isSpot ? "glm-5p3-us-spot" : "glm-fast-latest")],
    ["Round 2 (CEGIS)", lanesObj.cegis_repair?.modelId || (isSpot ? "deepseek-v4p1-flash-1017-us-spot" : "deepseek-v4p1-flash-1017-ultrafast")]
  ];

  containerEl.innerHTML = rows
    .map(
      ([k, v]) =>
        `<div class="route-row"><span class="route-row-key">${escapeHtml(k)}</span><span class="route-row-val">${escapeHtml(v)}</span></div>`
    )
    .join("");
}

export function renderBaselineStatus(el, baselineResult, mutationNotice) {
  if (!baselineResult && !mutationNotice) {
    el.removeAttribute("data-state");
    el.textContent = "Ready to verify in isolated TAP sandbox";
    return;
  }

  const parts = [];
  if (mutationNotice && mutationNotice.description) {
    parts.push(`Fault injected line ${mutationNotice.lineNumber}: ${mutationNotice.description}`);
  }

  if (baselineResult) {
    const passed = Number(baselineResult.passedCount ?? 0);
    const total = Number(baselineResult.totalCount ?? 0);
    const ms = Number(baselineResult.durationMs ?? 0);
    if (baselineResult.timedOut) {
      el.dataset.state = "fail";
      parts.push(`Baseline timed out (${ms} ms)`);
    } else if (baselineResult.passed) {
      el.dataset.state = "pass";
      parts.push(`Baseline green: ${passed}/${total} passed in ${ms} ms`);
    } else {
      el.dataset.state = "fail";
      parts.push(`Baseline failed: ${baselineResult.failedCount ?? total - passed}/${total} failing in ${ms} ms`);
    }
  } else {
    el.removeAttribute("data-state");
  }

  el.textContent = parts.join(" · ");
}

export function renderSummaryMetrics(el, summaryMetrics, winner) {
  if (!summaryMetrics) {
    el.innerHTML = "";
    return;
  }

  const wallMs = Number(summaryMetrics.wallMs ?? 0);
  const speedup = Number(summaryMetrics.speedupFactor ?? 0);
  const peakTps = Number(summaryMetrics.peakTokPerSec ?? 0);
  const savedPct = Number(summaryMetrics.costSavedPct ?? 0);

  const items = [
    { label: "Wall", value: `${wallMs} ms`, cls: winner?.passedAll ? "metric-val-pass" : "" },
    { label: "Speedup", value: `${speedup.toFixed(1)}x vs 45 tok/s`, cls: "metric-val-accent" },
    { label: "Peak", value: `${Math.round(peakTps).toLocaleString()} tok/s`, cls: "" },
    { label: "Cost saved", value: `${Math.round(savedPct)}%`, cls: "metric-val-pass" }
  ];

  el.innerHTML = items
    .map(
      (item) =>
        `<span class="metric-pair"><span class="metric-label">${escapeHtml(item.label)}:</span><span class="metric-val ${item.cls}">${escapeHtml(item.value)}</span></span>`
    )
    .join("");
}

export function renderVelocityTimeline(els, velocity) {
  const fastPct = Math.max(0, Math.min(100, velocity.fastPct || 0));
  const legacyPct = Math.max(0, Math.min(100, velocity.legacyPct || 0));

  els.fastBar.style.width = `${fastPct}%`;
  els.fastBar.dataset.done = velocity.done ? "true" : "false";
  els.fastTelemetry.textContent = `${Math.round(velocity.fastTokPerSec || 0).toLocaleString()} tok/s · ${Math.round(velocity.fastTokens || 0).toLocaleString()} tok · ${Math.round(velocity.fastElapsedMs || 0)} ms`;

  els.legacyBar.style.width = `${legacyPct}%`;
  els.legacyTelemetry.textContent = `45 tok/s · ${Math.round(velocity.legacyTokens || 0).toLocaleString()} tok · ${Math.round(velocity.legacyElapsedMs || 0)} ms`;
}

function formatScoreValue(val, fallback) {
  if (val == null) return fallback;
  if (typeof val === "string" || typeof val === "number") return String(val);
  if (typeof val === "object") {
    if ("passedCount" in val && "totalCount" in val) {
      return `${val.passedCount}/${val.totalCount}`;
    }
    if ("passed" in val && "total" in val) {
      return `${val.passed}/${val.total}`;
    }
    return JSON.stringify(val);
  }
  return String(val);
}

export function renderCegisRound2Banner(el, cegisRepair, selectedLaneKey) {
  if (!cegisRepair) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }

  el.hidden = false;
  el.dataset.state = cegisRepair.passedAll ? "pass" : "fail";
  const selectedText = selectedLaneKey === "cegis_repair" ? " (inspecting below)" : " (click to inspect diff)";
  const counterexample = cegisRepair.counterexampleCaught || "Round 1 adversarial check failed";
  const beforeScore = formatScoreValue(cegisRepair.beforeScore, "passed baseline, caught by adversarial");
  const afterScore = formatScoreValue(
    cegisRepair.afterScore,
    `${cegisRepair.totalTestsPassed ?? 0}/${cegisRepair.totalTestsRun ?? 0} green`
  );

  el.innerHTML = `<button type="button" class="btn-ghost" data-select-lane="cegis_repair" style="padding: 0; height: auto; text-align: left; white-space: normal; color: inherit;">
    <span class="cegis-round2-title">Round 2 CEGIS Micro-Repair (${escapeHtml(cegisRepair.tokPerSec ? `${Math.round(cegisRepair.tokPerSec)} tok/s` : "1,240 tok/s")}):</span>
    <span>${escapeHtml(beforeScore)} -> ${escapeHtml(afterScore)}. Counterexample: ${escapeHtml(counterexample)}${escapeHtml(selectedText)}</span>
  </button>`;
}

export function renderNexusRouteStrip(stripEl, state) {
  if (!stripEl) return;

  const track = state.routingMode === "nexus-auto" ? "nexus-auto" : "open-weight";
  const routeInfo = state.routeInfo || {};
  const complexity = routeInfo.complexity || {};
  const decision = routeInfo.nexusDecision || {};
  const tier = state.servingTier === "spot" || decision.servingTier === "spot" ? "spot" : "ultrafast";

  stripEl.dataset.track = track;
  stripEl.dataset.tier = tier;

  const score = Number(complexity.score ?? 0);
  const threshold = Number(decision.threshold ?? 70);
  const escalated =
    track === "nexus-auto" &&
    (typeof decision.escalatedToFrontier === "boolean"
      ? decision.escalatedToFrontier
      : score >= threshold);

  const tierSuffix = tier === "spot" ? " · Spot CI (50% off)" : "";
  let headline =
    tier === "spot"
      ? "Open-weight only track · Spot CI (50% off) routers"
      : "Open-weight only track · 100% open-weight Ultra-fast routers";
  if (track === "nexus-auto") {
    headline = escalated
      ? `Nexus Auto track · Escalating Lane B via model "auto" (AST ${score}/100 >= ${threshold})${tierSuffix}`
      : `Nexus Auto track · Kept 100% open-weight by model "auto" (AST ${score}/100 < ${threshold})${tierSuffix}`;
  }

  const signals =
    Array.isArray(complexity.signals) && complexity.signals.length > 0
      ? complexity.signals.slice(0, 3).join(", ")
      : "standard-control-flow";
  const sharePct = Number(
    decision.openWeightTokenSharePct ?? (track === "nexus-auto" && escalated ? 74 : 100)
  );
  const trackCost = Number(decision.estimatedTrackCostUsd ?? 0.0024);
  const frontierCost = Number(decision.estimatedFrontierCostUsd ?? 0.032);
  const savingsPct = Number(decision.estimatedSavingsPct ?? 92);
  const activeLora = decision.loraAdapter || (LORA_ID_REGEX.test(String(state.loraModel || "").trim()) ? String(state.loraModel).trim() : "");
  const loraSegment = activeLora ? ` · LoRA: ${activeLora.split("/").pop()} ($0 idle GPU)` : "";

  const metaLine = `Signals: ${signals} · ${sharePct}% open-weight tokens · Est. $${trackCost.toFixed(4)} vs $${frontierCost.toFixed(4)} frontier (${Math.round(savingsPct)}% saved)${loraSegment}`;

  const advisoryHtml = decision.securityAdvisory
    ? `<div class="nexus-route-advisory">${escapeHtml(decision.securityAdvisory)}</div>`
    : "";

  const ow = state.trackComparison?.["open-weight"];
  const na = state.trackComparison?.["nexus-auto"];
  let comparisonHtml = "";
  if (ow && na) {
    const owTap = `${Number(ow.testsPassed ?? 0)}/${Number(ow.testsRun ?? 0)} TAP`;
    const naTap = `${Number(na.testsPassed ?? 0)}/${Number(na.testsRun ?? 0)} TAP`;
    comparisonHtml = `<div class="nexus-route-comparison">Measured comparison: Open-weight only ${Math.round(ow.wallMs || 0)} ms · $${Number(ow.costUsd || 0).toFixed(4)} · ${escapeHtml(owTap)} | Nexus Auto ${Math.round(na.wallMs || 0)} ms · $${Number(na.costUsd || 0).toFixed(4)} · ${escapeHtml(naTap)}</div>`;
  }

  const disabled = Boolean(state.racing || state.comparingTracks);
  const btnLabel = state.comparingTracks ? "Comparing tracks..." : "Compare both tracks";

  const html = `<div class="nexus-route-copy">
      <div class="nexus-route-headline">${escapeHtml(headline)}</div>
      <div class="nexus-route-meta">${escapeHtml(metaLine)}</div>
      ${advisoryHtml}
      ${comparisonHtml}
    </div>
    <div class="nexus-route-actions">
      <div class="segmented-control segmented-compact" role="radiogroup" aria-label="Serving tier">
        <label class="segment-option">
          <input type="radio" name="serving-tier" value="ultrafast"${tier === "ultrafast" ? " checked" : ""}${disabled ? " disabled" : ""}>
          <span>Ultra-fast</span>
        </label>
        <label class="segment-option">
          <input type="radio" name="serving-tier" value="spot"${tier === "spot" ? " checked" : ""}${disabled ? " disabled" : ""}>
          <span>Spot CI (50% off)</span>
        </label>
      </div>
      <button type="button" id="btn-compare-tracks" class="btn-secondary"${disabled ? " disabled" : ""}>${escapeHtml(btnLabel)}</button>
    </div>`;

  if (stripEl._lastHtml !== html) {
    stripEl._lastHtml = html;
    stripEl.innerHTML = html;
  }
}

export function renderLaneMatrix(tbodyEl, lanes, selectedLaneKey, winner, routeInfo = null) {
  const order = ["surgical", "hardened", "adversarial"];
  const winnerStrategy = winner?.strategy || "";
  const score = Number(routeInfo?.complexity?.score ?? 0);
  const threshold = Number(routeInfo?.nexusDecision?.threshold ?? 70);
  const escalated =
    typeof routeInfo?.nexusDecision?.escalatedToFrontier === "boolean"
      ? routeInfo.nexusDecision.escalatedToFrontier
      : score >= threshold;

  tbodyEl.innerHTML = order
    .map((key) => {
      const lane = lanes[key];
      if (!lane) return "";
      const isSelected = selectedLaneKey === key;
      const isWinner = winnerStrategy && winnerStrategy === key && winner?.passedAll;
      const isAutoEscalation = key === "hardened" && lane.modelId === "auto";
      const isLoraModel = Boolean(lane.isLora) || LORA_ID_REGEX.test(String(lane.modelId || ""));
      let modelLabel = lane.modelId;
      if (isAutoEscalation) {
        modelLabel = escalated
          ? "auto · Nexus Auto -> frontier escalation"
          : "auto · Nexus Auto -> open-weight fast path";
      } else if (isLoraModel) {
        const adapterName = String(lane.modelId).split("/").pop();
        modelLabel = `Serverless LoRA (${adapterName})`;
      }

      let throughputHtml = '<span class="status-muted">Waiting</span>';
      if (lane.status === "streaming") {
        throughputHtml = `<span>${Math.round(lane.tokPerSec || 0).toLocaleString()} tok/s</span> <span class="status-muted">(${lane.tokensGenerated || 0} tok)</span>`;
      } else if (lane.status === "verified" || lane.status === "done") {
        const tps = Math.round(lane.tokPerSec || 0).toLocaleString();
        const ttft = Math.round(lane.ttftMs || 0);
        throughputHtml = `<span>${tps} tok/s</span> <span class="status-muted">(${ttft} ms TTFT)</span>`;
      }

      const baselineHtml =
        lane.baselineResult != null
          ? `<span class="${lane.passedBaseline ? "status-pass" : "status-fail"}">${escapeHtml(formatTestScore(lane.baselineResult))}</span>`
          : '<span class="status-muted">Pending</span>';

      const adversarialHtml =
        lane.adversarialResult != null
          ? `<span class="${lane.passedAdversarial ? "status-pass" : "status-fail"}">${escapeHtml(formatTestScore(lane.adversarialResult))}</span>`
          : '<span class="status-muted">Pending</span>';

      const diffStats = lane.diff
        ? `+${lane.diff.additions ?? 0} / -${lane.diff.deletions ?? 0}`
        : "0 / 0";

      const costStr = lane.costUsd ? `$${Number(lane.costUsd).toFixed(4)}` : "$0.0000";
      const winnerMark = isWinner ? " (Winner)" : "";
      const preview =
        lane.status === "streaming" && lane.streamPreview
          ? `<div class="lane-stream-preview">${escapeHtml(lane.streamPreview.slice(-90))}</div>`
          : "";
      const fallbackText = lane.fallbackReason
        ? lane.fallbackReason
        : lane.preemptionFallback
          ? "Spot preemption -> Ultra-fast fallback"
          : lane.autoRouterFallback
            ? `Model restriction -> Nexus Auto recovery (${lane.autoFallbackFromModel || "router"})`
            : "";
      const fallbackNote = fallbackText
        ? `<div class="lane-stream-preview">Fallback: ${escapeHtml(fallbackText)}</div>`
        : "";

      return `<tr class="lane-row" data-lane-key="${escapeHtml(key)}" data-selected="${isSelected ? "true" : "false"}" aria-selected="${isSelected ? "true" : "false"}" data-escalated="${isAutoEscalation ? "true" : "false"}" tabindex="0">
        <td>
          <div class="lane-strategy">${escapeHtml(lane.label)}${escapeHtml(winnerMark)}</div>
          <div class="lane-model" data-escalated="${isAutoEscalation ? "true" : "false"}" title="${escapeHtml(lane.modelId)}">${escapeHtml(modelLabel)}</div>
          ${preview}${fallbackNote}
        </td>
        <td class="cell-mono">${throughputHtml}</td>
        <td class="cell-mono">${baselineHtml}</td>
        <td class="cell-mono">${adversarialHtml}</td>
        <td class="cell-mono">${escapeHtml(diffStats)}</td>
        <td class="cell-mono">${escapeHtml(costStr)}</td>
      </tr>`;
    })
    .join("");
}

export function renderUnifiedDiff(
  diffViewerEl,
  diffMetaEl,
  applyBtnEl,
  patchData,
  downloadBtnEl = null,
  attestation = null,
  postmortemBtnEl = null,
  hasPostmortem = false
) {
  if (downloadBtnEl) {
    downloadBtnEl.disabled = !attestation;
  }
  if (postmortemBtnEl) {
    postmortemBtnEl.disabled = !hasPostmortem;
  }

  if (!patchData || !patchData.unifiedDiff) {
    diffMetaEl.textContent = "Select a lane above or run a CEGIS race to inspect its verified diff.";
    applyBtnEl.disabled = true;
    diffViewerEl.innerHTML = '<div class="diff-empty">No unified diff generated yet. Press Race CEGIS patches to synthesize and verify fixes.</div>';
    return;
  }

  const additions = patchData.diff?.additions ?? 0;
  const deletions = patchData.diff?.deletions ?? 0;
  const statusWord = patchData.passedAll ? "Verified 100% pass" : "Partial / caught";
  const sha = attestation?.digests?.bundleSha256 || attestation?.bundleSha256 || "";
  const shaPart = sha ? ` · SHA-256 ${sha.slice(0, 8)}` : "";
  diffMetaEl.textContent = `${patchData.title} (${patchData.modelId}) · ${statusWord} · +${additions} / -${deletions} lines${shaPart}`;
  applyBtnEl.disabled = !patchData.code;

  const lines = patchData.unifiedDiff.split("\n");
  diffViewerEl.innerHTML = lines
    .map((line) => {
      let cls = "diff-line-ctx";
      if (line.startsWith("+") && !line.startsWith("+++")) cls = "diff-line-add";
      else if (line.startsWith("-") && !line.startsWith("---")) cls = "diff-line-del";
      else if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) cls = "diff-line-hunk";
      return `<div class="diff-line ${cls}">${escapeHtml(line || " ")}</div>`;
    })
    .join("");
}

function renderTapCaseList(cases) {
  if (!Array.isArray(cases) || cases.length === 0) {
    return '<p class="pane-meta">No individual TAP case rows reported.</p>';
  }
  return `<ul class="tap-case-list">${cases
    .map((c) => {
      const ok = Boolean(c.ok);
      const badge = ok ? '<span class="status-pass">ok</span>' : '<span class="status-fail">not ok</span>';
      const diag = c.diagnostic ? `<pre class="tap-case-diag">${escapeHtml(c.diagnostic)}</pre>` : "";
      return `<li class="tap-case-item"><div class="tap-case-head">${badge}<span>${escapeHtml(c.name || "unnamed test")}</span></div>${diag}</li>`;
    })
    .join("")}</ul>`;
}

export function renderTapLog(containerEl, baselineResult, lanes, cegisRepair) {
  const sections = [];

  if (baselineResult) {
    sections.push(`<div class="tap-section">
      <h3 class="sub-title">Baseline node:test reproduction (${escapeHtml(formatTestScore(baselineResult))}, ${Math.round(baselineResult.durationMs || 0)} ms)</h3>
      ${renderTapCaseList(baselineResult.cases)}
    </div>`);
  }

  const surgical = lanes?.surgical;
  if (surgical && (surgical.baselineResult || surgical.adversarialResult)) {
    sections.push(`<div class="tap-section">
      <h3 class="sub-title">Round 1 Surgical lane (${escapeHtml(surgical.modelId)})</h3>
      <p class="pane-meta">Baseline: ${escapeHtml(formatTestScore(surgical.baselineResult))} · Adversarial breaker: ${escapeHtml(formatTestScore(surgical.adversarialResult))}</p>
      ${surgical.adversarialResult && !surgical.adversarialResult.passed ? renderTapCaseList(surgical.adversarialResult.cases) : ""}
    </div>`);
  }

  if (cegisRepair) {
    const beforeStr = formatScoreValue(cegisRepair.beforeScore, "Round 1 caught");
    const afterStr = formatScoreValue(
      cegisRepair.afterScore,
      `${cegisRepair.totalTestsPassed ?? 0}/${cegisRepair.totalTestsRun ?? 0} green`
    );
    sections.push(`<div class="tap-section">
      <h3 class="sub-title">Round 2 CEGIS Micro-Repair (${escapeHtml(beforeStr)} -> ${escapeHtml(afterStr)})</h3>
      <p class="pane-meta">Counterexample fed to Ultra-fast: ${escapeHtml(cegisRepair.counterexampleCaught || "Captured adversarial TAP failure")}</p>
      ${renderTapCaseList(cegisRepair.baselineResult?.cases)}
      ${renderTapCaseList(cegisRepair.adversarialResult?.cases)}
    </div>`);
  }

  const hardened = lanes?.hardened;
  if (hardened && (hardened.baselineResult || hardened.adversarialResult)) {
    sections.push(`<div class="tap-section">
      <h3 class="sub-title">Round 1 Hardened lane (${escapeHtml(hardened.modelId)})</h3>
      <p class="pane-meta">Baseline: ${escapeHtml(formatTestScore(hardened.baselineResult))} · Adversarial breaker: ${escapeHtml(formatTestScore(hardened.adversarialResult))}</p>
      ${renderTapCaseList(hardened.adversarialResult?.cases)}
    </div>`);
  }

  const adversarial = lanes?.adversarial;
  if (adversarial && (adversarial.baselineResult || adversarial.adversarialResult)) {
    sections.push(`<div class="tap-section">
      <h3 class="sub-title">Round 1 Adversarial Breaker (${escapeHtml(adversarial.modelId)})</h3>
      <p class="pane-meta">Baseline: ${escapeHtml(formatTestScore(adversarial.baselineResult))} · Adversarial breaker: ${escapeHtml(formatTestScore(adversarial.adversarialResult))}</p>
      ${renderTapCaseList(adversarial.adversarialResult?.cases)}
    </div>`);
  }

  if (sections.length === 0) {
    containerEl.innerHTML = '<p class="pane-meta">Run baseline or Race CEGIS patches to view real node:test TAP output and Round 2 counterexample logs.</p>';
    return;
  }

  containerEl.innerHTML = sections.join("");
}

export function buildV1GatewayPayload(
  scenarioId,
  code,
  tests,
  routingMode,
  protocol = "openai",
  servingTier = "ultrafast",
  loraModel = ""
) {
  const normalizedTier = servingTier === "spot" ? "spot" : "ultrafast";
  const cleanLora = LORA_ID_REGEX.test(String(loraModel || "").trim()) ? String(loraModel).trim() : "";
  const model =
    routingMode === "nexus-auto"
      ? "flashpoint/nexus-auto"
      : normalizedTier === "spot"
        ? "flashpoint/cegis-spot"
        : "flashpoint/cegis-ultrafast";
  const promptText = `Fix the failing ESM module and verify against node:test:\n\n\`\`\`js\n${code.slice(0, 1200)}\n\`\`\``;
  const flashpoint = {
    scenarioId: scenarioId || undefined,
    buggyCode: code,
    baselineTests: tests,
    routingMode,
    servingTier: normalizedTier,
    ...(cleanLora ? { loraModel: cleanLora } : {})
  };

  if (protocol === "anthropic") {
    return {
      model,
      max_tokens: 1024,
      stream: false,
      messages: [
        {
          role: "user",
          content: promptText
        }
      ],
      flashpoint
    };
  }

  return {
    model,
    stream: false,
    messages: [
      {
        role: "user",
        content: promptText
      }
    ],
    flashpoint
  };
}

export function renderGatewayCurl(
  preEl,
  origin,
  scenarioId,
  code,
  tests,
  routingMode,
  protocol = "openai",
  nexusConfig = null,
  servingTier = "ultrafast",
  loraModel = ""
) {
  const activeScenarioId = scenarioId || "webhook-idempotency";
  const normalizedTier = servingTier === "spot" ? "spot" : "ultrafast";
  const cleanLora = LORA_ID_REGEX.test(String(loraModel || "").trim()) ? String(loraModel).trim() : "";
  const usePresetConfig =
    activeScenarioId === "webhook-idempotency" && normalizedTier === "ultrafast" && !cleanLora;
  const model =
    routingMode === "nexus-auto"
      ? "flashpoint/nexus-auto"
      : normalizedTier === "spot"
        ? "flashpoint/cegis-spot"
        : "flashpoint/cegis-ultrafast";
  const flashpointMeta = {
    scenarioId: activeScenarioId,
    routingMode,
    servingTier: normalizedTier,
    ...(cleanLora ? { loraModel: cleanLora } : {})
  };

  if (protocol === "anthropic") {
    if (usePresetConfig && nexusConfig?.anthropicCurl) {
      preEl.textContent = nexusConfig.anthropicCurl;
      return;
    }
    const body = JSON.stringify(
      {
        model,
        max_tokens: 1024,
        messages: [
          {
            role: "user",
            content: "Verify and repair this production module with 2-round CEGIS."
          }
        ],
        flashpoint: flashpointMeta
      },
      null,
      2
    );
    preEl.textContent = [
      `curl -i -sS -X POST "${origin}/v1/messages" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "anthropic-version: 2023-06-01" \\`,
      `  -H "x-api-key: \${FIREWORKS_API_KEY:-demo-replay}" \\`,
      `  -d '${body.replace(/'/g, "'\\''")}'`
    ].join("\n");
    return;
  }

  if (usePresetConfig && nexusConfig?.gatewayCurl) {
    preEl.textContent = nexusConfig.gatewayCurl;
    return;
  }

  const body = JSON.stringify(
    {
      model,
      stream: false,
      messages: [
        {
          role: "user",
          content: "Verify and repair this production module with 2-round CEGIS."
        }
      ],
      flashpoint: flashpointMeta
    },
    null,
    2
  );

  preEl.textContent = [
    `curl -i -sS -X POST "${origin}/v1/chat/completions" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "Authorization: Bearer \${FIREWORKS_API_KEY:-demo-replay}" \\`,
    `  -d '${body.replace(/'/g, "'\\''")}'`
  ].join("\n");
}

export function renderV1Result(wrapEl, headersGridEl, bodyPreEl, v1Result) {
  if (!v1Result) {
    wrapEl.hidden = true;
    return;
  }
  wrapEl.hidden = false;
  const headerEntries = Object.entries(v1Result.headers || {});
  headersGridEl.innerHTML = headerEntries
    .map(
      ([k, v]) =>
        `<div class="v1-header-row"><span class="v1-header-key">${escapeHtml(k)}</span><span class="v1-header-val">${escapeHtml(v)}</span></div>`
    )
    .join("");
  bodyPreEl.textContent = JSON.stringify(v1Result.body, null, 2);
}

export function renderNexusConfig(cmdPreEl, cfgTitleEl, cfgPreEl, nexusConfig, harness) {
  if (!nexusConfig) {
    cmdPreEl.textContent = "Loading Fireworks Nexus CLI configuration...";
    cfgPreEl.textContent = "";
    return;
  }

  const defaultInstall = "curl -fsSL https://nexus.fireworks.ai/install.sh | bash";
  const rawInstall = nexusConfig.installCommand || "";
  const install = !rawInstall || rawInstall.includes("@fireworks") ? defaultInstall : rawInstall;
  const login = nexusConfig.loginCommand || "nexus login";

  if (harness === "mcp") {
    const m = nexusConfig.mcp || {};
    const mcpCmd = m.command || "claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp";
    const defaultMcpJson = {
      mcpServers: {
        flashpoint: {
          command: "node",
          args: ["./bin/flashpoint.mjs", "mcp"]
        }
      }
    };
    cmdPreEl.textContent = `${install}\n${mcpCmd}`;
    cfgTitleEl.textContent = `Generated configuration (${m.configPath || ".mcp.json"})`;
    cfgPreEl.textContent =
      typeof m.configJson === "string"
        ? m.configJson
        : JSON.stringify(m.configJson || defaultMcpJson, null, 2);
    return;
  }

  if (harness === "codex") {
    const c = nexusConfig.codex || {};
    cmdPreEl.textContent = `${install}\n${login}\n${c.command || "nexus codex"}`;
    cfgTitleEl.textContent = `Generated configuration (${c.configPath || "~/.codex/config.toml"})`;
    cfgPreEl.textContent = c.configToml || "";
    return;
  }

  if (harness === "opencode") {
    const o = nexusConfig.openCode || {};
    cmdPreEl.textContent = `${install}\n${login}\n${o.command || "nexus opencode"}`;
    cfgTitleEl.textContent = `Generated configuration (${o.configPath || "~/.config/opencode/opencode.json"})`;
    cfgPreEl.textContent =
      typeof o.configJson === "string" ? o.configJson : JSON.stringify(o.configJson || {}, null, 2);
    return;
  }

  const cl = nexusConfig.claudeCode || {};
  cmdPreEl.textContent = `${install}\n${login}\n${cl.command || "nexus claude"}`;
  cfgTitleEl.textContent = `Generated configuration (${cl.settingsPath || "~/.claude/settings.json"})`;
  cfgPreEl.textContent =
    typeof cl.settingsJson === "string" ? cl.settingsJson : JSON.stringify(cl.settingsJson || {}, null, 2);
}

export function renderSuiteMatrix(
  tbodyEl,
  statusEl,
  runBtnEl,
  scenarios,
  suiteResults,
  suiteRunning,
  suiteAggregate,
  suiteStatus
) {
  runBtnEl.disabled = Boolean(suiteRunning);
  runBtnEl.textContent = suiteRunning ? "Running 5-incident suite..." : "Run 5-incident suite";

  if (suiteStatus) {
    statusEl.textContent = suiteStatus;
  } else if (suiteAggregate) {
    const passed = suiteAggregate.passedScenarios ?? suiteAggregate.passedCount ?? 0;
    const total = suiteAggregate.totalScenarios ?? suiteAggregate.totalCount ?? 5;
    const speedup = Number(suiteAggregate.avgSpeedupFactor ?? suiteAggregate.speedupFactor ?? 0).toFixed(1);
    const saved = Math.round(suiteAggregate.avgCostSavedPct ?? suiteAggregate.costSavedPct ?? 0);
    const wallMs = Math.round(suiteAggregate.totalWallMs ?? 0);
    statusEl.textContent = `${passed}/${total} scenarios verified · ${speedup}x avg speedup · ${saved}% cost saved · ${wallMs} ms total`;
  } else {
    statusEl.textContent = "Run all 5 production incidents through 2-round CEGIS verification.";
  }

  const byId = new Map((suiteResults || []).map((r) => [r.scenarioId, r]));
  const builtInScenarios = (scenarios || []).filter((s) => s.id && s.id !== "custom");
  const rows =
    builtInScenarios.length > 0
      ? builtInScenarios
      : (suiteResults || []).map((r) => ({ id: r.scenarioId, title: r.title, domain: r.domain }));

  if (rows.length === 0) {
    tbodyEl.innerHTML = '<tr><td colspan="6" class="status-muted">Loading benchmark incidents...</td></tr>';
    return;
  }

  tbodyEl.innerHTML = rows
    .map((sc) => {
      const res = byId.get(sc.id);
      const isRunning = res?.status === "running";
      const isDone = res && res.status !== "running";

      const subtitle = isDone
        ? [res.winnerStrategy, res.winnerModelId].filter(Boolean).join(" · ") || sc.domain || ""
        : sc.domain || sc.id;

      let roundsHtml = '<span class="status-muted">-</span>';
      let peakHtml = '<span class="status-muted">-</span>';
      let wallHtml = '<span class="status-muted">-</span>';
      let tapHtml = '<span class="status-muted">Pending</span>';
      let shaHtml = '<span class="status-muted">-</span>';

      if (isRunning) {
        roundsHtml = '<span class="status-muted">...</span>';
        peakHtml = '<span class="status-muted">Streaming</span>';
        wallHtml = '<span class="status-muted">...</span>';
        tapHtml = '<span class="status-muted">Running</span>';
      } else if (isDone) {
        const rounds = Number(res.cegisRoundsUsed ?? 1);
        const caught = Number(res.counterexamplesCaught ?? 0);
        roundsHtml = caught > 0 ? `${rounds}R (${caught} caught)` : `${rounds}R`;
        peakHtml = `${Math.round(Number(res.peakTokPerSec || 0)).toLocaleString()} tok/s`;
        const wallMs = Math.round(Number(res.wallMs || 0));
        const speedup = res.speedupFactor ? ` (${Number(res.speedupFactor).toFixed(1)}x)` : "";
        wallHtml = `${wallMs} ms${speedup}`;
        const passed = Number(res.testsPassed ?? 0);
        const total = Number(res.testsRun ?? 0);
        tapHtml = `<span class="${res.passedAll ? "status-pass" : "status-fail"}">${passed}/${total} ${res.passedAll ? "pass" : "fail"}</span>`;
        shaHtml = res.attestationSha256 ? escapeHtml(String(res.attestationSha256).slice(0, 8)) : "-";
      }

      return `<tr>
        <td>
          <div class="lane-strategy">${escapeHtml(sc.title || sc.id)}</div>
          <div class="lane-model">${escapeHtml(subtitle)}</div>
        </td>
        <td class="cell-mono">${roundsHtml}</td>
        <td class="cell-mono">${peakHtml}</td>
        <td class="cell-mono">${wallHtml}</td>
        <td class="cell-mono">${tapHtml}</td>
        <td class="cell-mono">${shaHtml}</td>
      </tr>`;
    })
    .join("");
}

export function renderRoiSimulator(
  els,
  repairsPerDay,
  suiteAggregate,
  suiteResults,
  summaryMetrics,
  servingTier = "ultrafast"
) {
  const count = Math.max(25, Math.min(2500, Number(repairsPerDay) || 250));
  const completed = (suiteResults || []).filter((r) => r && r.status !== "running" && r.wallMs);
  const isSpot = servingTier === "spot";

  let speedupFactor = isSpot ? 9.4 : 15.3;
  let costSavedPct = isSpot ? 96 : 92;
  let avgWallMs = isSpot ? 1668 : 1025;
  let avgLegacyWallMs = 15683;
  let avgFrontierCostUsd = 0.036;
  let avgTotalCostUsd = isSpot ? 0.00144 : 0.00288;
  let basisSource = isSpot
    ? "Spot CI (50% off) baseline: 96% cost reduction and 9.4x speedup vs 45 tok/s closed frontier"
    : "15.3x speedup and 92% cost reduction vs 45 tok/s closed frontier baseline";

  if (completed.length > 0) {
    const n = completed.length;
    const sumWall = completed.reduce((acc, r) => acc + Number(r.wallMs || 0), 0);
    const sumLegacyWall = completed.reduce((acc, r) => acc + Number(r.legacyWallMs || 0), 0);
    const sumFrontierCost = completed.reduce((acc, r) => acc + Number(r.frontierCostUsd || 0), 0);
    const sumTotalCost = completed.reduce((acc, r) => acc + Number(r.totalCostUsd || 0), 0);
    const sumSpeedup = completed.reduce((acc, r) => acc + Number(r.speedupFactor || 0), 0);
    const sumCostSaved = completed.reduce((acc, r) => acc + Number(r.costSavedPct || 0), 0);

    avgWallMs = sumWall / n || avgWallMs;
    avgLegacyWallMs = sumLegacyWall / n || Math.round(avgWallMs * speedupFactor);
    avgFrontierCostUsd = sumFrontierCost / n || avgFrontierCostUsd;
    avgTotalCostUsd = sumTotalCost / n || avgTotalCostUsd;
    speedupFactor = Number(suiteAggregate?.avgSpeedupFactor || sumSpeedup / n || speedupFactor);
    costSavedPct = Number(suiteAggregate?.avgCostSavedPct || sumCostSaved / n || costSavedPct);

    const suiteWasSpot = suiteAggregate?.servingTier === "spot" || completed.some((r) => r.servingTier === "spot");
    if (isSpot && !suiteWasSpot) {
      avgTotalCostUsd = Number((avgTotalCostUsd * 0.5).toFixed(6));
      costSavedPct =
        avgFrontierCostUsd > 0
          ? Number((((avgFrontierCostUsd - avgTotalCostUsd) / avgFrontierCostUsd) * 100).toFixed(1))
          : costSavedPct;
    }
    const tierNote = isSpot ? ", Spot CI 50% off" : "";
    basisSource = `measured ${n}-incident suite (${speedupFactor.toFixed(1)}x speedup, ${Math.round(costSavedPct)}% cost saved vs 45 tok/s${tierNote})`;
  } else if (summaryMetrics && summaryMetrics.wallMs) {
    speedupFactor = Number(summaryMetrics.speedupFactor || speedupFactor);
    costSavedPct = Number(summaryMetrics.costSavedPct || costSavedPct);
    avgWallMs = Number(summaryMetrics.wallMs || avgWallMs);
    avgLegacyWallMs = Number(summaryMetrics.legacyWallMs || Math.round(avgWallMs * speedupFactor));
    avgFrontierCostUsd = Number(summaryMetrics.frontierCostUsd || avgFrontierCostUsd);
    avgTotalCostUsd = Number(summaryMetrics.totalCostUsd || avgTotalCostUsd);

    const raceWasSpot = summaryMetrics.servingTier === "spot";
    if (isSpot && !raceWasSpot) {
      avgTotalCostUsd = Number((avgTotalCostUsd * 0.5).toFixed(6));
      costSavedPct =
        avgFrontierCostUsd > 0
          ? Number((((avgFrontierCostUsd - avgTotalCostUsd) / avgFrontierCostUsd) * 100).toFixed(1))
          : costSavedPct;
    }
    const tierNote = isSpot ? ", Spot CI 50% off" : "";
    basisSource = `measured race (${speedupFactor.toFixed(1)}x speedup, ${Math.round(costSavedPct)}% cost saved vs 45 tok/s${tierNote})`;
  }

  const monthlyRepairs = count * 30;
  const savedPerRepairUsd = Math.max(0.0005, avgFrontierCostUsd - avgTotalCostUsd);
  const monthlySpendSaved = monthlyRepairs * savedPerRepairUsd;
  const annualSpendSaved = monthlySpendSaved * 12;
  const msSavedPerRepair = Math.max(1000, avgLegacyWallMs - avgWallMs);
  const hoursSavedPerMonth = (monthlyRepairs * msSavedPerRepair) / 3600000;

  els.repairsValueEl.textContent = `${count.toLocaleString()} / day`;
  els.monthlySpendEl.textContent = `$${Math.round(monthlySpendSaved).toLocaleString()}`;
  els.annualSpendEl.textContent = `$${Math.round(annualSpendSaved).toLocaleString()}`;
  els.hoursSavedEl.textContent = `${hoursSavedPerMonth.toFixed(1)} hrs`;
  els.basisLineEl.textContent = `Calculated from ${basisSource}.`;
}

export function renderLoraValidation(el, loraValue) {
  if (!el) return;
  const trimmed = String(loraValue || "").trim();
  if (!trimmed) {
    el.hidden = true;
    if (typeof el.removeAttribute === "function") {
      el.removeAttribute("data-state");
    } else if (el.dataset) {
      delete el.dataset.state;
    }
    el.textContent = "";
    return;
  }

  el.hidden = false;
  if (!el.dataset) {
    el.dataset = {};
  }
  if (LORA_ID_REGEX.test(trimmed)) {
    el.dataset.state = "valid";
    el.textContent = "Active on Lane A at base per-token pricing ($0 idle GPU).";
  } else {
    el.dataset.state = "invalid";
    el.textContent = "Invalid adapter format. Expected accounts/<org>/models/<adapter>.";
  }
}
