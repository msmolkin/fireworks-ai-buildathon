import {
  CUSTOM_SCENARIO_STARTER,
  TOUR_STEPS,
  createDefaultLanes,
  createInitialVelocity,
  createStore,
  estimateLocalRoutePreview,
  getEffectiveExecutionMode,
  getSelectedPatchData,
  isScenarioModified
} from "./state.mjs?v=1.4.0";
import {
  buildV1GatewayPayload,
  renderBaselineStatus,
  renderCegisRound2Banner,
  renderGatewayCurl,
  renderLaneMatrix,
  renderLoraValidation,
  renderNexusConfig,
  renderNexusRouteStrip,
  renderRoiSimulator,
  renderRouteAnalysis,
  renderScenarioSelect,
  renderSuiteMatrix,
  renderSummaryMetrics,
  renderTapLog,
  renderUnifiedDiff,
  renderV1Result,
  renderVelocityTimeline
} from "./components.mjs?v=1.4.0";

const store = createStore();

const dom = {
  topbar: document.querySelector(".topbar"),
  workbench: document.querySelector(".workbench"),
  modeLabel: document.getElementById("execution-mode-label"),
  scenarioSelect: document.getElementById("scenario-select"),
  btnOpenKeyDrawer: document.getElementById("btn-open-key-drawer"),
  btnGuidedTour: document.getElementById("btn-guided-tour"),
  btnRace: document.getElementById("btn-race"),

  tourBanner: document.getElementById("tour-banner"),
  tourStepCounter: document.getElementById("tour-step-counter"),
  tourStepTitle: document.getElementById("tour-step-title"),
  tourStepBody: document.getElementById("tour-step-body"),
  btnTourAction: document.getElementById("btn-tour-action"),
  btnTourNext: document.getElementById("btn-tour-next"),
  btnTourClose: document.getElementById("btn-tour-close"),

  scenarioMeta: document.getElementById("scenario-meta"),
  editorCode: document.getElementById("editor-code"),
  editorTests: document.getElementById("editor-tests"),
  stackTracePre: document.getElementById("stack-trace-pre"),
  routeAnalysis: document.getElementById("route-analysis"),
  btnRunBaseline: document.getElementById("btn-run-baseline"),
  btnInjectFault: document.getElementById("btn-inject-fault"),
  baselineStatus: document.getElementById("baseline-status"),

  raceStatusLine: document.getElementById("race-status-line"),
  summaryMetrics: document.getElementById("summary-metrics"),
  fastBar: document.getElementById("fast-bar"),
  fastTelemetry: document.getElementById("fast-telemetry"),
  legacyBar: document.getElementById("legacy-bar"),
  legacyTelemetry: document.getElementById("legacy-telemetry"),
  nexusRouteStrip: document.getElementById("nexus-route-strip"),
  cegisRound2Banner: document.getElementById("cegis-round2-banner"),
  laneTableBody: document.getElementById("lane-table-body"),

  diffMeta: document.getElementById("diff-meta"),
  diffViewer: document.getElementById("diff-viewer"),
  btnDownloadReceipt: document.getElementById("btn-download-receipt"),
  btnCopyPostmortem: document.getElementById("btn-copy-postmortem"),
  btnCopyDiff: document.getElementById("btn-copy-diff"),
  btnApplyFix: document.getElementById("btn-apply-fix"),
  tapLogViewer: document.getElementById("tap-log-viewer"),
  v1ProtocolMeta: document.getElementById("v1-protocol-meta"),
  v1CurlPre: document.getElementById("v1-curl-pre"),
  btnCopyV1Curl: document.getElementById("btn-copy-v1-curl"),
  btnTestV1: document.getElementById("btn-test-v1"),
  v1ResponseWrap: document.getElementById("v1-response-wrap"),
  v1HeadersGrid: document.getElementById("v1-headers-grid"),
  v1ResponsePre: document.getElementById("v1-response-pre"),
  nexusCmdPre: document.getElementById("nexus-cmd-pre"),
  nexusCfgTitle: document.getElementById("nexus-cfg-title"),
  nexusCfgPre: document.getElementById("nexus-cfg-pre"),
  btnCopyNexusCmd: document.getElementById("btn-copy-nexus-cmd"),
  btnCopyNexusCfg: document.getElementById("btn-copy-nexus-cfg"),
  btnRunSuite: document.getElementById("btn-run-suite"),
  suiteStatusLine: document.getElementById("suite-status-line"),
  suiteTableBody: document.getElementById("suite-table-body"),
  roiSlider: document.getElementById("roi-slider"),
  roiBasisLine: document.getElementById("roi-basis-line"),
  roiRepairsValue: document.getElementById("roi-repairs-value"),
  roiMonthlySpend: document.getElementById("roi-monthly-spend"),
  roiAnnualSpend: document.getElementById("roi-annual-spend"),
  roiHoursSaved: document.getElementById("roi-hours-saved"),

  drawerBackdrop: document.getElementById("key-drawer-backdrop"),
  drawer: document.getElementById("key-drawer"),
  btnCloseKeyDrawer: document.getElementById("btn-close-key-drawer"),
  inputFwKey: document.getElementById("input-fw-key"),
  inputAnthropicKey: document.getElementById("input-anthropic-key"),
  inputOpenaiKey: document.getElementById("input-openai-key"),
  inputLoraModel: document.getElementById("input-lora-model"),
  loraValidationMsg: document.getElementById("lora-validation-msg"),
  btnVerifyKey: document.getElementById("btn-verify-key"),
  btnClearKeys: document.getElementById("btn-clear-keys"),
  keyVerifyResult: document.getElementById("key-verify-result")
};

let legacyTicker = null;

function stopLegacyTicker() {
  if (legacyTicker) {
    clearInterval(legacyTicker);
    legacyTicker = null;
  }
}

function startLegacyTicker(startTs) {
  stopLegacyTicker();
  legacyTicker = setInterval(() => {
    const state = store.getState();
    if (!state.racing) {
      stopLegacyTicker();
      return;
    }
    const elapsedMs = performance.now() - startTs;
    const activeStreamMs = Math.max(0, elapsedMs - 620);
    const legacyTokens = Math.floor((activeStreamMs / 1000) * 45);
    const legacyPct = Math.min(99, (legacyTokens / 1030) * 100);
    store.setState({
      velocity: {
        ...state.velocity,
        legacyTokens,
        legacyElapsedMs: Math.round(elapsedMs),
        legacyPct
      }
    });
  }, 60);
}

function setActiveTab(groupPrefix, activeKey) {
  const mapping =
    groupPrefix === "left"
      ? {
          code: ["tab-left-code", "panel-left-code"],
          tests: ["tab-left-tests", "panel-left-tests"],
          trace: ["tab-left-trace", "panel-left-trace"]
        }
      : {
          diff: ["tab-right-diff", "panel-right-diff"],
          tap: ["tab-right-tap", "panel-right-tap"],
          v1: ["tab-right-v1", "panel-right-v1"],
          nexus: ["tab-right-nexus", "panel-right-nexus"],
          suite: ["tab-right-suite", "panel-right-suite"]
        };

  for (const [key, [tabId, panelId]] of Object.entries(mapping)) {
    const tab = document.getElementById(tabId);
    const panel = document.getElementById(panelId);
    const isActive = key === activeKey;
    if (tab) tab.setAttribute("aria-selected", isActive ? "true" : "false");
    if (panel) panel.hidden = !isActive;
  }
}

