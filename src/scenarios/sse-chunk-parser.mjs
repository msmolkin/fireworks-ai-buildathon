const buggyCode = `export function createSseJsonParser() {
  function parseFrame(rawFrame) {
    const lines = rawFrame.split("\\n");
    let eventName = "message";
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    const payload = dataLines.join("\\n");
    if (payload === "[DONE]") {
      return { event: eventName, done: true, data: null };
    }
    return { event: eventName, done: false, data: JSON.parse(payload) };
  }

  function push(chunk) {
    if (!chunk) return [];
    const frames = String(chunk).split("\\n\\n");
    const events = [];
    for (const frame of frames) {
      if (!frame.trim()) continue;
      const parsed = parseFrame(frame);
      if (parsed) events.push(parsed);
    }
    return events;
  }

  function flush() {
    return [];
  }

  return { push, flush };
}
`;

const baselineTests = `import test from "node:test";
import assert from "node:assert/strict";
import { createSseJsonParser } from "./target.mjs";

test("parses complete single-chunk SSE JSON frames", () => {
  const parser = createSseJsonParser();
  const events = parser.push('event: token\\ndata: {"chunk":"hello","n":1}\\n\\n');
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "token");
  assert.deepEqual(events[0].data, { chunk: "hello", n: 1 });
});

test("reassembles JSON payloads split across TCP chunk boundaries", () => {
  const parser = createSseJsonParser();
  const part1 = parser.push('event: token\\ndata: {"chunk":"ultra');
  assert.equal(part1.length, 0, "incomplete frame must remain buffered");

  const part2 = parser.push('-fast","tokens":42}\\n\\n');
  assert.equal(part2.length, 1);
  assert.deepEqual(part2[0].data, { chunk: "ultra-fast", tokens: 42 });
});

test("joins multi-line data fields within a single SSE frame", () => {
  const parser = createSseJsonParser();
  const events = parser.push('data: {"a":\\ndata: 123}\\n\\n');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].data, { a: 123 });
});
`;

const adversarialTests = `import test from "node:test";
import assert from "node:assert/strict";
import { createSseJsonParser } from "./target.mjs";

test("handles CRLF (\\\\r\\\\n\\\\r\\\\n) boundaries split across TCP packets", () => {
  const parser = createSseJsonParser();
  const c1 = parser.push('event: token\\r\\ndata: {"ok":true}\\r\\n\\r');
  assert.equal(c1.length, 0);

  const c2 = parser.push('\\nevent: done\\r\\ndata: [DONE]\\r\\n\\r\\n');
  assert.equal(c2.length, 2, "must emit both CRLF-delimited events immediately");
  assert.equal(c2[0].event, "token");
  assert.deepEqual(c2[0].data, { ok: true });
  assert.equal(c2[1].done, true);
});

test("ignores SSE heartbeat comments and flushes trailing frame cleanly", () => {
  const parser = createSseJsonParser();
  const first = parser.push(': keepalive\\r\\n\\r\\ndata: {"seq":7}');
  assert.equal(first.length, 0);

  const flushed = parser.flush();
  assert.equal(flushed.length, 1);
  assert.deepEqual(flushed[0].data, { seq: 7 });
});
`;

const surgicalPatchedCode = `export function createSseJsonParser() {
  let buffer = "";

  function parseFrame(rawFrame) {
    const lines = rawFrame.split("\\n");
    let eventName = "message";
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    const payload = dataLines.join("\\n");
    if (payload === "[DONE]") {
      return { event: eventName, done: true, data: null };
    }
    return { event: eventName, done: false, data: JSON.parse(payload) };
  }

  function push(chunk) {
    if (!chunk) return [];
    buffer += String(chunk);
    const frames = buffer.split("\\n\\n");
    buffer = frames.pop() ?? "";
    const events = [];
    for (const frame of frames) {
      if (!frame.trim()) continue;
      const parsed = parseFrame(frame);
      if (parsed) events.push(parsed);
    }
    return events;
  }

  function flush() {
    if (!buffer.trim()) {
      buffer = "";
      return [];
    }
    const remaining = buffer;
    buffer = "";
    const parsed = parseFrame(remaining);
    return parsed ? [parsed] : [];
  }

  return { push, flush };
}
`;

const surgicalRepairedCode = `export function createSseJsonParser() {
  let buffer = "";

  function parseFrame(rawFrame) {
    const lines = rawFrame.split(/\\r?\\n/);
    let eventName = "message";
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    const payload = dataLines.join("\\n");
    if (payload === "[DONE]") {
      return { event: eventName, done: true, data: null };
    }
    return { event: eventName, done: false, data: JSON.parse(payload) };
  }

  function push(chunk) {
    if (!chunk) return [];
    buffer += String(chunk);
    const events = [];
    let match;
    while ((match = /\\r?\\n\\r?\\n/.exec(buffer)) !== null) {
      const frame = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      if (!frame.trim()) continue;
      const parsed = parseFrame(frame);
      if (parsed) events.push(parsed);
    }
    return events;
  }

  function flush() {
    if (!buffer.trim()) {
      buffer = "";
      return [];
    }
    const remaining = buffer;
    buffer = "";
    const parsed = parseFrame(remaining);
    return parsed ? [parsed] : [];
  }

  return { push, flush };
}
`;

