/**
 * Assistant endpoints. These run without any API key (as in CI), so they
 * cover everything that happens BEFORE a provider is called: auth, input
 * validation, and the "not configured" path. The provider call itself and
 * the rate limiter's timing aren't exercised here.
 */
import assert from "assert";

const BASE = process.env.TEST_BASE_URL || "http://localhost:4000";
let cookieHeader = "";

async function api(path: string, init: RequestInit = {}, withCookies = true) {
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(withCookies ? { Cookie: cookieHeader } : {}),
      ...(init.headers || {}),
    },
  });
}

async function run() {
  console.log("Running assistant tests against", BASE);

  let res = await api("/assistant/status", {}, false);
  assert.strictEqual(res.status, 401, "status should require a login");
  res = await api("/assistant/ask", { method: "POST", body: JSON.stringify({ question: "hi there" }) }, false);
  assert.strictEqual(res.status, 401, "ask should require a login");
  console.log("✓ both endpoints require authentication");

  res = await fetch(`${BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `assistant-${Date.now()}@example.com`,
      password: "test-password-123",
      displayName: "Assistant Tester",
    }),
  });
  assert.strictEqual(res.status, 201);
  cookieHeader = (res.headers as any)
    .getSetCookie()
    .map((c: string) => c.split(";")[0])
    .join("; ");

  const status = await (await api("/assistant/status")).json();
  assert.strictEqual(typeof status.enabled, "boolean");
  console.log(`✓ status reports a boolean (enabled=${status.enabled})`);

  res = await api("/assistant/ask", { method: "POST", body: JSON.stringify({ question: "   " }) });
  assert.strictEqual(res.status, 400, "blank question should be rejected");
  res = await api("/assistant/ask", { method: "POST", body: JSON.stringify({}) });
  assert.strictEqual(res.status, 400, "missing question should be rejected");
  res = await api("/assistant/ask", { method: "POST", body: JSON.stringify({ question: "x".repeat(301) }) });
  assert.strictEqual(res.status, 400, "over-long question should be rejected");
  console.log("✓ blank, missing and over-long questions are rejected");

  if (!status.enabled) {
    res = await api("/assistant/ask", { method: "POST", body: JSON.stringify({ question: "how do I invite someone?" }) });
    assert.strictEqual(res.status, 503, "a valid question with no provider configured should be a 503");
    console.log("✓ a valid question returns 503 when no provider is configured");
  } else {
    console.log("- provider is configured here, skipping the not-configured check");
  }

  console.log("\nAll assistant tests passed.");
}

run().catch((err) => {
  console.error("TEST FAILED:", err.message);
  process.exit(1);
});