function render(state) {
  const effectiveMode = getEffectiveExecutionMode(state);
  dom.modeLabel.dataset.mode = effectiveMode;
  dom.modeLabel.textContent =
    effectiveMode === "live"
      ? "Live Fireworks API"
      : effectiveMode === "replay-fallback"
        ? "Replay fallback (live API error)"
        : "Recorded benchmark replay";

  dom.btnRace.disabled = state.racing || state.comparingTracks;
  dom.btnRace.querySelector("span").textContent = state.racing
    ? "Racing CEGIS..."
    : "Race CEGIS patches";

  document.querySelectorAll('input[name="routing-mode"]').forEach((radio) => {
    radio.checked = radio.value === state.routingMode;
    radio.disabled = Boolean(state.racing || state.comparingTracks);
  });

  setActiveTab("left", state.leftTab);
  setActiveTab("right", state.rightTab);

  if (state.scenarioBaseline && state.scenarioBaseline.id === state.selectedScenarioId && dom.scenarioMeta) {
    const sb = state.scenarioBaseline;
    const baseMeta = `${sb.title} · ${sb.domain} · ${sb.summary}`;
    dom.scenarioMeta.textContent = isScenarioModified(state) ? `${baseMeta} (modified)` : baseMeta;
  }
  renderLoraValidation(dom.loraValidationMsg, state.loraModel);

  renderRouteAnalysis(dom.routeAnalysis, state.routeInfo);
  renderBaselineStatus(dom.baselineStatus, state.baselineResult, state.mutationNotice);
  renderSummaryMetrics(dom.summaryMetrics, state.summaryMetrics, state.winner);
  renderVelocityTimeline(
    {
      fastBar: dom.fastBar,
      fastTelemetry: dom.fastTelemetry,
      legacyBar: dom.legacyBar,
      legacyTelemetry: dom.legacyTelemetry
    },
    state.velocity
  );
  renderNexusRouteStrip(dom.nexusRouteStrip, state);
  renderCegisRound2Banner(dom.cegisRound2Banner, state.cegisRepair, state.selectedLaneKey);
  renderLaneMatrix(
    dom.laneTableBody,
    state.lanes,
    state.selectedLaneKey,
    state.winner,
    state.routeInfo
  );

  const patchData = getSelectedPatchData(state);
  renderUnifiedDiff(
    dom.diffViewer,
    dom.diffMeta,
    dom.btnApplyFix,
    patchData,
    dom.btnDownloadReceipt,
    state.attestation,
    dom.btnCopyPostmortem,
    Boolean(state.postmortemMarkdown || state.winner)
  );
  renderTapLog(dom.tapLogViewer, state.baselineResult, state.lanes, state.cegisRepair);
  if (dom.v1ProtocolMeta) {
    dom.v1ProtocolMeta.textContent =
      state.v1Protocol === "anthropic"
        ? "Drop-in Anthropic Messages verification proxy (/v1/messages) returning x-flashpoint-* telemetry and SHA-256 attestation headers."
        : "Drop-in OpenAI Chat Completions verification proxy (/v1/chat/completions) returning x-flashpoint-* telemetry and SHA-256 attestation headers.";
  }
  renderGatewayCurl(
    dom.v1CurlPre,
    window.location.origin,
    state.selectedScenarioId,
    state.editorCode,
    state.editorTests,
    state.routingMode,
    state.v1Protocol,
    state.nexusConfig,
    state.servingTier,
    state.loraModel
  );
  renderV1Result(dom.v1ResponseWrap, dom.v1HeadersGrid, dom.v1ResponsePre, state.v1Result);
  renderNexusConfig(
    dom.nexusCmdPre,
    dom.nexusCfgTitle,
    dom.nexusCfgPre,
    state.nexusConfig,
    state.nexusHarness
  );
  renderSuiteMatrix(
    dom.suiteTableBody,
    dom.suiteStatusLine,
    dom.btnRunSuite,
    state.scenarios,
    state.suiteResults,
    state.suiteRunning,
    state.suiteAggregate,
    state.suiteStatus
  );
  renderRoiSimulator(
    {
      repairsValueEl: dom.roiRepairsValue,
      monthlySpendEl: dom.roiMonthlySpend,
      annualSpendEl: dom.roiAnnualSpend,
      hoursSavedEl: dom.roiHoursSaved,
      basisLineEl: dom.roiBasisLine
    },
    state.roiRepairsPerDay,
    state.suiteAggregate,
    state.suiteResults,
    state.summaryMetrics,
    state.servingTier
  );

  if (state.raceError) {
    dom.raceStatusLine.textContent = `Race error: ${state.raceError}`;
  } else if (state.racing) {
    const labels = {
      routing: "Computing AST complexity and assigning Fireworks Ultra-fast lanes...",
      baseline: "Reproducing baseline failure in isolated node:test TAP sandbox...",
      round1: "Streaming 3 speculative lanes in parallel at 1,200+ tok/s...",
      sandbox1: "Verifying Round 1 candidate patches in isolated TAP sandboxes...",
      round2: "Counterexample caught in Round 1. Running Round 2 CEGIS micro-repair...",
      complete: "2-round CEGIS verification complete."
    };
    dom.raceStatusLine.textContent = labels[state.racePhase] || "Running CEGIS verification...";
  } else if (state.summaryMetrics && state.winner) {
    const rounds = state.cegisRepair ? "2 CEGIS rounds" : "1 CEGIS round";
    const statusText = state.winner.passedAll ? "100% verified pass" : "Completed";
    dom.raceStatusLine.textContent = `${statusText} via ${state.winner.modelId} (${rounds}, ${state.summaryMetrics.wallMs} ms wall clock).`;
  } else {
    dom.raceStatusLine.textContent =
      "Press Race CEGIS patches to fan out 3 parallel Ultra-fast streams and verify in node:test.";
  }

  if (state.tour.active) {
    const step = TOUR_STEPS[state.tour.stepIndex] || TOUR_STEPS[0];
    dom.tourBanner.hidden = false;
    dom.tourStepCounter.textContent = `Step ${state.tour.stepIndex + 1} of ${TOUR_STEPS.length}`;
    dom.tourStepTitle.textContent = step.title;
    dom.tourStepBody.textContent = step.body;
    dom.btnTourAction.textContent = step.actionLabel;
    dom.btnTourNext.textContent =
      state.tour.stepIndex >= TOUR_STEPS.length - 1 ? "Finish" : "Next";
  } else {
    dom.tourBanner.hidden = true;
  }

  if (state.keyVerifyResult) {
    dom.keyVerifyResult.hidden = false;
    dom.keyVerifyResult.dataset.ok = state.keyVerifyResult.ok ? "true" : "false";
    if (state.keyVerifyResult.ok) {
      const sample = Array.isArray(state.keyVerifyResult.sampleModels)
        ? state.keyVerifyResult.sampleModels.slice(0, 3).join(", ")
        : "";
      dom.keyVerifyResult.textContent = `Verified HTTP ${state.keyVerifyResult.status} in ${state.keyVerifyResult.latencyMs} ms (${state.keyVerifyResult.modelCount ?? 0} models${sample ? `: ${sample}` : ""}).`;
    } else {
      dom.keyVerifyResult.textContent = `Verification failed: ${state.keyVerifyResult.error || `HTTP ${state.keyVerifyResult.status}`}`;
    }
  } else {
    dom.keyVerifyResult.hidden = true;
  }
}