const hardenedPatchedCode = `export function createSseJsonParser() {
  let buffer = "";

  function parseFrame(rawFrame) {
    const lines = rawFrame.split(/\\r?\\n/);
    let eventName = "message";
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;
      const field = line.slice(0, colonIdx);
      let value = line.slice(colonIdx + 1);
      if (value.startsWith(" ")) value = value.slice(1);

      if (field === "event") {
        eventName = value || "message";
      } else if (field === "data") {
        dataLines.push(value);
      }
    }

    if (dataLines.length === 0) return null;
    const payload = dataLines.join("\\n");
    if (payload === "[DONE]") {
      return { event: eventName, done: true, data: null };
    }
    return { event: eventName, done: false, data: JSON.parse(payload) };
  }

  function drain(flushAll = false) {
    const events = [];
    const boundary = /\\r?\\n\\r?\\n/;
    let match = boundary.exec(buffer);

    while (match !== null) {
      const rawFrame = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      if (rawFrame.trim()) {
        const parsed = parseFrame(rawFrame);
        if (parsed) events.push(parsed);
      }
      match = boundary.exec(buffer);
    }

    if (flushAll && buffer.trim()) {
      const tail = buffer;
      buffer = "";
      const parsed = parseFrame(tail);
      if (parsed) events.push(parsed);
    } else if (flushAll) {
      buffer = "";
    }

    return events;
  }

  function push(chunk) {
    if (chunk === undefined || chunk === null) return [];
    buffer += String(chunk);
    return drain(false);
  }

  function flush() {
    return drain(true);
  }

  return { push, flush };
}
`;

const adversarialPatchedCode = `export function createSseJsonParser() {
  let buffer = "";

  function parseFrame(rawFrame) {
    const lines = rawFrame.split(/\\r?\\n/);
    let eventName = "message";
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    const payload = dataLines.join("\\n");
    if (payload === "[DONE]") {
      return { event: eventName, done: true, data: null };
    }
    return { event: eventName, done: false, data: JSON.parse(payload) };
  }

  function push(chunk) {
    if (!chunk) return [];
    buffer += String(chunk);
    const events = [];
    const sep = /\\r?\\n\\r?\\n/;
    let match;
    while ((match = sep.exec(buffer)) !== null) {
      const raw = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      if (raw.trim()) {
        const parsed = parseFrame(raw);
        if (parsed) events.push(parsed);
      }
    }
    return events;
  }

  function flush() {
    if (!buffer.trim()) {
      buffer = "";
      return [];
    }
    const tail = buffer;
    buffer = "";
    const parsed = parseFrame(tail);
    return parsed ? [parsed] : [];
  }

  return { push, flush };
}
`;

export default {
  id: "sse-chunk-parser",
  title: "Streaming SSE TCP Chunk Boundary Corruption",
  domain: "Streaming & Protocol Parsers",
  severity: "P1",
  summary:
    "Stateless chunk splitting drops or throws SyntaxError on JSON payloads split across TCP segments, and naive LF-only buffering breaks on split CRLF (\\r\\n\\r\\n) frames.",
  stackTrace: `SyntaxError: Unterminated string in JSON at position 15
    at JSON.parse (<anonymous>)
    at parseFrame (file:///srv/stream/sse-parser.mjs:21:47)
    at Object.push (file:///srv/stream/sse-parser.mjs:30:22)`,
  buggyCode,
  baselineTests,
  adversarialTests,
  candidates: {
    surgical: {
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      rationale:
        "Accumulate incoming TCP chunks in a remainder buffer and split on \\n\\n, holding incomplete trailing bytes.",
      patchedCode: surgicalPatchedCode,
      repairedCode: surgicalRepairedCode,
      repairRationale:
        "Scan for /\\r?\\n\\r?\\n/ frame boundaries so CRLF delimiters split across TCP segments parse immediately."
    },
    hardened: {
      modelId: "kimi-k3p1-pro-ultrafast",
      rationale:
        "Implement spec-compliant SSE field parsing and regex /\\r?\\n\\r?\\n/ frame draining with clean flush() semantics.",
      patchedCode: hardenedPatchedCode
    },
    adversarial: {
      modelId: "glm-fast-latest",
      rationale:
        "Synthesize split-CRLF TCP packet boundary tests and handle both LF and CRLF frame separators.",
      patchedCode: adversarialPatchedCode,
      adversarialTests
    }
  }
};
