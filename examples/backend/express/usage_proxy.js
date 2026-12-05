// examples/backend/express/usage_proxy.js
// Minimal Express proxy with fixed-point credit accounting (demo).
const express = require("express");
const fetch = require("node-fetch");
const sqlite3 = require("sqlite3");
const { open } = require("sqlite");
const crypto = require("crypto");

const DB_PATH = process.env.CREDIT_DB_PATH || "credit_demo.db";
const PROVIDER_URL =
  process.env.PROVIDER_URL || "https://api.manus.example/v1/generate";
const PROVIDER_KEY = process.env.PROVIDER_KEY || "demo_key";
const AMOUNT_SCALE = 10n ** 12n;

// New columns added by forward migration (idempotent ALTER).
const MIGRATION_COLUMNS = {
  actual_cost: "TEXT",
  cost_source: "TEXT",
  token_source: "TEXT",
  is_estimated: "INTEGER",
};

// sqlite3 exposes a serialized statement queue, but separate async functions
// can still interleave their BEGIN/SELECT/UPDATE sequences on one connection.
// Keep an application-level transaction tail per Database object so a failed
// request can never roll back another request's transaction.
const chargeQueues = new WeakMap();

function enqueueCharge(db, operation) {
  const previous = chargeQueues.get(db) || Promise.resolve();
  const run = previous.catch(() => undefined).then(operation);
  chargeQueues.set(
    db,
    run.catch(() => undefined),
  );
  return run;
}

function estimateTokens(text) {
  return Math.max(1, Math.floor(text.length / 4));
}

