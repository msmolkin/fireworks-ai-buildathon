const buggyCode = `export async function runDag(tasks = []) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const results = new Map();
  const pendingCount = tasks.length;
  if (pendingCount === 0) return {};

  return new Promise((resolve) => {
    const remainingDeps = new Map();
    const children = new Map();

    for (const task of tasks) {
      remainingDeps.set(task.id, (task.deps || []).length);
      for (const dep of task.deps || []) {
        if (!children.has(dep)) children.set(dep, []);
        children.get(dep).push(task.id);
      }
    }

    let completed = 0;

    async function launch(task) {
      try {
        const depOutputs = {};
        for (const dep of task.deps || []) {
          depOutputs[dep] = results.get(dep);
        }
        const value = await task.run(depOutputs);
        results.set(task.id, value);
        completed += 1;
        if (completed === pendingCount) {
          resolve(Object.fromEntries(results));
          return;
        }
        for (const childId of children.get(task.id) || []) {
          const next = remainingDeps.get(childId) - 1;
          remainingDeps.set(childId, next);
          if (next === 0) {
            launch(byId.get(childId));
          }
        }
      } catch {
        // Bug: swallowed error never settles outer Promise or wakes downstream nodes
      }
    }

    for (const task of tasks) {
      if (remainingDeps.get(task.id) === 0) {
        launch(task);
      }
    }
  });
}
`;

const baselineTests = `import test from "node:test";
import assert from "node:assert/strict";
import { runDag } from "./target.mjs";

test("executes a diamond DAG and passes upstream results to join node", async () => {
  const out = await runDag([
    { id: "root", deps: [], run: async () => 10 },
    { id: "left", deps: ["root"], run: async (deps) => deps.root + 5 },
    { id: "right", deps: ["root"], run: async (deps) => deps.root * 2 },
    { id: "join", deps: ["left", "right"], run: async (deps) => deps.left + deps.right }
  ]);

  assert.equal(out.root, 10);
  assert.equal(out.left, 15);
  assert.equal(out.right, 20);
  assert.equal(out.join, 35);
});

test("rejects promptly without hanging when a shared diamond parent fails", async () => {
  const run = runDag([
    {
      id: "root",
      deps: [],
      run: async () => {
        await new Promise((r) => setTimeout(r, 10));
        throw new Error("root shard unavailable");
      }
    },
    { id: "left", deps: ["root"], run: async () => 1 },
    { id: "right", deps: ["root"], run: async () => 2 },
    { id: "join", deps: ["left", "right"], run: async () => 3 }
  ]);

  const outcome = await Promise.race([
    run.then(
      () => ({ status: "resolved" }),
      (err) => ({ status: "rejected", message: err.message })
    ),
    new Promise((resolve) =>
      setTimeout(() => resolve({ status: "timeout" }), 120)
    )
  ]);

  assert.equal(outcome.status, "rejected", "DAG runner hung after parent rejection");
  assert.match(outcome.message, /root shard unavailable/);
});
`;

const adversarialTests = `import test from "node:test";
import assert from "node:assert/strict";
import { runDag } from "./target.mjs";

test("detects dependency cycles immediately instead of deadlocking", async () => {
  await assert.rejects(
    () =>
      runDag([
        { id: "a", deps: ["b"], run: async () => 1 },
        { id: "b", deps: ["a"], run: async () => 2 }
      ]),
    /cycle/i
  );
});

test("executes shared parent task once in diamond DAG and rejects unknown deps", async () => {
  let rootRuns = 0;
  const out = await runDag([
    {
      id: "root",
      deps: [],
      run: async () => {
        rootRuns += 1;
        await new Promise((r) => setTimeout(r, 8));
        return "ok";
      }
    },
    { id: "left", deps: ["root"], run: async (d) => d.root + "_l" },
    { id: "right", deps: ["root"], run: async (d) => d.root + "_r" },
    { id: "join", deps: ["left", "right"], run: async (d) => d.left + "+" + d.right }
  ]);

  assert.equal(rootRuns, 1);
  assert.equal(out.join, "ok_l+ok_r");

  await assert.rejects(
    () => runDag([{ id: "leaf", deps: ["missing"], run: async () => 1 }]),
    /unknown dependency/i
  );
});
`;

const surgicalPatchedCode = `export async function runDag(tasks = []) {
  if (tasks.length === 0) return {};

  const byId = new Map();
  for (const task of tasks) {
    byId.set(task.id, task);
  }

  const state = new Map();
  function validate(id) {
    const mark = state.get(id);
    if (mark === 2) return;
    if (mark === 1) throw new Error("Dependency cycle detected at " + id);
    const task = byId.get(id);
    if (!task) throw new Error("Unknown dependency: " + id);
    state.set(id, 1);
    for (const dep of task.deps || []) {
      validate(dep);
    }
    state.set(id, 2);
  }
  for (const task of tasks) {
    validate(task.id);
  }

  const promises = new Map();
  function execute(id) {
    if (promises.has(id)) return promises.get(id);
    const task = byId.get(id);
    const p = (async () => {
      const deps = task.deps || [];
      const depValues = await Promise.all(deps.map((depId) => execute(depId)));
      const depOutputs = {};
      for (let i = 0; i < deps.length; i += 1) {
        depOutputs[deps[i]] = depValues[i];
      }
      return task.run(depOutputs);
    })();
    promises.set(id, p);
    return p;
  }

  const entries = await Promise.all(tasks.map(async (t) => [t.id, await execute(t.id)]));
  return Object.fromEntries(entries);
}
`;