store.subscribe(render);

async function selectScenario(scenarioId) {
  const state = store.getState();
  let scenario = state.scenarios.find((s) => s.id === scenarioId) || state.scenarios[0];
  if (!scenario) return;

  if (!scenario.buggyCode && scenario.id) {
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenario.id)}`);
      if (res.ok) {
        const full = await res.json();
        scenario = full.scenario || full;
      }
    } catch {
      // Use existing scenario object if detail endpoint absent
    }
  }

  dom.editorCode.value = scenario.buggyCode || "";
  dom.editorTests.value = scenario.baselineTests || "";
  dom.stackTracePre.textContent = scenario.stackTrace || "No stack trace provided.";
  dom.scenarioMeta.textContent = `${scenario.title} · ${scenario.domain} · ${scenario.summary || ""}`;

  store.setState({
    selectedScenarioId: scenario.id,
    scenarioBaseline: {
      id: scenario.id,
      title: scenario.title || "",
      domain: scenario.domain || "",
      summary: scenario.summary || "",
      buggyCode: scenario.buggyCode || "",
      baselineTests: scenario.baselineTests || ""
    },
    editorCode: scenario.buggyCode || "",
    editorTests: scenario.baselineTests || "",
    stackTrace: scenario.stackTrace || "",
    baselineResult: null,
    mutationNotice: null,
    cegisRepair: null,
    winner: null,
    attestation: null,
    postmortemMarkdown: "",
    lastRaceExecutionMode: null,
    summaryMetrics: null,
    selectedLaneKey: null,
    trackComparison: { "open-weight": null, "nexus-auto": null },
    v1Result: null,
    racePhase: "idle",
    raceError: "",
    lanes: createDefaultLanes(state.routingMode, state.servingTier, state.loraModel),
    routeInfo: estimateLocalRoutePreview(
      scenario.buggyCode || "",
      scenario.baselineTests || "",
      scenario.stackTrace || "",
      state.routingMode,
      state.servingTier,
      state.loraModel
    ),
    velocity: {
      fastTokens: 0,
      fastTokPerSec: 0,
      fastElapsedMs: 0,
      fastPct: 0,
      legacyTokens: 0,
      legacyTokPerSec: 45,
      legacyElapsedMs: 0,
      legacyPct: 0,
      done: false
    }
  });

  syncNexusRoute(state.routingMode, state.servingTier, state.loraModel);
}

let routeSyncTimer = null;

async function syncNexusRoute(routingModeOverride, servingTierOverride, loraModelOverride) {
  const state = store.getState();
  const routingMode = routingModeOverride || state.routingMode;
  const servingTier = servingTierOverride || state.servingTier;
  const loraModel = loraModelOverride !== undefined ? loraModelOverride : state.loraModel;
  const code = dom.editorCode.value;
  const tests = dom.editorTests.value;
  const stackTrace = state.stackTrace;

  try {
    const res = await fetch("/api/nexus/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buggyCode: code,
        baselineTests: tests,
        stackTrace,
        routingMode,
        servingTier,
        loraModel
      })
    });
    if (!res.ok) return;
    const data = await res.json();
    const latest = store.getState();
    if (
      latest.routingMode !== routingMode ||
      latest.servingTier !== servingTier ||
      latest.loraModel !== loraModel ||
      latest.editorCode !== code ||
      latest.racing
    ) {
      return;
    }

    const nextLanes = { ...latest.lanes };
    if (!latest.winner && data.lanes) {
      const laneList = Array.isArray(data.lanes) ? data.lanes : Object.values(data.lanes);
      for (const item of laneList) {
        if (item?.strategy && nextLanes[item.strategy]) {
          nextLanes[item.strategy] = {
            ...nextLanes[item.strategy],
            modelId: item.modelId || nextLanes[item.strategy].modelId,
            label: item.label || nextLanes[item.strategy].label,
            isLora: Boolean(item.isLora)
          };
        }
      }
    }

    store.setState({
      routeInfo: data,
      lanes: nextLanes
    });
  } catch {
    // Gracefully ignore 404 or network error when endpoint unavailable
  }
}

function scheduleSyncNexusRoute() {
  if (routeSyncTimer) clearTimeout(routeSyncTimer);
  routeSyncTimer = setTimeout(() => {
    routeSyncTimer = null;
    syncNexusRoute();
  }, 220);
}

async function fetchNexusConfig(
  routingMode,
  servingTier = store.getState().servingTier,
  loraModel = store.getState().loraModel
) {
  try {
    const res = await fetch("/api/nexus/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routingMode,
        servingTier,
        loraModel,
        gatewayOrigin: window.location.origin
      })
    });
    if (!res.ok) return;
    const data = await res.json();
    store.setState({ nexusConfig: data });
  } catch {
    // Non-fatal if server not ready
  }
}

async function runBaselineSandbox() {
  const state = store.getState();
  const code = dom.editorCode.value;
  const testCode = dom.editorTests.value;
  dom.btnRunBaseline.disabled = true;
  dom.baselineStatus.removeAttribute("data-state");
  dom.baselineStatus.textContent = "Running node:test in isolated TAP sandbox...";

  try {
    const res = await fetch("/api/sandbox/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        testCode,
        buggyCode: code,
        baselineTests: testCode
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    store.setState({
      editorCode: code,
      editorTests: testCode,
      baselineResult: data
    });
    return data;
  } catch (err) {
    dom.baselineStatus.dataset.state = "fail";
    dom.baselineStatus.textContent = `Sandbox error: ${err.message}`;
    return null;
  } finally {
    dom.btnRunBaseline.disabled = false;
  }
}

async function injectLiveFault() {
  const code = dom.editorCode.value;
  const testCode = dom.editorTests.value;
  dom.btnInjectFault.disabled = true;
  dom.baselineStatus.removeAttribute("data-state");
  dom.baselineStatus.textContent = "Injecting deterministic semantic fault and running TAP tests...";

  try {
    const res = await fetch("/api/sandbox/mutate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        sourceCode: code,
        testCode
      })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const nextCode = data.mutatedCode || code;
    dom.editorCode.value = nextCode;
    const notice = data.mutated
      ? {
          description: data.description,
          lineNumber: data.lineNumber,
          diff: data.diff
        }
      : {
          description: "No mutable operator found in current code",
          lineNumber: 1,
          diff: null
        };

    const embeddedResult = data.baselineResult || data.sandboxResult || data.tapResult || null;
    store.setState({
      editorCode: nextCode,
      mutationNotice: notice,
      baselineResult: embeddedResult,
      winner: null,
      attestation: null,
      postmortemMarkdown: "",
      lastRaceExecutionMode: null,
      cegisRepair: null,
      summaryMetrics: null,
      selectedLaneKey: null,
      trackComparison: { "open-weight": null, "nexus-auto": null },
      rightTab: data.diff?.unifiedDiff ? "diff" : store.getState().rightTab,
      routeInfo: estimateLocalRoutePreview(
        nextCode,
        testCode,
        store.getState().stackTrace,
        store.getState().routingMode,
        store.getState().servingTier,
        store.getState().loraModel
      )
    });

    syncNexusRoute(
      store.getState().routingMode,
      store.getState().servingTier,
      store.getState().loraModel
    );

    if (!embeddedResult) {
      await runBaselineSandbox();
    }
  } catch (err) {
    dom.baselineStatus.dataset.state = "fail";
    dom.baselineStatus.textContent = `Fault injection error: ${err.message}`;
  } finally {
    dom.btnInjectFault.disabled = false;
  }
}

function parseSseFrames(buffer, onEvent) {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const remainder = blocks.pop() ?? "";

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = "message";
    const dataLines = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) continue;
    try {
      const parsed = JSON.parse(dataLines.join("\n"));
      onEvent(eventName, parsed);
    } catch {
      // Skip malformed chunk
    }
  }

  return remainder;
}

async function startRace() {
  const current = store.getState();
  if (current.racing) return;

  const code = dom.editorCode.value;
  const tests = dom.editorTests.value;
  const raceStartTs = performance.now();

  const initialLanes = createDefaultLanes(
    current.routingMode,
    current.servingTier,
    current.loraModel
  );
  store.setState({
    editorCode: code,
    editorTests: tests,
    mutationNotice: null,
    racing: true,
    racePhase: "routing",
    raceError: "",
    cegisRepair: null,
    winner: null,
    attestation: null,
    postmortemMarkdown: "",
    lastRaceExecutionMode: null,
    summaryMetrics: null,
    selectedLaneKey: null,
    lanes: initialLanes,
    velocity: {
      fastTokens: 0,
      fastTokPerSec: 0,
      fastElapsedMs: 0,
      fastPct: 4,
      legacyTokens: 0,
      legacyTokPerSec: 45,
      legacyElapsedMs: 0,
      legacyPct: 0,
      done: false
    }
  });

  startLegacyTicker(raceStartTs);

  const laneTokens = { surgical: 0, hardened: 0, adversarial: 0, cegis_repair: 0 };

  function handleSseEvent(eventName, payload) {
    const state = store.getState();
    if (eventName === "route") {
      const nextLanes = { ...state.lanes };
      const laneList = Array.isArray(payload.lanes)
        ? payload.lanes
        : Object.values(payload.lanes || {});
      for (const item of laneList) {
        if (item.strategy && nextLanes[item.strategy]) {
          nextLanes[item.strategy] = {
            ...nextLanes[item.strategy],
            modelId: item.modelId || nextLanes[item.strategy].modelId,
            label: item.label || nextLanes[item.strategy].label,
            isLora: Boolean(item.isLora)
          };
        }
      }
      store.setState({
        routeInfo: payload,
        lanes: nextLanes,
        racePhase: "baseline"
      });
      return;
    }

    if (eventName === "baseline") {
      store.setState({
        baselineResult: payload,
        racePhase: "round1"
      });
      return;
    }

    if (eventName === "token") {
      const strategy = payload.strategy;
      const nextLanes = { ...state.lanes };
      if (strategy && nextLanes[strategy]) {
        const prev = nextLanes[strategy];
        nextLanes[strategy] = {
          ...prev,
          status: "streaming",
          modelId: payload.modelId || prev.modelId,
          tokensGenerated: payload.tokensGenerated ?? prev.tokensGenerated,
          tokPerSec: payload.tokPerSec ?? prev.tokPerSec,
          ttftMs: payload.ttftMs ?? prev.ttftMs,
          elapsedMs: payload.elapsedMs ?? prev.elapsedMs,
          streamPreview: (prev.streamPreview + (payload.chunk || "")).slice(-160)
        };
      }
      if (strategy && Object.prototype.hasOwnProperty.call(laneTokens, strategy)) {
        laneTokens[strategy] = Math.max(laneTokens[strategy], Number(payload.tokensGenerated || 0));
      }
      const totalFastTokens =
        laneTokens.surgical + laneTokens.hardened + laneTokens.adversarial + laneTokens.cegis_repair;
      const causalTokens = Math.max(
        laneTokens.surgical,
        laneTokens.hardened,
        laneTokens.adversarial
      ) + laneTokens.cegis_repair;

      const fastPct = Math.min(92, Math.max(state.velocity.fastPct, (causalTokens / 1030) * 90));
      store.setState({
        lanes: nextLanes,
        racePhase: payload.round === 2 ? "round2" : "round1",
        velocity: {
          ...state.velocity,
          fastTokens: totalFastTokens,
          fastTokPerSec: payload.tokPerSec || state.velocity.fastTokPerSec,
          fastElapsedMs: payload.elapsedMs || Math.round(performance.now() - raceStartTs),
          fastPct
        }
      });
      return;
    }

    if (eventName === "lane_verified") {
      const strategy = payload.strategy;
      const nextLanes = { ...state.lanes };
      if (strategy && nextLanes[strategy]) {
        nextLanes[strategy] = {
          ...nextLanes[strategy],
          ...payload,
          status: "verified"
        };
      }
      store.setState({
        lanes: nextLanes,
        racePhase: "sandbox1",
        selectedLaneKey: state.selectedLaneKey || strategy,
        velocity: {
          ...state.velocity,
          fastPct: Math.max(state.velocity.fastPct, 78)
        }
      });
      return;
    }

    if (eventName === "cegis_repair") {
      store.setState({
        cegisRepair: payload,
        racePhase: "round2",
        selectedLaneKey: "cegis_repair",
        velocity: {
          ...state.velocity,
          fastPct: 96
        }
      });
      return;
    }

    if (eventName === "complete") {
      stopLegacyTicker();
      const summary = payload.summaryMetrics || {};
      const repair = payload.cegisRepair || state.cegisRepair;
      const winner = payload.winner || null;
      const nextLanes = { ...state.lanes };
      if (payload.lanes) {
        const list = Array.isArray(payload.lanes)
          ? payload.lanes
          : Object.values(payload.lanes);
        for (const item of list) {
          if (item?.strategy && nextLanes[item.strategy]) {
            nextLanes[item.strategy] = {
              ...nextLanes[item.strategy],
              ...item,
              status: "verified"
            };
          }
        }
      }

      const preferredKey =
        repair && repair.passedAll
          ? "cegis_repair"
          : winner?.strategy || state.selectedLaneKey || "hardened";

      const wallMs = summary.wallMs ?? Math.round(performance.now() - raceStartTs);
      const legacyTokensAtFinish = Math.max(
        state.velocity.legacyTokens,
        Math.floor((Math.max(0, wallMs - 620) / 1000) * 45)
      );
      const legacyWallMs = summary.legacyWallMs || 46100;
      const completedRoutingMode = payload.routingMode || state.routingMode;
      const completedSummary = {
        routingMode: completedRoutingMode,
        wallMs,
        costUsd: Number(summary.totalCostUsd ?? 0),
        testsPassed: Number(winner?.totalTestsPassed ?? 0),
        testsRun: Number(winner?.totalTestsRun ?? 0),
        winnerModelId: winner?.modelId || "",
        cegisRoundsUsed: Number(payload.cegisRoundsUsed ?? (repair ? 2 : 1))
      };

      store.setState({
        racing: false,
        racePhase: "complete",
        lastRaceExecutionMode: payload.executionMode || null,
        routeInfo: payload.route || state.routeInfo,
        lanes: nextLanes,
        cegisRepair: repair,
        winner,
        attestation: payload.attestation || null,
        postmortemMarkdown: payload.postmortemMarkdown || "",
        summaryMetrics: {
          ...summary,
          servingTier: payload.servingTier || state.servingTier
        },
        nexusConfig: payload.nexusConfig || state.nexusConfig,
        selectedLaneKey: preferredKey,
        trackComparison: {
          ...state.trackComparison,
          [completedRoutingMode]: completedSummary
        },
        velocity: {
          fastTokens: summary.totalTokens || state.velocity.fastTokens,
          fastTokPerSec: summary.peakTokPerSec || state.velocity.fastTokPerSec || 1240,
          fastElapsedMs: wallMs,
          fastPct: 100,
          legacyTokens: legacyTokensAtFinish,
          legacyTokPerSec: 45,
          legacyElapsedMs: wallMs,
          legacyPct: Math.min(18, Math.max(2, (wallMs / legacyWallMs) * 100)),
          done: true
        }
      });
      return;
    }

    if (eventName === "error") {
      stopLegacyTicker();
      store.setState({
        racing: false,
        racePhase: "error",
        raceError: payload.message || payload.error || "Unknown error"
      });
    }
  }

  const modified = isScenarioModified({ ...current, editorCode: code, editorTests: tests });

  try {
    const res = await fetch("/api/race", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: modified ? undefined : current.selectedScenarioId || undefined,
        buggyCode: code,
        baselineTests: tests,
        stackTrace: current.stackTrace,
        routingMode: current.routingMode,
        servingTier: current.servingTier,
        loraModel: current.loraModel,
        executionMode: current.executionMode,
        credentials: {
          ...current.credentials,
          loraModel: current.loraModel
        }
      })
    });

    if (!res.ok || !res.body) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      sseBuffer = parseSseFrames(sseBuffer, handleSseEvent);
    }

    if (sseBuffer.trim()) {
      parseSseFrames(`${sseBuffer}\n\n`, handleSseEvent);
    }

    if (store.getState().racing) {
      stopLegacyTicker();
      store.setState({ racing: false });
    }
  } catch (err) {
    stopLegacyTicker();
    store.setState({
      racing: false,
      racePhase: "error",
      raceError: err.message
    });
  }
}

async function testV1Gateway() {
  const state = store.getState();
  const protocol = state.v1Protocol === "anthropic" ? "anthropic" : "openai";
  const endpoint = protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions";
  dom.btnTestV1.disabled = true;
  dom.btnTestV1.textContent = "Testing /v1...";

  try {
    const modified = isScenarioModified({
      ...state,
      editorCode: dom.editorCode.value,
      editorTests: dom.editorTests.value
    });
    const payload = buildV1GatewayPayload(
      modified ? undefined : state.selectedScenarioId,
      dom.editorCode.value,
      dom.editorTests.value,
      state.routingMode,
      protocol,
      state.servingTier,
      state.loraModel
    );
    const headers = { "Content-Type": "application/json" };
    if (protocol === "anthropic") {
      headers["anthropic-version"] = "2023-06-01";
      if (state.credentials.apiKey) {
        headers["x-api-key"] = state.credentials.apiKey;
      } else if (state.executionMode === "replay") {
        headers["x-api-key"] = "demo-replay";
      }
    } else if (state.credentials.apiKey) {
      headers["Authorization"] = `Bearer ${state.credentials.apiKey}`;
    } else if (state.executionMode === "replay") {
      headers["Authorization"] = "Bearer demo-replay";
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });

    const flashpointHeaders = {};
    for (const [k, v] of res.headers.entries()) {
      if (k.toLowerCase().startsWith("x-flashpoint-")) {
        flashpointHeaders[k] = v;
      }
    }
    const body = await res.json();
    store.setState({
      rightTab: "v1",
      v1Result: {
        endpoint,
        status: res.status,
        headers: flashpointHeaders,
        body
      }
    });
  } catch (err) {
    store.setState({
      rightTab: "v1",
      v1Result: {
        endpoint,
        status: 0,
        headers: { error: err.message },
        body: { error: err.message }
      }
    });
  } finally {
    dom.btnTestV1.disabled = false;
    dom.btnTestV1.textContent = "Test /v1 gateway";
  }
}

function buildFallbackPostmortemMarkdown(state) {
  const winner = state.winner || {};
  const metrics = state.summaryMetrics || {};
  const patch = getSelectedPatchData(state);
  const sha = state.attestation?.digests?.bundleSha256 || "";
  return [
    `# Flashpoint CEGIS Incident Postmortem: ${state.selectedScenarioId || "custom"}`,
    "",
    `- **Verdict**: ${winner.passedAll ? "VERIFIED PASS (100% TAP)" : "COMPLETED"}`,
    `- **Routing Track**: \`${state.routingMode}\` | **Serving Tier**: \`${state.servingTier}\``,
    `- **Winning Candidate**: \`${winner.strategy || "unknown"}\` via \`${winner.modelId || "unknown"}\``,
    `- **TAP Verification**: ${winner.totalTestsPassed ?? 0}/${winner.totalTestsRun ?? 0} passed (${metrics.wallMs ?? 0} ms wall clock, ${metrics.speedupFactor ?? 0}x speedup)`,
    ...(sha ? [`- **Attestation SHA-256**: \`${sha}\``] : []),
    "",
    "## Verified Unified Diff",
    "",
    "```diff",
    (patch?.unifiedDiff || "").trim() || "(no diff)",
    "```",
    ""
  ].join("\n");
}

