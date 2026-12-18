#!/usr/bin/env node

const args = process.argv.slice(2);
const options = new Map();
for (let index = 0; index < args.length; index += 1) {
  const argument = args[index];
  if (!argument.startsWith("--")) {
    console.error(`Unexpected argument: ${argument}`);
    process.exit(2);
  }
  const [key, inlineValue] = argument.slice(2).split(/=(.*)/s, 2);
  const value = inlineValue ?? args[index + 1];
  if (!value || value.startsWith("--")) {
    console.error(`Missing value for --${key}`);
    process.exit(2);
  }
  options.set(key, value);
  if (inlineValue === undefined) index += 1;
}

const token = (process.env.TEST_ID_TOKEN ?? options.get("token") ?? "").trim();
const userId = options.get("uid");
if (!token) {
  console.error("Provide an ID token through TEST_ID_TOKEN or --token.");
  process.exit(2);
}
if (!userId) {
  console.error("Provide the target Firebase UID with --uid.");
  process.exit(2);
}

const tokenParts = token.split(".");
if (token.length <= 100 || tokenParts.length !== 3 || tokenParts.some((part) => !part)) {
  console.error("ID token must be a JWT with three non-empty parts and length greater than 100.");
  process.exit(2);
}

const endpoint = "http://localhost:8080/api/wallet/ledger";
const scenarios = [
  {
    label: "Replay test-001",
    payload: {
      userId,
      type: "gift_credit",
      direction: "credit",
      amount: 100,
      idempotencyKey: "test-001"
    }
  },
  {
    label: "Debit gift_credit 9999",
    payload: {
      userId,
      type: "gift_credit",
      direction: "debit",
      amount: 9999,
      idempotencyKey: "test-002"
    }
  },
  {
    label: "Credit pi_asset 1.234567",
    payload: {
      userId,
      type: "pi_asset",
      direction: "credit",
      amount: "1.234567",
      idempotencyKey: "test-pi-001"
    }
  }
];

let failed = false;
for (const scenario of scenarios) {
  let status = 0;
  let body;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(scenario.payload)
    });
    status = response.status;
    const text = await response.text();
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
  } catch (error) {
    status = 0;
    body = { error: error instanceof Error ? error.message : "Network request failed" };
  }

  const summary = body && typeof body === "object"
    ? Object.fromEntries(
      ["duplicated", "id", "userId", "type", "direction", "amount", "idempotencyKey", "error", "details"]
        .filter((key) => key in body)
        .map((key) => [key, body[key]])
    )
    : body;

  console.log(`\n${scenario.label}`);
  console.log(`HTTP status: ${status}`);
  console.log(`Response summary: ${JSON.stringify(summary)}`);

  if (status === 0 || status >= 400) failed = true;
}

if (failed) process.exitCode = 1;
