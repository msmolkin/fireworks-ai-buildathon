const buggyCode = `export function compileWhereClause(filters = {}) {
  const clauses = [];
  const params = [];

  for (const [column, value] of Object.entries(filters)) {
    if (value === undefined) continue;

    if (Array.isArray(value)) {
      const placeholders = value.map((item) => {
        params.push(item);
        return "$" + params.length;
      });
      clauses.push(column + " IN (" + placeholders.join(", ") + ")");
      continue;
    }

    params.push(value);
    clauses.push(column + " = $" + params.length);
  }

  return {
    sql: clauses.length > 0 ? "WHERE " + clauses.join(" AND ") : "",
    params
  };
}
`;

const baselineTests = `import test from "node:test";
import assert from "node:assert/strict";
import { compileWhereClause } from "./target.mjs";

test("compiles scalar and non-empty array predicates with sequential placeholders", () => {
  const res = compileWhereClause({ tenant_id: "t_1", role: ["admin", "owner"] });
  assert.equal(res.sql, 'WHERE "tenant_id" = $1 AND "role" IN ($2, $3)');
  assert.deepEqual(res.params, ["t_1", "admin", "owner"]);
});

test("emits IS NULL instead of = $N when filter value is null", () => {
  const res = compileWhereClause({ deleted_at: null, active: true });
  assert.equal(res.sql, 'WHERE "deleted_at" IS NULL AND "active" = $1');
  assert.deepEqual(res.params, [true]);
});

test("handles empty IN array without generating invalid col IN () SQL", () => {
  const res = compileWhereClause({ status: [] });
  assert.equal(res.sql, "WHERE 1 = 0");
  assert.deepEqual(res.params, []);
});
`;

const adversarialTests = `import test from "node:test";
import assert from "node:assert/strict";
import { compileWhereClause } from "./target.mjs";

test("rejects SQL-injection column identifiers and quotes table.column safely", () => {
  assert.throws(
    () => compileWhereClause({ "id = 1 OR 1=1 --": "x" }),
    /Invalid SQL column identifier/
  );

  const qualified = compileWhereClause({ "orders.customer_id": 42 });
  assert.equal(qualified.sql, 'WHERE "orders"."customer_id" = $1');
  assert.deepEqual(qualified.params, [42]);
});

test("splits mixed arrays containing null into IN (...) OR IS NULL", () => {
  const res = compileWhereClause({ tier: ["pro", null, "enterprise"] });
  assert.equal(res.sql, 'WHERE ("tier" IN ($1, $2) OR "tier" IS NULL)');
  assert.deepEqual(res.params, ["pro", "enterprise"]);
});
`;

const surgicalPatchedCode = `const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*(\\.[a-zA-Z_][a-zA-Z0-9_]*)?$/;

function quoteIdentifier(column) {
  if (typeof column !== "string" || !IDENTIFIER_RE.test(column)) {
    throw new Error("Invalid SQL column identifier: " + String(column));
  }
  return column
    .split(".")
    .map((part) => '"' + part + '"')
    .join(".");
}

export function compileWhereClause(filters = {}) {
  const clauses = [];
  const params = [];

  for (const [column, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    const col = quoteIdentifier(column);

    if (value === null) {
      clauses.push(col + " IS NULL");
      continue;
    }

    if (Array.isArray(value)) {
      const nonNull = value.filter((item) => item !== null && item !== undefined);
      const hasNull = value.includes(null);

      if (nonNull.length === 0 && !hasNull) {
        clauses.push("1 = 0");
      } else if (nonNull.length === 0 && hasNull) {
        clauses.push(col + " IS NULL");
      } else {
        const placeholders = nonNull.map((item) => {
          params.push(item);
          return "$" + params.length;
        });
        const inClause = col + " IN (" + placeholders.join(", ") + ")";
        clauses.push(hasNull ? "(" + inClause + " OR " + col + " IS NULL)" : inClause);
      }
      continue;
    }

    params.push(value);
    clauses.push(col + " = $" + params.length);
  }

  return {
    sql: clauses.length > 0 ? "WHERE " + clauses.join(" AND ") : "",
    params
  };
}
`;