function downloadAttestationReceipt() {
  const state = store.getState();
  if (!state.attestation) return;
  const rawId = state.attestation.scenarioId || state.selectedScenarioId || "custom";
  const safeId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, "-");
  const filename = `flashpoint-attestation-${safeId}.json`;
  const blob = new Blob([JSON.stringify(state.attestation, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function runBenchmarkSuite() {
  const current = store.getState();
  if (current.suiteRunning) return;

  store.setState({
    rightTab: "suite",
    suiteRunning: true,
    suiteResults: [],
    suiteAggregate: null,
    suiteStatus: "Starting 5-incident CEGIS fleet sweep..."
  });

  function upsertSuiteResult(entry) {
    const prev = store.getState().suiteResults || [];
    const idx = prev.findIndex((r) => r.scenarioId === entry.scenarioId);
    if (idx === -1) return [...prev, entry];
    const next = prev.slice();
    next[idx] = { ...next[idx], ...entry };
    return next;
  }

  function handleBenchmarkEvent(eventName, payload) {
    const state = store.getState();
    if (eventName === "suite_start") {
      const total = payload.totalScenarios || 5;
      store.setState({
        suiteStatus: `Running 0/${total} incidents (${payload.executionMode || "replay"} mode, ${payload.routingMode || state.routingMode})...`
      });
      return;
    }

    if (eventName === "scenario_start") {
      const nextResults = upsertSuiteResult({
        scenarioId: payload.scenarioId,
        title: payload.title,
        domain: payload.domain,
        status: "running"
      });
      store.setState({
        suiteResults: nextResults,
        suiteStatus: `Verifying ${payload.title || payload.scenarioId}...`
      });
      return;
    }

    if (eventName === "scenario_complete") {
      const nextResults = upsertSuiteResult({
        ...payload,
        status: "complete"
      });
      const doneCount = nextResults.filter((r) => r.status !== "running").length;
      const total = Math.max(
        doneCount,
        (state.scenarios || []).filter((s) => s.id && s.id !== "custom").length || 5
      );
      store.setState({
        suiteResults: nextResults,
        suiteStatus: `Verified ${doneCount}/${total}: ${payload.scenarioId} (${Math.round(payload.wallMs || 0)} ms)`
      });
      return;
    }

    if (eventName === "suite_complete") {
      const finalResults =
        Array.isArray(payload.results) && payload.results.length > 0
          ? payload.results.map((r) => ({ ...r, status: "complete" }))
          : state.suiteResults;
      store.setState({
        suiteRunning: false,
        suiteResults: finalResults,
        suiteAggregate: payload.aggregate
          ? { ...payload.aggregate, servingTier: payload.servingTier || current.servingTier }
          : null,
        suiteStatus: ""
      });
      return;
    }

    if (eventName === "error") {
      store.setState({
        suiteRunning: false,
        suiteStatus: `Suite error: ${payload.message || payload.error || "Unknown error"}`
      });
    }
  }

  try {
    const res = await fetch("/api/benchmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routingMode: current.routingMode,
        servingTier: current.servingTier,
        loraModel: current.loraModel,
        executionMode: current.executionMode,
        credentials: {
          ...current.credentials,
          loraModel: current.loraModel
        }
      })
    });

    if (!res.ok || !res.body) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      sseBuffer = parseSseFrames(sseBuffer, handleBenchmarkEvent);
    }

    if (sseBuffer.trim()) {
      parseSseFrames(`${sseBuffer}\n\n`, handleBenchmarkEvent);
    }

    if (store.getState().suiteRunning) {
      store.setState({ suiteRunning: false });
    }
  } catch (err) {
    store.setState({
      suiteRunning: false,
      suiteStatus: `Suite error: ${err.message}`
    });
  }
}