const hardenedPatchedCode = `export async function runDag(tasks = []) {
  if (!Array.isArray(tasks)) {
    throw new TypeError("tasks must be an array");
  }
  if (tasks.length === 0) return {};

  const byId = new Map();
  for (const task of tasks) {
    if (!task || typeof task.id !== "string" || task.id.length === 0) {
      throw new Error("Each DAG task must have a non-empty string id");
    }
    if (byId.has(task.id)) {
      throw new Error("Duplicate DAG task id: " + task.id);
    }
    byId.set(task.id, task);
  }

  const visitState = new Map();
  function checkAcyclic(id) {
    const current = visitState.get(id);
    if (current === 2) return;
    if (current === 1) {
      throw new Error("Dependency cycle detected involving task " + id);
    }
    const task = byId.get(id);
    if (!task) {
      throw new Error("Unknown dependency: " + id);
    }
    visitState.set(id, 1);
    for (const depId of task.deps || []) {
      checkAcyclic(depId);
    }
    visitState.set(id, 2);
  }

  for (const task of tasks) {
    checkAcyclic(task.id);
  }

  const memo = new Map();
  function runNode(id) {
    if (memo.has(id)) return memo.get(id);

    const task = byId.get(id);
    const work = (async () => {
      const deps = task.deps || [];
      const resolved = await Promise.all(deps.map((depId) => runNode(depId)));
      const depOutputs = Object.create(null);
      for (let i = 0; i < deps.length; i += 1) {
        depOutputs[deps[i]] = resolved[i];
      }
      return task.run(depOutputs);
    })();

    memo.set(id, work);
    return work;
  }

  const settled = await Promise.all(
    tasks.map(async (task) => [task.id, await runNode(task.id)])
  );
  return Object.fromEntries(settled);
}
`;

const adversarialPatchedCode = `export async function runDag(tasks = []) {
  if (tasks.length === 0) return {};

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const marks = new Map();

  function assertDag(id) {
    const state = marks.get(id);
    if (state === 2) return;
    if (state === 1) throw new Error("Dependency cycle detected at " + id);
    const task = byId.get(id);
    if (!task) throw new Error("Unknown dependency: " + id);
    marks.set(id, 1);
    for (const dep of task.deps || []) {
      assertDag(dep);
    }
    marks.set(id, 2);
  }

  for (const task of tasks) {
    assertDag(task.id);
  }

  const inflight = new Map();
  function runTask(id) {
    if (inflight.has(id)) return inflight.get(id);
    const task = byId.get(id);
    const promise = (async () => {
      const deps = task.deps || [];
      const values = await Promise.all(deps.map((depId) => runTask(depId)));
      const input = {};
      for (let i = 0; i < deps.length; i += 1) {
        input[deps[i]] = values[i];
      }
      return task.run(input);
    })();
    inflight.set(id, promise);
    return promise;
  }

  const pairs = await Promise.all(tasks.map(async (t) => [t.id, await runTask(t.id)]));
  return Object.fromEntries(pairs);
}
`;

export default {
  id: "dag-scheduler-lock",
  title: "Async Diamond DAG Deadlock on Parent Rejection",
  domain: "Workflow Orchestration & Async Graphs",
  severity: "P0",
  summary:
    "Event-driven DAG scheduler swallows parent task rejections and never settles the outer Promise or downstream nodes, causing indefinite workflow hangs.",
  stackTrace: `AssertionError [ERR_ASSERTION]: DAG runner hung after parent rejection
    at Context.<anonymous> (file:///srv/orchestrator/dag.test.mjs:39:10)
    Expected: "rejected"
    Actual:   "timeout"`,
  buggyCode,
  baselineTests,
  adversarialTests,
  candidates: {
    surgical: {
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      rationale:
        "Replace manual counter-based scheduling with memoized Promise.all dependency resolution and cycle validation.",
      patchedCode: surgicalPatchedCode,
      repairedCode: surgicalPatchedCode,
      repairRationale: "Already rejects promptly on parent failure, cycles, and unknown dependencies."
    },
    hardened: {
      modelId: "kimi-k3p1-pro-ultrafast",
      rationale:
        "Validate unique task IDs, missing dependencies, and acyclicity upfront, then resolve diamond nodes via memoized Promise.all propagation.",
      patchedCode: hardenedPatchedCode
    },
    adversarial: {
      modelId: "glm-fast-latest",
      rationale:
        "Synthesize dependency-cycle and missing-dependency adversarial tests alongside memoized Promise propagation.",
      patchedCode: adversarialPatchedCode,
      adversarialTests
    }
  }
};