function parseAmount(value) {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new TypeError("Money must be a decimal string or number");
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new TypeError("Money must be finite");
  }
  const match = String(value).trim().match(/^\+?((?:\d+)(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/);
  if (!match) throw new TypeError(`Invalid non-negative decimal amount: ${value}`);

  const [wholePart = "0", fractionalPart = ""] = match[1].split(".");
  const exponent = Number(match[2] || 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) {
    throw new RangeError("Money exponent is outside the supported range");
  }
  let digits = BigInt(`${wholePart || "0"}${fractionalPart}` || "0");
  const decimalPlaces = fractionalPart.length - exponent;
  if (decimalPlaces > 12) {
    const divisor = 10n ** BigInt(decimalPlaces - 12);
    if (digits % divisor !== 0n) {
      throw new RangeError("Money has more than 12 non-zero fractional places");
    }
    return digits / divisor;
  }
  digits *= 10n ** BigInt(12 - decimalPlaces);
  return digits;
}

function amountToString(amountUnits) {
  const whole = amountUnits / AMOUNT_SCALE;
  const fraction = (amountUnits % AMOUNT_SCALE)
    .toString()
    .padStart(12, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function estimateCost(promptTokens, completionTokens, model) {
  const pricing = { "gpt-3.5-cheap": "0.000001", "gpt-4-like": "0.00001" };
  const unit = parseAmount(pricing[model] || "0.00001");
  return amountToString((BigInt(promptTokens) + BigInt(completionTokens)) * unit);
}

async function migrateDb(db) {
  const cols = await db.all("PRAGMA table_info(usage_records)");
  const existing = new Set(cols.map((c) => c.name));
  for (const [col, type] of Object.entries(MIGRATION_COLUMNS)) {
    if (!existing.has(col)) {
      await db.run(`ALTER TABLE usage_records ADD COLUMN ${col} ${type}`);
    }
  }
  await db.exec(`CREATE TABLE IF NOT EXISTS usage_reconciliation (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    ts TEXT NOT NULL DEFAULT (datetime('now')),
    provider TEXT,
    model TEXT,
    prompt_tokens INTEGER,
    completion_tokens INTEGER,
    estimated_cost TEXT,
    actual_cost TEXT,
    cost_source TEXT,
    token_source TEXT,
    provider_request_id TEXT,
    amount_due TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  )`);
}

async function initDb() {
  const db = await open({ filename: DB_PATH, driver: sqlite3.Database });
  await db.exec(
    `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT, credit_balance TEXT)`,
  );
  // Baseline schema omits newer provenance columns so the forward migration runs.
  await db.exec(
    `CREATE TABLE IF NOT EXISTS usage_records (
      id TEXT PRIMARY KEY, project_id TEXT, ts TEXT, provider TEXT, model TEXT,
      prompt_tokens INTEGER, completion_tokens INTEGER, estimated_cost TEXT,
      provider_request_id TEXT, is_estimated INTEGER)`,
  );
  await migrateDb(db);
  return db;
}

// Atomically validate balance, record usage, and deduct.
// Returns { ok: true, newBalance } or { ok: false, error }. Uses BEGIN IMMEDIATE
// so concurrent requests serialize and cannot double-spend the same balance.
// Calls rejected before the provider request are not recorded. If provider work
// has already succeeded but cannot be settled, the route records a receivable
// in usage_reconciliation.
async function applyCharge(db, projectId, chargedCost, params) {
  return enqueueCharge(db, async () => {
    let transactionStarted = false;
    try {
      await db.run("BEGIN IMMEDIATE");
      transactionStarted = true;
      const row = await db.get(
        "SELECT credit_balance FROM projects WHERE id = ?",
        projectId,
      );
      if (!row) {
        await db.run("ROLLBACK");
        transactionStarted = false;
        return { ok: false, error: "project not found" };
      }
      const balance = parseAmount(row.credit_balance);
      const charge = parseAmount(chargedCost);
      if (balance < charge) {
        await db.run("ROLLBACK");
        transactionStarted = false;
        return { ok: false, error: "insufficient credit" };
      }
      const cols = [
        "id",
        "project_id",
        "ts",
        "provider",
        "model",
        "prompt_tokens",
        "completion_tokens",
        "estimated_cost",
        "actual_cost",
        "cost_source",
        "token_source",
        "provider_request_id",
        "is_estimated",
      ];
      const ph = [
        "?",
        "?",
        "datetime('now')",
        "?",
        "?",
        "?",
        "?",
        "?",
        "?",
        "?",
        "?",
        "?",
        "?",
      ];
      await db.run(
        `INSERT INTO usage_records (${cols.join(",")}) VALUES (${ph.join(",")})`,
        params,
      );
      const newBalance = amountToString(balance - charge);
      await db.run(
        "UPDATE projects SET credit_balance = ? WHERE id = ?",
        newBalance,
        projectId,
      );
      await db.run("COMMIT");
      transactionStarted = false;
      return { ok: true, newBalance };
    } catch (e) {
      if (transactionStarted) {
        try {
          await db.run("ROLLBACK");
        } catch {
          // Preserve the original transaction failure.
        }
      }
      throw e;
    }
  });
}

// Provider work has already succeeded when this path is used. Keep a durable,
// separate receivable record if the local balance cannot settle the charge.
async function recordReconciliation(db, amountDue, params) {
  return enqueueCharge(db, async () => {
    let transactionStarted = false;
    try {
      await db.run("BEGIN IMMEDIATE");
      transactionStarted = true;
      const [id, projectId, provider, model, promptTokens, completionTokens,
        estimatedCost, actualCost, costSource, tokenSource, providerRequestId] = params;
      const existing = await db.get(
        "SELECT id, amount_due, status FROM usage_reconciliation WHERE id = ?",
        id,
      );
      if (existing) {
        await db.run("COMMIT");
        transactionStarted = false;
        return existing;
      }
      await db.run(
        `INSERT INTO usage_reconciliation
          (id, project_id, provider, model, prompt_tokens, completion_tokens,
           estimated_cost, actual_cost, cost_source, token_source,
           provider_request_id, amount_due, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          id,
          projectId,
          provider,
          model,
          promptTokens,
          completionTokens,
          estimatedCost,
          actualCost,
          costSource,
          tokenSource,
          providerRequestId,
          amountToString(parseAmount(amountDue)),
        ],
      );
      await db.run("COMMIT");
      transactionStarted = false;
      return { id, amount_due: amountToString(parseAmount(amountDue)), status: "pending" };
    } catch (error) {
      if (transactionStarted) {
        try {
          await db.run("ROLLBACK");
        } catch {
          // Preserve the original transaction failure.
        }
      }
      throw error;
    }
  });
}

function buildApp(db) {
  const app = express();
  app.use(express.json());

  // Read-only balance lookup. Never calls the provider or deducts credit.
  app.get("/api/projects/:project_id/balance", async (req, res) => {
    const { project_id } = req.params;
    const row = await db.get(
      "SELECT credit_balance FROM projects WHERE id = ?",
      project_id,
    );
    if (!row) return res.status(404).send("project not found");
    res.json({ project_id, balance: row.credit_balance });
  });

  app.post("/api/agent/request", async (req, res) => {
    const {
      project_id,
      prompt,
      model = "gpt-3.5-cheap",
      max_tokens = 128,
    } = req.body;
    const row = await db.get(
      "SELECT credit_balance FROM projects WHERE id = ?",
      project_id,
    );
    if (!row) return res.status(404).send("project not found");
    const balance = parseAmount(row.credit_balance);

    const promptTokens = estimateTokens(prompt);
    const completionTokens = max_tokens;
    const estCost = estimateCost(promptTokens, completionTokens, model);

    // Preflight affordability check (estimated cost). Kept intentionally.
    if (balance < parseAmount(estCost)) return res.status(402).send("insufficient credit");

    // Proxy to provider.
    const response = await fetch(PROVIDER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${PROVIDER_KEY}`,
      },
      body: JSON.stringify({ prompt, max_tokens, model }),
    });
    if (!response.ok) return res.status(502).send("upstream error");
    const data = await response.json();

    // --- Token provenance (key presence, not truthiness) ---
    const usage = data.usage || {};
    const hasProviderTokens =
      "prompt_tokens" in usage && "completion_tokens" in usage;
    const pt = hasProviderTokens ? usage.prompt_tokens : promptTokens;
    const ct = hasProviderTokens ? usage.completion_tokens : completionTokens;
    const tokenSource = hasProviderTokens ? "provider" : "estimate";

    // --- Cost provenance (explicit monetary cost only) ---
    const providerMonetary = usage.cost;
    const estCostFinal = estimateCost(pt, ct, model);
    let costSource, actualCost, isEstimated;
    if (providerMonetary !== undefined && providerMonetary !== null) {
      costSource = "provider";
      actualCost = amountToString(parseAmount(providerMonetary));
      isEstimated = 0;
    } else {
      costSource = "estimate";
      actualCost = null;
      isEstimated = 1;
    }

    const recordId = crypto.randomUUID();
    const params = [
      recordId,
      project_id,
      "manus",
      model,
      pt,
      ct,
      estCostFinal.toString(),
      actualCost,
      costSource,
      tokenSource,
      data.id || recordId,
      isEstimated,
    ];
    const charged = actualCost !== null ? actualCost : estCostFinal;

    const result = await applyCharge(db, project_id, charged, params);
    if (!result.ok) {
      await recordReconciliation(db, charged, params);
      return res.status(402).json({
        error: "provider usage succeeded but could not be settled from the project balance",
        request_id: recordId,
        settlement_status: "reconciliation_required",
        amount_due: amountToString(parseAmount(charged)),
      });
    }
    res.json({
      provider_response: data,
      usage: {
        prompt_tokens: pt,
        completion_tokens: ct,
        estimated_cost: estCostFinal,
        actual_cost: actualCost,
        cost_source: costSource,
        token_source: tokenSource,
        new_balance: result.newBalance,
      },
    });
  });

  return app;
}

// Only start a server when executed directly (not when imported by tests).
if (require.main === module) {
  initDb()
    .then((db) => {
      const app = buildApp(db);
      const port = process.env.PORT || 3000;
      app.listen(port, () => console.log(`Proxy listening on ${port}`));
    })
    .catch((e) => {
      console.error("Failed to start proxy:", e);
      process.exit(1);
    });
}

module.exports = {
  initDb,
  migrateDb,
  applyCharge,
  recordReconciliation,
  buildApp,
  parseAmount,
  amountToString,
  estimateCost,
  estimateTokens,
};