async function verifyFireworksKey() {
  const apiKey = dom.inputFwKey.value.trim();
  const anthropicApiKey = dom.inputAnthropicKey.value.trim();
  const openaiApiKey = dom.inputOpenaiKey.value.trim();

  store.setState({
    credentials: { apiKey, anthropicApiKey, openaiApiKey },
    keyVerifying: true
  });
  dom.btnVerifyKey.disabled = true;
  dom.btnVerifyKey.textContent = "Verifying...";

  try {
    const res = await fetch("/api/nexus/ping", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey })
    });
    const data = await res.json();
    store.setState({ keyVerifyResult: data, keyVerifying: false });
  } catch (err) {
    store.setState({
      keyVerifyResult: { ok: false, status: 0, error: err.message },
      keyVerifying: false
    });
  } finally {
    dom.btnVerifyKey.disabled = false;
    dom.btnVerifyKey.textContent = "Verify key";
  }
}

function setBackgroundInert(isInert) {
  for (const el of [dom.topbar, dom.tourBanner, dom.workbench]) {
    if (el) {
      el.inert = Boolean(isInert);
    }
  }
}

function openKeyDrawer() {
  setBackgroundInert(true);
  dom.drawerBackdrop.hidden = false;
  dom.drawer.hidden = false;
  dom.inputFwKey.focus();
}

