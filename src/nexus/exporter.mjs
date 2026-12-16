import {
  FIREWORKS_DEFAULT_BASE_URL,
  MODELS,
  isValidFireworksLoraId
} from "./catalog.mjs";

/**
 * Generate ready-to-run Fireworks Nexus CLI commands, harness configs,
 * and drop-in OpenAI /v1 gateway curl snippets.
 */
export function generateNexusConfigs({
  routingMode = "open-weight",
  servingTier = "ultrafast",
  loraModel = "",
  preferredModel = "deepseek-v4p1-flash-1017-ultrafast",
  gatewayOrigin = "http://localhost:4310"
} = {}) {
  const normalizedMode = routingMode === "nexus-auto" ? "nexus-auto" : "open-weight";
  const effectiveTier = servingTier === "spot" ? "spot" : "ultrafast";
  const rawLora = String(loraModel || "").trim();
  const cleanLora = isValidFireworksLoraId(rawLora) ? rawLora : "";

  const resolvedModelId =
    normalizedMode === "nexus-auto" && preferredModel === "deepseek-v4p1-flash-1017-ultrafast"
      ? "auto"
      : preferredModel;

  const modelSpec =
    MODELS[resolvedModelId] ||
    (isValidFireworksLoraId(resolvedModelId)
      ? {
          id: resolvedModelId,
          apiModel: resolvedModelId,
          label: `Serverless LoRA (${resolvedModelId.split("/").pop()})`
        }
      : MODELS["deepseek-v4p1-flash-1017-ultrafast"]);
  const apiModel = modelSpec.apiModel;
  const gatewayModel =
    normalizedMode === "nexus-auto"
      ? "flashpoint/nexus-auto"
      : effectiveTier === "spot"
        ? "flashpoint/cegis-spot"
        : "flashpoint/cegis-ultrafast";
  const cleanOrigin = String(gatewayOrigin || "http://localhost:4310").replace(/\/+$/, "");

  const claudeSettings = {
    env: {
      ANTHROPIC_BASE_URL: "https://api.fireworks.ai/inference",
      ANTHROPIC_AUTH_TOKEN: "${FIREWORKS_API_KEY}",
      ANTHROPIC_MODEL: apiModel,
      ANTHROPIC_SMALL_FAST_MODEL: MODELS["deepseek-v4p1-flash-1017-ultrafast"].apiModel,
      FLASHPOINT_GATEWAY_URL: `${cleanOrigin}/v1`
    }
  };

  const codexToml = [
    `model = "${gatewayModel}"`,
    `model_provider = "flashpoint"`,
    "",
    "[model_providers.flashpoint]",
    `name = "Flashpoint CEGIS Gateway (${normalizedMode})"`,
    `base_url = "${cleanOrigin}/v1"`,
    `env_key = "FIREWORKS_API_KEY"`,
    `wire_api = "chat"`,
    "",
    "[model_providers.fireworks_direct]",
    `name = "Fireworks Nexus Direct"`,
    `base_url = "${FIREWORKS_DEFAULT_BASE_URL}"`,
    `env_key = "FIREWORKS_API_KEY"`,
    `wire_api = "chat"`
  ].join("\n");

  const openCodeConfig = {
    $schema: "https://opencode.ai/config.json",
    model: `flashpoint/${gatewayModel}`,
    provider: {
      flashpoint: {
        npm: "@ai-sdk/openai-compatible",
        name: "Flashpoint CEGIS Verification Gateway",
        options: {
          baseURL: `${cleanOrigin}/v1`,
          apiKey: "{env:FIREWORKS_API_KEY}"
        },
        models: {
          [gatewayModel]: {
            name:
              normalizedMode === "nexus-auto"
                ? "Flashpoint Nexus Auto + 2-Round CEGIS"
                : "Flashpoint Open-Weight Ultra-fast CEGIS"
          },
          [apiModel]: {
            name: modelSpec.label
          }
        }
      }
    }
  };

  const flashpointMetaEntries = [
    `"scenarioId": "webhook-idempotency"`,
    `"routingMode": "${normalizedMode}"`
  ];
  if (effectiveTier !== "ultrafast") {
    flashpointMetaEntries.push(`"servingTier": "${effectiveTier}"`);
  }
  if (cleanLora) {
    flashpointMetaEntries.push(`"loraModel": "${cleanLora}"`);
  }
  const flashpointMetaJson = `{ ${flashpointMetaEntries.join(", ")} }`;

  const gatewayCurl = [
    `curl -i -sS -X POST "${cleanOrigin}/v1/chat/completions" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "Authorization: Bearer \${FIREWORKS_API_KEY:-demo-replay}" \\`,
    `  -d '{`,
    `    "model": "${gatewayModel}",`,
    `    "messages": [`,
    `      { "role": "user", "content": "Verify and patch the webhook-idempotency incident via 2-round CEGIS." }`,
    `    ],`,
    `    "flashpoint": ${flashpointMetaJson}`,
    `  }'`
  ].join("\n");

  const anthropicCurl = [
    `curl -i -sS -X POST "${cleanOrigin}/v1/messages" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -H "anthropic-version: 2023-06-01" \\`,
    `  -H "x-api-key: \${FIREWORKS_API_KEY:-demo-replay}" \\`,
    `  -d '{`,
    `    "model": "${gatewayModel}",`,
    `    "max_tokens": 1024,`,
    `    "messages": [`,
    `      { "role": "user", "content": "Verify and patch the webhook-idempotency incident via 2-round CEGIS." }`,
    `    ],`,
    `    "flashpoint": ${flashpointMetaJson}`,
    `  }'`
  ].join("\n");

  const mcpConfig = {
    mcpServers: {
      flashpoint: {
        command: "node",
        args: ["./bin/flashpoint.mjs", "mcp"]
      }
    }
  };

  return {
    routingMode: normalizedMode,
    servingTier: effectiveTier,
    loraAdapter: cleanLora || null,
    preferredModel: modelSpec.id,
    apiModel,
    gatewayModel,
    installCommand: "curl -fsSL https://nexus.fireworks.ai/install.sh | bash",
    loginCommand: "nexus login",
    claudeCode: {
      command: `nexus claude --model ${apiModel}`,
      settingsPath: "~/.claude/settings.json",
      settingsJson: JSON.stringify(claudeSettings, null, 2)
    },
    codex: {
      command: `nexus codex --model ${apiModel}`,
      configPath: "~/.codex/config.toml",
      configToml: codexToml
    },
    openCode: {
      command: `nexus opencode --model ${apiModel}`,
      configPath: "~/.config/opencode/opencode.json",
      configJson: JSON.stringify(openCodeConfig, null, 2)
    },
    mcp: {
      command: "claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp",
      configPath: ".mcp.json",
      configJson: JSON.stringify(mcpConfig, null, 2)
    },
    gatewayCurl,
    anthropicCurl
  };
}