const hardenedPatchedCode = `const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*(\\.[a-zA-Z_][a-zA-Z0-9_]*)?$/;

function quoteIdentifier(column) {
  if (typeof column !== "string" || !IDENTIFIER_RE.test(column)) {
    throw new Error("Invalid SQL column identifier: " + String(column));
  }
  return column
    .split(".")
    .map((segment) => '"' + segment + '"')
    .join(".");
}

export function compileWhereClause(filters = {}) {
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
    throw new TypeError("filters must be a plain object");
  }

  const clauses = [];
  const params = [];

  for (const [rawColumn, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    const col = quoteIdentifier(rawColumn);

    if (value === null) {
      clauses.push(col + " IS NULL");
      continue;
    }

    if (Array.isArray(value)) {
      const nonNull = [];
      let hasNull = false;
      for (const item of value) {
        if (item === undefined) continue;
        if (item === null) {
          hasNull = true;
        } else {
          nonNull.push(item);
        }
      }

      if (nonNull.length === 0 && !hasNull) {
        clauses.push("1 = 0");
      } else if (nonNull.length === 0 && hasNull) {
        clauses.push(col + " IS NULL");
      } else {
        const placeholders = nonNull.map((item) => {
          params.push(item);
          return "$" + params.length;
        });
        const inExpr = col + " IN (" + placeholders.join(", ") + ")";
        clauses.push(hasNull ? "(" + inExpr + " OR " + col + " IS NULL)" : inExpr);
      }
      continue;
    }

    params.push(value);
    clauses.push(col + " = $" + params.length);
  }

  return {
    sql: clauses.length > 0 ? "WHERE " + clauses.join(" AND ") : "",
    params
  };
}
`;

const adversarialPatchedCode = `const SAFE_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*(\\.[a-zA-Z_][a-zA-Z0-9_]*)?$/;

function safeColumn(name) {
  if (typeof name !== "string" || !SAFE_IDENT.test(name)) {
    throw new Error("Invalid SQL column identifier: " + String(name));
  }
  return name
    .split(".")
    .map((part) => '"' + part + '"')
    .join(".");
}

export function compileWhereClause(filters = {}) {
  const clauses = [];
  const params = [];

  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    const col = safeColumn(key);

    if (value === null) {
      clauses.push(col + " IS NULL");
      continue;
    }

    if (Array.isArray(value)) {
      const hasNull = value.some((v) => v === null);
      const values = value.filter((v) => v !== null && v !== undefined);
      if (values.length === 0 && !hasNull) {
        clauses.push("1 = 0");
      } else if (values.length === 0) {
        clauses.push(col + " IS NULL");
      } else {
        const refs = values.map((v) => {
          params.push(v);
          return "$" + params.length;
        });
        const listSql = col + " IN (" + refs.join(", ") + ")";
        clauses.push(hasNull ? "(" + listSql + " OR " + col + " IS NULL)" : listSql);
      }
      continue;
    }

    params.push(value);
    clauses.push(col + " = $" + params.length);
  }

  return {
    sql: clauses.length > 0 ? "WHERE " + clauses.join(" AND ") : "",
    params
  };
}
`;

export default {
  id: "sql-null-filter",
  title: "Parameterized SQL NULL & Empty IN() Compiler",
  domain: "Query Compilers & Security",
  severity: "P1",
  summary:
    "Dynamic WHERE builder emits invalid SQL col IN () for empty arrays, generates col = $N for null values, and interpolates unvalidated column identifiers.",
  stackTrace: `PostgresError: syntax error at or near ")"
    at compileWhereClause (file:///srv/db/where-compiler.mjs:13:15)
    Query: WHERE status IN () AND deleted_at = $1`,
  buggyCode,
  baselineTests,
  adversarialTests,
  candidates: {
    surgical: {
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      rationale:
        "Emit IS NULL for null filters, 1 = 0 for empty IN arrays, and strict identifier quoting.",
      patchedCode: surgicalPatchedCode,
      repairedCode: surgicalPatchedCode,
      repairRationale: "Already handles null, empty arrays, mixed null arrays, and identifier escaping."
    },
    hardened: {
      modelId: "kimi-k3p1-pro-ultrafast",
      rationale:
        "Add input type guard, single-pass array null partitioning, safe identifier quoting, and 1 = 0 empty-set semantics.",
      patchedCode: hardenedPatchedCode
    },
    adversarial: {
      modelId: "glm-fast-latest",
      rationale:
        "Probe SQL injection column keys and mixed-null IN arrays while enforcing quoted identifiers.",
      patchedCode: adversarialPatchedCode,
      adversarialTests
    }
  }
};