function closeKeyDrawer() {
  setBackgroundInert(false);
  dom.drawerBackdrop.hidden = true;
  dom.drawer.hidden = true;
  dom.btnOpenKeyDrawer.focus();
}

async function copyText(text, btn, defaultLabel) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const orig = defaultLabel || btn.textContent;
    btn.textContent = "Copied";
    setTimeout(() => {
      btn.textContent = orig;
    }, 1200);
  } catch {
    // Clipboard blocked
  }
}

async function runTourStepAction() {
  const state = store.getState();
  const step = TOUR_STEPS[state.tour.stepIndex];
  if (!step) return;

  if (step.id === "baseline") {
    await runBaselineSandbox();
    return;
  }
  if (step.id === "race") {
    await startRace();
    return;
  }
  if (step.id === "cegis") {
    store.setState({ rightTab: "tap" });
    return;
  }
  if (step.id === "gateway") {
    store.setState({ rightTab: "v1" });
    await testV1Gateway();
  }
}

async function compareBothTracks() {
  const current = store.getState();
  if (current.racing || current.comparingTracks) return;

  const startingTrack = current.routingMode === "nexus-auto" ? "nexus-auto" : "open-weight";
  const otherTrack = startingTrack === "nexus-auto" ? "open-weight" : "nexus-auto";

  store.setState({ comparingTracks: true });

  try {
    for (const track of [otherTrack, startingTrack]) {
      const latest = store.getState();
      store.setState({
        routingMode: track,
        racePhase: "idle",
        lanes: createDefaultLanes(track, latest.servingTier, latest.loraModel),
        routeInfo: estimateLocalRoutePreview(
          dom.editorCode.value,
          dom.editorTests.value,
          latest.stackTrace,
          track,
          latest.servingTier,
          latest.loraModel
        )
      });
      fetchNexusConfig(track, latest.servingTier, latest.loraModel);
      await startRace();
    }
  } finally {
    store.setState({ comparingTracks: false });
  }
}

