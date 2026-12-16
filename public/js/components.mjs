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

  const rows = [
    ["Routing track", routeInfo.routingMode === "nexus-auto" ? "Nexus Auto (open + closed auto)" : "Open-weight only (Fireworks Ultra-fast)"],
    ["AST complexity score", `${c.score ?? 0} / 100`],
    ["Code metrics", `${c.lineCount ?? 0} lines, ${c.asyncCount ?? 0} async primitives, ${c.branchCount ?? 0} branches`],
    ["Detected signals", signals],
    ["Lane A (Surgical)", lanesObj.surgical?.modelId || "deepseek-v4p1-flash-1017-ultrafast"],
    ["Lane B (Hardened)", lanesObj.hardened?.modelId || (routeInfo.routingMode === "nexus-auto" ? "auto" : "kimi-k3p1-pro-ultrafast")],
    ["Lane C (Breaker)", lanesObj.adversarial?.modelId || "glm-fast-latest"],
    ["Round 2 (CEGIS)", lanesObj.cegis_repair?.modelId || "deepseek-v4p1-flash-1017-ultrafast"]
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

export function renderLaneMatrix(tbodyEl, lanes, selectedLaneKey, winner) {
  const order = ["surgical", "hardened", "adversarial"];
  const winnerStrategy = winner?.strategy || "";

  tbodyEl.innerHTML = order
    .map((key) => {
      const lane = lanes[key];
      if (!lane) return "";
      const isSelected = selectedLaneKey === key;
      const isWinner = winnerStrategy && winnerStrategy === key && winner?.passedAll;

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
      const fallbackNote = lane.fallbackReason
        ? `<div class="lane-stream-preview">Fallback: ${escapeHtml(lane.fallbackReason)}</div>`
        : "";

      return `<tr class="lane-row" data-lane-key="${escapeHtml(key)}" data-selected="${isSelected ? "true" : "false"}" tabindex="0">
        <td>
          <div class="lane-strategy">${escapeHtml(lane.label)}${escapeHtml(winnerMark)}</div>
          <div class="lane-model">${escapeHtml(lane.modelId)}</div>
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

export function renderUnifiedDiff(diffViewerEl, diffMetaEl, applyBtnEl, patchData) {
  if (!patchData || !patchData.unifiedDiff) {
    diffMetaEl.textContent = "Select a lane above or run a CEGIS race to inspect its verified diff.";
    applyBtnEl.disabled = true;
    diffViewerEl.innerHTML = '<div class="diff-empty">No unified diff generated yet. Press Race CEGIS patches to synthesize and verify fixes.</div>';
    return;
  }

  const additions = patchData.diff?.additions ?? 0;
  const deletions = patchData.diff?.deletions ?? 0;
  const statusWord = patchData.passedAll ? "Verified 100% pass" : "Partial / caught";
  diffMetaEl.textContent = `${patchData.title} (${patchData.modelId}) · ${statusWord} · +${additions} / -${deletions} lines`;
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

  if (sections.length === 0) {
    containerEl.innerHTML = '<p class="pane-meta">Run baseline or Race CEGIS patches to view real node:test TAP output and Round 2 counterexample logs.</p>';
    return;
  }

  containerEl.innerHTML = sections.join("");
}

export function buildV1GatewayPayload(scenarioId, code, tests, routingMode) {
  const model = routingMode === "nexus-auto" ? "flashpoint/nexus-auto" : "flashpoint/cegis-ultrafast";
  return {
    model,
    stream: false,
    messages: [
      {
        role: "user",
        content: `Fix the failing ESM module and verify against node:test:\n\n\`\`\`js\n${code.slice(0, 1200)}\n\`\`\``
      }
    ],
    flashpoint: {
      scenarioId: scenarioId || undefined,
      buggyCode: code,
      baselineTests: tests
    }
  };
}

export function renderGatewayCurl(preEl, origin, scenarioId, code, tests, routingMode) {
  const model = routingMode === "nexus-auto" ? "flashpoint/nexus-auto" : "flashpoint/cegis-ultrafast";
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
      flashpoint: {
        scenarioId: scenarioId || "webhook-idempotency"
      }
    },
    null,
    2
  );

  preEl.textContent = `curl -i -X POST ${origin}/v1/chat/completions \\\n  -H "Content-Type: application/json" \\\n  -d '${body.replace(/'/g, "'\\''")}'`;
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

  const install = nexusConfig.installCommand || "npm install -g @fireworks-ai/nexus";
  const login = nexusConfig.loginCommand || "nexus login";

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