function wireEvents() {
  dom.scenarioSelect.addEventListener("change", (e) => {
    selectScenario(e.target.value);
  });

  document.querySelectorAll('input[name="routing-mode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      const routingMode = e.target.value;
      const state = store.getState();
      if (state.racing || state.comparingTracks) return;

      const hadCompletedRace = Boolean(state.winner) && !state.racing;
      const nextRouteInfo = estimateLocalRoutePreview(
        dom.editorCode.value,
        dom.editorTests.value,
        state.stackTrace,
        routingMode,
        state.servingTier,
        state.loraModel
      );

      if (hadCompletedRace) {
        store.setState({
          routingMode,
          routeInfo: nextRouteInfo
        });
        fetchNexusConfig(routingMode);
        startRace();
        return;
      }

      store.setState({
        routingMode,
        racePhase: "idle",
        lanes: createDefaultLanes(routingMode, state.servingTier, state.loraModel),
        cegisRepair: null,
        winner: null,
        attestation: null,
        summaryMetrics: null,
        selectedLaneKey: null,
        velocity: createInitialVelocity(),
        routeInfo: nextRouteInfo
      });
      fetchNexusConfig(routingMode);
      syncNexusRoute(routingMode, state.servingTier, state.loraModel);
    });
  });

  if (dom.nexusRouteStrip) {
    dom.nexusRouteStrip.addEventListener("click", (e) => {
      const btn = e.target.closest("#btn-compare-tracks");
      if (!btn || btn.disabled) return;
      compareBothTracks();
    });

    dom.nexusRouteStrip.addEventListener("change", (e) => {
      if (!e.target.matches('input[name="serving-tier"]')) return;
      const servingTier = e.target.value === "spot" ? "spot" : "ultrafast";
      const state = store.getState();
      if (state.racing || state.comparingTracks) return;

      const hadCompletedRace = Boolean(state.winner) && !state.racing;
      const nextRouteInfo = estimateLocalRoutePreview(
        dom.editorCode.value,
        dom.editorTests.value,
        state.stackTrace,
        state.routingMode,
        servingTier,
        state.loraModel
      );

      if (hadCompletedRace) {
        store.setState({
          servingTier,
          trackComparison: { "open-weight": null, "nexus-auto": null },
          routeInfo: nextRouteInfo
        });
        fetchNexusConfig(state.routingMode, servingTier, state.loraModel);
        startRace();
        return;
      }

      store.setState({
        servingTier,
        racePhase: "idle",
        lanes: createDefaultLanes(state.routingMode, servingTier, state.loraModel),
        cegisRepair: null,
        winner: null,
        attestation: null,
        summaryMetrics: null,
        selectedLaneKey: null,
        trackComparison: { "open-weight": null, "nexus-auto": null },
        velocity: createInitialVelocity(),
        routeInfo: nextRouteInfo
      });
      fetchNexusConfig(state.routingMode, servingTier, state.loraModel);
      syncNexusRoute(state.routingMode, servingTier, state.loraModel);
    });
  }

  document.querySelectorAll('input[name="v1-protocol"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      store.setState({ v1Protocol: e.target.value, v1Result: null });
    });
  });

  document.querySelectorAll('input[name="nexus-harness"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      store.setState({ nexusHarness: e.target.value });
    });
  });

  document.querySelectorAll('input[name="execution-mode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      store.setState({ executionMode: e.target.value });
    });
  });

  const syncCredentials = () => {
    store.setState({
      lastRaceExecutionMode: null,
      credentials: {
        apiKey: dom.inputFwKey.value.trim(),
        anthropicApiKey: dom.inputAnthropicKey.value.trim(),
        openaiApiKey: dom.inputOpenaiKey.value.trim()
      }
    });
  };
  dom.inputFwKey.addEventListener("input", syncCredentials);
  dom.inputAnthropicKey.addEventListener("input", syncCredentials);
  dom.inputOpenaiKey.addEventListener("input", syncCredentials);

  if (dom.inputLoraModel) {
    dom.inputLoraModel.addEventListener("input", () => {
      const loraModel = dom.inputLoraModel.value.trim();
      const state = store.getState();
      const nextRouteInfo = estimateLocalRoutePreview(
        dom.editorCode.value,
        dom.editorTests.value,
        state.stackTrace,
        state.routingMode,
        state.servingTier,
        loraModel
      );
      const patch = {
        loraModel,
        trackComparison: { "open-weight": null, "nexus-auto": null },
        routeInfo: nextRouteInfo
      };
      if (!state.racing && !state.winner) {
        patch.lanes = createDefaultLanes(state.routingMode, state.servingTier, loraModel);
      }
      store.setState(patch);
      renderLoraValidation(dom.loraValidationMsg, loraModel);
      fetchNexusConfig(state.routingMode, state.servingTier, loraModel);
      scheduleSyncNexusRoute();
    });
  }

  dom.editorCode.addEventListener("input", () => {
    const state = store.getState();
    store.setState({
      editorCode: dom.editorCode.value,
      trackComparison: { "open-weight": null, "nexus-auto": null },
      routeInfo: estimateLocalRoutePreview(
        dom.editorCode.value,
        dom.editorTests.value,
        state.stackTrace,
        state.routingMode,
        state.servingTier,
        state.loraModel
      )
    });
    scheduleSyncNexusRoute();
  });

  dom.editorTests.addEventListener("input", () => {
    const state = store.getState();
    store.setState({
      editorTests: dom.editorTests.value,
      trackComparison: { "open-weight": null, "nexus-auto": null },
      routeInfo: estimateLocalRoutePreview(
        dom.editorCode.value,
        dom.editorTests.value,
        state.stackTrace,
        state.routingMode,
        state.servingTier,
        state.loraModel
      )
    });
    scheduleSyncNexusRoute();
  });

  document.getElementById("tab-left-code").addEventListener("click", () => store.setState({ leftTab: "code" }));
  document.getElementById("tab-left-tests").addEventListener("click", () => store.setState({ leftTab: "tests" }));
  document.getElementById("tab-left-trace").addEventListener("click", () => store.setState({ leftTab: "trace" }));

  document.getElementById("tab-right-diff").addEventListener("click", () => store.setState({ rightTab: "diff" }));
  document.getElementById("tab-right-tap").addEventListener("click", () => store.setState({ rightTab: "tap" }));
  document.getElementById("tab-right-v1").addEventListener("click", () => store.setState({ rightTab: "v1" }));
  document.getElementById("tab-right-nexus").addEventListener("click", () => store.setState({ rightTab: "nexus" }));
  document.getElementById("tab-right-suite").addEventListener("click", () => store.setState({ rightTab: "suite" }));

  dom.btnRunBaseline.addEventListener("click", runBaselineSandbox);
  dom.btnInjectFault.addEventListener("click", injectLiveFault);
  dom.btnRace.addEventListener("click", startRace);

  dom.laneTableBody.addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-lane-key]");
    if (!row) return;
    store.setState({ selectedLaneKey: row.dataset.laneKey, rightTab: "diff" });
  });

  dom.laneTableBody.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const row = e.target.closest("tr[data-lane-key]");
    if (!row) return;
    e.preventDefault();
    store.setState({ selectedLaneKey: row.dataset.laneKey, rightTab: "diff" });
  });

  dom.cegisRound2Banner.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-select-lane]");
    if (!btn) return;
    store.setState({ selectedLaneKey: btn.dataset.selectLane, rightTab: "diff" });
  });

  dom.btnApplyFix.addEventListener("click", () => {
    const patch = getSelectedPatchData(store.getState());
    if (!patch || !patch.code) return;
    dom.editorCode.value = patch.code;
    const state = store.getState();
    store.setState({
      editorCode: patch.code,
      leftTab: "code",
      mutationNotice: null,
      baselineResult: null,
      trackComparison: { "open-weight": null, "nexus-auto": null },
      routeInfo: estimateLocalRoutePreview(
        patch.code,
        dom.editorTests.value,
        state.stackTrace,
        state.routingMode,
        state.servingTier,
        state.loraModel
      )
    });
    syncNexusRoute(state.routingMode, state.servingTier, state.loraModel);
    dom.baselineStatus.removeAttribute("data-state");
    dom.baselineStatus.textContent = "Applied verified fix to editor. Click Run baseline to confirm green TAP pass.";
  });

  dom.btnDownloadReceipt.addEventListener("click", downloadAttestationReceipt);

  if (dom.btnCopyPostmortem) {
    dom.btnCopyPostmortem.addEventListener("click", () => {
      const state = store.getState();
      const md = state.postmortemMarkdown || buildFallbackPostmortemMarkdown(state);
      copyText(md, dom.btnCopyPostmortem, "Copy postmortem");
    });
  }

  dom.btnCopyDiff.addEventListener("click", () => {
    const patch = getSelectedPatchData(store.getState());
    copyText(patch?.unifiedDiff || "", dom.btnCopyDiff, "Copy diff");
  });

  dom.btnCopyV1Curl.addEventListener("click", () => {
    copyText(dom.v1CurlPre.textContent, dom.btnCopyV1Curl, "Copy curl");
  });

  dom.btnTestV1.addEventListener("click", testV1Gateway);

  dom.btnCopyNexusCmd.addEventListener("click", () => {
    copyText(dom.nexusCmdPre.textContent, dom.btnCopyNexusCmd, "Copy commands");
  });

  dom.btnCopyNexusCfg.addEventListener("click", () => {
    copyText(dom.nexusCfgPre.textContent, dom.btnCopyNexusCfg, "Copy config");
  });

  dom.btnRunSuite.addEventListener("click", runBenchmarkSuite);

  dom.roiSlider.addEventListener("input", () => {
    store.setState({ roiRepairsPerDay: Number(dom.roiSlider.value) || 250 });
  });

  dom.btnOpenKeyDrawer.addEventListener("click", openKeyDrawer);
  dom.btnCloseKeyDrawer.addEventListener("click", closeKeyDrawer);
  dom.drawerBackdrop.addEventListener("click", closeKeyDrawer);
  dom.btnVerifyKey.addEventListener("click", verifyFireworksKey);
  dom.btnClearKeys.addEventListener("click", () => {
    dom.inputFwKey.value = "";
    dom.inputAnthropicKey.value = "";
    dom.inputOpenaiKey.value = "";
    if (dom.inputLoraModel) {
      dom.inputLoraModel.value = "";
    }
    const state = store.getState();
    const nextRouteInfo = estimateLocalRoutePreview(
      dom.editorCode.value,
      dom.editorTests.value,
      state.stackTrace,
      state.routingMode,
      state.servingTier,
      ""
    );
    const patch = {
      credentials: { apiKey: "", anthropicApiKey: "", openaiApiKey: "" },
      lastRaceExecutionMode: null,
      loraModel: "",
      keyVerifyResult: null,
      trackComparison: { "open-weight": null, "nexus-auto": null },
      routeInfo: nextRouteInfo
    };
    if (!state.racing && !state.winner) {
      patch.lanes = createDefaultLanes(state.routingMode, state.servingTier, "");
    }
    store.setState(patch);
    renderLoraValidation(dom.loraValidationMsg, "");
    fetchNexusConfig(state.routingMode, state.servingTier, "");
    syncNexusRoute(state.routingMode, state.servingTier, "");
  });

  dom.btnGuidedTour.addEventListener("click", () => {
    const active = store.getState().tour.active;
    store.setState({ tour: { active: !active, stepIndex: 0 } });
  });

  dom.btnTourClose.addEventListener("click", () => {
    store.setState({ tour: { active: false, stepIndex: 0 } });
  });

  dom.btnTourNext.addEventListener("click", () => {
    const tour = store.getState().tour;
    if (tour.stepIndex >= TOUR_STEPS.length - 1) {
      store.setState({ tour: { active: false, stepIndex: 0 } });
    } else {
      store.setState({ tour: { active: true, stepIndex: tour.stepIndex + 1 } });
    }
  });

  dom.btnTourAction.addEventListener("click", runTourStepAction);

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      startRace();
      return;
    }
    if (e.key === "Escape" && !dom.drawer.hidden) {
      closeKeyDrawer();
    }
  });
}

async function boot() {
  wireEvents();

  const urlParams = new URLSearchParams(window.location.search);
  const tourRequested = urlParams.get("tour") === "1";

  const [healthRes, scenariosRes] = await Promise.allSettled([
    fetch("/api/health").then((r) => (r.ok ? r.json() : null)),
    fetch("/api/scenarios").then((r) => (r.ok ? r.json() : null))
  ]);

  const rawHealth =
    healthRes.status === "fulfilled" && healthRes.value
      ? healthRes.value
      : store.getState().health;

  const health = {
    ...rawHealth,
    serverEnvKeyConfigured: Boolean(
      rawHealth.serverEnvKeyConfigured ||
        rawHealth.hasServerKey ||
        rawHealth.fireworksConfigured ||
        rawHealth.executionMode === "live"
    )
  };

  const rawScenarios =
    scenariosRes.status === "fulfilled" && scenariosRes.value
      ? scenariosRes.value
      : [];
  const baseScenarios = Array.isArray(rawScenarios)
    ? rawScenarios
    : rawScenarios.scenarios || [];
  const scenarios = baseScenarios.some((s) => s.id === "custom")
    ? baseScenarios
    : [...baseScenarios, CUSTOM_SCENARIO_STARTER];

  const defaultId =
    scenarios.find((s) => s.id === "webhook-idempotency")?.id ||
    scenarios[0]?.id ||
    "";

  store.setState({
    health,
    scenarios,
    tour: { active: tourRequested, stepIndex: 0 }
  });

  renderScenarioSelect(dom.scenarioSelect, scenarios, defaultId);
  if (defaultId) {
    selectScenario(defaultId);
  } else {
    render(store.getState());
  }

  const bootState = store.getState();
  fetchNexusConfig(bootState.routingMode, bootState.servingTier, bootState.loraModel);
}

boot();
